import { execFile } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const MAX_PAGES = 30;
const WORDS_PER_PAGE_THRESHOLD = 30;

/**
 * Returns true when the extracted text is sparse enough to warrant a vision
 * fallback — fewer than 30 words per page on average indicates the PDF is
 * image/graphic-heavy rather than text-layer based.
 */
export function isVisualPDF(text: string, pageCount: number | null): boolean {
  if (!pageCount || pageCount <= 0) return false;
  const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const wordsPerPage = wordCount / pageCount;
  return wordsPerPage < WORDS_PER_PAGE_THRESHOLD;
}

/**
 * Rasterise each page of a PDF buffer with pdftoppm and send each page image
 * to GPT-4o for text extraction. Returns the full concatenated text and the
 * extraction method label.
 *
 * Uses the existing OpenAI client factory — no new API client is created here.
 * Temp PNG files are written under /tmp and cleaned up after extraction.
 * Per-page failures are logged but do not abort the run.
 */
export async function extractVisionText(
  fileBuffer: Buffer,
  sourceId: string
): Promise<{ text: string; method: "vision" }> {
  const tmpDir = path.join(os.tmpdir(), `pdf-vision-${sourceId}`);
  const tmpPdf = path.join(tmpDir, "input.pdf");

  await fs.mkdir(tmpDir, { recursive: true });
  await fs.writeFile(tmpPdf, fileBuffer);

  try {
    // Rasterise all pages (capped at MAX_PAGES) to PNG at 150 DPI
    await execFileAsync("pdftoppm", [
      "-r", "150",
      "-png",
      "-l", String(MAX_PAGES),
      tmpPdf,
      path.join(tmpDir, "page"),
    ]);

    const allFiles = await fs.readdir(tmpDir);
    // Numeric sort so page-10 comes after page-9, not after page-1
    const pngFiles = allFiles
      .filter(f => f.endsWith(".png"))
      .sort((a, b) => {
        const numA = parseInt(a.replace(/\D/g, ""), 10) || 0;
        const numB = parseInt(b.replace(/\D/g, ""), 10) || 0;
        return numA - numB;
      })
      .slice(0, MAX_PAGES);

    if (pngFiles.length === 0) {
      throw new Error("pdftoppm produced no PNG output");
    }

    console.log(`[pdf-vision] Rasterised ${pngFiles.length} page(s) for ${sourceId}`);

    // Reuse the existing OpenAI client factory from ra-llm
    const { getOpenAICompatClient } = await import("./ra-llm");
    const openai = getOpenAICompatClient(null, null);

    const pageTexts: string[] = [];

    for (const file of pngFiles) {
      const filePath = path.join(tmpDir, file);
      try {
        const imageBuffer = await fs.readFile(filePath);
        const base64Image = imageBuffer.toString("base64");

        const response = await openai.chat.completions.create({
          model: "gpt-4o",
          max_tokens: 2000,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "image_url",
                  image_url: {
                    url: `data:image/png;base64,${base64Image}`,
                    detail: "high",
                  },
                },
                {
                  type: "text",
                  text: "Extract all text from this page faithfully and in reading order. Output plain text only — no markdown, no bullet symbols, no commentary. Preserve headings and paragraph breaks with newlines. If there is no text on this page, output an empty string.",
                },
              ],
            },
          ],
        });

        const pageText = response.choices[0]?.message?.content ?? "";
        if (pageText.trim()) {
          pageTexts.push(pageText.trim());
        }
      } catch (err: any) {
        console.warn(`[pdf-vision] Page extraction failed for ${file} (${sourceId}): ${err?.message}`);
      }
    }

    const combined = pageTexts.join("\n\n");
    console.log(
      `[pdf-vision] Vision extraction complete for ${sourceId}: ` +
      `${pngFiles.length} pages processed, ${combined.split(/\s+/).filter(Boolean).length} words extracted`
    );

    return { text: combined, method: "vision" };
  } finally {
    // Best-effort cleanup of temp directory
    try {
      await fs.rm(tmpDir, { recursive: true, force: true });
    } catch (err: any) {
      console.warn(`[pdf-vision] Cleanup failed for ${tmpDir}: ${err?.message}`);
    }
  }
}
