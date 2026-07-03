# Test Suite — Innovatr Admin Portal v1.1
## Post-Migration Polish Changes

**Companion to**: `RELEASE_NOTES.md`  
**Prerequisites**: The full Ask Innovatr AI Feature Set is deployed and passing all tests in `TEST_PLAN.md`.  
**Test environment**: Admin user logged in, at least one company with RA data in the database.

---

## Environment Checklist

Before running any tests below, confirm:

- [ ] Server running without errors (`npm run dev`)
- [ ] Logged in as an ADMIN user
- [ ] At least one test company exists with `ra_settings` and at least one `ra_thread`
- [ ] Browser console open — watch for React errors throughout

---

## 1. Admin Navigation Relabelling

### TC-101 — "Ask Innovatr" tab label is correct

**Steps**:
1. Log in as admin.
2. Navigate to `/portal/admin`.

**Expected**:
- The tab bar shows the label **"Ask Innovatr"** (not "Knowledge").
- Clicking the tab opens the Knowledge/AI section.

**Failure indicator**: Tab still reads "Knowledge" — `AdminPortal.tsx` was not updated.

---

## 2. Knowledge Section Default Tab & Tab Order

### TC-102 — "Company AI Settings" is the default landing tab

**Steps**:
1. As admin, click the **"Ask Innovatr"** top-level tab.

**Expected**:
- The page opens directly on **"Company AI Settings"** (not "Documents").
- The `AdminRA` component is visible — company selector, settings form, token budget chart are present.

**Failure indicator**: Page opens on "Documents" (the old default) — `AdminKnowledge.tsx` default state was not updated.

### TC-103 — Tab order is correct inside Ask Innovatr

**Steps**:
1. Open the **Ask Innovatr** tab.
2. Inspect the two sub-tabs.

**Expected**:
- **"Company AI Settings"** is the first (leftmost) tab.
- **"Documents"** is the second tab.

**Failure indicator**: Tabs appear in reverse order.

### TC-104 — "Documents" tab still navigates to Data Manager

**Steps**:
1. Open the **Ask Innovatr** tab.
2. Click **"Documents"**.

**Expected**: `AdminDataManager` pipeline board loads correctly. Upload button is visible.

---

## 3. Data Manager: Credential Fix for Link / Unlink

### TC-105 — Adding a document link persists correctly

**Steps**:
1. Go to **Ask Innovatr → Documents**.
2. Select any document to open its detail panel.
3. In the "Linked Documents" section, choose a second document and click **Link**.

**Expected**:
- No 401 error in browser network tab.
- The linked document appears in the list immediately.
- Refreshing the page still shows the link (it persisted to the DB).

**DB verification**:
```sql
SELECT * FROM document_links WHERE doc_id = '<id>';
```
Two rows should exist (A→B and B→A).

**Failure indicator**: Network call returns 401, or the link disappears after page refresh — `credentials: "include"` missing from the fetch call.

### TC-106 — Removing a document link persists correctly

**Steps**:
1. With a linked pair from TC-105, click the **remove** button on one link.

**Expected**:
- No 401 error in the network tab.
- The linked document is removed from the list immediately.
- Refreshing the page confirms the link is gone.

**DB verification**:
```sql
SELECT * FROM document_links WHERE doc_id = '<id>';
-- Should return 0 rows
```

**Failure indicator**: 401 on DELETE call, or link reappears on refresh.

### TC-107 — Link counter badge ("N linked") shown in document list

**Steps**:
1. View the main document list in **Data Manager**.
2. Find a document that has at least one link.

**Expected**: A compact badge such as **"2 linked"** is visible on the document row. There is no inline select-dropdown or link button in the row itself.

**Failure indicator**: Inline select+button still visible in the list row, or badge missing entirely.

---

## 4. Data Manager: Upload PDF Button Always Visible

### TC-108 — "Upload PDF" button always appears on documents without a file

**Steps**:
1. In the **Data Manager** document list, find a document with `extractionStatus = "uploaded"` but no PDF file attached yet.

