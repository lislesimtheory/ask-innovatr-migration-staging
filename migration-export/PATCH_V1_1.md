# v1.1 Patch Guide — Ask Innovatr Staging

Apply this guide on top of a project that already has the full v1.0 migration
from `STEP_BY_STEP.md` in place.

**6 files changed. No new packages. No schema changes. No new routes.**

---

## Before you start

Create a restore point in your staging project:

```bash
# Replit: use the Checkpoints sidebar → "Create checkpoint" → name it "before-v1.1-patch"
# Git:
git add -A && git commit -m "checkpoint: before v1.1 patch"
```

---

## Fastest path — copy files directly

If your staging project has no local modifications to these six files, the
quickest approach is to copy them verbatim from the source project.

| Source file (this project) | Destination (staging project) |
|---|---|
| `client/src/pages/portal/AdminPortal.tsx` | same path |
| `client/src/pages/portal/AdminKnowledge.tsx` | same path |
| `client/src/pages/portal/AdminDataManager.tsx` | same path |
| `client/src/components/portal/AskInnovatrBar.tsx` | same path |
| `client/src/pages/portal/AdminRA.tsx` | same path |
| `server/storage.ts` | same path |

After copying, run `npm run dev` and go straight to the **Verification
checklist** at the bottom of this document.

If your staging project has its own local changes in any of those files, use
the per-file patch instructions below to merge surgically.

---

## Per-file patch instructions

---

### File 1 — `client/src/pages/portal/AdminPortal.tsx`

**What changed**: The admin top-level tab that previously had the label
`"Knowledge"` now reads `"Ask Innovatr"`.

**Find this line** (inside the `ADMIN_TABS` array):

```ts
{ value: "knowledge",   label: "Knowledge", testId: "tab-admin-knowledge" },
```

**Replace with:**

```ts
{ value: "knowledge",   label: "Ask Innovatr", testId: "tab-admin-knowledge" },
```

Nothing else in this file changes.

---

### File 2 — `client/src/pages/portal/AdminKnowledge.tsx`

**What changed**:
- The sub-tab labelled `"Ask Innovatr"` is renamed to `"Company AI Settings"`.
- The two tabs are reordered so AI Settings appears first.
- The default active tab changes from `"documents"` to `"ai"`.

This file is small. Replace the entire tab definition array and the
`useState` initial value.

**Find the tab definitions array** (two entries, order may vary):

```ts
const TABS = [
  { value: "documents" as const, label: "Documents",   icon: Database },
  { value: "ai"        as const, label: "Ask Innovatr", icon: Brain   },
];
```

**Replace with** (AI Settings first, renamed label):

```ts
const TABS = [
  { value: "ai"        as const, label: "Company AI Settings", icon: Brain   },
  { value: "documents" as const, label: "Documents",           icon: Database },
];
```

**Find the useState initialiser:**

```ts
const [activeTab, setActiveTab] = useState<"ai" | "documents">("documents");
```

**Replace with:**

```ts
const [activeTab, setActiveTab] = useState<"ai" | "documents">("ai");
```

---

### File 3 — `client/src/pages/portal/AdminDataManager.tsx`

Four independent fixes in this file.

---

#### Fix 3a — Credential header on link/unlink fetch calls

Every `fetch` call that adds or removes a document link was missing
`credentials: "include"`, causing silent 401 failures in production.

Search the file for every occurrence of these two patterns and add the
credential option:

**Pattern A — add link:**

```ts
fetch(`/api/admin/data-manager/${docId}/links`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ linkedDocId: targetId }),
})
```

**Replace with:**

```ts
fetch(`/api/admin/data-manager/${docId}/links`, {
  method: "POST",
  credentials: "include",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ linkedDocId: targetId }),
})
```

**Pattern B — remove link:**

```ts
fetch(`/api/admin/data-manager/${docId}/links/${linkedId}`, {
  method: "DELETE",
})
```

**Replace with:**

```ts
fetch(`/api/admin/data-manager/${docId}/links/${linkedId}`, {
  method: "DELETE",
  credentials: "include",
})
```

There are **three** places total (two add-link calls, one remove-link call).
Search for `/api/admin/data-manager/` + `links` to find all of them.

