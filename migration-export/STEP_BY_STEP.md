# Ask Innovatr — Step-by-Step Integration Guide

This guide walks you through applying the full "Ask Innovatr" AI feature set
to a fresh Innovatr project. Follow sections in order; each one has a clear
done-state you can verify before moving on.

---

## Prerequisites

| Requirement | Notes |
|---|---|
| Node.js ≥ 20 | Required for ESM and modern crypto APIs |
| PostgreSQL | Via Neon Serverless or standard pg driver |
| Drizzle ORM | Already configured in the target project |
| `OPENAI_API_KEY` env secret | For Ask Innovatr bar + Data Manager AI analysis |
| `ANTHROPIC_API_KEY` env secret | For Claude-based Research Assistant (optional if OpenAI only) |
| `DIG_ETL_SERVICE_TOKEN` env secret | Only needed if using the Dig ETL proxy routes |
| `pdftoppm` system binary | Only needed for vision-fallback PDF extraction (poppler-utils) |

---

## Step 1 — Install npm packages

```bash
npm install openai @anthropic-ai/sdk jszip pdf-parse multer
npm install -D @types/multer
```

If you intend to use the PDF vision fallback (image-heavy decks):
```bash
# On Replit/Linux
nix-env -iA nixpkgs.poppler_utils
# Or in replit.nix add: pkgs.poppler_utils
```

---

## Step 2 — Add schema tables

Open `shared/schema.ts` and append the full contents of
`migration-export/schema-additions.ts` at the **end** of the file,
after your last existing table definition.

You also need to add five new columns to your existing **`reports`** table
(and optionally `clientReports` / `studies` if you use DM analysis on them):

```ts
// Inside your existing reports pgTable definition, add:
dmAvailable: boolean("dm_available").notNull().default(true),
dmAnalysedAt: timestamp("dm_analysed_at"),
dmAiSummary: text("dm_ai_summary"),
dmAiIndustry: text("dm_ai_industry"),
dmMetaTags: jsonb("dm_meta_tags").$type<string[]>().default([]),
```

After saving, apply the schema:

```bash
npm run db:push
```

**Verify**: Open your database client and confirm these tables exist:
`ra_threads`, `ra_messages`, `ra_settings`, `ra_prompt_templates`,
`ra_notification_log`, `report_extracts`, `data_manager_documents`,
`member_documents`, `document_links`.

---

## Step 3 — Add server files

Copy every file from `migration-export/server/` into your project's
`server/` directory (create sub-directories as needed):

```
migration-export/server/ra-llm.ts               → server/ra-llm.ts
migration-export/server/ai-query-handler.ts      → server/ai-query-handler.ts
migration-export/server/pdf-extractor.ts         → server/pdf-extractor.ts
migration-export/server/pdf-vision-extractor.ts  → server/pdf-vision-extractor.ts
migration-export/server/pdf-library.ts           → server/pdf-library.ts
migration-export/server/data-manager-analysis.ts → server/data-manager-analysis.ts
migration-export/server/integrations/dig-etl.ts  → server/integrations/dig-etl.ts
```

### Internal dependencies these files expect

| File | Expects from your project |
|---|---|
| `ra-llm.ts` | `./ai-query-handler`, `./pdf-library` |
| `pdf-extractor.ts` | `./app-storage` (uploadFile/downloadFile), `./storage` (upsertReportExtract), `./internal-auth` (INTERNAL_FILE_SECRET), `./pdf-vision-extractor` |
| `data-manager-analysis.ts` | `./storage` (getDataManagerDocument, updateDataManagerDocument), `./app-storage`, `./data-manager-extractor` |
| `pdf-vision-extractor.ts` | `./ra-llm` (getOpenAICompatClient) |

If your project uses different import paths for `app-storage` or `storage`,
update the imports at the top of each file accordingly.

---

## Step 4 — Add storage interface methods

Open `server/storage.ts` (or wherever your `IStorage` interface lives) and
add these method signatures, then implement them in `DatabaseStorage`:

