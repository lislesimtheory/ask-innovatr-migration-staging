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
| Drizzle ORM + Drizzle Kit | Already configured in the target project |
| React 18 + Wouter + TanStack Query v5 | Already configured in the target project |

---

## Step 0 — Back up your project (DO THIS FIRST)

Before making any changes, create a safe restore point.

```bash
# Git checkpoint
git add -A && git commit -m "checkpoint: before ask-innovatr migration"

# Or on Replit: use Checkpoints in the left sidebar to create a named restore point
```

**If you need to roll back at any point**, run:
```bash
git reset --hard <checkpoint-sha>
npm run db:push   # re-apply original schema if you ran db:push after schema changes
```

For Replit: select the checkpoint and click "Restore".

---

## Step 1 — Set required environment secrets

All six secrets below must be present before starting the server.
On Replit, add them via **Tools → Secrets**. On other platforms use your `.env` file or hosting dashboard.

| Secret | Required | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | **Yes** | Ask Innovatr bar SSE queries + Data Manager AI analysis (GPT-4o-mini) |
| `ANTHROPIC_API_KEY` | Yes if using Claude | Research Assistant when `aiProvider = "anthropic"` in `ra_settings` |
| `DIG_ETL_SERVICE_TOKEN` | Yes if using Dig | Auth header for all `/api/member/dig/*` proxy routes |
| `INTERNAL_FILE_SECRET` | Yes | Used by `pdf-extractor.ts` for internal HTTP file fallback. Set to any long random string. |
| `SESSION_SECRET` | Yes | HTTP-only cookie session signing. Set to any long random string. |
| `DATABASE_URL` | Yes | PostgreSQL connection string (Neon Serverless or standard pg). |

```bash
# Generate secure random strings for INTERNAL_FILE_SECRET and SESSION_SECRET:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Step 2 — Install npm packages

```bash
npm install openai @anthropic-ai/sdk jszip pdf-parse multer
npm install -D @types/multer
```

If you intend to use the PDF vision fallback (image-heavy / scanned decks):
```bash
# On Replit — add to replit.nix deps section:
#   pkgs.poppler_utils
# On Ubuntu/Debian:
apt-get install -y poppler-utils
# Verify:
which pdftoppm && pdftoppm -v
```

If `pdftoppm` is unavailable, vision extraction will fail silently and the
document will be marked `scanned_pdf`. Non-vision extraction still works.

---

## Step 3 — Add schema tables

Open `shared/schema.ts` and append the full contents of
`migration-export/schema-additions.ts` at the **end** of the file,
after your last existing table definition.

You also need to add five new columns to your existing **`reports`** pgTable:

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

**Verify**: Run the following SQL — it should return exactly 9 rows:
```sql
SELECT table_name FROM information_schema.tables
WHERE table_name IN (
  'ra_threads','ra_messages','ra_settings','ra_prompt_templates',
  'ra_notification_log','report_extracts','data_manager_documents',
  'member_documents','document_links'
);
```

**Rollback**: If `db:push` fails or breaks something:
```bash
# Drop added tables (order matters due to FK constraints)
psql $DATABASE_URL -c "DROP TABLE IF EXISTS document_links, member_documents, data_manager_documents, report_extracts, ra_notification_log, ra_prompt_templates, ra_settings, ra_messages, ra_threads CASCADE;"
# Then restore from your Step 0 git checkpoint
git checkout shared/schema.ts
```

---

## Step 4 — Add server files

Copy every file from `migration-export/server/` into your project's
`server/` directory:

```
migration-export/server/ra-llm.ts               → server/ra-llm.ts
migration-export/server/ai-query-handler.ts      → server/ai-query-handler.ts
migration-export/server/pdf-extractor.ts         → server/pdf-extractor.ts
migration-export/server/pdf-vision-extractor.ts  → server/pdf-vision-extractor.ts
migration-export/server/pdf-library.ts           → server/pdf-library.ts
migration-export/server/pdf-generator.ts         → server/pdf-generator.ts
migration-export/server/data-manager-analysis.ts → server/data-manager-analysis.ts
migration-export/server/integrations/dig-etl.ts  → server/integrations/dig-etl.ts
```

### Internal dependencies each file expects from your project

| File | Requires from your project |
|---|---|
| `ra-llm.ts` | `./ai-query-handler`, `./pdf-library` |
| `pdf-extractor.ts` | `./app-storage` (downloadFile), `./storage` (upsertReportExtract), `./internal-auth` (INTERNAL_FILE_SECRET), `./pdf-vision-extractor` |
| `data-manager-analysis.ts` | `./storage` (getDataManagerDocument, updateDataManagerDocument), `./app-storage`, `./data-manager-extractor` |
| `pdf-vision-extractor.ts` | `./ra-llm` (getOpenAICompatClient) |
| `pdf-generator.ts` | `./app-storage` (uploadFile) |

If your project uses different module paths for `app-storage` or `storage`,
update the import paths at the top of each copied file.

---

## Step 5 — Add storage interface methods

Open `server/storage.ts` and add the following method signatures to
`IStorage`, then implement them in `DatabaseStorage` using Drizzle:

```ts
// RA Threads & Messages
getRaThreadsByUser(userId: string): Promise<RaThread[]>;
getRaThread(threadId: string): Promise<RaThread | null>;
createRaThread(data: InsertRaThread): Promise<RaThread>;
updateRaThread(threadId: string, data: Partial<RaThread>): Promise<void>;
getRaMessagesByThread(threadId: string): Promise<RaMessage[]>;
createRaMessage(data: InsertRaMessage): Promise<RaMessage>;
getAdminRaThreadsByCompany(companyId: string, archived?: boolean): Promise<RaThread[]>;
archiveRaThread(threadId: string, archived: boolean): Promise<void>;
archiveAllRaThreadsByCompany(companyId: string): Promise<void>;
getRaDeclinedThreadsByCompany(companyId: string): Promise<RaThread[]>;
getRaThreadStats(companyId: string): Promise<{ threadCount: number; messageCount: number }>;
getRaAnalytics(companyId: string): Promise<Array<{ date: string; count: number }>>;