**Expected**: An **"Upload PDF"** button is visible on the row (amber outline style).

### TC-109 — "Replace PDF" label shown when a file already exists

**Steps**:
1. Find a document in the list that already has a PDF attached.

**Expected**: The same amber button reads **"Replace PDF"** instead of "Upload PDF".

**Failure indicator**: Button hidden entirely for documents where `canReExtract` is true (old conditional behaviour).

---

## 5. Data Manager: Migration Readiness Panel Ordering

### TC-110 — Migration Readiness panel renders at the bottom

**Steps**:
1. Open **Ask Innovatr → Documents** with multiple documents in the list.

**Expected**:
- The document pipeline board and document list appear **above** the Migration Readiness panel.
- The Migration Readiness panel is the last item in the left column.

**Failure indicator**: Migration Readiness panel appears at the top of the column, pushing the document list down.

---

## 6. AI Citation Cleanup

### TC-111 — Absent-source annotations are stripped from responses

**Steps**:
1. Open the **Ask Innovatr bar** (`Ctrl+K` or the floating button) while logged in as a member.
2. Ask a question that is unlikely to be in the knowledge base, e.g. *"Tell me about ancient Roman tax policy."*

**Expected**:
- The AI response does **not** contain text like `(Source: [COMPANY DATA] absence)` or `(Source: [TRENDS] absence)`.
- The response reads naturally — no raw citation annotations visible to the user.

**Failure indicator**: `(Source: [...] absence)` appears in rendered text — `cleanSourceAnnotations()` not applied.

### TC-112 — "Training Knowledge" is capitalised correctly

**Steps**:
1. Submit a query that the model answers from training data (no relevant reports).
2. Inspect the response text.

**Expected**: The phrase appears as **"Training Knowledge"** (capital T, capital K), not "training knowledge" or "TRAINING KNOWLEDGE".

**Failure indicator**: Lowercase variant visible in the response.

---

## 7. Document Linking: Cache Invalidation

### TC-113 — Links list refreshes immediately after adding a link

**Steps**:
1. Open a document detail panel.
2. Add a link to a second document.
3. Without refreshing the page, check the links list.

**Expected**: The newly linked document appears in the list **immediately** without a manual page refresh. The "N linked" badge in the parent list also updates.

**Failure indicator**: List shows old data until the page is refreshed — `queryClient.invalidateQueries` not called after mutation.

### TC-114 — Links list refreshes immediately after removing a link

**Steps**:
1. In a document detail panel with at least one link, click the remove button.
2. Without refreshing, check the links list.

**Expected**: The removed document disappears from the list immediately.

**Failure indicator**: Removed link still visible until page refresh.

### TC-115 — targetId race condition does not occur

**Steps**:
1. Select a document in the link dropdown.
2. Click **Link** immediately.

**Expected**: The correct document is linked (not an empty or stale ID). No console error such as "targetId is undefined".

**Failure indicator**: Link fails silently, or the wrong document is linked — indicates `targetId` was captured after state clear.

---

## 8. Collapsible Token Budget Overview

### TC-116 — Token Budget Overview collapses on click

**Steps**:
1. As admin, open **Ask Innovatr → Company AI Settings**.
2. Scroll to the **Token Budget Overview** section.
3. Click the **chevron toggle** button (top-right of the section header).

**Expected**:
- The chart and all company rows disappear.
- Only the section header remains visible.
- The chevron icon changes direction (pointing up when expanded, down when collapsed, or vice versa).

**Failure indicator**: Click has no effect — `isCollapsed` state not wired to the toggle.

### TC-117 — Token Budget Overview expands again on second click

**Steps**:
1. Collapse the section (TC-116).
2. Click the chevron button again.

**Expected**: Chart and company rows reappear. State correctly toggles back.

### TC-118 — Default state is expanded

**Steps**:
1. Navigate to **Company AI Settings** fresh (no prior interaction).

**Expected**: The Token Budget Overview is expanded by default — chart visible without any clicking.

---

