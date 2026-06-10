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

## RA chat route: TWO companyId variables, different purposes
The `/api/ai/ra/threads/:threadId/chat` route requires two separate company ID values:
- **`ownCompanyId` = `req.ownCompanyId`** — used ONLY for the thread ownership check. Never overridden by view-as mode. Prevents admins from accidentally stamping threads as belonging to a client company.
- **`activeCompanyId` = `req.user!.companyId`** — used for ALL data fetching: client reports, studies, company name, RA settings/budget, token tracking, and the LLM context passed to `streamRaResponse`. Respects view-as mode so admins see the client company's data when reviewing as that company.

**Why:** Using `req.ownCompanyId` for data fetching (which was done to fix thread leaks) broke client report injection — admins (Simulation Theory, no reports) always got "no data found" instead of the client's reports. Using `req.user!.companyId` for ownership caused cross-company thread leaks (threads stamped as client threads). These two concerns must be split.

**How to apply:** In the chat route only — use `ownCompanyId` for the `allowed` check, `activeCompanyId` for everything else. Thread list/create/delete routes still use `req.ownCompanyId` exclusively (no data fetching needed there).

## LLM token tracking — use OpenAI usage, not word estimates
Set `stream_options: { include_usage: true }` on the streaming call. The final chunk contains `chunk.usage.total_tokens`. Fall back to word-count estimate only if `usage` is null. This is the only way to get accurate token spend for budget enforcement.