---

#### Fix 3b — Upload PDF button always visible

The "Upload PDF" button was hidden when `canReExtract` was `true`.
Find the conditional that hides it and change it so the button is always shown,
with the label switching instead.

**Find** (inside the document row action buttons):

```tsx
{!canReExtract && (
  <button onClick={() => openUploadDrawer(doc)}>
    Upload PDF
  </button>
)}
```

**Replace with:**

```tsx
<button onClick={() => openUploadDrawer(doc)}>
  {doc.storagePath ? "Replace PDF" : "Upload PDF"}
</button>
```

> The exact surrounding JSX will differ from your version. The key change is:
> remove the `!canReExtract` condition and add the conditional label.

---

#### Fix 3c — Link list cache invalidation

After adding or removing a link, the link list was not refreshing because the
TanStack Query cache was stale. Also, `targetId` needs to be captured into
a local `const` before state is cleared, to avoid a race condition.

Find your `handleAddLink` function. It will look roughly like:

```ts
async function handleAddLink() {
  const id = selectedLinkTarget;         // ← may use different var name
  setSelectedLinkTarget(null);           // state cleared here
  await fetch(`/api/admin/data-manager/${docId}/links`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ linkedDocId: id }),
  });
  queryClient.invalidateQueries({ queryKey: ["adminDocLinks", docId] });
}
```

**Ensure these two things are true:**

1. `targetId` (or whatever the variable is named) is captured into a `const`
   **before** any state-clearing call:

```ts
const targetId = selectedLinkTarget;   // capture first
setSelectedLinkTarget(null);           // then clear state
```

2. After the fetch resolves, `queryClient.invalidateQueries` is called with
   the correct query key for the links list. The key used in this project is:

```ts
queryClient.invalidateQueries({ queryKey: ["adminDocLinks", docId] });
```

Apply the same pattern to `handleRemoveLink`.

---

#### Fix 3d — Migration Readiness panel rendered last

The Migration Readiness panel should appear below the pipeline board and
document list. Add `order-last` (or `CSS order: 9999`) to its container:

**Find** the outermost wrapper of the Migration Readiness panel and add the
`order-last` Tailwind class:

```tsx
{/* Before */}
<div className="...existing classes...">
  {/* Migration Readiness content */}
</div>

{/* After */}
<div className="...existing classes... order-last">
  {/* Migration Readiness content */}
</div>
```

The panel's parent flex/grid container must allow ordering (i.e., it is a
flex-col or grid layout). If it does not, wrap the readiness panel in:

```tsx
<div className="order-last w-full">
  {/* Migration Readiness content */}
</div>
```

---

### File 4 — `client/src/components/portal/AskInnovatrBar.tsx`

**What changed**: A `cleanSourceAnnotations()` post-processing function strips
absent-source annotations and normalises "training knowledge" capitalisation
from every AI response before it is rendered.

**Step 1** — Add the function. Place it immediately before your
`renderInlineMd` function (search for `function renderInlineMd`):

```ts
function cleanSourceAnnotations(text: string): string {
  return text
    // Remove (Source: ...) when the source text indicates absence
    .replace(
      /\(Source:\s*(?:[^\)]*\babsence\b[^\)]*|\[COMPANY DATA\][^\)]*)\)/gi,
      ""
    )
    // Capitalise known lowercase source labels
    .replace(/\(Source:\s*training knowledge\s*\)/gi, "(Source: Training Knowledge)")
    // Strip double spaces left behind after removal
    .replace(/  +/g, " ")
    .trim();
}
```

**Step 2** — Apply it inside `renderInlineMd`. Change the first line of that
function from:

```ts
function renderInlineMd(text: string, key?: number) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
```

to:

```ts
function renderInlineMd(text: string, key?: number) {
  const cleaned = cleanSourceAnnotations(text);
  const parts = cleaned.split(/\*\*(.+?)\*\*/g);
```

And update the `return` statement below to use `parts` derived from `cleaned`
(which it now does automatically since you replaced `text` with `cleaned`
before the split).

---

### File 5 — `client/src/pages/portal/AdminRA.tsx`

Three independent additions to this file.

---

#### Change 5a — Add constants and type

At the top of the file (after your existing color constants), add:

