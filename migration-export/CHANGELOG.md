# Changelog — Ask Innovatr AI Feature Set

All changes are listed by feature area. Entries map to the 44 merged tasks
that make up the complete "Ask Innovatr" AI feature set.

Export date: 2026-07-03

---

## Area 1 — AI Engine & Models

**Files**: `server/ra-llm.ts`, `server/ai-query-handler.ts`

| Merged task | Change |
|---|---|
| Provider factory | `getOpenAICompatClient()` factory returns SDK client for OpenAI, Anthropic (claude-sonnet-4-5), or Ollama. Provider chosen per-company via `ra_settings.aiProvider`. |
| Anthropic support | `@anthropic-ai/sdk` integrated behind OpenAI-compatible interface. `ANTHROPIC_API_KEY` env var falls back when `ra_settings.aiApiKey` is null. |
| max_completion_tokens | All `chat.completions.create` calls migrated from deprecated `max_tokens` to `max_completion_tokens` for GPT-5+ compatibility. |
| Restricted sampling models | `RESTRICTED_SAMPLING_MODELS` set excludes GPT-5, o1, o3 from custom temperature/top_p — these models only accept API defaults. |
| Provider access check | `checkProviderAccess(provider, apiKey)` validates key presence before SSE headers are sent; returns 400 with clear message instead of 500 mid-stream. |
| Model catalogue | `PROVIDER_MODELS` registry lists all supported models per provider; used by AdminRA UI model picker. |
| Tier-based query limits | `resolveTierQueryLimit(tier, globalRow, companyRow)` resolves per-company query caps from tier hierarchy: explicit override → tier hard limit → global editable limits → hardcoded fallback. |
| Monthly budget gate | Every `/api/ai/query` and `/api/ai/ra/threads/:id/chat` call checks `queriesUsed ≥ monthlyQueryBudget` (query mode) or `tokensUsed ≥ monthlyTokenBudget` (token mode) before invoking LLM. Declined queries return `{type:"error"}` SSE event. |
| Budget reset | `POST /api/admin/ra/reset-tokens/:companyId` resets `tokens_used` and `queries_used` to 0. |
| Per-message token tracking | `ra_messages.token_count` populated from `usage.total_tokens` on every LLM response. Total tokens also accumulated in `ra_settings.tokens_used`. |

---

## Area 2 — Ask Innovatr Bar

**Files**: `client/src/components/portal/AskInnovatrBar.tsx`, `client/src/components/portal/AIQueryPanel.tsx`, `client/src/pages/portal/AskPage.tsx`, `server/routes.ts` (`POST /api/ai/query`)

| Merged task | Change |
|---|---|
| Floating bar component | `AskInnovatrBar.tsx` — fixed-bottom floating bar, `Ctrl+K` / `⌘K` global shortcut, opens from any portal page. |
| Inline panel variant | `AIQueryPanel.tsx` — embedded panel for use inside portal phase pages without the modal. |
| Dedicated Ask page | `/portal/ask` (`AskPage.tsx`) — full-page Ask Innovatr experience with persistent result display. |
| SSE streaming endpoint | `POST /api/ai/query` — server-sent events: `chunk` (tokens), `meta` (findings/citations), `[DONE]`. Uses `optionalAuth` so anonymous and logged-in users both work. |
| Anonymous query support | Unauthenticated users hit the non-member query limit from the global `ra_settings` row. |
| Source selector | Four source modes: Trends Library, Your Research, My Documents, Combined. |
| Deep Research toggle | `deepResearch: true` doubles LLM token budget and relaxes context source count limits. |
| Pinned source selection | Members can pin specific `trendReportIds`, `clientReportIds`, `studyIds`, `memberDocIds` — pinned sources bypass count-capping. |
| Citations panel | Citations sidebar shows linked report titles, series badges, and relevant excerpts. |
| Findings accordion | Key findings rendered as expandable cards below summary paragraph. |
| Query counter fix | `incrementRaQueries` called inside SSE success path; client-side refetch delayed 800ms to avoid race with DB write. |
| OpenAI error admin alert | `sendOpenAiErrorAlert()` fires Resend email to admin on any LLM failure inside SSE handlers. User sees friendly message; stream terminates cleanly. |

---

## Area 3 — Research Assistant Chat

**Files**: `client/src/components/portal/ResearchAssistant.tsx`, `client/src/pages/portal/ConversationsPage.tsx`, `server/routes.ts` (`/api/ai/ra/threads*`)

