import { storage } from "./storage";

/**
 * Extract text from a stored Data Manager document file (PDF / DOCX / PPTX / CSV).
 * Advances status: uploaded → extracted (or → scanned_pdf / failed on error).
 * Does NOT run AI analysis — call runDataManagerAnalysis separately.
 * Returns true when text was successfully extracted.
 */
export async function extractDataManagerDocument(docId: string): Promise<boolean> {
  const doc = await storage.getDataManagerDocument(docId);
  if (!doc) return false;

  const storageKey = (doc as any).storageKey as string | undefined;
  if (!storageKey) {
    await storage.updateDataManagerDocument(docId, {
      extractionStatus: "failed",
      errorMessage: "No stored file found for this document.",
    } as any);
    return false;
  }

  const { downloadFile } = await import("./app-storage");
  const { extractDocumentText } = await import("./data-manager-extractor");

  const buffer = await downloadFile(storageKey);
  if (!buffer) {
    await storage.updateDataManagerDocument(docId, {
      extractionStatus: "failed",
      errorMessage: "File could not be downloaded from storage.",
    } as any);
    return false;
  }

  const fileType = ((doc as any).fileType ?? "").toLowerCase();
  const result = await extractDocumentText(buffer, fileType, doc.originalName, docId);

  if (result.text && result.characterCount > 0) {
    await storage.updateDataManagerDocument(docId, {
      extractedText: result.text,
      pageCount: result.pageCount,
      characterCount: result.characterCount,
      extractionStatus: "extracted",
      extractionMethod: result.extractionMethod,
      extractedAt: new Date(),
      errorMessage: null,
    } as any);
    return true;
  }

  // No text — distinguish image-only / scanned visual docs from true failures
  const isVisualDoc = ["pdf", "pptx", "ppt"].includes(fileType);
  await storage.updateDataManagerDocument(docId, {
    extractionStatus: isVisualDoc ? "scanned_pdf" : "failed",
    errorMessage: isVisualDoc
      ? "No extractable text found — this appears to be an image-only or scanned document."
      : (result.error ?? "No text could be extracted from this file."),
  } as any);
  return false;
}

/**
 * Run OpenAI analysis on an already-extracted Data Manager document.
 * Advances status: extracted/analysed → analysing → ai_ready
 * On failure, reverts to "extracted" with an error message.
 */
export async function runDataManagerAnalysis(docId: string): Promise<void> {
  const doc = await storage.getDataManagerDocument(docId);
  if (!doc || !doc.extractedText) return;

  await storage.updateDataManagerDocument(docId, { extractionStatus: "analysing" });

  try {
    const OpenAI = (await import("openai")).default;
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    const { DEFAULT_CONTEXT_LIMITS: DQL_DM } = await import("./ai-query-handler");
    // Use admin-configurable limit from global RA settings; fall back to compiled default.
    const globalRaSet = await storage.getExactRaSettings(null).catch(() => null);
    const maxTextPerDoc = globalRaSet?.maxExtractedTextPerDoc ?? DQL_DM.maxExtractedTextPerDoc;
    const snippet = doc.extractedText.slice(0, maxTextPerDoc);
    const prompt = `Analyse the following document text and return a JSON object with these exact fields:
- "summary": A 2–3 sentence summary of what this document contains and its key findings or purpose.
- "industry": The primary industry this document relates to (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").
- "tags": An array of 5–10 short, relevant meta tags (strings) that will help an AI retrieve this document when answering research questions. Include topic, methodology, geography, consumer segment, and category tags where applicable.

Respond with only valid JSON, no markdown.

Document text:
${snippet}`;

    const completion = await client.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      max_completion_tokens: 600,
    });

    const raw = completion.choices[0]?.message?.content ?? "{}";
    let parsed: any = {};
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      parsed = JSON.parse(jsonMatch?.[0] ?? "{}");
    } catch { parsed = {}; }

    await storage.updateDataManagerDocument(docId, {
      aiSummary: parsed.summary ?? null,
      detectedIndustry: parsed.industry ?? null,
      metaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
      characterCount: doc.extractedText.length,
      extractionStatus: "ai_ready",
      aiReady: true,
      analysedAt: new Date(),
      errorMessage: null,
    });
  } catch (err: any) {
    console.error("[data-manager] AI analysis failed for doc", docId, err?.message);
    await storage.updateDataManagerDocument(docId, {
      extractionStatus: "extracted",
      errorMessage: `AI analysis failed: ${err?.message ?? "unknown error"}`,
    });
  }
}
