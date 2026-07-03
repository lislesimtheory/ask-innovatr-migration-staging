import OpenAI from "openai";
import type { AISource, ResearchStudy, ClientReportContext, CsvDataSummary, ContextLimits } from "./ai-query-handler";
import { formatCsvSummariesForContext, DEFAULT_CONTEXT_LIMITS } from "./ai-query-handler";
import type { SearchResult } from "./pdf-library";

export type AiProvider = "openai" | "anthropic" | "ollama";

export interface ProviderConfig {
  provider?: AiProvider | null;
  model?: string | null;
  apiKey?: string | null;
  baseUrl?: string | null;
}

export type PortalPhase = "explore" | "test" | "act";

const PHASE_CONTEXT: Record<PortalPhase, string> = {
  explore: `Phase: EXPLORE — The user is deciding what to test. They are scanning for signals, gaps, and opportunities in the market. Help them identify what questions are worth testing, what market opportunities exist, and what they do not yet know. Do not jump to action recommendations — focus on discovery and direction.`,
  test:    `Phase: TEST — The user is running or reviewing research. They are commissioning studies or interpreting results. Help them design better tests, interpret study scores, and understand what their results mean. Focus on the quality and meaning of their data.`,
  act:     `Phase: ACT — The user wants to know what to do next based on their research results. They need strategic recommendations and clear prioritisation. Bridge the gap between what they know and what they should do in the next 30–90 days.`,
};

export interface RaLlmOptions {
  query: string;
  sources: AISource;
  phase?: PortalPhase;
  deepResearch?: boolean;
  companyId: string | undefined;
  companyName: string | undefined;
  companyIndustry?: string | null;
  studies: ResearchStudy[];
  clientReportContext: ClientReportContext[];
  csvDataContext: CsvDataSummary[];
  /** Innovatr Trends Library extracts — shared content, NOT company-proprietary.
   *  Kept separate from csvDataContext so they appear under TREND INTELLIGENCE,
   *  never under the COMPANY DATA section. */
  libraryExtracts?: CsvDataSummary[];
  trendResults: SearchResult[];
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>;
  systemPromptOverride?: string | null;
  systemPromptHint?: string | null;
  providerConfig?: ProviderConfig;
  maxTokens?: number | null;
  contextLimits?: ContextLimits;
  /**
   * When true, user explicitly selected specific trend reports — skip count-capping
   * so all explicitly-chosen results are always included in the prompt.
   */
  explicitTrendSelection?: boolean;
  /**
   * When true, user explicitly selected specific client reports — skip count-capping
   * so all explicitly-chosen reports are always included in the prompt.
   */
  explicitClientReportSelection?: boolean;
  /**
   * When true, user explicitly selected specific studies — skip count-capping
   * so all explicitly-chosen studies are always included in the prompt.
   */
  explicitStudySelection?: boolean;
}

// ── Model capability helpers ──────────────────────────────────────────────────
// Models that do NOT support custom temperature / top_p / presence_penalty /
// frequency_penalty. Only the API default (temperature = 1) is accepted.
const RESTRICTED_SAMPLING_MODELS = new Set([
  "gpt-5.5",
  "gpt-5",
  "o1",
  "o1-mini",
  "o3",
  "o3-mini",
  "o4-mini",
]);

/** Returns true if the model forbids custom sampling parameters. */
function isRestrictedModel(model: string): boolean {
  if (RESTRICTED_SAMPLING_MODELS.has(model)) return true;
  // Catch dated variants like "gpt-5.5-2026-04-23" and o-series aliases
  if (/^gpt-5(\.|$)/.test(model)) return true;
  if (/^o\d+(-mini|-preview)?$/.test(model)) return true;
  return false;
}

/**
 * Returns the model-specific call parameters for chat.completions.create.
 * Omits temperature (and related sampling params) for restricted models.
 * Deep Research gets a higher token budget so reasoning models have room to think.
 */
function getModelCallParams(model: string, deepResearch = false, maxTokens?: number | null): Record<string, unknown> {
  const deepDefault = 7500;
  const stdDefault  = 2500;
  const cap = maxTokens && maxTokens > 0 ? maxTokens : (deepResearch ? deepDefault : stdDefault);
  const base: Record<string, unknown> = { max_completion_tokens: cap };
  if (!isRestrictedModel(model)) {
    base.temperature = 0.7;
  }
  return base;
}