## 9. Token Budget Search & Tier Filtering

### TC-119 — Search filters company rows by name

**Steps**:
1. In the **Token Budget Overview**, type part of a known company name into the search input.

**Expected**:
- Only rows matching the search term remain visible.
- Chart height shrinks to match the filtered row count.
- Clearing the search restores all rows.

**Failure indicator**: All rows still visible after typing — search input not wired to filter logic.

### TC-120 — "At risk ≥ 80%" filter shows only high-usage companies

**Steps**:
1. Click the **"At risk ≥ 80%"** filter button.

**Expected**:
- Only companies with token consumption ≥ 80% of their budget are shown.
- Companies below 80% are hidden.
- If no companies meet the threshold, an empty-state message is shown.
- The "At risk" button appears selected/active.

**DB setup if needed**:
```sql
UPDATE ra_settings SET tokens_used = monthly_token_budget * 0.85 WHERE company_id = '<id>';
```

### TC-121 — "Over budget ≥ 100%" filter shows only exhausted companies

**Steps**:
1. Click the **"Over budget ≥ 100%"** filter button.

**Expected**:
- Only companies at or above 100% budget consumption are shown.
- If none qualify, the empty-state message appears ("No companies match your filter").

**DB setup if needed**:
```sql
UPDATE ra_settings SET tokens_used = monthly_token_budget WHERE company_id = '<id>';
```

### TC-122 — "All" button clears the tier filter

**Steps**:
1. Apply any tier filter (TC-120 or TC-121).
2. Click **"All"**.

**Expected**: All company rows reappear. Chart returns to full height.

### TC-123 — Search and tier filter can be combined

**Steps**:
1. Apply the "At risk ≥ 80%" filter.
2. Also type a company name in the search input.

**Expected**: Only companies matching **both** conditions are shown (name matches AND at ≥ 80% budget).

### TC-124 — Empty state message shown when no rows match

**Steps**:
1. Type a search string that matches no company (e.g. `zzzzzz`).

**Expected**: A message like "No companies match your filter" is displayed instead of an empty chart.

### TC-125 — Chart height adjusts dynamically

**Steps**:
1. Note the chart height with all companies visible (e.g. 10 companies).
2. Apply a filter that reduces the count to 2 companies.

**Expected**: Chart height visibly decreases. Y-axis domain adjusts to the filtered data range.

---

## 10. Conversation View: User, Date/Time, Spend & Query Count

### TC-126 — User display name shown in thread list

**Steps**:
1. Open the conversation panel for any company (click the chat icon on a company row).
2. View the **Active** thread list.

**Expected**:
- Each thread row shows the user's display name below the thread title, in violet text.
- If a user has no display name set, the field is omitted (not shown as "null" or blank line).

**DB verification**:
```sql
SELECT rt.title, u.name AS user_name
FROM ra_threads rt
JOIN users u ON u.id = rt.user_id
WHERE rt.company_id = '<company-id>'
ORDER BY rt.updated_at DESC LIMIT 5;
```

**Failure indicator**: User name not visible — `getRaThreadsByCompany` not joining users table.

### TC-127 — Time shown alongside date in thread list rows

**Steps**:
1. View the thread list in the conversation panel.

**Expected**: Each row shows date **and** time, e.g. `03 Jul 2026 09:24`. Previously only the date was shown.

**Failure indicator**: Only date visible (no time).

### TC-128 — Thread header shows user, date, and time when viewing a conversation

**Steps**:
1. Click any thread in the list to open the message view.
2. Inspect the subtitle beneath the thread title in the panel header.

**Expected**: Subtitle reads something like:
```
Combined · 6 msgs · Jane Smith · 03 Jul 2026 09:24
```
All four pieces of information are present: source type, message count, user name, and full datetime.

**Failure indicator**: Missing user name or time — header not updated.

### TC-129 — Stats summary bar appears at the top of the message view

**Steps**:
1. Open any thread with at least one exchange (user message + assistant reply).

