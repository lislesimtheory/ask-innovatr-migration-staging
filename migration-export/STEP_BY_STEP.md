# Ask Innovatr — Step-by-Step Integration Guide
**Version**: 2.0 (v1.1 — all changes included in one pass)
**Target**: Applying the full Ask Innovatr AI feature set to a Replit remix of the original Innovatr project (`wwwinnovatrcoza`).

All files in `migration-export/client/` and `migration-export/server/` are the current v1.1 versions. Following this guide once gets you to the fully up-to-date state. You do not need to apply `PATCH_V1_1.md` afterwards.

---

## Before you start — orient yourself

You will be working in the **staging project** (the remix). Keep this guide open alongside it.

In the staging project you will use:
- **File panel** (left sidebar, folder icon) — to view and edit files
- **Shell tab** (bottom panel) — to run commands. Click inside it before typing.
- **Secrets** (left sidebar, padlock icon) — to add API keys
- **Run button** (top of screen, green triangle) — to start the app

Every command in this guide is run in the **Shell tab** of the staging project unless stated otherwise.

---

## Step 0 — Create a restore point

Do this before touching anything. If something goes wrong you can return to this point.

In the staging project Shell:
```bash
git add -A && git commit -m "checkpoint: before ask-innovatr migration"
```

**To roll back at any point:**
```bash
git reset --hard HEAD~1
npm run db:push
```

---

## Step 1 — Set required secrets

In the staging project, click the **padlock icon** in the left sidebar (labelled "Secrets" on hover).

Add each of the following. For each one: type the Name exactly as shown, paste the Value, click **"Add Secret"**.

| Name | Value | Required? |
|---|---|---|
| `OPENAI_API_KEY` | Your OpenAI key (starts with `sk-`) | **Yes** |
| `ANTHROPIC_API_KEY` | Your Anthropic key (starts with `sk-ant-`) | Only if using Claude |
| `DIG_ETL_SERVICE_TOKEN` | Your Dig service token | Only if using Dig integration |
| `ADMIN_EMAIL` | Your email address for alert notifications | Recommended |

> `DATABASE_URL` — Replit adds this automatically. Check it is present in your Secrets list before continuing.
>
> `INTERNAL_FILE_SECRET` — **do not add this**. It is generated automatically at server start.

---

## Step 2 — Install required npm packages

In the Shell:
```bash
npm install openai @anthropic-ai/sdk jszip pdf-parse multer
npm install -D @types/multer
```

Wait for both commands to complete (you will see the cursor return after each one).

**Optional — PDF vision extraction for scanned/image-heavy PDFs:**

In Replit, open the file `replit.nix` (in the root of the project) and find the `deps` array. Add `pkgs.poppler_utils` to the list:

```nix
deps = [
  pkgs.nodejs-18_x
  pkgs.poppler_utils   # ← add this line
  # ... other existing entries
];
```

If you skip this, the app still works — scanned PDFs will be marked `scanned_pdf` instead of being processed.

---

## Step 3 — Add new database tables and columns

### 3a — Add the new schema file content

Open `shared/schema.ts` in the staging project file panel.

Scroll to the very bottom of the file (past the last table definition).

Copy the entire contents of `migration-export/schema-additions.ts` and **paste it at the end** of `shared/schema.ts`.

Save the file (`Ctrl+S` or `Cmd+S`).

### 3b — Add five new columns to the existing `reports` table

In `shared/schema.ts`, find your existing `reports` table definition (search for `export const reports = pgTable`). Inside that table definition, before the closing `}`), add these five columns:

```ts
dmAvailable:  boolean("dm_available").notNull().default(true),
dmAnalysedAt: timestamp("dm_analysed_at"),
dmAiSummary:  text("dm_ai_summary"),
dmAiIndustry: text("dm_ai_industry"),
dmMetaTags:   jsonb("dm_meta_tags").$type<string[]>().default([]),
```

Save the file.

### 3c — Apply the schema to the database

In the Shell:
```bash
npm run db:push
```

Wait for it to finish. The output should end without errors.

