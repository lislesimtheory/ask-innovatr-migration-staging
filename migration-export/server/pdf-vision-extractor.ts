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
    // Rasterise all pages (capped at MAX_PAGES) to PNG at 200 DPI.
    // 200 DPI strikes a good balance between legibility (small chart labels,
    // score callouts, boxed text) and file size sent to the vision API.
    await execFileAsync("pdftoppm", [
      "-r", "200",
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
          max_completion_tokens: 4096,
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
                  text: [
                    "You are extracting all readable text from a market research slide or report page.",
                    "Work through the page in reading order (top-left to bottom-right, then columns).",
                    "Include ALL of the following:",
                    "- Section headings and sub-headings",
                    "- Body paragraphs and bullet points",
                    "- Pull quotes and callout boxes verbatim",
                    "- Numeric scores, percentages, and rating values shown in charts, dials, or callouts (e.g. '66.0', '83%', '7.5%')",
                    "- Axis labels, chart titles, and legend text",
                    "- Text inside coloured boxes, sidebars, and icon panels",
                    "- Table cell content and column headers",
                    "- Footnotes and source attributions",
                    "Output plain text only — no markdown symbols, no bullet characters, no commentary, no preamble.",
                    "Preserve structure with newlines between sections.",
                    "If the page contains no text at all, output an empty string.",
                  ].join("\n"),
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