**Schema**: `ra_threads`, `ra_messages`

| Merged task | Change |
|---|---|
| Thread persistence | `ra_threads` table: userId + companyId scoped, stores title, preview, sources, archived flag, phase context. |
| Message persistence | `ra_messages` table: per-turn user/assistant messages with role, content, token_count, JSON metadata. |
| Thread list API | `GET /api/ai/ra/threads` — non-archived threads for current user. |
| Create thread | `POST /api/ai/ra/threads` — new thread with optional initial system context. |
| Message history | `GET /api/ai/ra/threads/:threadId/messages` — all messages; ownership verified (`thread.userId === req.user.id`). |
| Archive thread | `DELETE /api/ai/ra/threads/:threadId` — soft-delete (sets `archived = true`). |
| SSE chat turn | `POST /api/ai/ra/threads/:threadId/chat` — streams reply, saves both user and assistant messages, updates thread preview. |
| Multi-turn history | Last N messages from `ra_messages` injected as `conversationHistory` into every LLM call. History is never reset between turns. |
| Cross-company security | Thread ownership check enforced on all member-facing thread routes; 403 returned on mismatch. |
| Conversations page | `/portal/conversations` — thread list page: cards with preview, source badge, message count, timestamp, archive control. |
| ResearchAssistant component | `ResearchAssistant.tsx` — chat panel with source selector, thread picker, message stream, and message history view. Phase-aware (`explore` / `test` / `act`). |

---

## Area 4 — RA Settings & Budget Management

**Files**: `server/routes.ts` (`/api/admin/ra/*`)

**Schema**: `ra_settings`, `ra_prompt_templates`, `ra_notification_log`

| Merged task | Change |
|---|---|
| Settings schema | `ra_settings`: per-company and global-default AI config (provider, model, API key, budgets, context limits, feature flags). CompanyId = NULL = global default. |
| Budget modes | Three modes: `queries` (count queries/month), `tokens` (count LLM tokens/month), `usd` (estimated spend). |
| Prompt templates | `ra_prompt_templates`: admin-editable system prompts keyed by data-richness tier (`no_reports`, `few_reports`, `good_data`, `default`). |
| Notification log | `ra_notification_log`: tracks budget-alert emails to prevent duplicate sends within a window. |
| 80% budget alert | Alert email via Resend fires when `tokens_used / monthly_token_budget ≥ 0.8`. Logged to `ra_notification_log`. |
| Tier-based prompt selection | Prompt tier selected automatically: 0 sources → `no_reports`, 1–2 → `few_reports`, 3+ with extracted text → `good_data`, else → `default`. |
| Company override | Per-company `ra_settings` row overrides global defaults for all config fields. Row created from global defaults if missing. |

---

## Area 5 — RA Admin Dashboard & Analytics

**Files**: `client/src/pages/portal/AdminRA.tsx`, `server/routes.ts` (`/api/admin/ra/*`)

| Merged task | Change |
|---|---|
| Admin RA page | `/portal/admin/ra` — full admin dashboard: company selector, settings form, analytics, thread inspector, declined queries, notification log. |
| Settings CRUD | `GET/PUT /api/admin/ra/settings/:companyId` — read/update per-company RA config. |
| Analytics endpoint | `GET /api/admin/ra/analytics/:companyId` — per-day query count chart for last 30 days. |
| Thread inspector | `GET /api/admin/ra/companies/:companyId/threads` — active threads; `/archived` — archived threads; admin can view message history without ownership constraint. |
| Declined queries | `GET /api/admin/ra/companies/:companyId/declined` — threads where last assistant message was a budget refusal. |
| Bulk archive | `PATCH /api/admin/ra/companies/:companyId/threads/archive-all` — soft-delete all threads for a company. |
| Thread stats | `GET /api/admin/ra/stats/:companyId` — total thread count and message count. |
| Prompt editor | `GET/PUT /api/admin/ra/prompts/:key` — read and edit prompt template body. |
| Notification log view | `GET /api/admin/ra/notification-log` — last 100 budget-alert email records. |

---

## Area 6 — PDF & Document Text Extraction Pipeline

**Files**: `server/pdf-extractor.ts`, `server/ai-query-handler.ts`

**Schema**: `report_extracts`