**Verify — run this in the Shell:**
```bash
node -e "
const { Pool } = require('@neondatabase/serverless');
const p = new Pool({ connectionString: process.env.DATABASE_URL });
p.query(\`SELECT table_name FROM information_schema.tables WHERE table_name IN ('ra_threads','ra_messages','ra_settings','ra_prompt_templates','ra_notification_log','report_extracts','data_manager_documents','member_documents','document_links') ORDER BY table_name\`)
  .then(r => { console.log('Tables found:', r.rows.length, '(expected 9)'); r.rows.forEach(row => console.log(' -', row.table_name)); process.exit(0); })
  .catch(e => { console.error(e.message); process.exit(1); });
"
```

Expected output: `Tables found: 9 (expected 9)` followed by all 9 table names.

**If db:push fails:**
```bash
# Drop the new tables and restore schema.ts from git, then retry
psql $DATABASE_URL -c "DROP TABLE IF EXISTS document_links, member_documents, data_manager_documents, report_extracts, ra_notification_log, ra_prompt_templates, ra_settings, ra_messages, ra_threads CASCADE;"
git checkout shared/schema.ts
```

---

## Step 4 — Copy server files

In the file panel, open the `server/` folder of the staging project. For each file below, create a new file at the destination path and paste in the contents from the source file in `migration-export/`.

You can also do this from the Shell using the copy command — but you must first ensure the `server/integrations/` directory exists:

```bash
mkdir -p server/integrations
```

Then copy all server files at once:
```bash
cp migration-export/server/ra-llm.ts               server/ra-llm.ts
cp migration-export/server/ai-query-handler.ts      server/ai-query-handler.ts
cp migration-export/server/pdf-extractor.ts         server/pdf-extractor.ts
cp migration-export/server/pdf-vision-extractor.ts  server/pdf-vision-extractor.ts
cp migration-export/server/pdf-library.ts           server/pdf-library.ts
cp migration-export/server/pdf-generator.ts         server/pdf-generator.ts
cp migration-export/server/data-manager-analysis.ts server/data-manager-analysis.ts
cp migration-export/server/integrations/dig-etl.ts  server/integrations/dig-etl.ts
```

**Verify** — each file should now exist in `server/`:
```bash
ls server/ra-llm.ts server/ai-query-handler.ts server/pdf-extractor.ts server/pdf-vision-extractor.ts server/pdf-library.ts server/pdf-generator.ts server/data-manager-analysis.ts server/integrations/dig-etl.ts
```

Expected: all 8 file paths printed with no "No such file" errors.

**Import path check**: Each copied file imports from `./storage`, `./app-storage`, and `./internal-auth`. If your staging project uses different paths for these modules, update the import lines at the top of each copied file to match.

---

## Step 5 — Add storage interface methods

Open `server/storage.ts` in the staging project.

### 5a — Add method signatures to `IStorage`

Find the `IStorage` interface (search for `interface IStorage`). Add the following method signatures inside it, after the last existing method:

```ts
// ── RA Threads & Messages ────────────────────────────────────────────
getRaThreadsByUser(userId: string): Promise<RaThread[]>;
getRaThread(threadId: string): Promise<RaThread | null>;
createRaThread(data: InsertRaThread): Promise<RaThread>;
updateRaThread(threadId: string, data: Partial<RaThread>): Promise<void>;
getRaMessagesByThread(threadId: string): Promise<RaMessage[]>;
createRaMessage(data: InsertRaMessage): Promise<RaMessage>;
getRaThreadsForCompany(companyId: string): Promise<(RaThread & { userName?: string | null })[]>;
getArchivedRaThreadsForCompany(companyId: string): Promise<(RaThread & { userName?: string | null })[]>;
archiveRaThread(threadId: string, archived: boolean): Promise<void>;
archiveAllRaThreadsByCompany(companyId: string): Promise<void>;
getRaDeclinedThreadsByCompany(companyId: string): Promise<RaThread[]>;
getRaThreadStats(companyId: string): Promise<{ threadCount: number; messageCount: number }>;
getRaAnalytics(companyId: string): Promise<Array<{ date: string; count: number }>>;
getRaThreadsByCompany(companyId: string): Promise<(RaThread & { messageCount: number; userName?: string | null })[]>;

// ── RA Settings ──────────────────────────────────────────────────────
getRaSettings(companyId: string | null): Promise<RaSettings | null>;
getExactRaSettings(companyId: string | null): Promise<RaSettings | null>;
upsertRaSettings(companyId: string | null, data: Partial<InsertRaSettings>): Promise<RaSettings>;
incrementRaTokens(companyId: string | null, tokens: number): Promise<void>;
incrementRaQueries(trackingId: string): Promise<void>;
resetRaTokens(companyId: string | null): Promise<void>;

// ── RA Prompt Templates ──────────────────────────────────────────────
getRaPromptTemplates(): Promise<RaPromptTemplate[]>;
getRaPromptTemplate(key: string): Promise<RaPromptTemplate | null>;
upsertRaPromptTemplate(key: string, body: string): Promise<void>;

// ── RA Notification Log ───────────────────────────────────────────────
createRaNotificationLog(data: InsertRaNotificationLog): Promise<void>;
getRaNotificationLog(limit?: number): Promise<RaNotificationLog[]>;

// ── Report Extracts ───────────────────────────────────────────────────
upsertReportExtract(data: InsertReportExtract & { sourceType: string; sourceId: string }): Promise<void>;
getReportExtract(sourceType: string, sourceId: string): Promise<ReportExtract | null>;
getReportExtracts(sourceType: string, sourceIds: string[]): Promise<ReportExtract[]>;

// ── Data Manager Documents ────────────────────────────────────────────
createDataManagerDocument(data: InsertDataManagerDocument): Promise<DataManagerDocument>;
getDataManagerDocument(id: string): Promise<DataManagerDocument | null>;
getDataManagerDocuments(filter?: { docType?: string; companyId?: string; status?: string }): Promise<DataManagerDocument[]>;
updateDataManagerDocument(id: string, data: Partial<DataManagerDocument>): Promise<void>;
deleteDataManagerDocument(id: string): Promise<void>;

// ── Document Links ────────────────────────────────────────────────────
createDocumentLink(sourceDocId: string, targetDocId: string): Promise<void>;
deleteDocumentLink(sourceDocId: string, targetDocId: string): Promise<void>;
getDocumentLinks(docId: string): Promise<DocumentLink[]>;
getAllDocumentLinks(): Promise<DocumentLink[]>;

// ── Member Documents ──────────────────────────────────────────────────
createMemberDocument(data: InsertMemberDocument): Promise<MemberDocument>;
getMemberDocument(id: string): Promise<MemberDocument | null>;
getMemberDocuments(companyId: string): Promise<MemberDocument[]>;
updateMemberDocument(id: string, data: Partial<MemberDocument>): Promise<void>;
deleteMemberDocument(id: string): Promise<void>;
```

### 5b — Add implementations to `DatabaseStorage`

Find the `class DatabaseStorage` (or `DatabaseStorage implements IStorage`). At the end of the class body (before the closing `}`), paste in the full implementation block from `migration-export/routes-patch.ts` — look for the comment block that begins:

```
// ═══════════════ STORAGE IMPLEMENTATIONS ═══════════════
```

If `routes-patch.ts` does not contain storage implementations, implement each method using Drizzle. The patterns follow the existing methods in your `DatabaseStorage` class — `db.select().from(table)`, `db.insert(table).values(data)`, etc., using the table names defined in `schema-additions.ts`.

### 5c — Add the `getRaThreadsByCompany` implementation (v1.1)

This method includes a JOIN to the `users` table to return the display name of each thread's creator. Add this implementation to `DatabaseStorage`:

```ts
async getRaThreadsByCompany(
  companyId: string
): Promise<(RaThread & { messageCount: number; userName?: string | null })[]> {
  try {
    const threads = await db
      .select({
        id:        raThreads.id,
        userId:    raThreads.userId,
        companyId: raThreads.companyId,
        title:     raThreads.title,
        preview:   raThreads.preview,
        sources:   raThreads.sources,
        archived:  raThreads.archived,
        createdAt: raThreads.createdAt,
        updatedAt: raThreads.updatedAt,
        userName:  users.name,
      })
      .from(raThreads)
      .leftJoin(users, eq(raThreads.userId, users.id))
      .where(eq(raThreads.companyId, companyId))
      .orderBy(desc(raThreads.updatedAt))
      .limit(100);

    if (threads.length === 0) return [];

    const threadIds = threads.map(t => t.id);
    const counts = await db
      .select({
        threadId: raMessages.threadId,
        count: sql<number>`cast(count(*) as int)`,
      })
      .from(raMessages)
      .where(inArray(raMessages.threadId, threadIds))
      .groupBy(raMessages.threadId);

    const countMap = new Map(counts.map(c => [c.threadId, c.count]));
    return threads.map(t => ({ ...t, messageCount: countMap.get(t.id) ?? 0 }));
  } catch {
    return [];
  }
}
```

