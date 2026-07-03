# Test Plan — Ask Innovatr AI Feature Set

Run these tests after completing the Step-by-Step integration guide.
Each test shows the action, expected result, and what a failure indicates.

---

## Environment Setup Checklist

Before running tests, confirm all of the following:

- [ ] `npm run db:push` completed without errors
- [ ] All 9 new DB tables exist (verified via SQL in Step 3 of the guide)
- [ ] `OPENAI_API_KEY` is set in environment secrets
- [ ] `ANTHROPIC_API_KEY` is set (required to test Claude-based RA)
- [ ] `DIG_ETL_SERVICE_TOKEN` is set (required to test Dig proxy routes)
- [ ] `INTERNAL_FILE_SECRET` is set
- [ ] Global `ra_settings` row exists (companyId = NULL) — seed from Step 8
- [ ] At least one PDF report file exists in `client/public/assets/reports/`
- [ ] Server starts without TypeScript errors (`npm run dev`)
- [ ] A test member user with a company exists in the DB

---

## 1. Schema Verification

### TC-001 — All 9 new tables exist

**Action**: Run against your PostgreSQL database:
```sql
SELECT table_name FROM information_schema.tables
WHERE table_name IN (
  'ra_threads','ra_messages','ra_settings','ra_prompt_templates',
  'ra_notification_log','report_extracts','data_manager_documents',
  'member_documents','document_links'
);
```
**Expected**: Exactly 9 rows returned.
**Failure**: Run `npm run db:push` and re-check for Drizzle migration errors.

### TC-002 — Global RA settings row exists

**Action**: `SELECT * FROM ra_settings WHERE company_id IS NULL;`
**Expected**: 1 row with `is_enabled = true`, non-null `ai_provider` and `ai_model`.
**Failure**: Re-run the seed SQL from Step 8 of the guide.

### TC-003 — reports table has new DM columns

**Action**: `SELECT dm_available, dm_analysed_at, dm_ai_summary FROM reports LIMIT 1;`
**Expected**: Query executes without error (columns exist). Values may be null for existing rows.
**Failure**: The `dmAvailable` etc. columns weren't added to the `reports` table definition — revisit Step 3.

---

## 2. Ask Innovatr Bar — Anonymous User

### TC-004 — Anonymous user can submit a query

**Action**: Without logging in, open the Ask Innovatr bar (`Ctrl+K` or click the floating button). Type `"What are the latest snacking trends?"` and press Enter.

**Expected**:
- SSE stream opens within 2 seconds (no hang).
- Text chunks appear progressively in the response panel.
- A summary paragraph and at least one finding card are rendered.
- Citations panel shows ≥1 source from the PDF catalogue.
- `[DONE]` SSE event closes the stream cleanly.

**Failure**:
- No chunks → check server console for LLM errors; verify `OPENAI_API_KEY`.
- 429 "Budget Exhausted" → `queries_used ≥ non_member_query_limit` in `ra_settings`.
- 500 error → check server logs for import errors in `ra-llm.ts` or `ai-query-handler.ts`.

### TC-005 — Query counter increments for anonymous users

**Action**: Submit a query as an anonymous user. Then check the DB:
```sql
SELECT queries_used FROM ra_settings WHERE company_id IS NULL;
```
**Expected**: Value increments by 1 after each successful query.
**Failure**: `incrementRaQueries` not called in the route handler, or the 800 ms delayed refetch is missing.

### TC-006 — Deep Research toggle produces a longer response

**Action**: Submit the same query twice — once in Standard mode, once with Deep Research enabled (look for the toggle in the Ask bar source/depth panel).

**Expected**: Deep Research response is notably more detailed and cites more sources. Server logs show `deepResearch: true` was passed to the LLM handler.

**Failure**: Deep Research flag not being passed from client to server, or LLM handler not adjusting token budget / system prompt for deep research.

---

## 3. Ask Innovatr Bar — Authenticated Member

### TC-007 — Authenticated member query runs and persists to DB

**Action**: Log in as a member with a company. Submit a query.