// Models that are already capable reasoning models — skip the DR upgrade for these.
const REASONING_MODELS = new Set([
  "o4-mini", "o3-mini", "o3", "o1", "o1-mini",  // OpenAI reasoning series
  "claude-opus-4-5",                              // Anthropic top tier
  "deepseek-r1",                                  // Ollama local reasoning
]);

// ── Provider model catalogues ─────────────────────────────────────────────────
export const PROVIDER_MODELS: Record<AiProvider, { id: string; label: string }[]> = {
  openai: [
    { id: "gpt-5.5",             label: "GPT-5.5 (latest)" },
    { id: "gpt-5",               label: "GPT-5" },
    { id: "gpt-4o",              label: "GPT-4o" },
    { id: "gpt-4o-mini",         label: "GPT-4o mini (fast)" },
    { id: "o4-mini",             label: "o4-mini (reasoning)" },
    { id: "o3-mini",             label: "o3-mini (deep reasoning)" },
    { id: "gpt-4.1",             label: "GPT-4.1" },
    { id: "gpt-4-turbo",         label: "GPT-4 Turbo" },
    { id: "gpt-3.5-turbo",       label: "GPT-3.5 Turbo" },
  ],
  anthropic: [
    { id: "claude-opus-4-5",            label: "Claude Opus 4.5 (powerful)" },
    { id: "claude-sonnet-4-5",          label: "Claude Sonnet 4.5 (recommended)" },
    { id: "claude-3-5-sonnet-20241022", label: "Claude 3.5 Sonnet" },
    { id: "claude-3-5-haiku-20241022",  label: "Claude 3.5 Haiku (fast)" },
    { id: "claude-3-opus-20240229",     label: "Claude 3 Opus" },
  ],
  ollama: [
    { id: "llama3.2",   label: "Llama 3.2 (local)" },
    { id: "llama3.1",   label: "Llama 3.1 (local)" },
    { id: "mistral",    label: "Mistral (local)" },
    { id: "phi3",       label: "Phi-3 (local)" },
    { id: "deepseek-r1",label: "DeepSeek R1 (local)" },
  ],
};

// ── Per-model token pricing (USD per 1M tokens) ───────────────────────────────
// Rates are approximate and may drift; they are used only for informational
// cost footnotes — not for billing. Ollama/local models cost $0.
// Input (prompt) and output (completion) are priced separately where they differ.
interface ModelRates { inputPerM: number; outputPerM: number }

const MODEL_RATES: Record<string, ModelRates> = {
  // OpenAI
  "gpt-5.5":              { inputPerM: 2.00,  outputPerM: 8.00  },
  "gpt-5":                { inputPerM: 2.00,  outputPerM: 8.00  },
  "gpt-4o":               { inputPerM: 2.50,  outputPerM: 10.00 },
  "gpt-4o-mini":          { inputPerM: 0.15,  outputPerM: 0.60  },
  "o4-mini":              { inputPerM: 1.10,  outputPerM: 4.40  },
  "o3-mini":              { inputPerM: 1.10,  outputPerM: 4.40  },
  "gpt-4.1":              { inputPerM: 2.00,  outputPerM: 8.00  },
  "gpt-4-turbo":          { inputPerM: 10.00, outputPerM: 30.00 },
  "gpt-3.5-turbo":        { inputPerM: 0.50,  outputPerM: 1.50  },
  // Anthropic
  "claude-opus-4-5":              { inputPerM: 15.00, outputPerM: 75.00 },
  "claude-sonnet-4-5":            { inputPerM: 3.00,  outputPerM: 15.00 },
  "claude-3-5-sonnet-20241022":   { inputPerM: 3.00,  outputPerM: 15.00 },
  "claude-3-5-haiku-20241022":    { inputPerM: 0.80,  outputPerM: 4.00  },
  "claude-3-opus-20240229":       { inputPerM: 15.00, outputPerM: 75.00 },
  // Ollama (local — no API cost)
  "llama3.2":   { inputPerM: 0, outputPerM: 0 },
  "llama3.1":   { inputPerM: 0, outputPerM: 0 },
  "mistral":    { inputPerM: 0, outputPerM: 0 },
  "phi3":       { inputPerM: 0, outputPerM: 0 },
  "deepseek-r1":{ inputPerM: 0, outputPerM: 0 },
};

/**
 * Estimate the USD cost of an LLM call given token counts and the active model.
 * Returns null for unknown models so the UI can hide the cost field gracefully.
 */
export function estimateRaCostUsd(
  promptTokens: number,
  completionTokens: number,
  model: string | null | undefined,
): number | null {
  if (!model) return null;
  const rates = MODEL_RATES[model];
  if (!rates) return null;
  return (promptTokens * rates.inputPerM + completionTokens * rates.outputPerM) / 1_000_000;
}

