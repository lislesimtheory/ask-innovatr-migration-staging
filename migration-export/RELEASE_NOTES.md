# Release Notes — Innovatr Admin Portal
## Post-Migration Polish (v1.1)

**Release date**: 3 July 2026  
**Base release**: Ask Innovatr AI Feature Set (migration pack v1.0, commit `f976e9e`)  
**Scope**: Admin portal UX improvements, bug fixes, and analytics enhancements.  
**Files changed**: `AdminPortal.tsx`, `AdminKnowledge.tsx`, `AdminDataManager.tsx`, `AskInnovatrBar.tsx`, `AdminRA.tsx`, `server/storage.ts`

---

## Change 1 — Admin Navigation Relabelling
**Commit**: `dd8ad58`  
**File**: `client/src/pages/portal/AdminPortal.tsx`

The top-level admin tab previously labelled **"Knowledge"** has been renamed to **"Ask Innovatr"** to better communicate its purpose to admins.

| Before | After |
|---|---|
| Tab label: `Knowledge` | Tab label: `Ask Innovatr` |

---

## Change 2 — Knowledge Section Default Tab & Tab Order
**Commit**: `dd8ad58`  
**File**: `client/src/pages/portal/AdminKnowledge.tsx`

Inside the Ask Innovatr (Knowledge) section, the two sub-tabs have been reordered and the default landing tab has changed.

| Before | After |
|---|---|
| Default tab: `Documents` | Default tab: `Company AI Settings` |
| Tab order: Documents → Ask Innovatr | Tab order: Company AI Settings → Documents |
| Tab label for AI section: `Ask Innovatr` | Tab label for AI section: `Company AI Settings` |

**Why**: Admins most frequently need to check or adjust AI settings. Showing AI Settings first reduces navigation clicks.

---

## Change 3 — Data Manager: Credential Fix for Link / Unlink Requests
**Commit**: `dd8ad58`  
**File**: `client/src/pages/portal/AdminDataManager.tsx`

All document link and unlink fetch calls were missing `credentials: "include"`, which caused them to fail silently in cookie-authenticated sessions.

| Location | Fix |
|---|---|
| `handleAddLink()` in `DocDetailPanel` | Added `credentials: "include"` to `POST /api/admin/data-manager/:id/links` |
| `handleRemoveLink()` in `DocDetailPanel` | Added `credentials: "include"` to `DELETE /api/admin/data-manager/:id/links/:linkedId` |
| Inline link button in document list rows | Added `credentials: "include"` to `POST /api/admin/data-manager/:id/links` |

**Impact**: Without this fix, link/unlink operations returned 401 in production despite the user being logged in.

---

## Change 4 — Data Manager: Upload PDF Button Always Visible
**Commit**: `dd8ad58`  
**File**: `client/src/pages/portal/AdminDataManager.tsx`

The "Upload PDF" button in the document list row was conditionally hidden when `canReExtract` was true. It is now always shown. The label switches based on whether a file already exists:

| State | Old behaviour | New behaviour |
|---|---|---|
| No PDF attached | "Upload PDF" button shown | "Upload PDF" button shown |
| PDF already attached | Button hidden when `canReExtract = true` | "Replace PDF" button shown |

---

## Change 5 — Data Manager: Migration Readiness Panel Ordering
**Commit**: `dd8ad58`  
**File**: `client/src/pages/portal/AdminDataManager.tsx`

The Migration Readiness panel now renders last in the layout column (CSS `order-last`), placing the pipeline board and document list above it. This improves scanning order — the most actionable content is seen first.

---

## Change 6 — AI Citation Cleanup in Ask Innovatr Responses
**Commit**: `e4b534c`  
**File**: `client/src/components/portal/AskInnovatrBar.tsx`

A `cleanSourceAnnotations()` post-processing function was added to sanitise AI response text before it is displayed.

**Before**: Responses occasionally contained raw inline citations like `(Source: [COMPANY DATA] absence)` when no matching source was found.  
**After**: These absent-source annotations are stripped. The phrase "training knowledge" (any capitalisation) is normalised to "Training Knowledge".