| Merged task | Change |
|---|---|
| Extract-and-store pipeline | `extractAndStore(sourceType, sourceId, storagePath, fileName)` — fire-and-forget triggered after file upload; fetches → extracts → persists to `report_extracts`. |
| PDF text extraction | `extractPdfText(buffer)` — text-layer extraction via pdf-parse. |
| PPTX text extraction | `extractPptxText(buffer)` — slide text extraction via JSZip XML parsing. |
| Page / slide counting | `getPdfPageCount`, `getPptxSlideCount` — used for sparse-text detection before vision fallback decision. |
| Internal HTTP fallback | Object Storage null → local `/api/files/:key` endpoint via `INTERNAL_FILE_SECRET`. |
| Path security | Local path access restricted to `/assets/` prefix; path traversal attempts rejected. |
| Extract cache | `report_extracts` table caches extracted text to avoid re-downloading on every AI query. `upsertReportExtract` is idempotent. |
| Status tracking | Extraction status: `pending → extracted` (success) or `pending → failed` (error). |

---

## Area 7 — Vision Fallback for Scanned PDFs

**Files**: `server/pdf-vision-extractor.ts`

| Merged task | Change |
|---|---|
| Sparse-text detection | `isVisualPDF(text, pageCount)` — `true` when < 30 words/page, indicating image-heavy or scanned document. |
| Vision extraction | `extractVisionText(buffer, sourceId)` — rasterises pages to PNG at 200 DPI via `pdftoppm`, sends each page to GPT-4o vision API. |
| Vision prompt | Tuned for market research: captures headings, body text, callout boxes, numeric scores, chart axis labels, table content, footnotes. |
| Page cap | Max 30 pages per document to bound API cost. |
| Partial failure tolerance | Per-page errors logged but do not abort the full run. |
| Temp file cleanup | Temp files cleaned in `finally` block regardless of success/failure. |
| Extraction method tracking | `extractionMethod` column in `report_extracts` records `"text-layer"` vs `"vision"`. |

---

## Area 8 — AI Query Context Assembly

**Files**: `server/ai-query-handler.ts`, `server/ra-llm.ts`

| Merged task | Change |
|---|---|
| Asset fetcher | `fetchAndSummarizeAsset(fileUrl, filename, reportTitle)` — downloads and summarises CSV (stats object), PDF/PPTX (extracted text), or other (metadata note). |
| CSV summariser | `parseCsvToSummary()` — min/max/mean for numeric columns, top-5 for categoricals. Capped at 20 columns and 2000 rows. |
| Context trimming | `capAggregateExtractedText(summaries, maxChars)` — proportional trim across all documents to stay within aggregate char limits set in `ra_settings`. |
| Findings extraction | `extractFindings()` — key finding objects from trend results, studies, client reports, and CSV/PDF data. |
| Citation builder | `buildCitations()` — citation objects (id, title, series, excerpt, url, score) for the citations sidebar. |
| Recommendation extractor | `buildRecommendations()` — pulls recommendation sentences from LLM prose output. |
| Summary builder | `buildSummary()` — preamble based on data richness (report count, study count, extracted-text availability). |
| Context limits from settings | All limits (`maxChars`, `maxTrendResultsInContext`, `maxClientReportsInContext`) sourced from `ra_settings` — never hardcoded in query handler. |

---

## Area 9 — PDF Library & Trend Catalogue

**Files**: `server/pdf-library.ts`

| Merged task | Change |
|---|---|
| PDF catalogue | `PDF_CATALOG` — static registry of all Innovatr curated trend reports (IRL, Insights, Launch, Public series) with tags, industry relevance groups, and file paths. |
| Industry filtering | `resolveIndustryGroups(companyIndustry)` — maps company industry to relevant catalogue groups. Returns null (show all) for admins and unknown/market-research companies. |
| BM25-style search | `searchPDFs(query, filter, maxResults, allowedIndustries)` — tokenise → stem → score paragraphs. Tag overlap bonus for sparse text-layer PDFs. |
| Per-report extract cache | `extractPdfText(entry)` — in-process LRU cache per report entry. |
| Series colour mapping | `getSeriesColor(series)` — brand colour for IRL, Insights, Launch, Public series (used in citation badges). |

---

## Area 10 — Data Manager Document Pipeline

**Files**: `server/data-manager-analysis.ts`, `server/routes.ts` (`/api/admin/data-manager/*`), `client/src/pages/portal/AdminDataManager.tsx`

**Schema**: `data_manager_documents`, `document_links`