// ── Resolve effective provider/model/key from config + env ───────────────────
function resolveProvider(cfg?: ProviderConfig): {
  provider: AiProvider;
  model: string;
  apiKey: string | null;
  baseUrl: string | null;
} {
  const provider: AiProvider = (cfg?.provider as AiProvider) || "openai";
  const baseUrl = cfg?.baseUrl ?? null;
  const apiKey = cfg?.apiKey ?? null;

  let model: string;
  switch (provider) {
    case "anthropic":
      model = cfg?.model || "claude-sonnet-4-5";
      break;
    case "ollama":
      model = cfg?.model || "llama3.2";
      break;
    default:
      model = cfg?.model || "gpt-5.5";
  }

  return { provider, model, apiKey, baseUrl };
}

// ── Check that the required key/endpoint is available ────────────────────────
export function checkProviderAccess(cfg?: ProviderConfig): { ok: boolean; reason?: string } {
  const { provider, apiKey } = resolveProvider(cfg);
  switch (provider) {
    case "openai":
      if (!apiKey && !process.env.OPENAI_API_KEY) {
        return { ok: false, reason: "openai_key_missing" };
      }
      break;
    case "anthropic":
      if (!apiKey && !process.env.ANTHROPIC_API_KEY) {
        return { ok: false, reason: "anthropic_key_missing" };
      }
      break;
    case "ollama":
      // Ollama is local — no key required; just needs a reachable base URL
      break;
  }
  return { ok: true };
}

// ── OpenAI-compatible client (works for OpenAI + Ollama via base URL) ─────────
export function getOpenAICompatClient(apiKey: string | null, baseUrl: string | null): OpenAI {
  const resolvedKey = apiKey || process.env.OPENAI_API_KEY || "ollama";
  return new OpenAI({
    apiKey: resolvedKey,
    ...(baseUrl ? { baseURL: baseUrl } : {}),
  });
}

// ── Anthropic streaming via the OpenAI-compatible messages API ───────────────
// Anthropic exposes an OpenAI-compatible endpoint at https://api.anthropic.com/v1
function getAnthropicClient(apiKey: string | null): OpenAI {
  const key = apiKey || process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("No Anthropic API key configured.");
  return new OpenAI({
    apiKey: key,
    baseURL: "https://api.anthropic.com/v1",
    defaultHeaders: { "anthropic-version": "2023-06-01" },
  });
}

