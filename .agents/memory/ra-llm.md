---
name: RA LLM integration
description: Durable principles for the Research Assistant LLM integration — data isolation, secret validation, and budget reset ordering.
---

## Validate provider secrets before committing to SSE
SSE responses (text/event-stream with flushHeaders) cannot send an HTTP error status once started. Any validation that must produce a clean HTTP 4xx/5xx (missing API key, feature disabled, rate limits) **must happen before** `res.flushHeaders()`. Pattern: check `process.env.OPENAI_API_KEY`, RA enabled flag, and budget limit all as JSON 4xx/5xx returns, then switch to SSE.

**Why:** If the key is missing and the error is caught after SSE starts, the client gets a 200 stream with an `{type:"error"}` event — not a clean HTTP error, breaking error handling in callers.

## Monthly budget reset must precede the 429 gate
The budget gating check (`tokensUsed >= monthlyTokenBudget`) must be done against reset-aware settings. Call `incrementRaTokens(companyId, 0)` (triggers the reset logic) before evaluating the 429 condition if `budgetResetAt < now`. Otherwise a company that ended last month over budget is incorrectly locked out at the start of the new month.

**How to apply:** At the top of the RA chat endpoint, after fetching `raSettings`: if `budgetResetAt < now`, call the reset helper, refresh `raSet`, then evaluate the budget gate.

## Client data isolation — never trust client input for companyId
`companyId` for scoping private studies and client reports must always come from `req.user.companyId` (server-side session), never from the request body or query params. The LLM prompt labels private data `[COMPANY DATA]` with the company name and contains an explicit isolation instruction.

## LLM token tracking — use OpenAI usage, not word estimates
Set `stream_options: { include_usage: true }` on the streaming call. The final chunk contains `chunk.usage.total_tokens`. Fall back to word-count estimate only if `usage` is null. This is the only way to get accurate token spend for budget enforcement.