**Expected**: A compact stats bar is visible at the top of the message view (above the first message), showing three values:
- **Queries**: a number (count of user messages)
- **Tokens**: a formatted number (total tokens across all messages)
- **Est. spend**: a dollar value (e.g. `$0.0024`)

**Failure indicator**: Stats bar missing — IIFE wrapping the message view not rendered correctly.

### TC-130 — Query count is correct

**Steps**:
1. Open a thread where you know the number of user messages (e.g. a thread with 3 user messages).

**Expected**: The **Queries** stat shows `3`.

**DB verification**:
```sql
SELECT COUNT(*) FROM ra_messages
WHERE thread_id = '<id>' AND role = 'user';
```

### TC-131 — Token count matches sum of message token_count values

**Steps**:
1. Open a thread and note the **Tokens** figure in the stats bar.

**Expected**: Matches the sum of all `token_count` values for messages in that thread.

**DB verification**:
```sql
SELECT SUM(token_count) FROM ra_messages WHERE thread_id = '<id>';
```

### TC-132 — Estimated spend is calculated correctly

**Steps**:
1. Note the **Tokens** value from TC-131 (e.g. `8,000` tokens).
2. Check the **Est. spend** value shown in the stats bar.

**Expected**: `Est. spend = tokens × 0.000000375`
- Example: 8,000 tokens → `$0.0030`

### TC-133 — Est. spend colour changes at threshold

**Steps**:
1. Find a thread with total spend ≤ $0.01 (small conversation).
2. Find or create a thread with total spend > $0.01 (larger conversation).

**Expected**:
- Small spend (≤ $0.01): spend value shown in **green**.
- Larger spend (> $0.01): spend value shown in **coral/red**.

### TC-134 — Per-message spend shown on AI messages

**Steps**:
1. Open any thread with assistant messages that have a token count.
2. Inspect individual AI (assistant-role) message bubbles.

**Expected**: Below the message content, in small faded text:
```
1,234 tokens · $0.00046
```

**Failure indicator**: Only token count shown (old behaviour), or no footer text at all.

### TC-135 — User messages do not show token/spend footer

**Steps**:
1. View a conversation thread.
2. Inspect user-role message bubbles (shown in violet on the right).

**Expected**: No token count or spend information on user messages — the footer only appears on assistant messages.

**Failure indicator**: Token footer appearing on user bubbles.

### TC-136 — Archived threads also show user name and datetime

**Steps**:
1. Switch to the **Archived** tab in the conversation panel.
2. View any archived thread row.

**Expected**: Archived thread rows also display the user name and full date+time (same fields as active threads).

---

## Test Completion Checklist

| Area | Tests | Pass | Fail | Skip |
|---|---|---|---|---|
| Navigation relabelling | TC-101 | | | |
| Default tab & order | TC-102 – TC-104 | | | |
| Credential fix (link/unlink) | TC-105 – TC-107 | | | |
| Upload PDF button | TC-108 – TC-109 | | | |
| Readiness panel ordering | TC-110 | | | |
| Citation cleanup | TC-111 – TC-112 | | | |
| Link cache invalidation | TC-113 – TC-115 | | | |
| Collapsible budget chart | TC-116 – TC-118 | | | |
| Budget search & filtering | TC-119 – TC-125 | | | |
| Conversation enrichment | TC-126 – TC-136 | | | |

**Total tests**: 36  
All tests should pass before promoting the v1.1 build to production.

---

## Regression Tests (from TEST_PLAN.md)

Run these selected regression checks to confirm the v1.1 changes did not break existing behaviour:

| Original test | What to verify |
|---|---|
| TC-026 — Document links bidirectional | Linking still creates two rows in `document_links` |
| TC-037 — AdminRA page loads | Settings form, analytics chart still load on Company AI Settings tab |
| TC-038 — AdminDataManager pipeline board loads | Pipeline board still renders after layout change (`order-last` on readiness panel) |
| TC-034 — AskInnovatrBar renders | Bar opens, response streams, no console errors introduced by `cleanSourceAnnotations` |
