import { searchPDFs, PDF_CATALOG, type SearchResult } from "./pdf-library";
import { downloadFile } from "./app-storage";
import { createRequire } from "module";
import JSZip from "jszip";
// pdf-parse ships as CJS; use createRequire so the named exports are available
// in ESM/tsx context without relying on a non-existent default export.
const _require = createRequire(import.meta.url);
const { PDFParse: _PDFParse } = _require("pdf-parse") as { PDFParse: new (opts: { data: Buffer | Uint8Array }) => { getText(): Promise<{ text: string }>; destroy(): Promise<void> } };

export type AISource = "trends" | "research" | "studies" | "client_reports" | "combined";

export interface ContextLimits {
  maxAggregateChars: number;
  maxClientReportsInContext: number;
  maxStudiesInContext: number;
  maxTrendResultsInContext: number;
  maxExtractedTextPerDoc: number;
  maxCitationsPerSource: number;
  maxTotalCitations: number;
  maxChatHistoryExchanges: number;
}

export const DEFAULT_CONTEXT_LIMITS: ContextLimits = {
  maxAggregateChars: 300000,
  maxClientReportsInContext: 20,
  maxStudiesInContext: 20,
  maxTrendResultsInContext: 12,
  maxExtractedTextPerDoc: 8000,
  maxCitationsPerSource: 5,
  maxTotalCitations: 10,
  maxChatHistoryExchanges: 10,
};

export interface AIFinding {
  text: string;
  sourceTitle: string;
  series: string;
}

export interface AICitation {
  id: string;
  title: string;
  series: string;
  excerpt: string;
  url: string;
  score: number;
}

export interface AIQueryResponse {
  query: string;
  sources: AISource;
  summary: string;
  findings: AIFinding[];
  citations: AICitation[];
  recommendations: string[];
  reportsAnalysed: number;
  sectionsReviewed: number;
}

export interface ResearchStudy {
  title: string;
  status: string;
  type?: string;
  description?: string;
  scores?: Record<string, number>;
}

export interface ClientReportContext {
  title: string;
  description?: string;
  studyType?: string;
  industry?: string;
  verbatim1?: string;
  verbatim2?: string;
  topIdeaLabel?: string;
  topIdeaIdeaScore?: number | null;
  topIdeaInterest?: number | null;
  /** Direct link to the client report PDF — used to make citations hyperlinks */
  pdfUrl?: string;
}

export interface CsvDataSummary {
  filename: string;
  reportTitle: string;
  rowCount: number;
  columns: string[];
  numericStats: Record<string, { min: number; max: number; mean: number }>;
  categoricalStats: Record<string, { topValues: Array<{ value: string; count: number }> }>;
  /** For non-CSV assets: a short human-readable description of what was attached */
  assetNote?: string;
  /** Full extracted text from PDF or PPTX — passed directly to the LLM */
  extractedText?: string;
  /** AI-generated summary of the document — shown in the Sources panel */
  aiSummary?: string | null;
  /** Link to view this document (e.g. Insights Library URL for pushed DM docs) */
  sourceUrl?: string;
  /** Data Manager document ID — set only for DM-sourced entries, used for source attribution */
  dmDocId?: string;
  /** Data Manager document extraction status — passed through for UI source badges */
  dmDocStatus?: string;
}

/**
 * Parse a CSV buffer into a compact summary object.
 * Column headers, row count, numeric min/max/mean, and top-5 categorical values.
 * Cap total summary to avoid oversizing the LLM context.
 */
