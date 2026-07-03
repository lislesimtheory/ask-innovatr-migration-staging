# Test Plan — Ask Innovatr AI Feature Set

Run these tests after completing the Step-by-Step integration guide.
Each scenario shows the action to take, the expected result, and what
failure tells you.

---

## Environment Setup

Before running tests, confirm:

- [ ] `npm run db:push` completed without errors
- [ ] All nine new DB tables exist (see Step 2 of the guide)
- [ ] `OPENAI_API_KEY` is set in environment secrets
- [ ] `ANTHROPIC_API_KEY` is set (if testing Claude)
- [ ] Global `ra_settings` row exists (companyId = NULL)
- [ ] At least one PDF report file exists in `client/public/assets/reports/`
- [ ] Server starts without TypeScript errors (`npm run dev`)

---

## 1. Schema Verification

### TC-001 — Tables exist

**Action**: Run the following SQL against your database:
```sql
SELECT table_name FROM information_schema.tables
WHERE table_name IN (
  'ra_threads', 'ra_messages', 'ra_settings', 'ra_prompt_templates',
  'ra_notification_log', 'report_extracts', 'data_manager_documents',
  'member_documents', 'document_links'
);
```
**Expected**: 9 rows returned.
**Failure**: Run `npm run db:push` and check for migration errors.

### TC-002 — Global RA settings row exists

**Action**: `SELECT * FROM ra_settings WHERE company_id IS NULL;`
**Expected**: 1 row with `is_enabled = true`, a non-null `ai_provider`.
**Failure**: Re-run the seed SQL from Step 7 of the guide.

---

## 2. Ask Innovatr Bar — Anonymous Query

### TC-003 — Anonymous user can submit a query

**Action**: Without logging in, navigate to the homepage or portal.
Open the Ask Innovatr bar (floating button or `Ctrl+K` shortcut).
Type "What are the latest snacking trends?" and press Enter.

**Expected**:
- SSE stream opens immediately (no hang).
- Text chunks appear progressively in the response panel.
- A summary paragraph and at least one finding card are rendered.
- Citations panel shows ≥1 source from the PDF catalogue.
- `[DONE]` SSE event closes the stream cleanly.

**Failure**:
- No chunks → check server console for LLM errors; verify `OPENAI_API_KEY`.
- 429 Budget Exhausted → check `ra_settings.queries_used` vs `non_member_query_limit`.
- 500 error → check server logs for import errors in `ra-llm.ts`.

### TC-004 — Query counter increments for anonymous users

**Action**: Submit a query as an anonymous user.
**Expected**: `ra_settings.queries_used` (for the global row) increments by 1.
**Check**: `SELECT queries_used FROM ra_settings WHERE company_id IS NULL;`

---

## 3. Ask Innovatr Bar — Authenticated Member Query

### TC-005 — Authenticated member query runs and persists

**Action**: Log in as a member with a company. Submit a query.

**Expected**:
- Same streaming behaviour as TC-003.
- A new row appears in `ra_threads` for this user.
- `ra_messages` contains 2 rows for the thread: one `role='user'`, one `role='assistant'`.
- `ra_settings.queries_used` (company-specific or global) increments by 1.

**Failure**:
- No thread saved → check that the route calls `storage.createRaThread` and `storage.createRaMessage`.
- Counter not incrementing → check the 800 ms delayed refetch and `incrementRaQueries`.

### TC-006 — Budget gate blocks queries when limit reached

**Action**: Set `queries_used = monthly_query_budget` in `ra_settings` for a company, then submit a query as a member of that company.

**Expected**: SSE stream returns `{type:"error", message:"...budget..."}` event. No new thread is created.

**Action after**: Reset with `POST /api/admin/ra/reset-tokens/:companyId`.

---

## 4. Research Assistant — Conversation Threads

### TC-007 — Create a new RA thread

**Action**: Log in as a member. Navigate to `/portal/ask` or open the Research Assistant panel. Start a new conversation.

**Expected**:
- `POST /api/ai/ra/threads` returns 201 with a thread object.
- Thread appears in the thread list sidebar.

### TC-008 — Chat turn streams and saves messages

**Action**: In an existing thread, send a message.

**Expected**:
- `POST /api/ai/ra/threads/:threadId/chat` streams SSE response.
- After stream completes, `GET /api/ai/ra/threads/:threadId/messages` returns 2 new messages (user + assistant).
- Thread `preview` is updated to the first ~100 chars of the assistant response.

### TC-009 — Thread history is included in subsequent turns

**Action**: In an existing thread with 2+ exchanges, send a follow-up question that references the earlier conversation (e.g. "Based on what you just told me...").

**Expected**: The AI response demonstrates awareness of prior turns, not a cold start.

### TC-010 — Archive a thread

**Action**: Call `DELETE /api/ai/ra/threads/:threadId` (or use the UI archive button).

**Expected**: Thread no longer appears in `GET /api/ai/ra/threads`. `archived = true` in the DB.

---

## 5. Admin RA Settings

### TC-011 — Read global RA settings

**Action**: As an admin, call `GET /api/admin/ra/settings`.

**Expected**: 200 with `companyId: null` settings object.

### TC-012 — Update per-company AI provider

**Action**: `PUT /api/admin/ra/settings/:companyId` with body `{ aiProvider: "anthropic", aiModel: "claude-sonnet-4-5" }`.

**Expected**: 200. Subsequent query from that company's member uses Anthropic.
Verify by checking server logs for `[ra-llm] Using Anthropic` (or similar).

### TC-013 — Reset token/query counters

