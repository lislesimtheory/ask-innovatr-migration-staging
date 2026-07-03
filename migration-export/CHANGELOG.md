# Changelog — Ask Innovatr AI Feature Set

All changes are listed newest-first. Dates are in YYYY-MM-DD format.

---

## [Unreleased] — Migration Export Package

This package captures the complete "Ask Innovatr" AI feature set as it existed
in the Innovatr production project on **2026-07-03** at the time of export.

---

## 2026-07-03 — Migration Export Created

### Summary
Self-contained export package created for applying the Ask Innovatr feature
set to a fresh Innovatr project. Includes all server modules, client pages,
components, type definitions, schema additions, route documentation, this
changelog, a step-by-step guide, and a test plan.

---

## 2026-07 — OpenAI Error Handling & Admin Alerting

### Added
- `sendOpenAiErrorAlert` function in `email-service.ts` — fires an admin
  alert email to `lisle@simulationtheory.co.za` whenever an LLM call fails
  inside the Ask Innovatr SSE handler or the Research Assistant SSE handler.
- Both SSE catch blocks now return a user-friendly error message via
  `data: {type:"error", message:"..."}` SSE event instead of closing the
  stream silently.

### Fixed
- LLM provider errors no longer result in a hanging SSE connection on the
  client side.

---

## 2026-07 — Ask Bar Query Counter

### Fixed
- `/api/ai/query` now calls `storage.incrementRaQueries(trackingId)` after
  each successful authenticated query, correctly tracking usage against the
  `ra_settings.queries_used` column.
- Client-side query counter refetch is delayed 800 ms to avoid a race
  condition between the counter DB write completing and the React Query
  cache invalidation firing.

---

## 2026-07 — Anthropic / Claude Support

### Fixed
- `ANTHROPIC_API_KEY` was not set as a Replit environment secret, causing
  `checkProviderAccess` to return false for all Anthropic provider requests.
  Added the secret; all RA settings rows with `ai_provider = "anthropic"`
  now resolve correctly.
- `checkProviderAccess` in `ra-llm.ts` now falls back to the server-level
  `ANTHROPIC_API_KEY` environment variable when `aiApiKey` in `ra_settings`
  is null, matching the existing OpenAI fallback behaviour.

---

## 2026-06 — Research Assistant (RA) Conversation Threads

### Added
- `ra_threads` table: persistent conversation threads scoped to userId +
  companyId.
- `ra_messages` table: individual user/assistant turns within a thread,
  storing token counts and JSON metadata (citations, findings).
- `POST /api/ai/ra/threads/:threadId/chat` — SSE streaming chat endpoint
  that loads thread history from `ra_messages`, injects company context, and
  saves the response.
- Thread list and message history endpoints under `/api/ai/ra/threads`.
- Admin thread management routes under `/api/admin/ra/companies/:companyId/threads`.
- `ConversationsPage.tsx` — member-facing thread list page.

### Changed
- `/api/ai/query` now also persists its response into `ra_threads` /
  `ra_messages` when the user is authenticated, unifying the storage layer.

---

## 2026-06 — RA Settings & Budget Management

### Added
- `ra_settings` table: per-company and global defaults for AI provider,
  model, token budget, query budget, context limits, and UI feature flags.
- `ra_prompt_templates` table: admin-editable system prompt bodies keyed by
  data-richness tier (`no_reports`, `few_reports`, `good_data`, `default`).
- `ra_notification_log` table: tracks budget-alert emails sent to avoid
  duplicate notifications.
- `GET/PUT /api/admin/ra/settings/:companyId` — admin UI for editing per-company RA config.
- `POST /api/admin/ra/reset-tokens/:companyId` — manual budget reset.
- `GET/PUT /api/admin/ra/prompts/:key` — admin-editable prompt templates.
- `AdminRA.tsx` — full admin dashboard for RA settings, analytics, and
  thread inspection with per-company views.

### Changed
- LLM provider selection now reads from `ra_settings` rather than being
  hardcoded to OpenAI. Supports OpenAI, Anthropic, and Ollama.
- Monthly budget gate checks `queriesUsed` vs `monthlyQueryBudget` (query
  mode) or `tokensUsed` vs `monthlyTokenBudget` (token mode) before
  allowing any LLM call.
- `getOpenAICompatClient` factory in `ra-llm.ts` returns an OpenAI-compatible
  client for all three providers (Anthropic uses its own SDK internally,
  wrapped behind the same interface).

---

## 2026-06 — Data Manager Document Pipeline