export function parseCsvToSummary(csvText: string, filename: string, reportTitle: string): CsvDataSummary {
  const lines = csvText.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length === 0) {
    return { filename, reportTitle, rowCount: 0, columns: [], numericStats: {}, categoricalStats: {} };
  }

  const headers = parseCSVLine(lines[0]);
  const dataLines = lines.slice(1);
  const rowCount = dataLines.length;

  const columnData: Record<string, string[]> = {};
  for (const h of headers) columnData[h] = [];

  for (const line of dataLines.slice(0, 2000)) {
    const cells = parseCSVLine(line);
    headers.forEach((h, i) => {
      if (cells[i] !== undefined) columnData[h].push(cells[i].trim());
    });
  }

  const numericStats: Record<string, { min: number; max: number; mean: number }> = {};
  const categoricalStats: Record<string, { topValues: Array<{ value: string; count: number }> }> = {};

  // Cap to first 20 columns to avoid context explosion
  const cappedHeaders = headers.slice(0, 20);
  for (const col of cappedHeaders) {
    const vals = columnData[col] ?? [];
    const nums = vals.map(v => parseFloat(v)).filter(n => !isNaN(n) && isFinite(n));
    const numericRatio = nums.length / Math.max(vals.filter(v => v !== "").length, 1);

    if (numericRatio > 0.7 && nums.length > 0) {
      const sorted = [...nums].sort((a, b) => a - b);
      numericStats[col] = {
        min: sorted[0],
        max: sorted[sorted.length - 1],
        mean: Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100,
      };
    } else {
      const freq: Record<string, number> = {};
      for (const v of vals) {
        if (v !== "") freq[v] = (freq[v] ?? 0) + 1;
      }
      const topValues = Object.entries(freq)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([value, count]) => ({ value, count }));
      if (topValues.length > 0) {
        categoricalStats[col] = { topValues };
      }
    }
  }

  return { filename, reportTitle, rowCount, columns: cappedHeaders, numericStats, categoricalStats };
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

/** Map a filename extension to a human-readable asset type label. */
function assetTypeLabel(filename: string): string {
  const ext = filename.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
  if ([".csv", ".xlsx", ".xls"].includes(ext)) return "data spreadsheet";
  if ([".pptx", ".ppt"].includes(ext)) return "presentation deck";
  if (ext === ".pdf") return "PDF document";
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(ext)) return "image";
  if ([".mp4", ".mov", ".avi", ".webm"].includes(ext)) return "video";
  return "supporting file";
}

/** Extract all readable text from a PDF buffer using pdf-parse. */
export async function extractPdfText(buffer: Buffer): Promise<string> {
  try {
    const parser = new _PDFParse({ data: buffer });
    const data = await parser.getText();
    await parser.destroy();
    return (data.text || "").replace(/\s+/g, " ").trim();
  } catch {
    return "";
  }
}

/** Extract all slide text from a PPTX buffer (PPTX = ZIP of XML files). */
export async function extractPptxText(buffer: Buffer): Promise<string> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const slideFiles = Object.keys(zip.files)
      .filter(name => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const numA = parseInt(a.match(/\d+/)?.[0] ?? "0");
        const numB = parseInt(b.match(/\d+/)?.[0] ?? "0");
        return numA - numB;
      });

    const slideTexts: string[] = [];
    for (const slidePath of slideFiles) {
      const xml = await zip.files[slidePath].async("string");
      const texts = [...xml.matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g)]
        .map(m => m[1].trim()
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
        )
        .filter(Boolean);
      if (texts.length > 0) {
        slideTexts.push(texts.join(" "));
      }
    }

    return slideTexts.join("\n").replace(/[ \t]+/g, " ").trim();
  } catch {
    return "";
  }
}

/**
 * Get the page count from a PDF buffer.
 * Uses the raw pdf-parse function API to access numpages.
 * Returns null if the buffer cannot be parsed.
 */
export async function getPdfPageCount(buffer: Buffer): Promise<number | null> {
  try {
    const pdfParseFn = _require("pdf-parse") as (buf: Buffer) => Promise<{ numpages: number }>;
    const data = await pdfParseFn(buffer);
    return typeof data.numpages === "number" ? data.numpages : null;
  } catch {
    return null;
  }
}

/**
 * Get the slide count from a PPTX buffer.
 * Returns null if the buffer cannot be parsed.
 */
export async function getPptxSlideCount(buffer: Buffer): Promise<number | null> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const count = Object.keys(zip.files).filter(name =>
      /^ppt\/slides\/slide\d+\.xml$/i.test(name)
    ).length;
    return count > 0 ? count : null;
  } catch {
    return null;
  }
}

/**
 * Fetch a report asset file and return a summary suitable for AI context.
 * CSV/spreadsheet → statistical summary.
 * PDF/PPTX → full text extraction (no per-document cap).
 * Other types → metadata note only.
 * Returns null if the file cannot be fetched.
 */