```ts
// RA Threads & Messages
getRaThreadsByUser(userId: string): Promise<RaThread[]>;
getRaThread(threadId: string): Promise<RaThread | null>;
createRaThread(data: InsertRaThread): Promise<RaThread>;
updateRaThread(threadId: string, data: Partial<RaThread>): Promise<void>;
getRaMessagesByThread(threadId: string): Promise<RaMessage[]>;
createRaMessage(data: InsertRaMessage): Promise<RaMessage>;
// Admin-level thread access
getAdminRaThreadsByCompany(companyId: string, archived?: boolean): Promise<RaThread[]>;
archiveRaThread(threadId: string, archived: boolean): Promise<void>;
archiveAllRaThreadsByCompany(companyId: string): Promise<void>;

// RA Settings
getRaSettings(companyId: string | null): Promise<RaSettings | null>;
getExactRaSettings(companyId: string | null): Promise<RaSettings | null>;
upsertRaSettings(companyId: string | null, data: Partial<InsertRaSettings>): Promise<RaSettings>;
incrementRaTokens(companyId: string | null, tokens: number): Promise<void>;
incrementRaQueries(trackingId: string): Promise<void>; // trackingId = companyId or userId
resetRaTokens(companyId: string | null): Promise<void>;

// RA Prompt Templates
getRaPromptTemplates(): Promise<RaPromptTemplate[]>;
getRaPromptTemplate(key: string): Promise<RaPromptTemplate | null>;
upsertRaPromptTemplate(key: string, body: string): Promise<void>;

// RA Notification Log
createRaNotificationLog(data: InsertRaNotificationLog): Promise<void>;
getRaNotificationLog(limit?: number): Promise<RaNotificationLog[]>;

// Report Extracts
upsertReportExtract(data: InsertReportExtract & { sourceType: string; sourceId: string }): Promise<void>;
getReportExtract(sourceType: string, sourceId: string): Promise<ReportExtract | null>;
getReportExtracts(sourceType: string, sourceIds: string[]): Promise<ReportExtract[]>;

// Data Manager Documents
createDataManagerDocument(data: InsertDataManagerDocument): Promise<DataManagerDocument>;
getDataManagerDocument(id: string): Promise<DataManagerDocument | null>;
getDataManagerDocuments(filter?: { docType?: string; companyId?: string; status?: string }): Promise<DataManagerDocument[]>;
updateDataManagerDocument(id: string, data: Partial<DataManagerDocument>): Promise<void>;
deleteDataManagerDocument(id: string): Promise<void>;

// Document Links
createDocumentLink(sourceDocId: string, targetDocId: string): Promise<void>;
deleteDocumentLink(sourceDocId: string, targetDocId: string): Promise<void>;
getDocumentLinks(docId: string): Promise<DocumentLink[]>;

// Member Documents
createMemberDocument(data: InsertMemberDocument): Promise<MemberDocument>;
getMemberDocument(id: string): Promise<MemberDocument | null>;
getMemberDocuments(companyId: string): Promise<MemberDocument[]>;
updateMemberDocument(id: string, data: Partial<MemberDocument>): Promise<void>;
deleteMemberDocument(id: string): Promise<void>;
```

---

## Step 5 — Register API routes

Open `server/routes.ts` (or wherever your Express routes are registered)
and add all route handlers documented in `migration-export/routes-patch.ts`.

The route groups to add, in registration order:

1. **`POST /api/ai/query`** — Ask Innovatr bar (SSE stream)
2. **`GET|POST|DELETE /api/ai/ra/threads*`** — RA thread management
3. **`POST /api/ai/ra/threads/:threadId/chat`** — RA chat SSE stream
4. **`GET|PUT|PATCH|POST /api/admin/ra/*`** — Admin RA settings + analytics
5. **`/api/admin/data-manager/*`** — Data Manager pipeline (static paths BEFORE `:id` routes)
6. **`/api/member/dig/*`** — Dig ETL proxy

> **Important**: Register static `/api/admin/data-manager/reports`,
> `/api/admin/data-manager/studies`, `/api/admin/data-manager/readiness`,
> and `/api/admin/data-manager/links` routes **before** the parameterised
> `/api/admin/data-manager/:id` route to avoid Express matching the static
> segment names as an `:id` parameter.

---

## Step 6 — Add client files

Copy every file from `migration-export/client/` into your project's
`client/src/` directory:

