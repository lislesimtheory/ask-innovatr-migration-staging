import { extractPdfText, extractPptxText, getPdfPageCount, getPptxSlideCount } from "./ai-query-handler";
import { isVisualPDF, extractVisionText } from "./pdf-vision-extractor";

export interface ExtractionResult {
  text: string;
  pageCount: number | null;
  characterCount: number;
  extractionMethod: "text-layer" | "vision";
  error?: string;
}

/**
 * Extract text from a file buffer based on its file type.
 * Works entirely in-memory — no disk writes for text-layer extraction.
 *
 * For PDFs: if the text layer yields fewer than 30 words/page on average
 * (image-heavy decks, scanned documents), automatically falls back to
 * rasterising pages with pdftoppm and extracting via GPT-4o vision.
 */
export async function extractDocumentText(
  buffer: Buffer,
  fileType: string,
  originalName: string,
  sourceId?: string
): Promise<ExtractionResult> {
  const ext = fileType.toLowerCase().replace(/^\./, "");

  try {
    if (ext === "pdf") {
      const [text, pageCount] = await Promise.all([
        extractPdfText(buffer),
        getPdfPageCount(buffer),
      ]);

      // Vision fallback: image-heavy PDFs yield < 30 words/page
      if (isVisualPDF(text, pageCount)) {
        const docId = sourceId ?? `dm-${Date.now()}`;
        console.log(
          `[data-manager-extractor] Visual PDF detected (${text ? text.split(/\s+/).filter(Boolean).length : 0} words / ${pageCount ?? "?"} pages). ` +
          `Triggering vision extraction for ${originalName}`
        );
        try {
          const result = await extractVisionText(buffer, docId);
          if (result.text && result.text.trim().length >= 10) {
            return {
              text: result.text,
              pageCount,
              characterCount: result.text.length,
              extractionMethod: "vision",
            };
          }
        } catch (visionErr: any) {
          console.warn(
            `[data-manager-extractor] Vision extraction failed for ${originalName}: ${visionErr?.message}`
          );
          // Fall through to text-layer result or failure below
        }
      }

      if (!text || text.trim().length < 10) {
        return {
          text: "",
          pageCount,
          characterCount: 0,
          extractionMethod: "text-layer",
          error: "No text found — file may be image-only or scanned",
        };
      }
      return { text, pageCount, characterCount: text.length, extractionMethod: "text-layer" };
    }

    if (ext === "pptx" || ext === "ppt") {
      const [text, slideCount] = await Promise.all([
        extractPptxText(buffer),
        getPptxSlideCount(buffer),
      ]);
      if (!text || text.trim().length < 10) {
        return {
          text: "",
          pageCount: slideCount,
          characterCount: 0,
          extractionMethod: "text-layer",
          error: "No text found in presentation",
        };
      }
      return { text, pageCount: slideCount, characterCount: text.length, extractionMethod: "text-layer" };
    }

    if (ext === "docx") {
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || "").replace(/\s+/g, " ").trim();
      if (!text || text.length < 10) {
        return { text: "", pageCount: null, characterCount: 0, extractionMethod: "text-layer", error: "No text found in document" };
      }
      return { text, pageCount: null, characterCount: text.length, extractionMethod: "text-layer" };
    }

    if (ext === "doc") {
      try {
        const WordExtractor = (await import("word-extractor")).default;
        const extractor = new WordExtractor();
        const extracted = await extractor.extract(buffer);
        const text = (extracted.getBody() || "").replace(/\s+/g, " ").trim();
        if (!text || text.length < 10) {
          return { text: "", pageCount: null, characterCount: 0, extractionMethod: "text-layer", error: "No text found in legacy Word document" };
        }
        return { text, pageCount: null, characterCount: text.length, extractionMethod: "text-layer" };
      } catch (docErr: any) {
        return { text: "", pageCount: null, characterCount: 0, extractionMethod: "text-layer", error: `Failed to read .doc file: ${docErr?.message ?? "unknown error"}` };
      }
    }

    if (ext === "csv") {
      const text = buffer.toString("utf-8");
      const lines = text.split(/\r?\n/).filter(l => l.trim());
      const lineCount = lines.length;
      if (lineCount < 2) {
        return { text: "", pageCount: lineCount, characterCount: 0, extractionMethod: "text-layer", error: "CSV appears empty" };
      }
      const readable = lines.join("\n");
      return { text: readable, pageCount: lineCount, characterCount: readable.length, extractionMethod: "text-layer" };
    }

    return { text: "", pageCount: null, characterCount: 0, extractionMethod: "text-layer", error: `Unsupported file type: ${ext}` };
  } catch (err: any) {
    return { text: "", pageCount: null, characterCount: 0, extractionMethod: "text-layer", error: err?.message ?? "Extraction failed" };
  }
}

/**
 * Map a MIME type to the file type key used in the pipeline.
 */
export function mimeToFileType(mimeType: string, originalName: string): string {
  const ext = originalName.split(".").pop()?.toLowerCase() ?? "";
  if (mimeType === "application/pdf" || ext === "pdf") return "pdf";
  if (mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation" || ext === "pptx") return "pptx";
  if (mimeType === "application/vnd.ms-powerpoint" || ext === "ppt") return "ppt";
  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || ext === "docx") return "docx";
  if (mimeType === "application/msword" || ext === "doc") return "doc";
  if (mimeType === "text/csv" || ext === "csv") return "csv";
  return ext || "unknown";
}