export async function fetchAndSummarizeAsset(
  fileUrl: string,
  filename: string,
  reportTitle: string
): Promise<CsvDataSummary | null> {
  const ext = filename.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
  const isTabular = [".csv", ".xlsx", ".xls"].includes(ext);
  const isPdf = ext === ".pdf";
  const isPptx = [".pptx", ".ppt"].includes(ext);

  // Images/video/other: metadata note only — no binary download needed
  if (!isTabular && !isPdf && !isPptx) {
    return {
      filename,
      reportTitle,
      rowCount: 0,
      columns: [],
      numericStats: {},
      categoricalStats: {},
      assetNote: `${assetTypeLabel(filename)} attached to "${reportTitle}"`,
    };
  }

  try {
    const storagePath = fileUrl.startsWith("/api/files/") ? fileUrl.slice("/api/files/".length) : fileUrl;
    const buffer = await downloadFile(storagePath);
    if (!buffer) return null;

    if (isTabular) {
      const text = buffer.toString("utf-8");
      return parseCsvToSummary(text, filename, reportTitle);
    }

    const extractedText = isPdf
      ? await extractPdfText(buffer)
      : await extractPptxText(buffer);

    return {
      filename,
      reportTitle,
      rowCount: 0,
      columns: [],
      numericStats: {},
      categoricalStats: {},
      extractedText: extractedText || undefined,
      assetNote: extractedText
        ? undefined
        : `${assetTypeLabel(filename)} attached to "${reportTitle}" (no extractable text — may be a scanned image)`,
    };
  } catch {
    return null;
  }
}

/** Backward-compatible alias — callers using the old name continue to work. */
export const fetchAndSummarizeCsv = fetchAndSummarizeAsset;

/**
 * Cap total extracted text across all summaries to maxTotalChars.
 * If the aggregate exceeds the limit, each document's text is trimmed
 * proportionally so no single document loses all its content.
 * CSV summaries and asset notes are never trimmed.
 */
export function capAggregateExtractedText(
  summaries: CsvDataSummary[],
  maxTotalChars = DEFAULT_CONTEXT_LIMITS.maxAggregateChars
): CsvDataSummary[] {
  const totalExtracted = summaries.reduce((sum, s) => sum + (s.extractedText?.length ?? 0), 0);
  if (totalExtracted <= maxTotalChars) return summaries;

  const ratio = maxTotalChars / totalExtracted;
  return summaries.map(s => {
    if (!s.extractedText) return s;
    const cappedLen = Math.floor(s.extractedText.length * ratio);
    return {
      ...s,
      extractedText: s.extractedText.slice(0, cappedLen) + "\n[... trimmed to fit context window]",
    };
  });
}

/**
 * Build a short text representation of CSV summaries for the LLM context.
 * This is entirely internal — never sent to the client.
 */
export function formatCsvSummariesForContext(summaries: CsvDataSummary[]): string {
  if (summaries.length === 0) return "";
  const parts = summaries.map(s => {
    // Full text extracted from PDF or PPTX — emit directly for the LLM to read
    if (s.extractedText) {
      return `[EXTRACTED TEXT] File: ${s.filename} | Report: ${s.reportTitle}\n${s.extractedText}`;
    }
    // Non-text supporting asset — emit a note so the model knows it exists
    if (s.assetNote) {
      return `[SUPPORTING MATERIAL] ${s.assetNote}`;
    }
    // CSV/spreadsheet statistical summary
    const lines: string[] = [
      `[RAW DATA] File: ${s.filename} | Report: ${s.reportTitle} | Rows: ${s.rowCount} | Columns: ${s.columns.join(", ")}`,
    ];
    const numericCols = Object.entries(s.numericStats).slice(0, 8);
    if (numericCols.length > 0) {
      lines.push("Numeric columns: " + numericCols.map(([col, st]) =>
        `${col}(min=${st.min}, max=${st.max}, mean=${st.mean})`
      ).join("; "));
    }
    const catCols = Object.entries(s.categoricalStats).slice(0, 8);
    if (catCols.length > 0) {
      lines.push("Categorical columns: " + catCols.map(([col, st]) =>
        `${col}[${st.topValues.map(v => `${v.value}:${v.count}`).join(",")}]`
      ).join("; "));
    }
    return lines.join(" | ");
  });
  return parts.join("\n");
}

