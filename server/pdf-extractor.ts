import { promises as fs } from "fs";
import path from "path";
import { downloadFile } from "./app-storage";
import { extractPdfText, extractPptxText, getPdfPageCount, getPptxSlideCount } from "./ai-query-handler";
import { storage } from "./storage";

/**
 * Fetch a file buffer from any of three sources:
 * - External URL (http:// / https://) — fetched over the network
 * - Local public path (/assets/..., /reports/..., etc.) — read from disk
 * - Object Storage key (everything else) — downloaded from Replit Object Storage
 */
async function fetchFileBuffer(storagePath: string): Promise<Buffer | null> {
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

  if (storagePath.startsWith("/")) {
    try {
      const localPath = path.join(process.cwd(), "public", storagePath);
      return await fs.readFile(localPath);
    } catch (err) {
      console.warn(`[pdf-extractor] Local file read failed for ${storagePath}:`, err);
      return null;
    }
  }

  // Default: Object Storage key
  return downloadFile(storagePath);
}

/**
 * Trigger background PDF/PPTX text extraction and persist the result.
 * This is called fire-and-forget after an upload completes — it MUST NOT
 * throw (all errors are swallowed and recorded in the DB).
 *
 * storagePath may be:
 *   - An Object Storage key (e.g. "reports/abc/file.pdf")
 *   - A local public path (e.g. "/assets/reports/file.pdf")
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

    const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;

    // Treat empty extraction as a failure — empty string from parser usually means
    // a scanned/image-only PDF; storing it as "extracted" would silently serve zero context.
    if (!text || wordCount === 0) {
      throw new Error("No text content found — file may be image-only or empty");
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
    });

    console.log(`[pdf-extractor] Extracted ${wordCount} words / ${pageCount ?? "?"} pages from ${fileName} (${sourceType}:${sourceId})`);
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
