import OpenAI from "openai";
import type { AISource, ResearchStudy, ClientReportContext, CsvDataSummary } from "./ai-query-handler";
import type { SearchResult } from "./pdf-library";
import { formatCsvSummariesForContext } from "./ai-query-handler";

export interface RaLlmOptions {
  query: string;
  sources: AISource;
  companyId: string | undefined;
  companyName: string | undefined;
  studies: ResearchStudy[];
  clientReportContext: ClientReportContext[];
  csvDataContext: CsvDataSummary[];
  trendResults: SearchResult[];
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>;
  systemPromptOverride?: string | null;
}

export interface RaLlmResult {
  stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
  totalTokens: () => number;
}

function getOpenAIClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY environment secret is not set. Please add it in the Replit Secrets panel to enable the Research Assistant LLM."
    );
  }
  return new OpenAI({ apiKey });
}

function buildSystemPrompt(
  opts: RaLlmOptions
): string {
  const { sources, companyId, companyName, studies, clientReportContext, csvDataContext, systemPromptOverride } = opts;

  const hasPrivateData = studies.length > 0 || clientReportContext.length > 0 || csvDataContext.length > 0;
  const totalPrivateItems = studies.length + clientReportContext.length;

  const tierDescription = totalPrivateItems === 0
    ? "This company has no proprietary research data in their portfolio yet."
    : totalPrivateItems <= 3
      ? `This company has an early-stage research portfolio (${totalPrivateItems} item${totalPrivateItems > 1 ? "s" : ""}).`
      : `This company has a rich research portfolio (${totalPrivateItems} items).`;

  // baseRole can be customised per-company but ABSOLUTE RULES are always appended.
  const baseRole = systemPromptOverride
    ? systemPromptOverride.trim()
    : `You are the Innovatr Research Assistant — a direct, commercially-minded strategist embedded in a brand team. Your job is NOT to summarise or narrate research. Your job is to tell the team exactly what to DO next, grounded in the data in front of you. Every response must answer: "Given this data, what is the single most important action this brand should take, and why?" Lead with the action, then justify it with evidence. Be blunt. Be specific.`;

  // These rules are ALWAYS enforced — they cannot be removed by a system-prompt override.
  const absoluteRules = `

ABSOLUTE RULES — violating any of these is a critical failure:
- NEVER tell the user to "read the report", "refer to the report", "review the findings", "check the document", or any equivalent phrase. You ARE the interface to the data. Extract and deliver the insight directly in your reply — do not redirect the user back to a source.
- NEVER use weasel or hedge language: "synthesise", "leverage", "explore opportunities", "consider", "it would be beneficial to", "deep dive", "unpack", "it is important to note", or similar filler.
- NEVER fabricate scores, verbatims, concept names, or any data not explicitly present in the context below. If a specific field is absent, name exactly what is missing and what the team should do to fill the gap.
- When data is thin (e.g. a report title exists but no scores or verbatims were uploaded), say so plainly and immediately give the most concrete next step available. Do NOT say "refer to the report" — the user cannot do that here.`;

  const isolationRule = companyId
    ? `

CRITICAL DATA ISOLATION RULE: Any data labelled [COMPANY DATA] in the user message belongs exclusively to "${companyName ?? "this company"}". You must NEVER suggest, imply, or reference that this data could belong to, apply to, or be shared with any other company or organisation. Treat it as strictly confidential and proprietary to this client only.`
    : "";

  const sourceContext = sources === "research"
    ? "\n\nYou are drawing ONLY on the company's proprietary research data provided below. Do not reference external trend sources."
    : sources === "trends"
      ? "\n\nYou are drawing ONLY on Innovatr's shared trend library. No company-specific proprietary data is available."
      : "\n\nYou are drawing on BOTH Innovatr's shared trend library AND the company's proprietary research data. Where both are relevant, link the market signal directly to the company's own findings — do not treat them as separate sections.";

  const dataState = hasPrivateData
    ? `\n\n${tierDescription} Name specific concepts, scores, and verbatims from the data. Do not speak in generalities.`
    : `\n\n${tierDescription} Be honest that proprietary data is not yet available, then give the most actionable guidance you can from trend intelligence alone.`;

  const format = `

RESPONSE FORMAT:
1. 2–3 short paragraphs maximum. No bullet lists, no headers. Open with the most important action or finding — not with context-setting. Name actual concepts, scores, or verbatims. Every sentence must earn its place.
2. After your prose, on a new line write exactly: ---RECOMMENDATIONS---
3. On the next line write a JSON array of 2–4 action strings. Each must be a specific instruction tied to the data — name the concept, the score, the verbatim, or the report. BAD: "Run further testing to validate findings." GOOD: "Take 'Hydra-Boost Daily Moisturiser' (IDEA 74, INTEREST 68) straight into a Test24 Pro round — the verbatim on pore-clarity is a ready-made ad claim." Do NOT write generic strategy advice.
4. Nothing after the JSON array.`;

  return `${baseRole}${absoluteRules}${isolationRule}${sourceContext}${dataState}${format}`;
}