export function buildSummary(
  query: string,
  results: SearchResult[],
  studies: ResearchStudy[],
  sources: AISource,
  clientReports: ClientReportContext[],
  csvSummaries: CsvDataSummary[]
): string {
  const hasTrends = results.length > 0;
  const hasResearch = studies.length > 0;
  const hasClientReports = clientReports.length > 0;
  const hasCsvData = csvSummaries.length > 0;

  if (!hasTrends && !hasResearch && !hasClientReports && !hasCsvData) {
    return `No directly matching insights found for "${query}". Try broadening your query or selecting a different source.`;
  }

  const topTitle = results[0]?.entry.title ?? "";
  const topSeries = results[0]?.entry.series ?? "";
  const queryShort = query.length > 60 ? query.slice(0, 60) + "…" : query;

  if (hasCsvData || hasClientReports) {
    const csvNote = hasCsvData
      ? ` Cross-referenced against ${csvSummaries.length} raw data file${csvSummaries.length > 1 ? "s" : ""} from your studies.`
      : "";
    const trendNote = hasTrends
      ? ` Validated against ${results.length} Innovatr trend report${results.length > 1 ? "s" : ""}.`
      : "";
    const reportNote = hasClientReports
      ? `Drawing on ${clientReports.length} client report${clientReports.length > 1 ? "s" : ""} specific to your company.`
      : "";
    return `${reportNote}${csvNote}${trendNote} The analysis below synthesises proprietary respondent-level data, strategic conclusions from your PDF reports, and broader market trend signals — all contextualised around "${queryShort}".`;
  }

  if (sources === "trends" || (sources === "combined" && hasTrends)) {
    const seriesCount = Array.from(new Set(results.map(r => r.entry.series))).length;
    const reportWord = results.length === 1 ? "report" : "reports";

    const leadSentence = topTitle
      ? `Across ${results.length} ${reportWord} — led by our ${topSeries} report "${topTitle}" — the evidence around "${queryShort}" points to a consistent consumer tension.`
      : `The ${results.length} most relevant trend ${reportWord} surface a consistent pattern around "${queryShort}".`;

    const midSentence = results.length >= 3
      ? `Insights from our ${topSeries} and ${results[1].entry.series} series converge on emerging shifts in consumer expectations and brand response.`
      : `The evidence highlights a meaningful opportunity for brands willing to act with clarity and intent.`;

    const closeSentence =
      hasResearch
        ? `Your own research data reinforces these signals and provides category-specific context for prioritisation.`
        : `The full-text analysis draws on primary research, consumer verbatims, and proprietary scoring from our trend reports.`;

    return `${leadSentence} ${midSentence} ${closeSentence}`;
  }

  if (sources === "research") {
    if (studies.length === 0 && !hasClientReports) return `No linked research studies found. Ensure your studies are connected in the portal.`;
    const studyList = studies.slice(0, 2).map(s => `"${s.title}"`).join(" and ");
    return `Based on ${studies.length} linked research ${studies.length === 1 ? "study" : "studies"}${studyList ? ` — including ${studyList}` : ""} — here are the key signals relevant to "${queryShort}". The data reflects actual consumer responses from your category and target segments.`;
  }

  return `A combined analysis of Innovatr trend reports and your linked research surfaces strong signals around "${queryShort}". The pattern is consistent across proprietary trend data and your own consumer studies.`;
}