**Expected**:
- Same SSE streaming behaviour as TC-004.
- A new row appears in `ra_threads` for this user.
- `ra_messages` contains 2 rows for the thread: one `role='user'`, one `role='assistant'`.
- `ra_settings.queries_used` (company-specific row) increments by 1.

```sql
SELECT * FROM ra_threads WHERE user_id = '<member-user-id>' ORDER BY created_at DESC LIMIT 1;
SELECT role, LEFT(content, 100) FROM ra_messages WHERE thread_id = '<thread-id>';
```

### TC-008 — Budget gate blocks queries when limit is reached

**Action**:
1. Set `queries_used = monthly_query_budget` for a company:
   ```sql
   UPDATE ra_settings SET queries_used = monthly_query_budget WHERE company_id = '<id>';
   ```
2. Submit a query as a member of that company.

**Expected**: SSE stream returns `{type:"error", message:"...budget..."}` event. No new thread is created. The member sees a friendly budget-exhausted message, not a blank screen.

**After**: Reset via `POST /api/admin/ra/reset-tokens/:companyId`.

### TC-009 — My Documents source passes member-doc context to LLM

**Action**:
1. Upload a PDF via the Member Documents page (`/portal/my-documents`).
2. Wait for extraction to complete (`status = 'ai_ready'`).
3. Submit an Ask bar query with source set to include "My Documents".
4. Ask something specific to the uploaded document's content.

**Expected**: LLM response references content from the uploaded document. Server logs show `memberDocIds` populated with the document ID.

**Failure**: Member documents not being fetched, or source selection not passing `memberDocIds` in the request body.

---

## 4. Research Assistant — Conversation Threads

### TC-010 — Create a new RA thread

**Action**: Log in as a member. Navigate to `/portal/conversations` or start a new conversation from the Research Assistant panel. Start a new conversation.

**Expected**:
- `POST /api/ai/ra/threads` returns 201 with a thread object (`id`, `sources`, `createdAt`).
- Thread appears in the thread list sidebar immediately.

### TC-011 — Chat turn streams and saves messages

**Action**: In an existing thread, send a message.

**Expected**:
- `POST /api/ai/ra/threads/:threadId/chat` streams SSE chunks.
- After stream completes, `GET /api/ai/ra/threads/:threadId/messages` returns 2 new messages (user + assistant).
- Thread `preview` is updated in `ra_threads`.
- Thread appears updated in the conversation list.

### TC-012 — Thread history is included in subsequent turns

**Action**: In an existing thread with 2+ exchanges, ask a follow-up question that references the earlier conversation (e.g. "Based on the snacking insight you mentioned...").

**Expected**: AI response demonstrates awareness of prior turns — it references specific points from the previous exchange. History is NOT reset between turns.

**Failure**: `conversationHistory` not being built from `ra_messages` before the LLM call in the chat handler.

### TC-013 — Archive and restore a thread

**Action**: Call `DELETE /api/ai/ra/threads/:threadId` (or use the UI archive control). Then check the thread list.

**Expected**: Thread no longer appears in `GET /api/ai/ra/threads`. `archived = true` in the DB. The thread is still visible in the admin archived view.

### TC-014 — Per-message token count is tracked

**Action**: After a successful chat turn, query:
```sql
SELECT role, token_count FROM ra_messages WHERE thread_id = '<id>' ORDER BY created_at;
```
**Expected**: Assistant message has a non-null, non-zero `token_count`.

**Failure**: Token tracking not enabled — check that the LLM response's `usage.total_tokens` is being persisted to `ra_messages.token_count`.

---

## 5. Admin Research Assistant

### TC-015 — Read global RA settings

**Action**: As admin, `GET /api/admin/ra/settings`.

**Expected**: 200 with settings object where `companyId` is null.

### TC-016 — Update per-company AI provider to Anthropic

**Action**: `PUT /api/admin/ra/settings/:companyId` with:
```json
{ "aiProvider": "anthropic", "aiModel": "claude-sonnet-4-5" }
```

**Expected**: 200. Submit a query as a member of that company. Server logs should confirm Anthropic SDK is used (not OpenAI). Response comes from Claude.