**Action**: `POST /api/admin/ra/reset-tokens/:companyId`.

**Expected**: `queries_used` and `tokens_used` both reset to 0 in `ra_settings`.

### TC-014 — Edit prompt template

**Action**: `GET /api/admin/ra/prompts/default`, then `PUT /api/admin/ra/prompts/default` with a modified `body`.

**Expected**: Next query from a member uses the updated system prompt. Verify in server logs or by the tone/content of the AI response.

---

## 6. Data Manager Pipeline

### TC-015 — Upload a PDF document

**Action**: As an admin, call `POST /api/admin/data-manager/upload` with a multipart PDF file and `docType=trend`.

**Expected**:
- 201 response with a document object (`id`, `extractionStatus: "uploaded"`).
- Within a few seconds, `extractionStatus` advances to `"extracted"`.
- `GET /api/admin/data-manager/:id` shows non-null `extractedText` and `wordCount > 0`.

**Failure**:
- Status stuck at `"uploaded"` → check server logs for extraction errors.
- `extractedText` is null → document may be image-only (scanned PDF). Trigger vision fallback via `POST /api/admin/data-manager/:id/re-extract` if `pdftoppm` is installed.

### TC-016 — AI analysis on an extracted document

**Action**: `POST /api/admin/data-manager/:id/analyse` on a document with `extractionStatus = "extracted"`.

**Expected**:
- Status advances `extracted → analysing → ai_ready`.
- `aiSummary`, `detectedIndustry`, and `metaTags` are populated.

**Failure**: Check that `OPENAI_API_KEY` is set. AI analysis uses GPT-4o-mini.

### TC-017 — Push DM document to Insights Library

**Action**: `POST /api/admin/data-manager/:id/push-to-library` on an `ai_ready` document.

**Expected**:
- 200 response with `pushedToLibrary: true` and a `pushedReportId`.
- A new row exists in the `reports` table with `dmAvailable = true`.
- The report appears in the Insights Library for eligible members.

### TC-018 — Remove from library

**Action**: `DELETE /api/admin/data-manager/:id/remove-from-library`.

**Expected**: The `reports` row is deleted. `pushedToLibrary` returns to `false`.

### TC-019 — Document links

**Action**: `POST /api/admin/data-manager/:id/links` with `{ targetDocId: "..." }`.

**Expected**: A link row appears in `document_links`. `GET /api/admin/data-manager/:id/links` returns the linked document. Deleting the link removes both directions.

### TC-020 — Bulk process

**Action**: `POST /api/admin/data-manager/bulk-process` with `{ ids: ["id1","id2"] }`.

**Expected**: Both documents are processed in parallel. Check individual document status after 10–30 seconds.

---

## 7. Dig ETL Proxy

### TC-021 — List Dig studies

**Action**: As an authenticated member whose company has Dig data, call `GET /api/member/dig/studies`.

**Expected**: 200 with `{ studies: [...] }`.

**Failure**:
- 500 "DIG_ETL_SERVICE_TOKEN is not set" → add the secret.
- 401 from Dig API → check the token value.
- 404 → the company has no Dig studies yet.

### TC-022 — Vector search

**Action**: `POST /api/member/dig/search` with `{ query: "price sensitivity", limit: 5 }`.

**Expected**: 200 with `{ results: [...] }` containing relevant verbatim excerpts.

---

## 8. Error Handling

### TC-023 — Invalid OpenAI key triggers alert email

**Action**: Temporarily set `OPENAI_API_KEY` to an invalid value. Submit a query.

**Expected**:
- SSE returns `{type:"error", message:"Something went wrong..."}` (user-friendly).
- An alert email is sent to the configured admin address via Resend.
- Server logs show the raw API error.

**Restore**: Reset `OPENAI_API_KEY` to the correct value afterward.

### TC-024 — Non-existent thread returns 404

**Action**: `GET /api/ai/ra/threads/nonexistent-id/messages`.

**Expected**: 404 response, not 500.

### TC-025 — Accessing another user's thread

**Action**: Log in as Member A. Try to access a thread belonging to Member B via `GET /api/ai/ra/threads/:threadId/messages`.

**Expected**: 403 or 404 response. The route must verify thread ownership against `req.user.id`.

---

## 9. UI Smoke Tests

### TC-026 — AskInnovatrBar renders without errors

**Action**: Navigate to any portal page. Open the Ask bar.

**Expected**: Bar opens, input is focused, source selector is visible. No React errors in browser console.

### TC-027 — AdminRA page loads

**Action**: Log in as admin. Navigate to `/portal/admin` → RA Settings tab (or `/portal/admin/ra`).

**Expected**: Page loads with company selector, settings form, analytics chart, and thread list.

### TC-028 — AdminDataManager page loads

**Action**: Log in as admin. Navigate to `/portal/admin/data-manager`.

**Expected**: Page loads with upload button, document list/pipeline board, and status chips.

---

## Test Completion Checklist

| Group | Tests | Pass | Fail | Skip |
|---|---|---|---|---|
| Schema | TC-001 – TC-002 | | | |
| Ask Bar (anon) | TC-003 – TC-004 | | | |
| Ask Bar (member) | TC-005 – TC-006 | | | |
| RA Threads | TC-007 – TC-010 | | | |
| Admin RA | TC-011 – TC-014 | | | |
| Data Manager | TC-015 – TC-020 | | | |
| Dig Proxy | TC-021 – TC-022 | | | |
| Error Handling | TC-023 – TC-025 | | | |
| UI Smoke | TC-026 – TC-028 | | | |

All tests must pass before deploying to production.