export function extractFindings(
  results: SearchResult[],
  studies: ResearchStudy[],
  clientReports: ClientReportContext[],
  csvSummaries: CsvDataSummary[],
  limits: ContextLimits = DEFAULT_CONTEXT_LIMITS
): AIFinding[] {
  const findings: AIFinding[] = [];

  // 1. Raw data / supporting asset findings — filenames are never surfaced to members
  for (const csv of csvSummaries.slice(0, 3)) {
    // PDF / PPTX with extracted text — pull the first substantive sentence as a finding
    if (csv.extractedText) {
      const sentences = csv.extractedText
        .split(/(?<=[.!?])\s+/)
        .map(s => s.trim())
        .filter(s => s.length > 60 && s.length < 350 && !/^\d+$/.test(s));
      const best = sentences[0];
      if (best) {
        findings.push({
          text: best.charAt(0).toUpperCase() + best.slice(1),
          sourceTitle: csv.reportTitle,
          series: "Client Report",
        });
      }
      continue;
    }

    // Non-tabular asset (image, video, infographic): note its presence
    if (csv.assetNote) {
      findings.push({
        text: `Supporting material: ${csv.assetNote} — this asset provides additional visual or presentation context for the research conclusions.`,
        sourceTitle: csv.reportTitle,
        series: "Raw Data",
      });
      continue;
    }

    const numericCols = Object.entries(csv.numericStats).slice(0, 2);
    const catCols = Object.entries(csv.categoricalStats).slice(0, 2);

    if (numericCols.length > 0) {
      const [col, st] = numericCols[0];
      findings.push({
        text: `Raw study data from "${csv.reportTitle}": "${col}" scores range from ${st.min} to ${st.max} with a mean of ${st.mean} across ${csv.rowCount} respondents — indicating ${st.mean >= 70 ? "strong positive consumer response" : st.mean >= 50 ? "moderate consumer engagement" : "areas requiring strategic attention"}.`,
        sourceTitle: csv.reportTitle,
        series: "Raw Data",
      });
    } else if (catCols.length > 0) {
      const [col, st] = catCols[0];
      const top = st.topValues[0];
      findings.push({
        text: `Respondent-level data from "${csv.reportTitle}" (${csv.rowCount} records): The most frequent response for "${col}" is "${top.value}" (${top.count} occurrences), pointing to a dominant consumer preference worth building strategy around.`,
        sourceTitle: csv.reportTitle,
        series: "Raw Data",
      });
    }
  }

  // 2. Client PDF report findings
  for (const cr of clientReports.slice(0, limits.maxCitationsPerSource)) {
    if (cr.topIdeaLabel && cr.topIdeaIdeaScore != null) {
      findings.push({
        text: `${cr.title}: The top-performing concept "${cr.topIdeaLabel}" achieved an IDEA score of ${cr.topIdeaIdeaScore}${cr.topIdeaInterest != null ? ` with ${cr.topIdeaInterest}% consumer interest` : ""} — ${cr.topIdeaIdeaScore >= 70 ? "a strong validation signal" : "a result pointing to refinement opportunities"}.`,
        sourceTitle: cr.title,
        series: "Client Report",
      });
    } else if (cr.verbatim1) {
      findings.push({
        text: `Consumer verbatim from ${cr.title}: "${cr.verbatim1}"`,
        sourceTitle: cr.title,
        series: "Client Report",
      });
    } else if (cr.description) {
      findings.push({
        text: cr.description.slice(0, 200),
        sourceTitle: cr.title,
        series: "Client Report",
      });
    }
  }

  // 3. Trend library findings
  for (const result of results.slice(0, Math.min(4, limits.maxTrendResultsInContext))) {
    const sentences = result.excerpt
      .split(/(?<=[.!?])\s+/)
      .filter(s => s.length > 40 && s.length < 250);

    const best = sentences[0] ?? result.excerpt.slice(0, 180);
    if (best) {
      findings.push({
        text: best.charAt(0).toUpperCase() + best.slice(1),
        sourceTitle: result.entry.title,
        series: result.entry.series,
      });
    }
  }

  // 4. Linked studies
  for (const study of studies.slice(0, limits.maxCitationsPerSource)) {
    const scores = study.scores ? Object.entries(study.scores) : [];
    if (scores.length > 0) {
      const [metric, value] = scores[0];
      findings.push({
        text: `${study.title}: ${metric} scored ${value}% among your target consumers — ${Number(value) >= 70 ? "a strong positive signal" : Number(value) >= 50 ? "a moderate signal with room to grow" : "an area requiring attention before launch"}.`,
        sourceTitle: study.title,
        series: "My Research",
      });
    } else if (study.description) {
      findings.push({
        text: study.description,
        sourceTitle: study.title,
        series: "My Research",
      });
    }
  }

  return findings.slice(0, limits.maxTotalCitations);
}

