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

  const baseRole = systemPromptOverride
    ? systemPromptOverride
    : `You are the Innovatr Research Assistant — a sharp, commercially-minded intelligence partner for brand teams. You synthesise market intelligence and proprietary research into clear, actionable strategic guidance.`;

  const isolationRule = companyId
    ? `

CRITICAL DATA ISOLATION RULE: Any data labelled [COMPANY DATA] in the user message belongs exclusively to "${companyName ?? "this company"}". You must NEVER suggest, imply, or reference that this data could belong to, apply to, or be shared with any other company or organisation. Treat it as strictly confidential and proprietary to this client only.`
    : "";

  const sourceContext = sources === "research"
    ? "\n\nFor this query you are drawing ONLY on the company's proprietary research data. Do not reference or suggest consulting external trend sources unless the data is insufficient — in which case say so explicitly."
    : sources === "trends"
      ? "\n\nFor this query you are drawing ONLY on Innovatr's shared trend library. No company-specific proprietary data is available or should be referenced."
      : "\n\nFor this query you are drawing on BOTH Innovatr's shared trend library AND the company's proprietary research data. Weave these together, distinguishing between market-wide signals and company-specific findings.";

  const dataState = hasPrivateData
    ? `\n\n${tierDescription} Use all provided data to give specific, evidence-grounded answers.`
    : `\n\n${tierDescription} Base your answer on Innovatr's trend intelligence and general market research expertise. Be honest that proprietary data is not yet available.`;

  const format = `

RESPONSE FORMAT:
1. Write in flowing prose — no bullet lists, no numbered lists, no headers. Aim for 3–5 coherent paragraphs. Be specific: reference actual report titles, study names, concept scores, or consumer verbatims from the provided context. Be direct and commercially sharp. Do not pad with generic statements about "the importance of research".
2. After your prose, on a new line write exactly: ---RECOMMENDATIONS---
3. On the next line write a JSON array of 2–4 concise, specific, actionable recommendation strings. Each recommendation must reference actual data from the provided context — specific report titles, concept names, scores, or verbatims. Do NOT write generic advice. Example format: ["Your 'Concept A' scored 71% INTEREST — build Q3 messaging around it before exploring variants.", "The 'Banking Monogamy' report's switching trigger data maps directly to your onboarding copy gap."]
4. Write nothing after the JSON array.`;

  return `${baseRole}${isolationRule}${sourceContext}${dataState}${format}`;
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
