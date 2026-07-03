import { promises as fs } from "fs";
import path from "path";
import { downloadFile } from "./app-storage";
import { extractPdfText, extractPptxText, getPdfPageCount, getPptxSlideCount } from "./ai-query-handler";
import { storage } from "./storage";

// Allowed prefix for local static-file extraction. Only /assets/ paths are
// supported — this prevents arbitrary filesystem reads.
const ALLOWED_LOCAL_PREFIX = "/assets/";

// Candidate roots to search for local files. Vite serves from client/public
// in development; a compiled production build may serve from a different root.
// We try both and use whichever one contains the file.
const LOCAL_STATIC_ROOTS = [
  path.join(process.cwd(), "client", "public"),
  path.join(process.cwd(), "public"),
];

/**
 * Fetch a file buffer from any of four source types:
 *  1. External URL (http:// / https://) — fetched over the network.
 *  2. Local /assets/ path — read from the Vite static root on disk.
 *  3. Object Storage key (everything else) — downloaded from Replit Object Storage.
 *  4. Fallback: if Object Storage returns null, try the internal /api/files/ HTTP
 *     endpoint using a shared server secret (handles envs where Object Storage
 *     credentials are only available inside the managed HTTP process).
 *
 * Security: local path access is restricted to /assets/ and validated against
 * the allowed static roots to prevent path traversal.
 */