### TC-017 — Reset token and query counters

**Action**: `POST /api/admin/ra/reset-tokens/:companyId`.

**Expected**: `SELECT queries_used, tokens_used FROM ra_settings WHERE company_id = '<id>'` returns both as 0.

### TC-018 — Edit prompt template

**Action**:
1. `GET /api/admin/ra/prompts/default` to read current body.
2. Append ` [TEST MARKER]` to the body.
3. `PUT /api/admin/ra/prompts/default` with modified body.
4. Submit a query from a member of a data-rich company.

**Expected**: The assistant's response includes or is shaped by the modified system prompt. The test marker may not appear verbatim, but the response tone/framing should reflect the change.

### TC-019 — Admin declined-query log is populated

**Action**:
1. Set `queries_used = monthly_query_budget` for a company (budget exhausted).
2. Submit a query as a member of that company (it will be declined).
3. `GET /api/admin/ra/companies/:companyId/declined`.

**Expected**: The declined thread appears in the response. The last message has role `assistant` and content indicating a budget refusal.

**Failure**: Declined query threads not being stored or the "declined" query logic not flagging threads correctly.

### TC-020 — Token budget alert email is sent at 80%

**Action**: Set `tokens_used` to 80% of `monthly_token_budget` for a company, then submit a query that uses additional tokens.

**Expected**: An alert email is dispatched via Resend to the admin email address. A new row appears in `ra_notification_log`.

```sql
SELECT * FROM ra_notification_log ORDER BY sent_at DESC LIMIT 3;
```

**Note**: This may require adjusting the alert threshold or seeding specific token counts. Check server logs for `[ra] Sending budget alert email`.

---

## 6. Data Manager Pipeline

### TC-021 — Upload a PDF document

**Action**: As admin, `POST /api/admin/data-manager/upload` (multipart, field `file`, with `docType=trend`).

**Expected**:
- 201 with document object (`extractionStatus: "uploaded"`).
- Within ~30 seconds: `GET /api/admin/data-manager/:id` shows `extractionStatus: "extracted"`, `wordCount > 0`, and non-null `extractedText`.

**Failure**: Status stuck at `"uploaded"` — check server logs for extraction errors; ensure `pdf-extractor.ts` import paths are correct.

### TC-022 — AI analysis enriches a document

**Action**: `POST /api/admin/data-manager/:id/analyse` on an `extracted` document.

**Expected**:
- Status transitions: `extracted → analysing → ai_ready`.
- `aiSummary`, `detectedIndustry`, and `metaTags` (≥3 tags) are populated.
- `aiReady = true`.

**Failure**: `OPENAI_API_KEY` not set, or GPT-4o-mini returning malformed JSON — check server logs from `data-manager-analysis.ts`.

### TC-023 — Push DM document to Insights Library

**Action**: `POST /api/admin/data-manager/:id/push-to-library` on an `ai_ready` document.

**Expected**:
- 200 with `pushedToLibrary: true` and `pushedReportId`.
- A new row exists in `reports` with `dmAvailable = true`.

### TC-024 — Remove from library

**Action**: `DELETE /api/admin/data-manager/:id/remove-from-library`.

**Expected**: The `reports` row is deleted. `pushedToLibrary` reverts to `false`. `pushedReportId` is null.

### TC-025 — Download original uploaded file

**Action**: `GET /api/admin/data-manager/files/:id` as admin.

**Expected**: Response streams the original file with the correct `Content-Type` header (e.g. `application/pdf`). File opens correctly when downloaded.

**Failure**: File not found in storage — check `storageKey` column in `data_manager_documents`.

### TC-026 — Document links (bidirectional)

**Action**:
1. `POST /api/admin/data-manager/docA-id/links` with `{ targetDocId: "docB-id" }`.
2. `GET /api/admin/data-manager/docA-id/links` and `GET /api/admin/data-manager/docB-id/links`.

**Expected**: Both docs show the other in their links list (symmetric). `document_links` table has 2 rows (A→B and B→A).

3. `DELETE /api/admin/data-manager/docA-id/links/docB-id`.