```
Pattern removed:  (Source: [COMPANY DATA] absence)
Pattern removed:  (Source: [TRENDS] absence)
Pattern normalised: "training knowledge" → "Training Knowledge"
```

**Impact**: Cleaner, more professional AI responses visible to all portal users.

---

## Change 7 — Data Manager: Document Linking Persistence Fix
**Commit**: `a1c0813`  
**File**: `client/src/pages/portal/AdminDataManager.tsx`

After adding or removing a document link, the links list was not refreshing correctly due to stale TanStack Query cache.

| Fix | Detail |
|---|---|
| Cache invalidation on add | `handleAddLink` and `handleRemoveLink` now explicitly invalidate the `adminDocLinksMap` query key after each operation |
| `targetId` capture timing | `targetId` is now captured into a local `const` before the state is cleared, preventing a race condition where the cleared state was used in the fetch body |
| Inline link row removed | The select-plus-button inline link UI was removed from the main document list rows; replaced with a compact **"N linked"** badge. Full link management is in the document detail panel. |

---

## Change 8 — Collapsible Token Budget Overview
**Commit**: `f635760`  
**File**: `client/src/pages/portal/AdminRA.tsx` — `UsageBarChart` component

The Token Budget Overview section (bar chart of per-company token usage) can now be collapsed to save screen space.

| Element | Behaviour |
|---|---|
| Chevron toggle button (top-right of section) | Clicking collapses/expands the chart body |
| Icon | `ChevronDown` when expanded, `ChevronUp` when collapsed |
| Default state | Expanded |
| Collapsed state | Section header remains visible; chart and all row content hidden |

---

## Change 9 — Token Budget Search & Tier Filtering
**Commit**: `0add0ff`  
**File**: `client/src/pages/portal/AdminRA.tsx` — `UsageBarChart` component

A search input and tier filter buttons were added to the Token Budget Overview.

### Search
- Text input filters company rows by name (case-insensitive, partial match).
- Live filtering — no submit button required.

### Tier filter buttons
Three mutually-exclusive filter buttons sit alongside the search input:

| Button | Condition |
|---|---|
| **All** | Show all companies (default) |
| **At risk ≥ 80%** | Show only companies at 80%+ budget consumption |
| **Over budget ≥ 100%** | Show only companies at or above 100% budget consumption |

### Dynamic chart behaviour
- Chart height recalculates from the filtered row count (minimum 80 px; 32 px per row).
- Y-axis domain updates to match filtered data.
- If no companies match the filter, an empty-state message is shown ("No companies match your filter").

---

## Change 10 — Conversation View: User, Date/Time, Spend & Query Count
**Commit**: `0c0dc9e`  
**Files**: `client/src/pages/portal/AdminRA.tsx`, `server/storage.ts`

The admin conversation panel now surfaces richer metadata on every thread and conversation view.

### Server change — `getRaThreadsByCompany`
`storage.ts`: The method now LEFT JOINs the `users` table so each thread row includes the display name of the user who created it (`userName`). The storage interface type was updated accordingly.

### Thread list rows
Each thread card in the list now shows:

| Field | Where shown | Before | After |
|---|---|---|---|
| User display name | Below thread title | Not shown | Shown in violet |
| Date | Metadata line | Date only (`03 Jul 2026`) | Date + time (`03 Jul 2026 09:24`) |

### Conversation header (when viewing a thread)
The subtitle beneath the thread title now includes:

```
[Source] · [N msgs] · [User Name] · [DD Mon YYYY HH:MM]
```

### Message view — stats summary bar
A compact stats bar is shown at the top of every conversation:

| Stat | Description |
|---|---|
| **Queries** | Count of user-role messages in the thread |
| **Tokens** | Total tokens across all messages |
| **Est. spend** | Tokens × $0.000000375 (blended GPT-4o-mini rate); coloured green when small, coral when > $0.01 |

### Message view — per-message spend
Each AI assistant message that has a token count now shows both:
```
1,234 tokens · $0.00046
```

**Spend rate used**: `$0.000000375 / token` (matches the existing company-level spend formula in `routes.ts`).
