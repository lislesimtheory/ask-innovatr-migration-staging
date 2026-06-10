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

## RA member routes MUST use req.ownCompanyId, never req.user!.companyId
All 5 RA member routes (GET threads, POST threads, GET messages, DELETE thread, POST chat) must scope to `req.ownCompanyId` — the user's real company from the DB, never overridden by view-as mode. Using `req.user!.companyId` (which changes when an admin enters view-as mode) creates a critical mismatch: the thread list may be cached showing own-company threads, while messages/chat routes check against the view-as company, producing 404s and cross-company data leaks.

**Why:** When an admin is in view-as mode, `req.user!.companyId` becomes the client's company ID. A thread created before entering view-as belongs to the admin's own company, but the access check against the view-as company fails → 404. Worse: if the admin sends a message while in view-as mode, the new thread gets stamped with the client's company ID and appears in the client's thread list — a data isolation breach.

**How to apply:** Only use `req.ownCompanyId` in member RA routes. Admin-specific RA viewer routes (`/api/admin/ra/...`) can use `req.user!.companyId` or explicit companyId params since they already require `requireAdmin`.

## LLM token tracking — use OpenAI usage, not word estimates
Set `stream_options: { include_usage: true }` on the streaming call. The final chunk contains `chunk.usage.total_tokens`. Fall back to word-count estimate only if `usage` is null. This is the only way to get accurate token spend for budget enforcement.
