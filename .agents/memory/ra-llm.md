---
name: RA LLM integration
description: Research Assistant now uses a real OpenAI LLM; key architectural decisions and isolation rules for future work.
---

## Summary
The Research Assistant backend was replaced from template-based string concatenation to real OpenAI GPT-4o-mini streaming via `server/ra-llm.ts`.

## Key decisions

**Why:** The prior system used `buildSummary()` which produced contradictory output (e.g. "no study data" AND "drawing on 1 client report" simultaneously) because an early-stream was fired before client data loaded, and `tierKey` only counted `studies.length` not `clientReports.length`.

**Fix:** All data (trend PDFs + company private data) is now fetched concurrently, then fed to the LLM in one call before any tokens are streamed. No early partial stream.

## Data isolation rules (enforced in server/ra-llm.ts)
- Company-private data (`studies`, `clientReportContext`, `csvDataContext`) is labelled `[COMPANY DATA]` in the LLM prompt and the system message contains an explicit instruction that this data belongs only to the requesting company.
- Trend library excerpts are labelled `[INNOVATR TREND INTELLIGENCE]` — available to all companies.
- `companyId` is always taken from `req.user.companyId` (server-side session), never from the client request body.

## Token tracking
- Uses `stream_options: { include_usage: true }` to get real `usage.total_tokens` from the final OpenAI chunk.
- Falls back to word-count estimate only if OpenAI usage is not returned.
- Monthly budget auto-reset logic already existed in `storage.incrementRaTokens` — it checks `budgetResetAt < now` and resets on 1st of next month.

## Model
- `gpt-4o-mini` at temperature 0.7, max_tokens 1200.
- System prompt built from `systemPromptOverride` (admin-configurable) or a tier-aware default that counts BOTH `studies.length` AND `clientReports.length` for tier classification.

## What stayed
- `extractFindings`, `buildRecommendations`, `buildCitations` from `server/ai-query-handler.ts` are still used to build the structured sidebar panels (findings, recommendations, citations). Only the main summary text moved to LLM.
- The SSE event format (`token`, `meta`, `done`, `error`) is unchanged — client needed no changes.
