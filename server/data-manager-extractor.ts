import { extractPdfText, extractPptxText, getPdfPageCount, getPptxSlideCount } from "./ai-query-handler";

export interface ExtractionResult {
  text: string;
  pageCount: number | null;
  characterCount: number;
  error?: string;
}

/**
 * Extract text from a file buffer based on its file type.
 * Works entirely in-memory — no disk writes.
 */
export async function extractDocumentText(
  buffer: Buffer,
  fileType: string,
  originalName: string
): Promise<ExtractionResult> {
  const ext = fileType.toLowerCase().replace(/^\./, "");

  try {
    if (ext === "pdf") {
      const [text, pageCount] = await Promise.all([
        extractPdfText(buffer),
        getPdfPageCount(buffer),
      ]);
      if (!text || text.trim().length < 10) {
        return { text: "", pageCount, characterCount: 0, error: "No text found — file may be image-only or scanned" };
      }
      return { text, pageCount, characterCount: text.length };
    }

    if (ext === "pptx" || ext === "ppt") {
      const [text, slideCount] = await Promise.all([
        extractPptxText(buffer),
        getPptxSlideCount(buffer),
      ]);
      if (!text || text.trim().length < 10) {
        return { text: "", pageCount: slideCount, characterCount: 0, error: "No text found in presentation" };
      }
      return { text, pageCount: slideCount, characterCount: text.length };
    }

    if (ext === "docx") {
      // mammoth supports DOCX (Open XML Word format)
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || "").replace(/\s+/g, " ").trim();
      if (!text || text.length < 10) {
        return { text: "", pageCount: null, characterCount: 0, error: "No text found in document" };
      }
      return { text, pageCount: null, characterCount: text.length };
    }

    if (ext === "doc") {
      // word-extractor handles legacy binary .doc (OLE/Compound Document format)
      try {
        const WordExtractor = (await import("word-extractor")).default;
        const extractor = new WordExtractor();
        const extracted = await extractor.extract(buffer);
        const text = (extracted.getBody() || "").replace(/\s+/g, " ").trim();
        if (!text || text.length < 10) {
          return { text: "", pageCount: null, characterCount: 0, error: "No text found in legacy Word document" };
        }
        return { text, pageCount: null, characterCount: text.length };
      } catch (docErr: any) {
        return { text: "", pageCount: null, characterCount: 0, error: `Failed to read .doc file: ${docErr?.message ?? "unknown error"}` };
      }
    }

    if (ext === "csv") {
      const text = buffer.toString("utf-8");
      const lines = text.split(/\r?\n/).filter(l => l.trim());
      const lineCount = lines.length;
      if (lineCount < 2) {
        return { text: "", pageCount: lineCount, characterCount: 0, error: "CSV appears empty" };
      }
      // Normalise: produce a readable text representation
      const readable = lines.join("\n");
      return { text: readable, pageCount: lineCount, characterCount: readable.length };
    }

    return { text: "", pageCount: null, characterCount: 0, error: `Unsupported file type: ${ext}` };
  } catch (err: any) {
    return { text: "", pageCount: null, characterCount: 0, error: err?.message ?? "Extraction failed" };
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