```
client/pages/portal/AskPage.tsx              → client/src/pages/portal/AskPage.tsx
client/pages/portal/AdminRA.tsx              → client/src/pages/portal/AdminRA.tsx
client/pages/portal/AdminDataManager.tsx     → client/src/pages/portal/AdminDataManager.tsx
client/pages/portal/AdminKnowledge.tsx       → client/src/pages/portal/AdminKnowledge.tsx
client/components/portal/AIQueryPanel.tsx    → client/src/components/portal/AIQueryPanel.tsx
client/components/portal/ResearchAssistant.tsx → client/src/components/portal/ResearchAssistant.tsx
client/components/portal/AskInnovatrBar.tsx  → client/src/components/portal/AskInnovatrBar.tsx
client/lib/dig-api.ts                        → client/src/lib/dig-api.ts
client/lib/dig-api.types.ts                  → client/src/lib/dig-api.types.ts
client/lib/dig-study-selection.ts            → client/src/lib/dig-study-selection.ts
client/components/dig/ConceptDetailPanel.tsx → client/src/components/dig/ConceptDetailPanel.tsx
client/components/dig/ConceptRankingTable.tsx → client/src/components/dig/ConceptRankingTable.tsx
client/components/dig/DemographicsCharts.tsx → client/src/components/dig/DemographicsCharts.tsx
client/components/dig/HeatmapOverlay.tsx     → client/src/components/dig/HeatmapOverlay.tsx
client/components/dig/ThemeSummary.tsx       → client/src/components/dig/ThemeSummary.tsx
client/components/dig/VerbatimSearchBox.tsx  → client/src/components/dig/VerbatimSearchBox.tsx
```

### Register the new pages in your router

In `client/src/App.tsx` (or wherever your Wouter `<Switch>` lives), add:

```tsx
// Admin pages
<Route path="/portal/admin/ra" component={AdminRA} />
<Route path="/portal/admin/data-manager" component={AdminDataManager} />
<Route path="/portal/admin/knowledge" component={AdminKnowledge} />

// Member pages
<Route path="/portal/ask" component={AskPage} />
```

### Add the AskInnovatrBar to the portal layout

In `client/src/pages/portal/PortalLayout.tsx` (or your portal shell component),
import and render `<AskInnovatrBar />`. The bar is a fixed-bottom floating
element; it manages its own positioning.

```tsx
import { AskInnovatrBar } from "@/components/portal/AskInnovatrBar";

// Inside your portal layout JSX (after main content):
<AskInnovatrBar />
```

### Add Research Assistant to phase pages

`<ResearchAssistant />` is a self-contained panel that can be dropped into
any portal phase page (ExplorePage, TestPage, ActPage):

```tsx
import { ResearchAssistant } from "@/components/portal/ResearchAssistant";

// Inside the phase page:
<ResearchAssistant phase="explore" />
```

---

## Step 7 — Seed initial RA settings

The `ra_settings` table must have a global default row (companyId = null)
for the budget and model configuration to work. Add this to your seeding script
or run it once manually:

```sql
INSERT INTO ra_settings (
  company_id, is_enabled, monthly_token_budget, tokens_used,
  ai_provider, ai_model, max_tokens, credit_mode,
  monthly_query_budget, queries_used, non_member_query_limit, member_query_limit
) VALUES (
  NULL, true, 500000, 0,
  'anthropic', 'claude-sonnet-4-5', 7500, 'queries',
  100, 0, 25, 25
)
ON CONFLICT DO NOTHING;
```

---

## Step 8 — Place PDF report files

The `pdf-library.ts` file contains a `PDF_CATALOG` array that maps report IDs
to local PDF files. Ensure the following directories exist and contain the
referenced PDFs:

```
client/public/assets/reports/   ← IRL, Insights, Launch series
client/public/reports/          ← Public series
```

If you are deploying without local PDFs, set each entry's `dir` to `"extra"`
and update `url` to point to an external HTTPS URL — `pdf-extractor.ts`
supports external URL fetching natively.

---

## Step 9 — Verify the installation

Run through the test scenarios in `TEST_PLAN.md` to confirm end-to-end
functionality before deploying.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| 429 "Budget exhausted" on first query | `ra_settings` row missing | Re-run Step 7 seed |
| LLM calls fail silently | Missing env secret | Check `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` in Replit Secrets |
| PDF extraction returns empty text | Vision fallback needed | Install `poppler-utils`, `pdftoppm` must be in PATH |
| Dig routes return 401 | Missing service token | Set `DIG_ETL_SERVICE_TOKEN` in Replit Secrets |
| "ra_threads does not exist" | Migration not applied | Run `npm run db:push` |
| `/api/admin/data-manager/readiness` matched by `:id` | Route registration order wrong | Register static paths before `:id` routes (Step 5 note) |