// RA Settings
getRaSettings(companyId: string | null): Promise<RaSettings | null>;
getExactRaSettings(companyId: string | null): Promise<RaSettings | null>;
upsertRaSettings(companyId: string | null, data: Partial<InsertRaSettings>): Promise<RaSettings>;
incrementRaTokens(companyId: string | null, tokens: number): Promise<void>;
incrementRaQueries(trackingId: string): Promise<void>;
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
getAllDocumentLinks(): Promise<DocumentLink[]>;

// Member Documents
createMemberDocument(data: InsertMemberDocument): Promise<MemberDocument>;
getMemberDocument(id: string): Promise<MemberDocument | null>;
getMemberDocuments(companyId: string): Promise<MemberDocument[]>;
updateMemberDocument(id: string, data: Partial<MemberDocument>): Promise<void>;
deleteMemberDocument(id: string): Promise<void>;
```

---

## Step 6 — Register API routes

Open `server/routes.ts` and paste all route handler blocks from
`migration-export/routes-patch.ts` inside your `registerRoutes(app)` function.

The file contains 5 sections, each marked with a `═══` header:

| Section | Routes |
|---|---|
| Section 1 | `POST /api/ai/query` |
| Section 2 | `GET\|POST\|DELETE /api/ai/ra/threads*` |
| Section 3 | `GET\|PUT\|PATCH /api/admin/ra/*` + `POST /api/ai/ra/threads/:threadId/chat` |
| Section 4 | All `/api/member/dig/*` (Dig ETL proxy) |
| Section 5 | All `/api/admin/data-manager/*` |

> **Critical**: Within Section 5, static paths (`/reports`, `/studies`,
> `/readiness`, `/links`, `/bulk-process`, `/files/:id`) are already ordered
> before the parameterised `/:id` routes. Do not reorder them.

Add the required imports listed at the top of `routes-patch.ts` to your
`server/routes.ts` import block.

---

## Step 7 — Add client files

Copy every file from `migration-export/client/` into your `client/src/` directory:

**Pages** (register in router — see below):
```
client/pages/portal/AskPage.tsx              → client/src/pages/portal/AskPage.tsx
client/pages/portal/AdminRA.tsx              → client/src/pages/portal/AdminRA.tsx
client/pages/portal/AdminDataManager.tsx     → client/src/pages/portal/AdminDataManager.tsx
client/pages/portal/AdminKnowledge.tsx       → client/src/pages/portal/AdminKnowledge.tsx
client/pages/portal/ConversationsPage.tsx    → client/src/pages/portal/ConversationsPage.tsx
client/pages/portal/MemberDocuments.tsx      → client/src/pages/portal/MemberDocuments.tsx
```

**Components** (imported by pages — no router registration needed):
```
client/components/portal/AIQueryPanel.tsx    → client/src/components/portal/AIQueryPanel.tsx
client/components/portal/AskInnovatrBar.tsx  → client/src/components/portal/AskInnovatrBar.tsx
client/components/portal/ResearchAssistant.tsx → client/src/components/portal/ResearchAssistant.tsx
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

### Register pages in your Wouter router

In `client/src/App.tsx` (or wherever your `<Switch>` lives), add:

```tsx
import AskPage from "@/pages/portal/AskPage";
import AdminRA from "@/pages/portal/AdminRA";
import AdminDataManager from "@/pages/portal/AdminDataManager";
import AdminKnowledge from "@/pages/portal/AdminKnowledge";
import ConversationsPage from "@/pages/portal/ConversationsPage";
import MemberDocuments from "@/pages/portal/MemberDocuments";

// Inside <Switch>:
<Route path="/portal/ask" component={AskPage} />
<Route path="/portal/conversations" component={ConversationsPage} />
<Route path="/portal/my-documents" component={MemberDocuments} />
<Route path="/portal/admin/ra" component={AdminRA} />
<Route path="/portal/admin/data-manager" component={AdminDataManager} />
<Route path="/portal/admin/knowledge" component={AdminKnowledge} />
```

### Add AskInnovatrBar to the portal layout

In your portal shell component (e.g. `PortalLayout.tsx`), import and render
the floating bar after your main content:

```tsx
import { AskInnovatrBar } from "@/components/portal/AskInnovatrBar";

// At the bottom of your portal layout JSX:
<AskInnovatrBar />
```

The bar handles its own fixed-bottom positioning and `Ctrl+K` / `⌘K` shortcut.

### Add ResearchAssistant to phase pages (optional)

```tsx
import { ResearchAssistant } from "@/components/portal/ResearchAssistant";

// Inside any portal phase page:
<ResearchAssistant phase="explore" />   // or "test" | "act"
```

---

## Step 8 — Add portal sidebar and navigation links

The new pages need to be reachable from your portal layout's sidebar and
phase topbar. This step is **required** — without it, members and admins
cannot discover or navigate to the new features.

### Member sidebar links

Open the component that renders your portal sidebar (e.g. `PortalSidebar.tsx`
or `PortalLayout.tsx`) and add the following items to the appropriate nav
groups:

```tsx
import { MessageSquare, FileText, Search } from "lucide-react";

// ── Member nav group (Explore / Research) ──
{ label: "Ask Innovatr", href: "/portal/ask",            icon: Search },
{ label: "Conversations", href: "/portal/conversations",  icon: MessageSquare },
{ label: "My Documents",  href: "/portal/my-documents",   icon: FileText },
```

If your sidebar uses `SidebarMenuItem` / `SidebarMenuButton` (Shadcn sidebar),
the pattern is:

```tsx
<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/ask">
      <Search />
      <span>Ask Innovatr</span>
    </Link>
  </SidebarMenuButton>
</SidebarMenuItem>
<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/conversations">
      <MessageSquare />
      <span>Conversations</span>
    </Link>
  </SidebarMenuButton>
</SidebarMenuItem>
<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/my-documents">
      <FileText />
      <span>My Documents</span>
    </Link>
  </SidebarMenuButton>
</SidebarMenuItem>
```

### Admin sidebar links

In your admin nav group (usually gated by `user.role === 'ADMIN'`), add:

```tsx
import { Bot, Database, BookOpen } from "lucide-react";

{ label: "Research AI",   href: "/portal/admin/ra",            icon: Bot },
{ label: "Data Manager",  href: "/portal/admin/data-manager",  icon: Database },
{ label: "Knowledge Base",href: "/portal/admin/knowledge",     icon: BookOpen },
```

Shadcn sidebar pattern:

```tsx
<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/admin/ra">
      <Bot />
      <span>Research AI</span>
    </Link>
  </SidebarMenuButton>
</SidebarMenuItem>
<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/admin/data-manager">
      <Database />
      <span>Data Manager</span>
    </Link>
  </SidebarMenuButton>
</SidebarMenuItem>
<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/admin/knowledge">
      <BookOpen />
      <span>Knowledge Base</span>
    </Link>
  </SidebarMenuButton>
</SidebarMenuItem>
```

### Phase topbar quick-links (optional)

If your portal has a phase topbar, add a shortcut to the Ask bar alongside
the existing phase navigation:

```tsx
<Button variant="ghost" size="sm" asChild>
  <Link href="/portal/ask">Ask Innovatr</Link>
</Button>
```

**Done state**: All 6 new pages are reachable from the sidebar. No 404 on
direct navigation. Active link is highlighted by your existing sidebar's
`data-[active=true]` styling.

---

## Step 9 — Seed initial RA settings  <!-- was Step 8 -->

The `ra_settings` table needs a global default row (companyId = NULL) before
any queries can be served. Run once against your database:

```sql
INSERT INTO ra_settings (
  company_id, is_enabled, monthly_token_budget, tokens_used,
  ai_provider, ai_model, max_tokens, credit_mode,
  monthly_query_budget, queries_used, non_member_query_limit, member_query_limit,
  query_budget_overridden
) VALUES (
  NULL, true, 500000, 0,
  'anthropic', 'claude-sonnet-4-5', 7500, 'queries',
  100, 0, 25, 25, false
)
ON CONFLICT DO NOTHING;
```

To use OpenAI instead:
```sql
UPDATE ra_settings SET ai_provider = 'openai', ai_model = 'gpt-4o'
WHERE company_id IS NULL;
```

---

## Step 10 — Place PDF report files

`server/pdf-library.ts` expects these directories to contain the referenced PDFs:

```
client/public/assets/reports/   ← IRL, Insights, Launch series
client/public/reports/          ← Public series
```

If you are deploying without local PDFs, update each entry's `url` field in
`PDF_CATALOG` to an external HTTPS URL — `pdf-extractor.ts` supports external
URL fetching natively and requires no local files.

---

## Step 11 — Start the server and run smoke tests

```bash
npm run dev
```

Watch for these log lines on startup:

- No TypeScript errors (check terminal for red `TS` errors)
- `[storage] ra_settings global row found` (or create it if missing — Step 9)
- Server listens on the expected port

Then run through the smoke tests in `TEST_PLAN.md` (TC-001 through TC-028).

---

## Rollback Guide

| Scenario | Action |
|---|---|
| TypeScript errors in server files | Check import paths in copied server files match your project's `./app-storage`, `./storage` exports |
| `db:push` breaks existing tables | Drop the 9 new tables (SQL in Step 3), restore `shared/schema.ts` from git |
| LLM calls fail with 401 | Verify `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` are set correctly |
| "Budget exhausted" on first query | Re-run Step 9 seed SQL to create global `ra_settings` row |
| Dig routes return 500 | Verify `DIG_ETL_SERVICE_TOKEN` is set and the Dig ETL API is reachable |
| Vision extraction crashes | Install `poppler-utils` / `pdftoppm` or disable vision by setting `isVisualPDF` to always return `false` |
| Data Manager `:id` routes match static paths | Verify static routes are registered before `/:id` — see Section 5 header in `routes-patch.ts` |
| Full rollback needed | `git reset --hard <checkpoint-sha>` from Step 0, then `npm run db:push` |

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Ask bar shows "Something went wrong" | LLM API error | Check server logs; verify API key in Secrets |
| No SSE chunks received | Missing `res.flushHeaders()` | Ensure route sends headers before any await |
| PDF extraction stuck at "pending" | File not found in storage | Check `storageKey` in DB; re-upload if missing |
| Vision extraction: "pdftoppm not found" | poppler-utils not installed | Install binary (see Step 2) or skip vision extraction |
| `ra_threads does not exist` error | Schema not applied | Run `npm run db:push` |
| Company queries see another company's data | companyId sourced from request body | Verify routes use `req.user.companyId` not `req.body.companyId` |
| Admin RA page blank | AdminRA route not registered | Add `/portal/admin/ra` to Wouter `<Switch>` |