**Import check**: Ensure `raThreads`, `raMessages`, and `users` are all imported from your schema at the top of `storage.ts`. Also ensure `inArray`, `desc`, `eq`, and `sql` are imported from `drizzle-orm`.

---

## Step 6 — Register API routes

Open `server/routes.ts` in the staging project.

Open `migration-export/routes-patch.ts` alongside it.

Paste the entire contents of `routes-patch.ts` inside your `registerRoutes(app)` function, immediately before the final `return` statement or `httpServer` creation at the end of the function.

The file contains 5 sections marked with `═══` headers:

| Section | Routes added |
|---|---|
| Section 1 | `POST /api/ai/query` — Ask Innovatr bar SSE endpoint |
| Section 2 | `GET / POST / DELETE /api/ai/ra/threads*` — member thread management |
| Section 3 | `GET / PUT / PATCH /api/admin/ra/*` + thread chat SSE | 
| Section 4 | All `/api/member/dig/*` — Dig ETL proxy (9 routes) |
| Section 5 | All `/api/admin/data-manager/*` — Data Manager pipeline (17 routes) |

> **Critical**: Within Section 5, static sub-paths (`/reports`, `/studies`, `/readiness`, `/links`, `/files/:id`, `/bulk-process`) are already listed before the parameterised `/:id` routes. Do not reorder them or Express will match `/:id` first and the static routes will never be reached.

Add the required imports listed at the top of `routes-patch.ts` to your existing import block in `server/routes.ts`.

---

## Step 7 — Copy client files

### 7a — Create required directories (if they don't exist)

In the Shell:
```bash
mkdir -p client/src/pages/portal
mkdir -p client/src/components/portal
mkdir -p client/src/components/dig
mkdir -p client/src/lib
```

### 7b — Copy all client files

Run these copy commands in the Shell. They copy everything from `migration-export/client/` into your project's `client/src/`:

```bash
# Pages
cp migration-export/client/pages/portal/AskPage.tsx              client/src/pages/portal/AskPage.tsx
cp migration-export/client/pages/portal/AdminRA.tsx              client/src/pages/portal/AdminRA.tsx
cp migration-export/client/pages/portal/AdminDataManager.tsx     client/src/pages/portal/AdminDataManager.tsx
cp migration-export/client/pages/portal/AdminKnowledge.tsx       client/src/pages/portal/AdminKnowledge.tsx
cp migration-export/client/pages/portal/AdminPortal.tsx          client/src/pages/portal/AdminPortal.tsx
cp migration-export/client/pages/portal/ConversationsPage.tsx    client/src/pages/portal/ConversationsPage.tsx
cp migration-export/client/pages/portal/MemberDocuments.tsx      client/src/pages/portal/MemberDocuments.tsx

# Components
cp migration-export/client/components/portal/AIQueryPanel.tsx    client/src/components/portal/AIQueryPanel.tsx
cp migration-export/client/components/portal/AskInnovatrBar.tsx  client/src/components/portal/AskInnovatrBar.tsx
cp migration-export/client/components/portal/ResearchAssistant.tsx client/src/components/portal/ResearchAssistant.tsx

# Dig components
cp migration-export/client/components/dig/ConceptDetailPanel.tsx client/src/components/dig/ConceptDetailPanel.tsx
cp migration-export/client/components/dig/ConceptRankingTable.tsx client/src/components/dig/ConceptRankingTable.tsx
cp migration-export/client/components/dig/DemographicsCharts.tsx client/src/components/dig/DemographicsCharts.tsx
cp migration-export/client/components/dig/HeatmapOverlay.tsx     client/src/components/dig/HeatmapOverlay.tsx
cp migration-export/client/components/dig/ThemeSummary.tsx       client/src/components/dig/ThemeSummary.tsx
cp migration-export/client/components/dig/VerbatimSearchBox.tsx  client/src/components/dig/VerbatimSearchBox.tsx

# Lib
cp migration-export/client/lib/dig-api.ts           client/src/lib/dig-api.ts
cp migration-export/client/lib/dig-api.types.ts     client/src/lib/dig-api.types.ts
cp migration-export/client/lib/dig-study-selection.ts client/src/lib/dig-study-selection.ts
```