| Merged task | Change |
|---|---|
| Document pipeline schema | `data_manager_documents`: upload metadata, extraction state, extracted text, AI summary, industry, meta-tags, library push status — all in PostgreSQL. |
| DM text extraction | `extractDataManagerDocument(docId)` — same pipeline as `pdf-extractor.ts` but writes to `data_manager_documents`. |
| DM AI analysis | `runDataManagerAnalysis(docId)` — GPT-4o-mini generates `aiSummary`, `detectedIndustry`, `metaTags` (5–10 tags). |
| Document types | `trend` (Innovatr library), `client` (company-scoped), `study` (research study). |
| Status machine | `uploaded → extracted → analysing → ai_ready` (or `scanned_pdf` / `failed`). |
| Document links | `document_links` — bidirectional M:M junction table. Links stored symmetrically (A→B + B→A) for O(1) lookup. |
| Push to library | `POST /api/admin/data-manager/:id/push-to-library` — creates `reports` row from DM doc, populates new `dmAiSummary`, `dmAiIndustry`, `dmMetaTags`, `dmAvailable` columns. |
| Remove from library | `DELETE /api/admin/data-manager/:id/remove-from-library` — deletes linked `reports` row. |
| Bulk process | `POST /api/admin/data-manager/bulk-process` — runs extraction + analysis on multiple docs concurrently. |
| Static-before-param route ordering | All static sub-paths (`/reports`, `/studies`, `/readiness`, `/links`, `/files/:id`, `/bulk-process`) registered before parameterised `/:id` routes. |
| Admin UI pipeline board | `AdminDataManager.tsx` — upload drawer, status-chip pipeline board, document cards, bulk-process controls, push-to-library workflow, document linking UI. |

---

## Area 11 — Member Documents (My Library)

**Files**: `client/src/pages/portal/MemberDocuments.tsx`

**Schema**: `member_documents`

| Merged task | Change |
|---|---|
| Member document schema | `member_documents`: self-service library, company-scoped. Same fields as DM pipeline: `storagePath`, `extractedText`, `aiSummary`, `aiTags`, `status`, `isAiReady`. |
| Member upload page | `MemberDocuments.tsx` — `/portal/my-documents`: upload (PDF/DOCX/CSV), document list, status chips, delete. |
| My Documents source | Uploaded documents become available as "My Documents" source in Ask bar via `memberDocIds` request parameter. |
| Status progression | `pending → extracting → extracted → analysing → ai_ready | failed`. |

---

## Area 12 — Dig ETL API Integration

**Files**: `server/integrations/dig-etl.ts`, `client/src/lib/dig-api.ts`, `client/src/lib/dig-api.types.ts`, `client/src/lib/dig-study-selection.ts`, `client/src/components/dig/`

| Merged task | Change |
|---|---|
| Dig HTTP client | `dig-etl.ts` — typed client wrapping `https://innovatr-dig-etl.vercel.app/api/dig/*`. Auth: `Authorization: Service <DIG_ETL_SERVICE_TOKEN>` + `X-Company-Id`. Custom `DigApiError` class. |
| 9 proxy routes | `GET/POST /api/member/dig/*`: studies, study detail, concepts, concept detail, heatmap, ranking, demographics, themes, vector search. All `requireAuth`. |
| TanStack Query hooks | `dig-api.ts` — v5 hooks for all Dig endpoints. |
| TypeScript types | `dig-api.types.ts` — types matching Dig ETL API response shapes. |
| Study selection util | `dig-study-selection.ts` — utility managing study/concept selection state in UI. |
| Dig UI components | 6 components: `ConceptDetailPanel`, `ConceptRankingTable`, `DemographicsCharts`, `HeatmapOverlay`, `ThemeSummary`, `VerbatimSearchBox`. |

---

## Area 13 — Knowledge Base Admin View

**Files**: `client/src/pages/portal/AdminKnowledge.tsx`

| Merged task | Change |
|---|---|
| Admin knowledge view | `/portal/admin/knowledge` — shows DM documents pushed to library, extract status, readiness metrics. Links to AdminDataManager for pipeline management. Uses Data Manager API routes. |

---

## Area 14 — PDF Generator Utility

**Files**: `server/pdf-generator.ts`

| Merged task | Change |
|---|---|
| Placeholder PDF generator | `generatePlaceholderPDF(options)` — Innovatr-branded placeholder via PDFKit: header, report title, company name, ToC skeleton, confidentiality footer. |
| Upload helper | `createAndUploadPlaceholderPDF(options, storagePath)` — generates and uploads to Object Storage. Returns `{ success, url }`. |