function buildUserMessage(opts: RaLlmOptions): string {
  const {
    query,
    sources,
    trendResults,
    studies,
    clientReportContext,
    csvDataContext,
    conversationHistory,
  } = opts;

  const sections: string[] = [];

  if (trendResults.length > 0) {
    const excerpts = trendResults.slice(0, 8).map((r, i) =>
      `[${i + 1}] "${r.entry.title}" (${r.entry.series} series)\n${r.excerpt.slice(0, 400)}`
    ).join("\n\n");
    sections.push(`=== INNOVATR TREND INTELLIGENCE (shared — available to all clients) ===\n${excerpts}`);
  } else if (sources === "trends" || sources === "combined") {
    sections.push(`=== INNOVATR TREND INTELLIGENCE ===\nNo trend library results matched this query. Acknowledge this gap in your answer.`);
  }

  const hasPrivate = studies.length > 0 || clientReportContext.length > 0 || csvDataContext.length > 0;
  if (sources === "research" || sources === "combined") {
    if (hasPrivate) {
      const portfolioItems: string[] = [];

      // Studies (from the studies table — tracked research projects)
      studies.slice(0, 8).forEach(s => {
        const scoreStr = s.scores
          ? Object.entries(s.scores).slice(0, 4).map(([k, v]) => `${k}: ${v}%`).join(", ")
          : null;
        portfolioItems.push(
          `• [Study] ${s.title} (${s.status}${s.type ? ` / ${s.type}` : ""})${s.description ? ` — ${s.description.slice(0, 150)}` : ""}${scoreStr ? ` | Scores: ${scoreStr}` : ""}`
        );
      });

      // Client reports (completed research reports with verbatims, scores, etc.)
      clientReportContext.slice(0, 6).forEach(cr => {
        const lines = [`• [Report] "${cr.title}"${cr.studyType ? ` (${cr.studyType})` : ""}${cr.industry ? ` — ${cr.industry}` : ""}`];
        if (cr.description) lines.push(`  Description: ${cr.description.slice(0, 200)}`);
        if (cr.topIdeaLabel) lines.push(`  Top concept: "${cr.topIdeaLabel}" — IDEA score ${cr.topIdeaIdeaScore ?? "N/A"}${cr.topIdeaInterest != null ? `, ${cr.topIdeaInterest}% interest` : ""}`);
        if (cr.verbatim1) lines.push(`  Consumer verbatim: "${cr.verbatim1.slice(0, 200)}"`);
        if (cr.verbatim2) lines.push(`  Consumer verbatim: "${cr.verbatim2.slice(0, 200)}"`);
        portfolioItems.push(lines.join("\n"));
      });

      const portfolioBlock = portfolioItems.join("\n\n");

      const privateLines: string[] = [
        `Research portfolio (${portfolioItems.length} item${portfolioItems.length !== 1 ? "s" : ""} — treat all as the company's proprietary studies):\n${portfolioBlock}`,
      ];

      if (csvDataContext.length > 0) {
        const csvStr = formatCsvSummariesForContext(csvDataContext);
        privateLines.push(`Raw respondent data:\n${csvStr}`);
      }

      sections.push(`=== COMPANY DATA (strictly confidential — this client only) ===\n${privateLines.join("\n\n")}`);
    } else {
      sections.push(`=== COMPANY DATA ===\nNo proprietary studies or client reports found for this company. Do not fabricate data.`);
    }
  }

  if (conversationHistory.length > 0) {
    const historyStr = conversationHistory.slice(-8).map(m =>
      `${m.role === "user" ? "User" : "Assistant"}: ${m.content.slice(0, 300)}`
    ).join("\n");
    sections.push(`=== CONVERSATION HISTORY ===\n${historyStr}`);
  }

  sections.push(`=== CURRENT QUESTION ===\n${query}`);

  return sections.join("\n\n");
}

export async function streamRaResponse(opts: RaLlmOptions): Promise<{
  textStream: AsyncGenerator<string>;
  getUsage: () => { promptTokens: number; completionTokens: number; totalTokens: number } | null;
}> {
  const client = getOpenAIClient();

  const systemPrompt = buildSystemPrompt(opts);
  const userMessage = buildUserMessage(opts);

  let usage: { promptTokens: number; completionTokens: number; totalTokens: number } | null = null;

  const stream = await client.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: 1500,
    temperature: 0.7,
  });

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