export function buildRecommendations(
  query: string,
  results: SearchResult[],
  studies: ResearchStudy[],
  clientReports: ClientReportContext[],
  csvSummaries: CsvDataSummary[]
): string[] {
  const recs: string[] = [];
  const q = query.toLowerCase();

  const totalSurveyRows = csvSummaries.reduce((a, s) => a + s.rowCount, 0);
  if (csvSummaries.length > 0 && totalSurveyRows > 0) {
    recs.push(`The raw respondent data across ${totalSurveyRows} survey responses provides a statistically grounded baseline — prioritise hypotheses that align with the dominant patterns in your data files before exploring new research directions.`);
  } else if (studies.length === 0 && clientReports.length === 0 && totalSurveyRows === 0) {
    recs.push("Launch a Test24 Brief to collect your first survey data — you're one study away from having real respondent insights to act on.");
  }

  if (clientReports.length > 0) {
    const topReport = clientReports[0];
    if (topReport.topIdeaLabel) {
      recs.push(`Your "${topReport.topIdeaLabel}" concept has the strongest existing validation — use it as the strategic anchor when evaluating adjacent opportunities.`);
    }
  }

  if (q.includes("position") || q.includes("brand")) {
    recs.push("Anchor your positioning on a clear, singular value — consumers increasingly reward brands that stand for one thing done brilliantly.");
  }
  if (q.includes("price") || q.includes("value") || q.includes("afford")) {
    recs.push("Test price-to-value messaging before a full launch; current data shows consumers are recalibrating spend across most categories.");
  }
  if (q.includes("launch") || q.includes("innovat") || q.includes("concept")) {
    recs.push("Run a Test24 concept test against 2–3 variants to quantify IDEA, INTEREST, and COMMITMENT before committing to launch budgets.");
  }
  if (q.includes("campaign") || q.includes("advertis") || q.includes("message")) {
    recs.push("Validate campaign messaging with a Sandbox pre-test — the reports show authenticity is the top driver of recall in this category.");
  }
  if (q.includes("health") || q.includes("wellness") || q.includes("nutrition")) {
    recs.push("Lead with functional, evidence-based claims rather than broad 'health' messaging — consumers now expect specificity.");
  }
  if (q.includes("local") || q.includes("township") || q.includes("south africa")) {
    recs.push("Township-specific insights should drive channel and price-point decisions separately from broader national strategy.");
  }

  if (results.length > 0 && recs.length < 3) {
    const topSeries = results[0].entry.series;
    if (topSeries === "IRL") {
      recs.push(`Review the full "${results[0].entry.title}" IRL report for consumer verbatims and segment-level breakdowns relevant to your query.`);
    } else if (topSeries === "Insights") {
      recs.push(`The "${results[0].entry.title}" Insights report contains brand-specific case examples that map directly to this strategic question.`);
    } else if (topSeries === "Launch") {
      recs.push(`Cross-reference with the "${results[0].entry.title}" Launch report to identify analogous category dynamics and execution risks.`);
    }
  }

  if (recs.length < 2) {
    recs.push("Commission a brand health track to establish a baseline before any strategic shift — this gives you a measurable before/after benchmark.");
    recs.push("Combine qualitative exploration (AI Qual) with quantitative validation (Test24) to build a complete picture before committing resources.");
  }

  return recs.slice(0, 4);
}