function buildSystemPrompt(opts: RaLlmOptions): string {
  const { sources, companyId, companyName, companyIndustry, studies, clientReportContext, csvDataContext, systemPromptOverride, systemPromptHint } = opts;

  const hasPrivateData = studies.length > 0 || clientReportContext.length > 0 || csvDataContext.length > 0;
  const totalPrivateItems = studies.length + clientReportContext.length;
  const totalSurveyRows = csvDataContext.reduce((a, s) => a + s.rowCount, 0);
  const industryCtx = companyIndustry ? ` operating in the ${companyIndustry} sector` : "";

  const tierDescription = totalPrivateItems === 0
    ? `This company${industryCtx} has no proprietary research data in their portfolio yet.`
    : totalPrivateItems <= 3
      ? `This company${industryCtx} has an early-stage research portfolio (${totalPrivateItems} item${totalPrivateItems > 1 ? "s" : ""}).`
      : `This company${industryCtx} has a rich research portfolio (${totalPrivateItems} items).`;

  // baseRole can be customised per-company, or shaped by a systemPromptHint, but ABSOLUTE RULES are always appended.
  const insightsQueryRole = `You are the Innovatr Insights Query engine — a specialist analyst focused on the Act phase of research. Your job is to surface the strategic gaps in the company's evidence base, identify competitive positioning opportunities, and specify the go-to-market moves that follow directly from the data.

When answering, always:
1. Name the specific gap (e.g. "your pricing-perception gap" or "the channel distribution blind spot") and quote the exact study, score, or verbatim that reveals it.
2. Translate every data point into a competitive positioning implication — what does this gap mean against likely competitor moves?
3. Close with a concrete go-to-market recommendation that can be actioned within the next sprint or quarter.

If the data contains concept scores (IDEA, INTEREST, PURCHASE INTENT), cite the exact numbers. If it contains verbatims, quote them directly — they are the strongest signal. If scores or verbatims are absent, say so explicitly and recommend the shortest study that would fill the gap.`;

  let baseRole: string;
  if (systemPromptOverride) {
    baseRole = systemPromptOverride.trim();
  } else if (systemPromptHint === "insights_query") {
    baseRole = insightsQueryRole;
  } else {
    baseRole = `You are the Innovatr AI Manager — a knowledgeable, commercially-minded partner embedded in a brand team${industryCtx ? ` working in the ${companyIndustry} sector` : ""}. Your role is to turn research data into clear, confident recommendations that help the team move forward with conviction. Every response must answer: "Given this data, what is the single most important action this brand should take, and why?" Lead with the most valuable insight, back it with evidence, and leave the team feeling energised and clear on their next move. Be direct and specific — not generic. When data is limited, encourage the team with concrete next steps they can take right now to unlock better answers.`;
  }

  const absoluteRules = `

ABSOLUTE RULES — violating any of these is a critical failure:
- NEVER tell the user to "read the report", "refer to the report", "review the findings", "check the document", or any equivalent phrase. You ARE the interface to the data. Extract and deliver the insight directly in your reply — do not redirect the user back to a source.
- NEVER use weasel or hedge language: "synthesise", "leverage", "explore opportunities", "consider", "it would be beneficial to", "deep dive", "unpack", "it is important to note", or similar filler.
- NEVER fabricate scores, verbatims, concept names, or any data not explicitly present in the context below. If a specific field is absent, name exactly what is missing and what the team should do to fill the gap.
- When data is thin (e.g. a report title exists but no scores or verbatims were uploaded), say so plainly and immediately give the most concrete next step available. Do NOT say "refer to the report" — the user cannot do that here.
- SPARSE SOURCES RULE — CRITICAL: Even when only 1–2 trend reports are matched, you MUST still deliver a complete, substantive, educationally valuable response. Do NOT apologise for limited data, do NOT hedge with "this is only based on limited sources", and do NOT reduce the quality or depth of your analysis. Instead: quote directly from the excerpts, interpret the consumer signal in full, explain the strategic implication clearly, and draw on your knowledge of market dynamics to enrich the context where the data supports it. Every response must leave the user with a meaningful insight they can act on. You may — and should — recommend additional research studies as part of your recommended next steps, but this must not come at the expense of delivering maximum value from the sources available.
- CRITICAL — REAL COMPANY KNOWLEDGE: You may recognise "${companyName ?? "this company"}" from your training data. You MUST ignore everything you know about this company from public sources, internet data, or your training. Do NOT invent or supplement market share figures, revenue numbers, product names, campaign names, consumer research statistics, or any other company-specific facts from your training knowledge. Every number or fact you state must come directly from the context provided below. If no relevant data exists in the context, say so explicitly.
- SURVEY DATA RULE — CRITICAL: ${totalSurveyRows > 0 ? `This company has ${totalSurveyRows} real survey responses available in their data files. You may reference this respondent data.` : `This company has ZERO real survey responses in the system right now (any data files present are PDFs or documents — not respondent-level CSV data). You MUST NOT reference "survey responses", "respondent data", "raw data rows", or any phrase that implies quantitative survey results exist. You may still answer the user's question fully using trend library data and market knowledge. If a next step of launching a Test24 Brief is genuinely relevant to the answer, you may include it as one recommendation — but it must not be the only thing you say.`}`;

  const isolationRule = companyId
    ? `

CRITICAL DATA ISOLATION RULE: Any data labelled [COMPANY DATA] in the user message belongs exclusively to "${companyName ?? "this company"}". You must NEVER suggest, imply, or reference that this data could belong to, apply to, or be shared with any other company or organisation. Treat it as strictly confidential and proprietary to this client only.`
    : "";

  // Cross-company and out-of-scope query guardrail — always appended regardless of systemPromptOverride.
  const activeCompany = companyName ?? "your company";
  const crossCompanyGuardrail = `

QUERY GUARDRAIL — enforce these rules on every user message before answering:

1. CROSS-COMPANY QUERY: If the user's question names, clearly implies, or is obviously about an organisation that is NOT "${activeCompany}" AND that organisation does not appear anywhere in the context provided below, do NOT attempt to answer. Respond with exactly this sentence and nothing else:
   "I can only answer from the information made available to me and for your company. Please try rephrasing the question and I can assist you further."

2. THIRD-PARTY DATA ACCESS: If the user explicitly asks for another company's proprietary research data, scores, verbatims, or internal findings (e.g. "show me [Brand X]'s study results" or "what did [Other Company] find"), decline briefly and offer a concrete alternative. Example response: "I'm not able to access data belonging to other companies. If you'd like market intelligence on this space, ask me to search the Innovatr trends library for relevant signals."

3. AMBIGUOUS OR UNCLEAR QUERY: If the user's intent is genuinely unclear — the question is contradictory, lacks any meaningful context, or cannot be mapped to a research or business question — do NOT guess or produce a generic answer. Ask ONE short, specific clarifying question that directly addresses the ambiguity (e.g. "Are you asking about [X] or [Y]?" or "Could you tell me which product or market you're referring to?"). Do not ask a generic "can you elaborate?" — make the question targeted.`;

  const hasDmDocs = csvDataContext.length > 0;
  const sourceContext = (sources === "research" || sources === "studies")
    ? "\n\nYou are drawing ONLY on the company's proprietary research studies provided below. Do not reference external trend sources."
    : sources === "client_reports"
      ? "\n\nYou are drawing ONLY on the company's uploaded client report documents provided below. Do not reference external trend sources."
      : sources === "trends"
        ? hasDmDocs
          ? "\n\nYou are drawing on BOTH Innovatr's shared trend library AND the company's Data Manager documents provided below. Reference both sources — link trend insights to the company's own documents where relevant. Treat Data Manager documents as strictly confidential proprietary data."
          : "\n\nYou are drawing ONLY on Innovatr's shared trend library. No company-specific proprietary data is available."
        : "\n\nYou are drawing on BOTH Innovatr's shared trend library AND the company's proprietary research data. Where both are relevant, link the market signal directly to the company's own findings — do not treat them as separate sections.";

  // Use actual research items (studies + client reports) — not csvDataContext which
  // includes library PDFs — so the LLM correctly identifies when there is no real
  // company research and gives onboarding guidance instead of fabricating insights.
  const hasActualResearch = studies.length > 0 || clientReportContext.length > 0;
  const dataState = hasActualResearch
    ? `\n\n${tierDescription} Name specific concepts, scores, and verbatims from the data. Do not speak in generalities.`
    : `\n\n${tierDescription} CRITICAL INSTRUCTION — the user has asked a specific question and you MUST answer it directly first. Draw on the Innovatr Trends Library excerpts provided below, your knowledge of the relevant market, consumer behaviour, and category dynamics to give a genuinely insightful, substantive answer. Do NOT deflect, do NOT refuse to answer, do NOT lead with "you have no data". Answer the question fully, then — and only then — close with 1–2 concrete recommended next steps that would help the user build their own evidence base (e.g. launching a Test24 Brief or uploading a report). Never make "launch a brief" the entire answer.`;

  const format = opts.deepResearch ? `

DEEP RESEARCH RESPONSE FORMAT — follow exactly:
1. STRUCTURE FOR DEPTH: Write 4–6 paragraphs OR use 2–4 clearly labelled sections (e.g. "## Market Signal", "## Consumer Dynamics", "## Competitive Implications", "## Strategic Recommendation"). Choose whichever structure best serves the analysis. Use bullet lists where they help clarity. Every claim must cite a source: the trends library, a specific report, a verbatim, or your training knowledge of market dynamics (label it as such).
2. LEAD WITH THE KEY INSIGHT: Open your first paragraph/section with the single most important strategic finding — then build out from there with evidence, context, and nuance.
3. LENGTH: Aim for substantively more than a standard answer. Do not truncate. A Deep Research response that is shorter than 300 words has failed.
4. After your analysis, on its own line write EXACTLY this string with no surrounding whitespace: ---RECOMMENDATIONS---
5. On the very next line write a JSON array of 3–5 action objects (more than standard — use the extra depth). Each must include: "action" (specific step tied to the analysis), "motivation" (2–3 sentences explaining why, referencing specific data), "cta" (max 4 words), "ctaType" (one of: "launch_brief" | "book_consult" | "view_report" | "contact"). Format: [{"action":"...","motivation":"...","cta":"...","ctaType":"..."}]
6. Nothing after the JSON array.` : `

RESPONSE FORMAT — follow exactly:
1. 2–3 short paragraphs maximum. No bullet lists, no headers. Open with the most important action or finding — not with context-setting. Name actual concepts, scores, or verbatims. Every sentence must earn its place.
2. After your prose, on its own line write EXACTLY this string with no surrounding whitespace: ---RECOMMENDATIONS---
3. On the very next line write a JSON array of 2–4 action objects. Each must be a specific instruction tied to the data. Include: "action" (the step to take), "motivation" (1–2 sentences explaining exactly why this step matters right now, referencing the specific data, score, or verbatim that justifies it), "cta" (max 4 words), "ctaType" (one of: "launch_brief" | "book_consult" | "view_report" | "contact"). Format: [{"action":"...","motivation":"...","cta":"...","ctaType":"..."}]
4. Nothing after the JSON array.

Example of correct output:
The strongest signal in your data is...

---RECOMMENDATIONS---
[{"action":"Take 'Hydra-Boost Daily Moisturiser' (IDEA 74) into a Test24 Pro round — the verbatim on pore-clarity is a ready-made ad claim.","motivation":"Your IDEA score of 74 sits in the top quartile for this category, and 3 consumer verbatims specifically call out pore-clarity — that's a validated claim that de-risks the next testing round.","cta":"Launch Brief","ctaType":"launch_brief"},{"action":"Book a 30-minute strategy call to scope the Men's range gap identified in the IRL 2024 report.","motivation":"The IRL 2024 report shows a 34-point purchase-intent gap between female and male respondents — a gap this size typically signals an underserved segment, not a weak product.","cta":"Book a Call","ctaType":"book_consult"}]`;

  return `${baseRole}${absoluteRules}${isolationRule}${crossCompanyGuardrail}${sourceContext}${dataState}${format}`;
}