**Verify** — confirm all pages landed correctly:
```bash
ls client/src/pages/portal/AskPage.tsx client/src/pages/portal/AdminRA.tsx client/src/pages/portal/AdminDataManager.tsx client/src/pages/portal/AdminKnowledge.tsx client/src/pages/portal/AdminPortal.tsx client/src/pages/portal/ConversationsPage.tsx client/src/pages/portal/MemberDocuments.tsx
```

Expected: all 7 paths printed with no errors.

---

## Step 8 — Register new pages in the Wouter router

Open the file that contains your app's `<Switch>` router — usually `client/src/App.tsx`.

Add these imports at the top of the file:

```tsx
import AskPage           from "@/pages/portal/AskPage";
import AdminRA           from "@/pages/portal/AdminRA";
import AdminDataManager  from "@/pages//portal/AdminDataManager";
import AdminKnowledge    from "@/pages/portal/AdminKnowledge";
import ConversationsPage from "@/pages/portal/ConversationsPage";
import MemberDocuments   from "@/pages/portal/MemberDocuments";
```

Add these routes inside the `<Switch>`:

```tsx
<Route path="/portal/ask"                component={AskPage} />
<Route path="/portal/conversations"      component={ConversationsPage} />
<Route path="/portal/my-documents"       component={MemberDocuments} />
<Route path="/portal/admin/ra"           component={AdminRA} />
<Route path="/portal/admin/data-manager" component={AdminDataManager} />
<Route path="/portal/admin/knowledge"    component={AdminKnowledge} />
```

Place these routes **before** any catch-all or 404 route at the bottom of the `<Switch>`.

---

## Step 9 — Add AskInnovatrBar to the portal layout

Find your portal shell component — this is the wrapper that renders around all portal pages, usually named `PortalLayout.tsx` or similar.

Add this import at the top:

```tsx
import { AskInnovatrBar } from "@/components/portal/AskInnovatrBar";
```

Render it at the bottom of the JSX return, inside the outermost wrapper but after your main content area:

```tsx
<AskInnovatrBar />
```

The bar is `position: fixed` at the bottom of the screen and manages its own visibility. The global `Ctrl+K` / `⌘K` shortcut is wired up inside the component — no extra configuration needed.

---

## Step 10 — Add sidebar navigation links

Open your portal sidebar component (usually `PortalSidebar.tsx`, `PortalLayout.tsx`, or wherever your `<SidebarMenu>` items are defined).

### Member links — add to the main member nav group:

```tsx
import { MessageSquare, FileText, Search } from "lucide-react";

<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/ask"><Search /><span>Ask Innovatr</span></Link>
  </SidebarMenuButton>
</SidebarMenuItem>

<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/conversations"><MessageSquare /><span>Conversations</span></Link>
  </SidebarMenuButton>
</SidebarMenuItem>

<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/my-documents"><FileText /><span>My Documents</span></Link>
  </SidebarMenuButton>
</SidebarMenuItem>
```

### Admin links — add inside the admin-only nav section (gated by `user.role === "ADMIN"`):

```tsx
import { Bot, Database } from "lucide-react";

<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/admin/ra"><Bot /><span>Research AI</span></Link>
  </SidebarMenuButton>
</SidebarMenuItem>

<SidebarMenuItem>
  <SidebarMenuButton asChild>
    <Link href="/portal/admin/data-manager"><Database /><span>Data Manager</span></Link>
  </SidebarMenuButton>
</SidebarMenuItem>
```

> The "Ask Innovatr" admin tab is already part of `AdminPortal.tsx` (copied in Step 7b) — you do not need to add a separate sidebar link for it. It is accessible via the Admin portal page's tab bar.

---

## Step 11 — Seed the global AI settings row

The AI system requires one row in `ra_settings` with `company_id = NULL`. Run this once in the Shell:

```bash
node -e "
const { Pool } = require('@neondatabase/serverless');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.query(\`
  INSERT INTO ra_settings (
    company_id, is_enabled, monthly_token_budget, tokens_used,
    ai_provider, ai_model, max_tokens, credit_mode,
    monthly_query_budget, queries_used, non_member_query_limit,
    member_query_limit, query_budget_overridden
  ) VALUES (
    NULL, true, 500000, 0,
    'openai', 'gpt-4o-mini', 7500, 'queries',
    100, 0, 25, 25, false
  ) ON CONFLICT DO NOTHING
\`).then(() => { console.log('ra_settings global row created.'); process.exit(0); })
  .catch(e => { console.error(e.message); process.exit(1); });
"
```