**Expected**: Both link directions are removed.

### TC-027 — Bulk process multiple documents

**Action**: `POST /api/admin/data-manager/bulk-process` with `{ ids: ["id1", "id2"] }`.

**Expected**: Both documents advance through the extraction + AI analysis pipeline. After 30–60 seconds, both have `extractionStatus: "ai_ready"`.

---

## 7. Dig ETL Proxy

### TC-028 — List Dig studies

**Action**: As an authenticated member (company must have Dig data), `GET /api/member/dig/studies`.

**Expected**: 200 with `{ studies: [...] }` — at least one study.

**Failure**:
- 500 "DIG_ETL_SERVICE_TOKEN is not set" → add the secret.
- 401 from Dig API → verify the token value.

### TC-029 — Vector search

**Action**: `POST /api/member/dig/search` with `{ query: "price sensitivity", limit: 5 }`.

**Expected**: 200 with `{ results: [...] }` containing relevant verbatim snippets scored by relevance.

---

## 8. Error Handling and Security

### TC-030 — Invalid OpenAI key triggers admin alert email

**Action**:
1. Temporarily change `OPENAI_API_KEY` to an invalid value.
2. Submit an Ask bar query.

**Expected**:
- SSE returns `{type:"error", message:"Something went wrong..."}` (user-friendly, not the raw API error).
- An alert email is dispatched to the admin address via Resend.
- Server logs show the raw API error.

**After**: Restore `OPENAI_API_KEY` to the correct value.

### TC-031 — Non-existent thread returns 404

**Action**: `GET /api/ai/ra/threads/non-existent-id/messages`

**Expected**: 404 response, not 500.

### TC-032 — Cross-company thread access is blocked

**Action**: Log in as Member A. Retrieve Member B's thread ID from the DB. Call `GET /api/ai/ra/threads/:memberBThreadId/messages`.

**Expected**: 403 or 404 response. The route must verify `thread.userId === req.user.id`.

**Failure**: Thread returned without ownership check — this is a cross-company data leak.

### TC-033 — Anonymous user cannot access member-only routes

**Action**: Without a session cookie, call `POST /api/ai/ra/threads`.

**Expected**: 401 response. `requireAuth` middleware blocks the request.

---

## 9. UI Smoke Tests

### TC-034 — AskInnovatrBar renders and accepts input

**Action**: Navigate to any portal page. Press `Ctrl+K` (or `⌘K`).

**Expected**: Bar opens, text input is focused, source selector is visible. No React errors in browser console.

### TC-035 — Conversations page lists threads

**Action**: Navigate to `/portal/conversations` as a member who has submitted at least one query.

**Expected**: Thread list renders with at least one thread card showing the preview text and timestamp.

### TC-036 — Member Documents page renders

**Action**: Navigate to `/portal/my-documents` as a member.

**Expected**: Page loads with an upload button and an empty or populated document list.

### TC-037 — AdminRA page loads with settings form

**Action**: Log in as admin. Navigate to `/portal/admin/ra`.

**Expected**: Page loads with company selector, RA settings form (AI provider, model, token budget), analytics chart, and thread list tab.

### TC-038 — AdminDataManager pipeline board loads

**Action**: Log in as admin. Navigate to `/portal/admin/data-manager`.

**Expected**: Page loads with upload button, document pipeline board (showing documents by status), and bulk-process controls.

---

## Test Completion Checklist

| Group | Tests | Pass | Fail | Skip |
|---|---|---|---|---|
| Schema | TC-001 – TC-003 | | | |
| Ask Bar (anon) | TC-004 – TC-006 | | | |
| Ask Bar (member) | TC-007 – TC-009 | | | |
| RA Threads | TC-010 – TC-014 | | | |
| Admin RA | TC-015 – TC-020 | | | |
| Data Manager | TC-021 – TC-027 | | | |
| Dig Proxy | TC-028 – TC-029 | | | |
| Error / Security | TC-030 – TC-033 | | | |
| UI Smoke | TC-034 – TC-038 | | | |

All tests must pass (or have documented exceptions) before deploying to production.