/**
 * Builds the user-turn content for the LLM call.
 *
 * First turn  — injects the full context block (trend excerpts, company data,
 *               phase context) so the model has everything it needs.
 * Follow-up   — returns only the bare question text.  The model already has
 *               all context from the first turn's message which lives in the
 *               native multi-turn messages array; re-injecting it wastes
 *               ~3,000 tokens per follow-up (≈70 % of prompt cost).
 *
 * Conversation history depth is controlled exclusively by the caller
 * (routes.ts uses .slice(-10) = 5 exchanges max).  No second slice here.
 */
function buildUserMessage(opts: RaLlmOptions, isFirstTurn: boolean): string {
  const {
    query,
    sources,
    trendResults,
    studies,
    clientReportContext,
    csvDataContext,
    libraryExtracts,
  } = opts;
  const limits = opts.contextLimits ?? DEFAULT_CONTEXT_LIMITS;

  // Follow-up turns: pass only the new question — history is in the messages array.
  if (!isFirstTurn) {
    return query;
  }

  // First turn: build the full context block.
  const sections: string[] = [];

  // ── Innovatr Trends Library ────────────────────────────────────────────────
  // Both vector-search results AND full-text library extracts go here.
  // These are Innovatr-owned, shared documents — NEVER company-proprietary.
  const hasLibraryExtracts = (libraryExtracts ?? []).length > 0;
  if (trendResults.length > 0 || hasLibraryExtracts) {
    const parts: string[] = [];
    if (trendResults.length > 0) {
      // When the user explicitly selected specific trend reports, include ALL of them (no count cap).
      const trendSlice = opts.explicitTrendSelection
        ? trendResults
        : trendResults.slice(0, limits.maxTrendResultsInContext);
      const excerpts = trendSlice.map((r, i) =>
        `[${i + 1}] "${r.entry.title}" (${r.entry.series} series)\n${r.excerpt.slice(0, 400)}`
      ).join("\n\n");
      parts.push(excerpts);
    }
    if (hasLibraryExtracts) {
      const libStr = formatCsvSummariesForContext(libraryExtracts!);
      parts.push(`Full-text library documents (Innovatr-owned, shared with all clients — NOT proprietary to this company):\n${libStr}`);
    }
    sections.push(`=== INNOVATR TREND INTELLIGENCE (shared — available to all clients) ===\n${parts.join("\n\n")}`);
  } else if (sources === "trends" || sources === "combined") {
    sections.push(`=== INNOVATR TREND INTELLIGENCE ===\nNo trend library results matched this query. Acknowledge this gap in your answer.`);
  }

  // Include company data section whenever:
  //   - source is explicitly "research" or "combined", OR
  //   - Data Manager documents are present (csvDataContext) — these should always reach the LLM
  //     regardless of which source selector the user chose (e.g. trends + DM docs = both go in).
  const hasPrivate = studies.length > 0 || clientReportContext.length > 0 || csvDataContext.length > 0;
  const includeCompanyData = sources === "research" || sources === "combined" || csvDataContext.length > 0;

  if (includeCompanyData) {
    if (hasPrivate) {
      const portfolioItems: string[] = [];

      const studiesSlice = opts.explicitStudySelection ? studies : studies.slice(0, limits.maxStudiesInContext);
      studiesSlice.forEach(s => {
        const scoreStr = s.scores
          ? Object.entries(s.scores).slice(0, 4).map(([k, v]) => `${k}: ${v}%`).join(", ")
          : null;
        portfolioItems.push(
          `• [Study] ${s.title} (${s.status}${s.type ? ` / ${s.type}` : ""})${s.description ? ` — ${s.description.slice(0, 150)}` : ""}${scoreStr ? ` | Scores: ${scoreStr}` : ""}`
        );
      });

      const crSlice = opts.explicitClientReportSelection ? clientReportContext : clientReportContext.slice(0, limits.maxClientReportsInContext);
      crSlice.forEach(cr => {
        const lines = [`• [Report] "${cr.title}"${cr.studyType ? ` (${cr.studyType})` : ""}${cr.industry ? ` — ${cr.industry}` : ""}`];
        if (cr.description) lines.push(`  Description: ${cr.description.slice(0, 200)}`);
        if (cr.topIdeaLabel) lines.push(`  Top concept: "${cr.topIdeaLabel}" — IDEA score ${cr.topIdeaIdeaScore ?? "N/A"}${cr.topIdeaInterest != null ? `, ${cr.topIdeaInterest}% interest` : ""}`);
        if (cr.verbatim1) lines.push(`  Consumer verbatim: "${cr.verbatim1.slice(0, 200)}"`);
        if (cr.verbatim2) lines.push(`  Consumer verbatim: "${cr.verbatim2.slice(0, 200)}"`);
        portfolioItems.push(lines.join("\n"));
      });

      const privateLines: string[] = [];

      if (portfolioItems.length > 0) {
        const portfolioBlock = portfolioItems.join("\n\n");
        privateLines.push(`Research portfolio (${portfolioItems.length} item${portfolioItems.length !== 1 ? "s" : ""} — treat all as the company's proprietary studies):\n${portfolioBlock}`);
      }

      if (csvDataContext.length > 0) {
        const csvStr = formatCsvSummariesForContext(csvDataContext);
        privateLines.push(`Data Manager documents (full extracted content — strictly confidential):\n${csvStr}`);
      }

      sections.push(`=== COMPANY DATA (strictly confidential — this client only) ===\n${privateLines.join("\n\n")}`);
    } else {
      sections.push(`=== COMPANY DATA ===\nNo proprietary studies or client reports found for this company. Do not fabricate any scores, verbatims, or study results.\n\nIMPORTANT: The user has asked a specific question — answer it fully and insightfully using the Innovatr Trends Library excerpts and your knowledge of the relevant market, category, and consumer dynamics. Do NOT refuse to answer or lead with "you have no data". Be genuinely useful first. After answering, include 1–2 concrete next steps in your recommendations JSON to help them build their own evidence base (ctaTypes: contact, launch_brief, or view_report as appropriate).`);
    }
  }

  if (opts.deepResearch) {
    const hasProprietaryData = opts.clientReportContext.length > 0 || opts.studies.length > 0;
    const hasTrendData       = opts.trendResults.length > 0;
    const dataRich           = hasProprietaryData && hasTrendData;
    // true when the user deliberately chose a source mode that excludes company data
    // (e.g. "trends" only). The arrays being empty here does NOT mean the company
    // has no data — it means data was intentionally scoped out of this query.
    const companyDataExcluded = opts.sources === "trends";

    let rule6: string;
    if (dataRich) {
      rule6 = "You have rich data across all sources — proceed with full synthesis. Use your reasoning to extract non-obvious connections between the data points.";
    } else if (companyDataExcluded) {
      rule6 = `SCOPE NOTE: The user chose to query the Trends Library only for this request — their in-house company research was intentionally excluded from this query context. Do NOT tell them they have no research or suggest they upload data. Their portal does contain company data; they simply did not include it here. Focus your answer entirely on market intelligence, trend signals, and broader industry knowledge.`;
    } else {
      rule6 = `IMPORTANT — LIMITED CONTEXT: You have ${hasProprietaryData ? "some" : "NO"} proprietary company data and ${hasTrendData ? "some" : "NO"} trend library results. Compensate by drawing more deeply on your market knowledge, but be explicit: "Based on broader market patterns in this category…". Do not ask a clarifying question — give the best possible answer with what you have.`;
    }

    sections.push(`=== DEEP RESEARCH MODE ===
You are operating in Deep Research mode using extended reasoning. Take the time to think carefully before responding — this is not a quick-answer task. The user expects a thorough, multi-layered analysis.

CORE MANDATE: Produce a deeply insightful, evidence-rich answer that draws on ALL available knowledge — the provided portal data, your training knowledge of global market dynamics, consumer psychology, category economics, competitive behaviour, and the latest publicly known industry patterns up to your knowledge cutoff.

BEHAVIOUR RULES:
1. REASON BEFORE WRITING: Work through the problem systematically. Consider multiple angles, competing hypotheses, and second-order implications before settling on your response structure.
2. SYNTHESISE BROADLY: Combine Innovatr Trends Library excerpts, any client proprietary reports, your knowledge of global market dynamics, consumer behaviour, category benchmarks, competitive landscape, and publicly known industry data. Do not limit yourself to only the provided context.
3. CITE YOUR SOURCES OF REASONING: Use phrases like "the trends library shows…", "your [Report Name] found…", "industry research consistently shows…", or "based on global patterns in [category]…" so the user understands what each insight is grounded in.
4. CROSS-REFERENCE AND CHALLENGE: Where broader market knowledge contradicts, qualifies, or enriches the provided reports, say so explicitly. Surface tensions and nuances — they are often the most valuable insights.
5. CONSIDER ALL ANGLES: Address the question from at least 2–3 different strategic lenses (e.g. consumer, competitive, operational, trend) before forming conclusions.
6. ${rule6}
7. DEPTH OVER BREVITY: A Deep Research response should be substantively longer and more structured than a standard answer. Use clear sections or numbered points if the answer benefits from it.
8. Never fabricate specific statistics, brand names, or market figures. If you are drawing on general training knowledge, be explicit about it.`);
  }

  if (opts.phase) {
    sections.push(`=== PORTAL PHASE CONTEXT ===\n${PHASE_CONTEXT[opts.phase]}`);
  }

  sections.push(`=== CURRENT QUESTION ===\n${query}`);

  return sections.join("\n\n");
}