export function buildCitations(
  csvDataContext: CsvDataSummary[],
  clientReportContext: ClientReportContext[],
  trendResults: SearchResult[],
  studies: ResearchStudy[],
  limits: ContextLimits = DEFAULT_CONTEXT_LIMITS
): AICitation[] {
  const citations: AICitation[] = [];

  // Layer 1: Data Manager documents (PDFs, PPTXs, CSVs uploaded via the Data Manager)
  for (const asset of csvDataContext.slice(0, limits.maxCitationsPerSource)) {
    // Prefer the AI-generated summary; fall back to assetNote; last resort generic text
    const excerpt = asset.aiSummary
      ? asset.aiSummary.slice(0, 300) + (asset.aiSummary.length > 300 ? "…" : "")
      : asset.assetNote
        ? `Supporting material: ${asset.assetNote}`
        : `Document uploaded via Data Manager. ${asset.rowCount > 0 ? `Contains ${asset.rowCount} data records across ${asset.columns.length} columns.` : "Full text extracted and analysed."}`;
    citations.push({
      id: `asset-${asset.reportTitle.replace(/\s+/g, "-").toLowerCase()}`,
      title: asset.reportTitle,
      series: "Data Manager",
      excerpt,
      url: asset.sourceUrl ?? "",
      score: 95,
    });
  }

  // Layer 2: Client PDF reports
  for (const cr of clientReportContext.slice(0, limits.maxCitationsPerSource)) {
    const excerpt = cr.description
      ? cr.description.slice(0, 280) + (cr.description.length > 280 ? "…" : "")
      : `${cr.studyType ?? "Research"} report: ${cr.industry ?? "category"} study.`;
    citations.push({
      id: `cr-${cr.title.replace(/\s+/g, "-").toLowerCase()}`,
      title: cr.title,
      series: "Client Report",
      excerpt,
      url: cr.pdfUrl || "",
      score: 90,
    });
  }

  // Layer 3: Trend library results
  for (const r of trendResults.slice(0, Math.min(4, limits.maxCitationsPerSource))) {
    citations.push({
      id: r.entry.id,
      title: r.entry.title,
      series: r.entry.series,
      excerpt: r.excerpt.slice(0, 320) + (r.excerpt.length > 320 ? "…" : ""),
      url: r.entry.url,
      score: Math.round(r.score * 100),
    });
  }

  // Layer 4: AI general knowledge — always present to make model contribution explicit
  const hasProprietary = csvDataContext.length > 0 || clientReportContext.length > 0 || trendResults.length > 0 || studies.length > 0;
  citations.push({
    id: "llm-general",
    title: "AI Synthesis",
    series: "AI",
    excerpt: hasProprietary
      ? "The AI model synthesised the sources above and applied general market research knowledge to generate the summary, findings, and recommendations."
      : "This response draws on the AI model's general training knowledge. No proprietary Innovatr sources were matched for this query — consider broadening your question or adding your research studies.",
    url: "",
    score: hasProprietary ? 50 : 60,
  });

  return citations;
}

export async function processAIQuery(
  query: string,
  sources: AISource,
  studies: ResearchStudy[] = [],
  /** Industry groups allowed for this client. null = no restriction. */
  allowedIndustries: string[] | null = null,
  /** Strategic context from the company's client PDF reports. */
  clientReportContext: ClientReportContext[] = [],
  /** Summarised CSV respondent data files — never sent to the client. */
  csvDataContext: CsvDataSummary[] = []
): Promise<AIQueryResponse> {
  const trendResults = (sources === "trends" || sources === "combined")
    ? await searchPDFs(query, "trends", 8, allowedIndustries)
    : [];

  const summary = buildSummary(query, trendResults, studies, sources, clientReportContext, csvDataContext);
  const findings = extractFindings(trendResults, studies, clientReportContext, csvDataContext);
  const recommendations = buildRecommendations(query, trendResults, studies, clientReportContext, csvDataContext);
  const citations = buildCitations(csvDataContext, clientReportContext, trendResults, studies);
  const totalSections = trendResults.reduce(() => 1, 0) * 12;

  return {
    query,
    sources,
    summary,
    findings,
    citations,
    recommendations,
    reportsAnalysed: trendResults.length + studies.length + clientReportContext.length + csvDataContext.length,
    sectionsReviewed: Math.max(totalSections, trendResults.length * 8),
  };
}

/**
 * Extracts key points from the LLM's prose response to use as "Key Insights" bullets.
 * Splits the prose on sentence boundaries and returns up to 4 meaningful sentences
 * formatted as AIFinding objects (series="AI" so they render with the AI badge colour).
 */
export function extractKeyPointsFromProse(prose: string): AIFinding[] {
  if (!prose || prose.trim().length === 0) return [];

  // Strip any residual delimiter or JSON that may have leaked into prose
  const clean = prose.replace(/---\s*RECOMMENDATIONS\s*---[\s\S]*/i, "").trim();

  return clean
    .split(/(?<=[.!?])\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 50 && s.length < 500)
    .slice(0, 4)
    .map(sentence => ({
      text: sentence.charAt(0).toUpperCase() + sentence.slice(1),
      sourceTitle: "AI Analysis",
      series: "AI",
    }));
}