```ts
const SPEND_RATE = 0.000000375; // blended GPT-4o-mini rate per token

type TierFilter = "all" | "warning" | "critical";
```

Also ensure `Search`, `ChevronUp`, `ChevronDown` are imported from
`lucide-react` — add them to your existing lucide import line if missing.

---

#### Change 5b — Add `userName` to `AdminRaThread` interface

Find your `AdminRaThread` interface (or wherever threads are typed in this
file) and add the field:

```ts
interface AdminRaThread {
  id: string;
  title: string | null;
  sources: string;
  userId: string;
  userName?: string | null;   // ← add this
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}
```

---

#### Change 5c — Upgrade `UsageBarChart` component

Replace the entire `UsageBarChart` component function with the version below.
The key additions are: `open`/`search`/`tier` state, a collapsible header with
chevron toggle, a filter bar with search input and tier filter buttons, and
dynamic chart height based on filtered row count.

```tsx
function UsageBarChart({ rows }: { rows: ChartRow[] }) {
  const [open, setOpen] = useState(true);
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState<TierFilter>("all");

  if (rows.length === 0) return null;

  const filtered = rows.filter(r => {
    const nameMatch = r.name.toLowerCase().includes(search.toLowerCase());
    const tierMatch =
      tier === "all"      ? true :
      tier === "warning"  ? r.pct >= 80 && r.pct < 100 :
                            r.pct >= 100;
    return nameMatch && tierMatch;
  });

  const TIER_OPTS: { key: TierFilter; label: string; activeColor: string }[] = [
    { key: "all",      label: "All",                activeColor: VIO      },
    { key: "warning",  label: "At risk (≥80%)",     activeColor: AMBER_DK },
    { key: "critical", label: "Over budget (≥100%)", activeColor: CORAL   },
  ];

  return (
    <div className="portal-card overflow-hidden" data-testid="ra-usage-chart">

      {/* ── Collapsible header ── */}
      <button
        type="button"
        className="w-full text-left px-6 py-4 flex items-start gap-2 hover-elevate"
        style={{ borderBottom: open ? `1px solid ${N200}` : undefined }}
        onClick={() => setOpen(v => !v)}
        data-testid="button-toggle-budget-overview"
      >
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold" style={{ color: VDK }}>Token Budget Overview</div>
          {open && (
            <div className="text-xs mt-0.5 flex items-center gap-4 flex-wrap" style={{ color: N500 }}>
              <span>Usage as a percentage of monthly token budget per company.</span>
              <span className="flex items-center gap-3 ml-auto shrink-0">
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: SUCCESS }} />
                  &lt;80%
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: AMBER_DK }} />
                  80–99%
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: CORAL }} />
                  ≥100%
                </span>
              </span>
            </div>
          )}
        </div>
        {open
          ? <ChevronUp   className="w-4 h-4 shrink-0 mt-0.5" style={{ color: N400 }} />
          : <ChevronDown className="w-4 h-4 shrink-0 mt-0.5" style={{ color: N400 }} />
        }
      </button>

      {open && (
        <>
          {/* ── Filter bar ── */}
          <div
            className="px-4 py-2.5 flex items-center gap-2 flex-wrap"
            style={{ borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}
            onClick={e => e.stopPropagation()}
          >
            <div className="relative" style={{ minWidth: 160, flex: "1 1 160px" }}>
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none"
                      style={{ color: N400 }} />
              <input
                type="text"
                className="w-full h-7 pl-8 pr-3 text-xs rounded-md border outline-none focus:ring-1"
                style={{ borderColor: N200, color: VDK, background: "#fff" }}
                placeholder="Search companies…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                data-testid="input-budget-search"
              />
            </div>
            <div className="flex items-center gap-1 shrink-0 flex-wrap">
              {TIER_OPTS.map(({ key, label, activeColor }) => {
                const active = tier === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTier(key)}
                    className="px-2.5 py-1 text-[11px] rounded-md border transition-colors"
                    style={{
                      background:  active ? activeColor : "#fff",
                      color:       active ? "#fff" : N500,
                      borderColor: active ? activeColor : N200,
                    }}
                    data-testid={`button-budget-tier-${key}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── Chart or empty state ── */}
          {filtered.length > 0 ? (
            <div className="px-4 py-5"
                 style={{ height: Math.max(180, filtered.length * 44 + 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={filtered}
                  layout="vertical"
                  margin={{ top: 0, right: 24, bottom: 0, left: 8 }}
                  barCategoryGap="30%"
                >
                  <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke={N200} />
                  <XAxis
                    type="number"
                    domain={[0, Math.max(100, ...filtered.map(r => r.pct))]}
                    tickFormatter={v => `${v}%`}
                    tick={{ fontSize: 10, fill: N400 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    tick={{ fontSize: 11, fill: VDK }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value: number) => [`${value.toFixed(1)}%`, "Usage"]}
                    contentStyle={{ fontSize: 11, borderColor: N200 }}
                  />
                  <Bar dataKey="pct" radius={[0, 3, 3, 0]} minPointSize={2}>
                    {filtered.map((entry, i) => (
                      <Cell
                        key={i}
                        fill={entry.pct >= 100 ? CORAL : entry.pct >= 80 ? AMBER_DK : SUCCESS}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex items-center justify-center py-10 text-xs" style={{ color: N400 }}>
              No companies match your filter.
            </div>
          )}
        </>
      )}
    </div>
  );
}
```

> **Note**: The color constants `VDK`, `VIO`, `N200`, `N400`, `N500`, `CORAL`,
> `AMBER_DK`, `SUCCESS` must already be defined at the top of your file.
> If `AMBER_DK` is missing, add:
> ```ts
> const AMBER_DK = "#B8911A";
> ```

---

#### Change 5d — Conversation view: stats bar + per-message spend

Inside the message view section of the admin conversation panel, locate where
messages are rendered after loading. Replace that section with the version
below, which adds the stats bar at the top and per-message spend under each AI
message.

Find the block that starts with your loading/empty check and contains the
messages map. It looks like:

```tsx
) : messages.length === 0 ? (
  <div>No messages in this thread.</div>
) : (
  <div className="px-4 py-4 space-y-3">
    {messages.map(msg => (
      <div key={msg.id} ...>
        {msg.content}
      </div>
    ))}
  </div>
)
```

**Replace the non-empty messages branch** with:

```tsx
) : (() => {
  const queryCount  = messages.filter(m => m.role === "user").length;
  const totalTokens = messages.reduce((s, m) => s + (m.tokenCount ?? 0), 0);
  const totalSpend  = totalTokens * SPEND_RATE;
  return (
    <>
      {/* Thread stats bar */}
      <div
        className="flex items-center gap-4 px-5 py-2.5 flex-shrink-0 flex-wrap"
        style={{ borderBottom: `1px solid ${N200}`, background: `${VIO}06` }}
      >
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold" style={{ color: N500 }}>Queries</span>
          <span className="text-[10px] font-bold"     style={{ color: VDK  }}>{queryCount}</span>
        </div>
        <div className="w-px h-3" style={{ background: N200 }} />
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold" style={{ color: N500 }}>Tokens</span>
          <span className="text-[10px] font-bold"     style={{ color: VDK  }}>{totalTokens.toLocaleString()}</span>
        </div>
        <div className="w-px h-3" style={{ background: N200 }} />
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold" style={{ color: N500 }}>Est. spend</span>
          <span className="text-[10px] font-bold"
                style={{ color: totalSpend > 0.01 ? CORAL : SUCCESS }}>
            ${totalSpend.toFixed(4)}
          </span>
        </div>
      </div>

      {/* Messages */}
      <div className="px-4 py-4 space-y-3">
        {messages.map(msg => {
          const msgSpend = (msg.tokenCount ?? 0) * SPEND_RATE;
          return (
            <div
              key={msg.id}
              className={`flex ${msg.role === "user" ? "justify-end" : "items-start gap-2"}`}
            >
              {msg.role !== "user" && (
                <div className="w-7 h-7 rounded-xl flex-shrink-0 flex items-center justify-center mt-0.5"
                     style={{ background: CORAL }}>
                  <Brain className="w-3.5 h-3.5 text-white" />
                </div>
              )}
              <div
                className="max-w-[85%] px-3 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap"
                style={
                  msg.role === "user"
                    ? { background: VIO, color: "#fff" }
                    : { background: "#F5F5F5", border: `1px solid ${N200}`, color: VDK }
                }
              >
                {msg.content}
                {msg.tokenCount != null && msg.tokenCount > 0 && (
                  <div className="mt-1.5 flex items-center gap-2 text-[9px] opacity-60">
                    <span>{msg.tokenCount.toLocaleString()} tokens</span>
                    <span>·</span>
                    <span>${msgSpend.toFixed(5)}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
})()
```

---

#### Change 5e — Thread list: show user name and full date+time

Find where individual thread cards are rendered in the thread list. Each card
shows a title and some metadata. Add `thread.userName` and format the date to
include time.

**Add user name display** (shown in violet, below the thread title):

```tsx
{thread.userName && (
  <span className="text-[10px]" style={{ color: VIO }}>
    {thread.userName}
  </span>
)}
```

**Update the date format** from date-only to date+time:

```tsx
{/* Before */}
{new Date(thread.createdAt).toLocaleDateString("en-GB", {
  day: "2-digit", month: "short", year: "numeric"
})}

{/* After */}
{new Date(thread.createdAt).toLocaleDateString("en-GB", {
  day: "2-digit", month: "short", year: "numeric"
})}
{" "}
{new Date(thread.createdAt).toLocaleTimeString("en-GB", {
  hour: "2-digit", minute: "2-digit"
})}
```

---

### File 6 — `server/storage.ts`

**What changed**: `getRaThreadsByCompany` now LEFT JOINs the `users` table so
each returned thread includes the display name of the user who created it.

**Step 1** — Update the method signature in `IStorage`:

```ts
// Before
getRaThreadsByCompany(companyId: string): Promise<(RaThread & { messageCount: number })[]>;

// After
getRaThreadsByCompany(companyId: string): Promise<(RaThread & { messageCount: number; userName?: string | null })[]>;
```

**Step 2** — Update the `DatabaseStorage` implementation. Find the existing
`getRaThreadsByCompany` method and replace the `db.select(...)` block with:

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
        userName:  users.name,          // ← joined from users table
      })
      .from(raThreads)
      .leftJoin(users, eq(raThreads.userId, users.id))   // ← LEFT JOIN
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

> **Import check**: Ensure `users` is imported from your schema at the top of
> `storage.ts`. Search for your existing import of `raThreads` — `users` should
> be in the same import block from `@shared/schema` or `../shared/schema`.

---

## Verification checklist

After applying all patches and restarting the dev server:

| # | What to check | Expected result |
|---|---|---|
| 1 | Admin portal top nav | Tab reads **"Ask Innovatr"** (not "Knowledge") |
| 2 | Click "Ask Innovatr" tab | Lands on **"Company AI Settings"** sub-tab by default |
| 3 | Sub-tab order | "Company AI Settings" is first, "Documents" is second |
| 4 | Data Manager → link a document | Link persists after page reload; link list updates immediately |
| 5 | Data Manager → document row | Shows **"Upload PDF"** if no file; **"Replace PDF"** if one exists |
| 6 | Data Manager page layout | Migration Readiness panel is at the **bottom** of the page |
| 7 | Ask Innovatr response | No `(Source: [COMPANY DATA] absence)` text in any response |
| 8 | Admin RA → Token Budget section | Chevron collapses/expands the chart |
| 9 | Admin RA → Token Budget | Search input filters companies by name live |
| 10 | Admin RA → Token Budget | "At risk" and "Over budget" filter buttons work; chart rescales |
| 11 | Admin RA → open a conversation | Stats bar shows Queries / Tokens / Est. spend |
| 12 | Admin RA → AI message with tokens | Shows `N tokens · $X.XXXXX` below message |
| 13 | Admin RA → thread list | User display name appears in violet under each thread title |
| 14 | Admin RA → thread list | Date shows time as well as date (e.g. `03 Jul 2026 09:24`) |

---

## Rollback

```bash
# Replit: restore to the "before-v1.1-patch" checkpoint
# Git:
git reset --hard <checkpoint-sha>
npm run dev
```

No `db:push` is needed for rollback — this patch makes no schema changes.