Expected output: `ra_settings global row created.`

Without this row, every Ask Innovatr query will return "budget exhausted" immediately.

---

## Step 12 — PDF report files (optional)

`server/pdf-library.ts` expects the Innovatr curated trend report PDFs at:

```
client/public/assets/reports/   ← IRL, Insights, Launch series
client/public/reports/           ← Public series
```

**You can skip this for now.** The app runs without PDFs — Ask Innovatr simply returns responses using base model knowledge or company documents when no trend library files are present. Add the PDFs later when you are ready.

If you have the PDFs available, copy them into the folders above. Alternatively, update each entry's `url` field in `server/pdf-library.ts` to point to external HTTPS URLs — the extractor supports remote URLs natively.

---

## Step 13 — Start the app and smoke test

Click the **Run** button (green triangle at the top of Replit). Wait for the preview pane to load — this usually takes 30–60 seconds.

Then run through these checks in order:

| # | Check | How | Expected |
|---|---|---|---|
| 1 | App loads | Open preview URL | Innovatr homepage renders |
| 2 | Admin login | Email `admin@innovatr.co.za` / password `innovatr2024` | Redirected to portal |
| 3 | Ask Innovatr tab | Admin portal → tab bar | Tab labelled **"Ask Innovatr"** visible |
| 4 | Company AI Settings | Click Ask Innovatr tab | **"Company AI Settings"** is the default sub-tab |
| 5 | Ask bar shortcut | From any portal page, press `Ctrl+K` or `⌘K` | Floating bar opens at bottom |
| 6 | Submit a query | Type a question, press Enter | Response streams in — no error |
| 7 | No citation noise | Read the AI response | No `(Source: [COMPANY DATA] absence)` text |
| 8 | Data Manager | Admin → Ask Innovatr → Documents tab | Pipeline board loads |
| 9 | Conversations page | Navigate to `/portal/conversations` | Page loads (may be empty) |
| 10 | My Documents page | Navigate to `/portal/my-documents` | Page loads |

If all 10 pass, the migration is complete. Run `migration-export/TEST_SUITE_STAGING.md` (TC-201 onwards) for the full test suite.

---

## Rollback guide

| Symptom | Fix |
|---|---|
| TypeScript errors in server files | Check import paths in copied files match your project's `./app-storage`, `./storage` |
| `db:push` fails / breaks existing tables | Drop the 9 new tables (SQL in Step 3), restore `shared/schema.ts` from git checkpoint |
| LLM calls fail with 401 | Verify `OPENAI_API_KEY` is set in Secrets |
| "Budget exhausted" on first query | Run the seed SQL in Step 11 again |
| Dig routes return 500 | Verify `DIG_ETL_SERVICE_TOKEN` is set; check the Dig ETL API is reachable |
| Vision extraction crashes | Install `poppler_utils` in `replit.nix` (Step 2) or skip vision extraction |
| Data Manager routes 404 | Confirm static routes in Section 5 are above `/:id` in `routes.ts` |
| Full rollback | `git reset --hard HEAD~1` from Step 0 checkpoint, then `npm run db:push` |

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Ask bar shows "Something went wrong" | LLM API error | Check shell logs; verify API key in Secrets |
| No SSE chunks received | Missing `res.flushHeaders()` | Ensure route sends headers before any `await` |
| PDF extraction stuck at "pending" | File not found | Check `storagePath` in DB; re-upload |
| `ra_threads does not exist` error | Schema not applied | Run `npm run db:push` |
| Company data crossed between companies | `companyId` from body not user | Verify routes use `req.user.companyId` |
| Admin RA page blank | Route not registered | Confirm `/portal/admin/ra` is in Wouter `<Switch>` |
| Token budget chart not collapsible | Wrong file version | Confirm `AdminRA.tsx` was copied from `migration-export/` (Step 7b) |
| "Ask Innovatr" tab missing from admin | `AdminPortal.tsx` not replaced | Confirm Step 7b ran — `AdminPortal.tsx` must be in `client/src/pages/portal/` |