### Added
- `data_manager_documents` table: upload → extraction → AI analysis → library
  push pipeline for admin-managed documents (trend reports, client studies).
- `document_links` junction table: bidirectional links between DM documents.
- `report_extracts` table: extracted text cache for Insights Library PDFs and
  client reports (separate from DM pipeline — serves the AI query context).
- `server/data-manager-analysis.ts` — orchestrates text extraction and OpenAI
  AI analysis (summary, industry, meta-tags) for DM documents.
- 20+ admin API routes under `/api/admin/data-manager/*` for CRUD, file
  streaming, bulk processing, push-to-library, and document linking.
- `AdminDataManager.tsx` — admin UI with pipeline status board, document cards,
  bulk-process controls, and push-to-library workflow.
- `AdminKnowledge.tsx` — simplified knowledge base view for admins.

### Changed
- Reports uploaded through the Data Manager can be pushed to the Insights
  Library, creating a `reports` DB row automatically with AI-generated
  metadata (summary, industry, meta-tags).
- `reports` table extended with five new columns:
  `dm_available`, `dm_analysed_at`, `dm_ai_summary`, `dm_ai_industry`, `dm_meta_tags`.

---

## 2026-05 — PDF & PPTX Text Extraction

### Added
- `server/pdf-extractor.ts` — fire-and-forget extraction triggered after
  file uploads, supporting external URLs, local `/assets/` paths, and Object
  Storage keys. Results persisted to `report_extracts`.
- `server/pdf-vision-extractor.ts` — GPT-4o vision fallback for image-heavy
  PDFs (fewer than 30 words/page triggers vision mode). Uses `pdftoppm` to
  rasterise pages to PNG at 200 DPI before sending to GPT-4o.
- `server/ai-query-handler.ts` — context assembly utilities:
  - `fetchAndSummarizeAsset` — downloads and summarises CSV, PDF, PPTX assets.
  - `capAggregateExtractedText` — proportional trimming to stay within token limits.
  - `formatCsvSummariesForContext` — formats extracted content for LLM injection.
  - `extractFindings` / `buildSummary` — derive findings and summaries from context.
  - `parseCsvToSummary` — statistical summary (min/max/mean, top-5 categoricals)
    for spreadsheet data.
- `server/pdf-library.ts` — static `PDF_CATALOG` of Innovatr's curated trend
  report collection with BM25-style full-text search and industry filtering.
  `resolveIndustryGroups` maps a company's industry string to relevant
  report categories.

### Changed
- `extractPdfText` / `extractPptxText` / `getPdfPageCount` / `getPptxSlideCount`
  moved to `ai-query-handler.ts` as shared utilities used by both the extraction
  pipeline and the DM analysis pipeline.
- All `chat.completions.create` calls updated to use `max_completion_tokens`
  instead of `max_tokens` for compatibility with GPT-5 and newer OpenAI models.

---

## 2026-05 — Ask Innovatr Bar (Initial)

### Added
- `client/components/portal/AskInnovatrBar.tsx` — floating command-bar UI.
  Members can type a query, select sources (Trends / Research / Combined),
  choose AI depth (Standard / Deep Research), and stream results. Includes
  source selector panel, citation sidebar, and findings accordion.
- `client/components/portal/AIQueryPanel.tsx` — embedded query panel for
  portal phase pages. Shares the same SSE streaming logic as the bar.
- `client/pages/portal/AskPage.tsx` — dedicated full-page Ask Innovatr view
  under `/portal/ask`.
- `POST /api/ai/query` — initial implementation streaming SSE responses.

---

## 2026-05 — Dig ETL API Integration

### Added
- `server/integrations/dig-etl.ts` — typed HTTP client for the Innovatr Dig
  ETL API (`https://innovatr-dig-etl.vercel.app/api/dig/*`). Auth via
  `Authorization: Service <DIG_ETL_SERVICE_TOKEN>` and `X-Company-Id` headers.
- 9 proxy routes under `/api/member/dig/*` covering studies, concepts,
  heatmaps, rankings, demographics, themes, and vector search.
- `client/lib/dig-api.ts` — React Query hooks for all Dig endpoints.
- `client/lib/dig-api.types.ts` — TypeScript types matching ETL API shapes.
- `client/lib/dig-study-selection.ts` — utility for study/concept selection state.
- `client/components/dig/` — six UI components:
  `ConceptDetailPanel`, `ConceptRankingTable`, `DemographicsCharts`,
  `HeatmapOverlay`, `ThemeSummary`, `VerbatimSearchBox`.