async function fetchFileBuffer(storagePath: string): Promise<Buffer | null> {
  // ── Normalise path ─────────────────────────────────────────────────────────
  // Strip repeated /api/files/ prefixes. Some DB entries store a path like
  // "/api/files//api/files/client_reports/..." (double prefix from old upload bug).
  // External http(s) URLs pass through unchanged.
  if (!storagePath.startsWith("http://") && !storagePath.startsWith("https://")) {
    while (storagePath.startsWith("/api/files/")) {
      storagePath = storagePath.slice("/api/files/".length);
    }
  }

  // ── External URL ──────────────────────────────────────────────────────────
  if (storagePath.startsWith("http://") || storagePath.startsWith("https://")) {
    try {
      const response = await fetch(storagePath, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) {
        console.warn(`[pdf-extractor] HTTP fetch failed (${response.status}): ${storagePath}`);
        return null;
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (err) {
      console.warn(`[pdf-extractor] HTTP fetch error for ${storagePath}:`, err);
      return null;
    }
  }

  // ── Local /assets/ path ───────────────────────────────────────────────────
  if (storagePath.startsWith(ALLOWED_LOCAL_PREFIX)) {
    // Normalize to strip any traversal sequences (e.g. /../)
    const normalized = path.normalize(storagePath);
    if (!normalized.startsWith(ALLOWED_LOCAL_PREFIX)) {
      console.warn(`[pdf-extractor] Rejected path traversal attempt: ${storagePath}`);
      return null;
    }

    // Try each static root in order, return the first one that exists
    for (const root of LOCAL_STATIC_ROOTS) {
      const resolved = path.join(root, normalized);
      // Containment check: resolved path must stay inside the static root
      if (!resolved.startsWith(root + path.sep) && resolved !== root) {
        continue;
      }
      try {
        return await fs.readFile(resolved);
      } catch {
        // File not found in this root — try the next one
      }
    }

    console.warn(`[pdf-extractor] Local file not found in any static root: ${storagePath}`);
    return null;
  }

  // ── Object Storage key ────────────────────────────────────────────────────
  const buf = await downloadFile(storagePath);
  if (buf) return buf;

  // ── Internal HTTP fallback ─────────────────────────────────────────────────
  // Object Storage download returned null. Try fetching via the local HTTP file
  // endpoint — this works even when Object Storage credentials are not directly
  // accessible from within the process (the HTTP layer has its own auth context).
  try {
    const { INTERNAL_FILE_SECRET } = await import("./internal-auth");
    const url = `http://127.0.0.1:5000/api/files/${storagePath}`;
    console.log(`[pdf-extractor] Object Storage returned null, trying internal HTTP: ${url}`);
    const response = await fetch(url, {
      headers: { "x-internal-service": INTERNAL_FILE_SECRET },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      console.warn(`[pdf-extractor] Internal HTTP fetch failed (${response.status}) for: ${storagePath}`);
      return null;
    }
    return Buffer.from(await response.arrayBuffer());
  } catch (err) {
    console.warn(`[pdf-extractor] Internal HTTP fallback error for ${storagePath}:`, err);
    return null;
  }
}

/**
 * Returns true when a pdfUrl can be extracted by this extractor — used by
 * the API routes to decide whether to attempt extraction at all.
 */
export function isExtractablePath(pdfUrl: string): boolean {
  return (
    pdfUrl.startsWith("http://") ||
    pdfUrl.startsWith("https://") ||
    pdfUrl.startsWith(ALLOWED_LOCAL_PREFIX) ||
    pdfUrl.startsWith("/api/files/")
  );
}

/**
 * Trigger background PDF/PPTX text extraction and persist the result.
 * This is called fire-and-forget after an upload completes — it MUST NOT
 * throw (all errors are swallowed and recorded in the DB).
 *
 * storagePath may be:
 *   - An Object Storage key (e.g. "reports/abc/file.pdf")
 *   - A local /assets/ path (e.g. "/assets/reports/file.pdf")
 *   - An external URL (e.g. "https://example.com/file.pdf")
 */
export async function extractAndStore(
  sourceType: "report" | "client_report",
  sourceId: string,
  storagePath: string,
  fileName: string
): Promise<void> {
  try {
    await storage.upsertReportExtract({
      sourceType,
      sourceId,
      storagePath,
      fileName,
      status: "pending",
      extractedText: null,
      errorMessage: null,
      extractedAt: null,
      pageCount: null,
      wordCount: null,
    });

    const buffer = await fetchFileBuffer(storagePath);
    if (!buffer) {
      throw new Error("File not found or could not be fetched");
    }

    const ext = fileName.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
    let text = "";
    let pageCount: number | null = null;

    if (ext === ".pdf") {
      [text, pageCount] = await Promise.all([
        extractPdfText(buffer),
        getPdfPageCount(buffer),
      ]);
    } else if ([".pptx", ".ppt"].includes(ext)) {
      [text, pageCount] = await Promise.all([
        extractPptxText(buffer),
        getPptxSlideCount(buffer),
      ]);
    } else {
      throw new Error(`Unsupported file type for text extraction: ${ext}`);
    }

    let wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
    let extractionMethod: "text-layer" | "vision" = "text-layer";

    // Vision fallback: PDFs where text-layer yields < 30 words/page on average
    // (image-heavy market research decks, scanned documents, etc.)
    if (ext === ".pdf") {
      const { isVisualPDF, extractVisionText } = await import("./pdf-vision-extractor");
      if (isVisualPDF(text, pageCount)) {
        console.log(
          `[pdf-extractor] Visual PDF detected (${wordCount} words / ${pageCount ?? "?"} pages). ` +
          `Triggering vision extraction for ${fileName} (${sourceType}:${sourceId})`
        );
        // Update status to signal vision extraction is in progress
        await storage.upsertReportExtract({
          sourceType, sourceId, storagePath, fileName,
          status: "pending",
          extractedText: null, pageCount: pageCount ?? null,
          wordCount: 0, errorMessage: null, extractedAt: null,
          extractionMethod: null,
        });
        try {
          const result = await extractVisionText(buffer, sourceId);
          text = result.text;
          wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
          extractionMethod = "vision";
          console.log(`[pdf-extractor] Vision extraction succeeded: ${wordCount} words from ${fileName}`);
        } catch (visionErr: any) {
          console.warn(`[pdf-extractor] Vision extraction failed for ${fileName}: ${visionErr?.message}`);
          // Fall through — will mark as failed below if still empty
        }
      }
    }

    // If still no content after all extraction attempts, mark as failed
    if (!text || wordCount === 0) {
      throw new Error("No text content found — file may be image-only or extraction failed");
    }

    await storage.upsertReportExtract({
      sourceType,
      sourceId,
      storagePath,
      fileName,
      status: "extracted",
      extractedText: text,
      pageCount: pageCount ?? null,
      wordCount,
      errorMessage: null,
      extractedAt: new Date(),
      extractionMethod,
    });

    console.log(
      `[pdf-extractor] Extracted ${wordCount} words / ${pageCount ?? "?"} pages from ${fileName} ` +
      `(${sourceType}:${sourceId}) via ${extractionMethod}`
    );
  } catch (err: any) {
    const msg = err?.message || "Unknown extraction error";
    console.warn(`[pdf-extractor] Failed to extract ${fileName} (${sourceType}:${sourceId}): ${msg}`);
    try {
      await storage.upsertReportExtract({
        sourceType,
        sourceId,
        storagePath,
        fileName,
        status: "failed",
        extractedText: null,
        pageCount: null,
        wordCount: null,
        errorMessage: msg,
        extractedAt: null,
      });
    } catch {
      // If even the failure update fails, just log — never surface to caller
    }
  }
}