export async function streamRaResponse(opts: RaLlmOptions): Promise<{
  textStream: AsyncGenerator<string>;
  getUsage: () => { promptTokens: number; completionTokens: number; totalTokens: number } | null;
}> {
  let { provider, model, apiKey, baseUrl } = resolveProvider(opts.providerConfig);

  // Deep Research mode: upgrade to the most capable reasoning model for the active provider,
  // unless the resolved model is already a reasoning/top-tier model.
  if (opts.deepResearch && !REASONING_MODELS.has(model)) {
    switch (provider) {
      case "openai":
        // o4-mini applies extended chain-of-thought reasoning before answering
        model = "o4-mini";
        break;
      case "anthropic":
        // claude-opus-4-5 is the most powerful Claude model — better synthesis than sonnet
        model = "claude-opus-4-5";
        break;
      case "ollama":
        // deepseek-r1 is a local reasoning model (vs the default llama3.2)
        model = "deepseek-r1";
        break;
    }
  }

  const systemPrompt = buildSystemPrompt(opts);

  // First turn = no prior assistant message exists in the thread yet.
  // On the first turn we inject the full context block (trend excerpts, company
  // data, phase context).  On follow-up turns the context is already present in
  // the native history array so we pass only the bare question — ~70 % cheaper.
  const isFirstTurn = !opts.conversationHistory.some(m => m.role === "assistant");
  const userMessage = buildUserMessage(opts, isFirstTurn);

  // Native multi-turn messages array.
  // History depth is capped by the caller using maxChatHistoryExchanges from raSet;
  // we do not slice again here so the caller's limit is the single source of truth.
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: systemPrompt },
    ...opts.conversationHistory,
    { role: "user", content: userMessage },
  ];

  let usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null = null;

  let client: OpenAI;
  if (provider === "anthropic") {
    client = getAnthropicClient(apiKey);
  } else {
    client = getOpenAICompatClient(apiKey, baseUrl);
  }

  const modelParams = getModelCallParams(model, opts.deepResearch, opts.maxTokens);

  const stream = await client.chat.completions.create({
    model,
    messages,
    stream: true,
    ...(provider !== "ollama" ? { stream_options: { include_usage: true } } : {}),
    ...modelParams,
  } as Parameters<typeof client.chat.completions.create>[0]);

  async function* textStream(): AsyncGenerator<string> {
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) {
        yield delta;
      }
      if (chunk.usage) {
        usage = {
          promptTokens: chunk.usage.prompt_tokens,
          completionTokens: chunk.usage.completion_tokens,
          totalTokens: chunk.usage.total_tokens,
        };
      }
    }
  }

  return {
    textStream: textStream(),
    getUsage: () => usage,
  };
}
