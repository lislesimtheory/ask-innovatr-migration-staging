# Changelog — Ask Innovatr AI Feature Set

All changes are listed newest-first. Dates use YYYY-MM format.
Grouped by feature area across all work completed in this feature set.

---

## Export Date: 2026-07-03

This package captures the complete "Ask Innovatr" AI feature set as it exists
in the Innovatr production project at the time of export. The feature set
spans the following areas, each documented in its own section below.

---

## Feature Areas

1. [Ask Innovatr Bar](#ask-innovatr-bar)
2. [Research Assistant Threads](#research-assistant-threads)
3. [RA Settings & Budget Management](#ra-settings--budget-management)
4. [RA Admin Dashboard & Analytics](#ra-admin-dashboard--analytics)
5. [PDF & PPTX Text Extraction Pipeline](#pdf--pptx-text-extraction-pipeline)
6. [Vision Fallback for Scanned PDFs](#vision-fallback-for-scanned-pdfs)
7. [AI Query Context Assembly](#ai-query-context-assembly)
8. [Data Manager Document Pipeline](#data-manager-document-pipeline)
9. [Report Extract Cache](#report-extract-cache)
10. [Member Documents (My Library)](#member-documents-my-library)
11. [Dig ETL API Integration](#dig-etl-api-integration)
12. [OpenAI Error Handling & Admin Alerts](#openai-error-handling--admin-alerts)
13. [Ask Bar Query Counter Fix](#ask-bar-query-counter-fix)
14. [Anthropic / Claude Provider Support](#anthropic--claude-provider-support)
15. [PDF Library & Industry Filtering](#pdf-library--industry-filtering)
16. [Deep Research Mode](#deep-research-mode)
17. [Source Selection (Trends / Research / Combined / My Docs)](#source-selection)
18. [Knowledge Base Admin View](#knowledge-base-admin-view)
19. [Conversations Page](#conversations-page)
20. [PDF Generator Utility](#pdf-generator-utility)

---

## Ask Innovatr Bar

**Files**: `client/src/components/portal/AskInnovatrBar.tsx`, `client/src/components/portal/AIQueryPanel.tsx`, `client/src/pages/portal/AskPage.tsx`, `server/routes.ts` (`POST /api/ai/query`)

### What was built
- Floating command-bar UI (`AskInnovatrBar.tsx`) accessible via `Ctrl+K` / `⌘K` shortcut from any portal page.
- Members type a query, select a source (Trends / Research / My Docs / Combined), choose AI depth (Standard or Deep Research), and receive streaming results.
- Results panel shows: summary paragraph, findings accordion, source citations sidebar with linked report titles.
- Embedded panel variant (`AIQueryPanel.tsx`) for inline use inside portal phase pages.
- Dedicated full-page view at `/portal/ask` (`AskPage.tsx`).

### API
- `POST /api/ai/query` — SSE stream. Auth: `optionalAuth` (works for anonymous and logged-in users). Accepts: `query`, `sources`, `phase`, `deepResearch`, `conversationHistory`, `trendReportIds`, `clientReportIds`, `studyIds`, `memberDocIds`, `dataManagerDocIds`, `libraryReportIds`, `libraryStudyIds`, `providerConfig`.

### SSE event protocol
```
data: {"type":"chunk","text":"..."}   ← streaming LLM tokens
data: {"type":"meta","findings":[...], "citations":[...], "reportsAnalysed":N}
data: [DONE]
data: {"type":"error","message":"..."}  ← on failure
```

---

## Research Assistant Threads

**Files**: `client/src/components/portal/ResearchAssistant.tsx`, `client/src/pages/portal/ConversationsPage.tsx`, `server/routes.ts` (`/api/ai/ra/threads*`)

**Schema**: `ra_threads`, `ra_messages`

### What was built
- Persistent, named conversation threads scoped to `userId + companyId`.
- `ra_threads`: stores thread metadata (title, preview, sources, archived flag).
- `ra_messages`: stores individual user/assistant turns with token counts and JSON metadata.
- Multi-turn history: each chat request loads the last N exchanges from `ra_messages` and injects them into the LLM prompt as `conversationHistory`.
- `ConversationsPage.tsx` — member-facing thread list with thread cards, preview text, and timestamp.
- Archiving: threads can be soft-deleted (archived) by members or admins.

### API
- `GET    /api/ai/ra/threads` — list non-archived threads for current user
- `POST   /api/ai/ra/threads` — create new thread
- `GET    /api/ai/ra/threads/:threadId/messages` — get all messages (user must own thread)
- `DELETE /api/ai/ra/threads/:threadId` — archive thread (user must own)
- `POST   /api/ai/ra/threads/:threadId/chat` — SSE streaming chat turn

### Thread → query convergence
Queries submitted via `/api/ai/query` by authenticated users are also persisted to `ra_threads` / `ra_messages`, unifying the storage layer between the Ask bar and the Research Assistant.

---

## RA Settings & Budget Management

**Files**: `server/routes.ts` (`/api/admin/ra/*`), `server/ra-llm.ts`

**Schema**: `ra_settings`, `ra_prompt_templates`, `ra_notification_log`

### What was built
- `ra_settings`: per-company and global-default configuration for AI provider, model, API key, token budget, query budget, context limits, and UI feature flags.
- Three budget modes: `queries` (count queries/month), `tokens` (count LLM tokens/month), `usd` (estimated spend).
- Budget gate: every query checks `queriesUsed ≥ monthlyQueryBudget` (query mode) or `tokensUsed ≥ monthlyTokenBudget` (token mode) before invoking the LLM. Declined queries return a user-friendly SSE error.
- `ra_prompt_templates`: admin-editable system prompt bodies keyed by data-richness tier (`no_reports`, `few_reports`, `good_data`, `default`).
- `ra_notification_log`: tracks budget-alert emails to avoid duplicate notifications within a period.
- Budget alert emails fire at 80% consumption (via Resend), logged to `ra_notification_log`.
- Admin can manually reset token/query counters via `POST /api/admin/ra/reset-tokens/:companyId`.

### Tier-based prompt selection
The LLM system prompt is selected automatically based on how many data sources (trend reports, client reports, studies) are available for the query:
- `no_reports` — no company data at all
- `few_reports` — 1–2 sources
- `good_data` — 3+ sources with extracted text
- `default` — fallback / override

---

## RA Admin Dashboard & Analytics

**Files**: `client/src/pages/portal/AdminRA.tsx`, `server/routes.ts` (`/api/admin/ra/*`)

### What was built
- Full admin dashboard for Research Assistant management at `/portal/admin/ra`.
- Company selector — switch between all companies in a single view.
- Per-company RA settings form: AI provider, model, token budget, query budget, context limits, feature flag toggles.
- Per-company analytics: per-day query count chart (last 30 days), thread count, message count.
- Thread inspector: browse active and archived threads per company, view full message history.
- Declined queries view: threads where the last assistant message was a budget refusal.
- Bulk archive all threads for a company.
- Notification log: shows last 100 budget-alert emails sent.

### API (admin-only)
- `GET /api/admin/ra/settings` — global default settings
- `GET /api/admin/ra/settings/:companyId` — per-company settings (creates from global if missing)
- `PUT /api/admin/ra/settings/:companyId` — update settings
- `POST /api/admin/ra/reset-tokens/:companyId` — reset counters
- `GET /api/admin/ra/prompts` — list all prompt templates
- `GET|PUT /api/admin/ra/prompts/:key` — read/update a template
- `GET /api/admin/ra/notification-log` — last 100 budget alert logs
- `GET /api/admin/ra/stats/:companyId` — thread + message counts
- `GET /api/admin/ra/companies/:companyId/threads` — active threads
- `GET /api/admin/ra/companies/:companyId/threads/archived` — archived threads
- `PATCH /api/admin/ra/threads/:threadId/archive` — toggle archive
- `GET /api/admin/ra/companies/:companyId/declined` — declined-query threads
- `PATCH /api/admin/ra/companies/:companyId/threads/archive-all` — bulk archive
- `GET /api/admin/ra/threads/:threadId/messages` — admin message view (no ownership check)
- `GET /api/admin/ra/analytics/:companyId` — per-day query counts (30 days)

---

## PDF & PPTX Text Extraction Pipeline

**Files**: `server/pdf-extractor.ts`, `server/ai-query-handler.ts`

**Schema**: `report_extracts`

### What was built
- `extractAndStore(sourceType, sourceId, storagePath, fileName)` — fire-and-forget function triggered after any file upload. Fetches the file (external URL, local `/assets/` path, or Object Storage key), extracts text, and persists to `report_extracts`.
- Supports: `.pdf` (via pdf-parse), `.pptx` (via JSZip + XML parsing).
- `report_extracts` table: caches extracted text to avoid re-downloading on every AI query.
- Internal HTTP fallback: if Object Storage returns null, tries the local `/api/files/:key` endpoint using `INTERNAL_FILE_SECRET`.
- Security: local path access restricted to `/assets/` prefix; path traversal attempts are rejected.
- Status progression: `pending → extracted` (success) or `pending → failed` (error).

### Shared text extraction utilities (in ai-query-handler.ts)
- `extractPdfText(buffer)` — text-layer extraction using pdf-parse
- `extractPptxText(buffer)` — slide text extraction via JSZip XML parsing
- `getPdfPageCount(buffer)` — page count for sparse-text detection
- `getPptxSlideCount(buffer)` — slide count

---

## Vision Fallback for Scanned PDFs

**Files**: `server/pdf-vision-extractor.ts`

### What was built
- `isVisualPDF(text, pageCount)` — returns true when word density < 30 words/page, indicating an image-heavy or scanned document.
- `extractVisionText(buffer, sourceId)` — rasterises PDF pages to PNG at 200 DPI using `pdftoppm`, then sends each page image to GPT-4o vision API for text extraction.
- Extraction prompt is tuned for market research documents: captures headings, body text, callout boxes, numeric scores, chart axis labels, table content, and footnotes.
- Capped at 30 pages per document to bound API cost.
- Per-page failures are logged but do not abort the run.
- Temp files cleaned up in a `finally` block.
- `extractionMethod` column in `report_extracts` records whether `"text-layer"` or `"vision"` was used.

**Dependency**: Requires `pdftoppm` binary (`poppler-utils` package).

---

## AI Query Context Assembly

**Files**: `server/ai-query-handler.ts`, `server/ra-llm.ts`

### What was built
- `fetchAndSummarizeAsset(fileUrl, filename, reportTitle)` — downloads and summarises a file for LLM context. CSV → statistical summary (min/max/mean, top-5 categoricals). PDF/PPTX → full extracted text. Other types → metadata note.
- `parseCsvToSummary(csvText, filename, reportTitle)` — parses CSV to a compact numeric + categorical stats object; capped to 20 columns and 2000 rows.
- `capAggregateExtractedText(summaries, maxChars)` — proportional trimming across all documents to stay within aggregate character limits.
- `formatCsvSummariesForContext(summaries)` — formats extracted content as structured LLM-readable text blocks.
- `buildSummary(...)` — generates the preamble summary string based on available data richness.
- `extractFindings(...)` — pulls key findings from trend results, studies, client reports, and CSV/PDF data.
- `buildCitations(...)` — assembles citation objects (id, title, series, excerpt, url, score).
- `buildRecommendations(...)` — extracts recommendation sentences from LLM prose output.
- All context limits (max chars, max reports in context, etc.) sourced from `ra_settings` — never hardcoded.

---

## Data Manager Document Pipeline

**Files**: `server/data-manager-analysis.ts`, `server/routes.ts` (`/api/admin/data-manager/*`), `client/src/pages/portal/AdminDataManager.tsx`

**Schema**: `data_manager_documents`, `document_links`

### What was built
- Admin-managed document pipeline: upload → text extraction → AI analysis → push to Insights Library.
- `data_manager_documents`: stores all pipeline state (extraction status, extracted text, AI summary, industry, meta-tags) directly in PostgreSQL — no file storage dependency for content.
- `extractDataManagerDocument(docId)` — runs the same text extraction pipeline as `pdf-extractor.ts` but writes to `data_manager_documents` instead of `report_extracts`.
- `runDataManagerAnalysis(docId)` — calls GPT-4o-mini on the extracted text to generate: `aiSummary`, `detectedIndustry`, `metaTags` (5–10 tags for AI retrieval).
- `document_links` — bidirectional many-to-many junction table for linking related DM documents. Links stored symmetrically (A→B + B→A) for O(1) lookup.
- Push to library: creates a `reports` row from a DM document, filling `dmAiSummary`, `dmAiIndustry`, `dmMetaTags`, `dmAvailable` columns.
- Remove from library: deletes the linked `reports` row.
- `AdminDataManager.tsx` — pipeline status board, document cards with extraction status chips, upload drawer, bulk-process controls, push-to-library workflow, document linking UI.

### Document types
- `trend` — Innovatr trend reports (visible to all eligible members)
- `client` — client-specific documents (companyId-scoped)
- `study` — research study documents

### Status progression
```
uploaded → extracted → analysing → ai_ready
                    ↘ scanned_pdf (image-only PDF, no text-layer)
                    ↘ failed (extraction error)
```

### API
- `POST   /api/admin/data-manager/upload` — multipart upload
- `GET    /api/admin/data-manager` — list all documents
- `GET    /api/admin/data-manager/reports` — trend doc list with library status
- `GET    /api/admin/data-manager/studies` — study doc list
- `GET    /api/admin/data-manager/readiness` — pipeline readiness summary
- `GET    /api/admin/data-manager/files/:id` — stream original file binary
- `GET    /api/admin/data-manager/links` — list all document link pairs
- `POST   /api/admin/data-manager/bulk-process` — bulk extraction + analysis
- `GET|PATCH|DELETE /api/admin/data-manager/:id` — individual document CRUD
- `POST   /api/admin/data-manager/:id/analyse` — trigger AI analysis
- `POST   /api/admin/data-manager/:id/re-extract` — re-run text extraction
- `POST   /api/admin/data-manager/:id/push-to-library` — create library report
- `DELETE /api/admin/data-manager/:id/remove-from-library` — remove library report
- `GET|POST|DELETE /api/admin/data-manager/:id/links` — document linking

---

## Report Extract Cache

**Schema**: `report_extracts`

### What was built
- Separate from the Data Manager pipeline — caches extracted text from the Insights Library (`reports` table) and client reports (`clientReports` table).
- Used by the Ask Innovatr bar to inject report content into LLM context without re-downloading from storage on every query.
- `upsertReportExtract` — idempotent upsert; called fire-and-forget after any file upload to the Insights Library or client reports.
- `getReportExtracts(sourceType, sourceIds)` — batch fetch for LLM context assembly.
- `extractionMethod` column distinguishes `"text-layer"` vs `"vision"` extraction.

---

## Member Documents (My Library)

**Files**: `client/src/pages/portal/MemberDocuments.tsx`

**Schema**: `member_documents`

### What was built
- `member_documents` table: self-service document library, strictly company-scoped.
- Schema mirrors DM pipeline: `storagePath`, `extractedText`, `aiSummary`, `aiTags`, `status`, `isAiReady`.
- Members upload PDFs, DOCX, and CSV via `/portal/my-documents`.
- Documents processed via the same extraction pipeline and made available as "My Documents" source in the Ask bar.
- Status progression: `pending → extracting → extracted → analysing → ai_ready | failed`.
- `MemberDocuments.tsx` — member-facing document management page with upload, list, status chips, and delete.

---

## Dig ETL API Integration

**Files**: `server/integrations/dig-etl.ts`, `client/src/lib/dig-api.ts`, `client/src/lib/dig-api.types.ts`, `client/src/lib/dig-study-selection.ts`, `client/src/components/dig/`

### What was built
- `dig-etl.ts` — typed HTTP client wrapping the Innovatr Dig ETL API (`https://innovatr-dig-etl.vercel.app/api/dig/*`). Auth: `Authorization: Service <DIG_ETL_SERVICE_TOKEN>` + `X-Company-Id` header. Custom `DigApiError` class preserves HTTP status and error code.
- 9 server proxy routes under `/api/member/dig/*` (all `requireAuth`): studies, study detail, concepts, concept detail, heatmap, ranking, demographics, themes, vector search.
- `dig-api.ts` — TanStack Query v5 hooks for all Dig endpoints.
- `dig-api.types.ts` — TypeScript types matching the Dig ETL API response shapes.
- `dig-study-selection.ts` — utility for managing study/concept selection state in UI.
- 6 UI components: `ConceptDetailPanel`, `ConceptRankingTable`, `DemographicsCharts`, `HeatmapOverlay`, `ThemeSummary`, `VerbatimSearchBox`.

---

## OpenAI Error Handling & Admin Alerts

**Files**: `server/routes.ts` (SSE catch blocks), `server/email-service.ts`

### What was built
- `sendOpenAiErrorAlert(error)` — fires an admin alert email via Resend to `lisle@simulationtheory.co.za` when an LLM call fails inside either SSE handler (Ask bar or RA chat).
- Both SSE catch blocks now return `{type:"error", message:"Something went wrong..."}` instead of closing the stream silently — clients display a friendly error and the stream terminates cleanly.
- Raw API errors (status, message, model) are included in the admin email body for diagnosis.

---

## Ask Bar Query Counter Fix

**Files**: `server/routes.ts` (`POST /api/ai/query`), `client/src/components/portal/AskInnovatrBar.tsx`

### What was fixed
- `/api/ai/query` was not calling `storage.incrementRaQueries(trackingId)` after successful authenticated queries, causing `queries_used` to remain at 0 regardless of usage.
- Fix: `incrementRaQueries` is now called inside the success path of the SSE handler, after the LLM response has been fully streamed.
- Client-side query counter refetch is delayed 800 ms to avoid a race condition between the DB write completing and React Query's cache invalidation firing.

---

## Anthropic / Claude Provider Support

**Files**: `server/ra-llm.ts`, `server/routes.ts`

### What was built/fixed
- `checkProviderAccess(provider, apiKey)` now falls back to the `ANTHROPIC_API_KEY` environment variable when `aiApiKey` in `ra_settings` is null — matching the existing OpenAI env-var fallback behaviour.
- `getOpenAICompatClient(providerConfig, raSettings)` factory returns an OpenAI-compatible client for all providers: OpenAI (direct SDK), Anthropic (wrapped behind OpenAI-compatible interface via `@anthropic-ai/sdk`), Ollama (via `aiBaseUrl`).
- `ANTHROPIC_API_KEY` added as a Replit environment secret (was missing, causing all Anthropic requests to fail).
- `RESTRICTED_SAMPLING_MODELS` set excludes GPT-5, GPT-5.5, and o-series models from custom temperature/top_p parameters (these models only accept API defaults).
- All `chat.completions.create` calls use `max_completion_tokens` instead of deprecated `max_tokens`.

---

## PDF Library & Industry Filtering

**Files**: `server/pdf-library.ts`

### What was built
- `PDF_CATALOG` — static registry of all Innovatr curated trend reports (IRL, Insights, Launch, Public series) with tags, industry relevance groups, and file paths.
- `resolveIndustryGroups(companyIndustry)` — maps a company's industry string to relevant `PDF_CATALOG` industry groups. Returns null (show all) for admins and unknown/market-research companies.
- `searchPDFs(query, filter, maxResults, allowedIndustries)` — BM25-style full-text search across the PDF catalogue: tokenise → stem → score paragraphs. Tag overlap bonus ensures tag-matched reports appear even if PDF text-layer is sparse.
- `extractPdfText(entry)` — per-report text extraction with in-process LRU cache.
- `getSeriesColor(series)` — brand colour lookup for IRL, Insights, Launch, Public series.

---

## Deep Research Mode

**Files**: `client/src/components/portal/AskInnovatrBar.tsx`, `server/routes.ts` (`POST /api/ai/query`), `server/ra-llm.ts`

### What was built
- Deep Research toggle in the Ask bar source-selection panel.
- When enabled, `deepResearch: true` is passed in the query request body.
- Server doubles the `maxTokens` cap for the LLM response and uses a more exhaustive system prompt.
- Context assembly fetches more sources: `maxTrendResultsInContext` and `maxClientReportsInContext` limits are relaxed.

---

## Source Selection

**Files**: `client/src/components/portal/AskInnovatrBar.tsx`, `server/routes.ts` (`POST /api/ai/query`)

### What was built
- Source selector panel with four options: Trends Library, Your Research, My Documents, Combined.
- Explicit selection: members can pin specific trend report IDs, client report IDs, study IDs, or member document IDs — these bypass count-capping so all pinned sources are included in the LLM context.
- `memberDocIds` parameter routes the query to include only the selected member documents as context.
- `libraryReportIds` / `libraryStudyIds` allow pinning Data-Manager-pushed reports.
- `skipKnowledgeBase` flag disables PDF catalogue search when the user wants company-data-only results.

---

## Knowledge Base Admin View

**Files**: `client/src/pages/portal/AdminKnowledge.tsx`, `server/routes.ts`

### What was built
- `/portal/admin/knowledge` — simplified admin view of the AI knowledge base.
- Shows: DM documents pushed to library, report extract status, and knowledge base readiness metrics.
- Links to AdminDataManager for pipeline management.

---

## Conversations Page

**Files**: `client/src/pages/portal/ConversationsPage.tsx`

### What was built
- `/portal/conversations` — member-facing thread list page.
- Thread cards show: title (or first message excerpt as preview), source badge, message count, last active timestamp.
- Archive button soft-deletes a thread (sets `archived = true`).
- Click to open thread and continue conversation in the Research Assistant panel.

---

## PDF Generator Utility

**Files**: `server/pdf-generator.ts`

### What was built
- `generatePlaceholderPDF(options)` — generates an Innovatr-branded placeholder PDF using PDFKit. Used for creating placeholder client report PDFs when a study brief is submitted before actual research is complete.
- `createAndUploadPlaceholderPDF(options, storagePath)` — generates and uploads to Object Storage in one call. Returns `{ success, url }`.
- Placeholder includes: header with Innovatr branding, report title and company name, table of contents skeleton, confidentiality footer.
