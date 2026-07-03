# Test Suite — Ask Innovatr Staging
**Version**: 1.0
**Date**: 3 July 2026
**Scope**: Full staging environment from first run — covers environment setup validation, all v1.1 polish changes, and core v1.0 feature smoke tests.

Test IDs start at **TC-201** to avoid collision with the main project's existing test suite (TC-101 – TC-136).

**Legend**: ✅ Pass · ❌ Fail · ⚠️ Partial

---

## Group A — Environment Setup

### TC-201 — App starts without errors
**Steps**:
1. Click Run / Start application in Replit.
2. Wait for the preview pane to load.
3. Check the Console tab for any red error lines.

**Expected**: Innovatr homepage loads in the preview. No red TypeScript or server errors in the console.

---

### TC-202 — Database tables created
**Steps**:
1. Open the Shell tab.
2. Run: `npm run db:push`

**Expected**: Output contains no errors. Tables already exist — the command is a no-op and exits cleanly.

---

### TC-203 — Demo seed data present
**Steps**:
1. Open the Shell.
2. Run:
```
node -e "const {Pool}=require('@neondatabase/serverless');const p=new Pool({connectionString:process.env.DATABASE_URL});p.query('SELECT count(*) FROM companies').then(r=>console.log('Companies:',r.rows[0].count)).catch(e=>console.error(e.message))"
```

**Expected**: Prints `Companies: 2` or higher.

---

### TC-204 — Global AI settings row exists
**Steps**:
1. Open the Shell.
2. Run:
```
node -e "const {Pool}=require('@neondatabase/serverless');const p=new Pool({connectionString:process.env.DATABASE_URL});p.query(\"SELECT count(*) FROM ra_settings WHERE company_id IS NULL\").then(r=>console.log('Global RA row:',r.rows[0].count)).catch(e=>console.error(e.message))"
```

**Expected**: Prints `Global RA row: 1`. If `0`, run the seed SQL from the staging setup guide (Step 10).

---

### TC-205 — Admin login works
**Steps**:
1. Open the app preview.
2. Click the login button.
3. Enter email `admin@innovatr.co.za` and password `innovatr2024`.
4. Click Sign In.

**Expected**: Redirected to the member portal dashboard. Admin-only nav items are visible in the sidebar.

---

### TC-206 — Member login works
**Steps**:
1. Log out if already logged in.
2. Log in with a seeded member account.
3. Click Sign In.

**Expected**: Redirected to the member portal. Admin-only nav items are **not** visible.

---

### TC-207 — Logout works
**Steps**:
1. While logged in, find the logout button (bottom of the sidebar or user dropdown).
2. Click Logout.

**Expected**: Redirected to homepage or login. Navigating to `/portal` redirects back to login.

---

## Group B — Admin Navigation (v1.1)

### TC-208 — Top admin tab is labelled "Ask Innovatr"
**Steps**:
1. Log in as admin.
2. Navigate to the admin page (`/portal/admin`).
3. Look at the tab row across the top.

**Expected**: One tab reads **"Ask Innovatr"** — not "Knowledge".

---

### TC-209 — Clicking "Ask Innovatr" lands on "Company AI Settings" by default
**Steps**:
1. Click the **"Ask Innovatr"** tab.

**Expected**: The default visible sub-tab is **"Company AI Settings"** — not "Documents".

---

### TC-210 — Sub-tab order is correct
**Steps**:
1. On the Ask Innovatr admin tab, look at the two sub-tabs.

**Expected**: **"Company AI Settings"** is the first (left) tab; **"Documents"** is second.

---

## Group C — Admin RA: Token Budget Overview (v1.1)

### TC-211 — Token Budget Overview is visible by default
**Steps**:
1. Navigate to Admin → Ask Innovatr → Company AI Settings.
2. Scroll down to the Token Budget Overview bar chart.

**Expected**: Chart is visible and shows at least one company row.

---

### TC-212 — Chart collapses on chevron click
**Steps**:
1. Find the **chevron icon** (▲/▼) in the top-right of the Token Budget Overview header.
2. Click it.

**Expected**: Chart body disappears. Only the header remains. Icon direction reverses.

---

### TC-213 — Chart re-expands on second chevron click
**Steps**:
1. With chart collapsed, click the chevron again.

**Expected**: Chart body reappears.

---

### TC-214 — Search input filters companies by name
**Steps**:
1. Expand the chart if collapsed.
2. Type part of a known company name in the search input (magnifying glass icon).

**Expected**: Only matching companies remain. Chart rescales to the filtered set.

---

### TC-215 — Search shows empty state when no match
**Steps**:
1. Type `zzz` (or any string matching no company name) in the search input.

**Expected**: "No companies match your filter." message appears.

---

### TC-216 — "All" filter shows all companies
**Steps**:
1. Click the **"All"** filter button.

**Expected**: All companies visible. "All" button appears selected/highlighted.

---

### TC-217 — "At risk (≥80%)" filter works
**Steps**:
1. Click **"At risk (≥80%)"**.

**Expected**: Only companies at 80%–99% budget consumption shown (or empty state if none).

---

### TC-218 — "Over budget (≥100%)" filter works
**Steps**:
1. Click **"Over budget (≥100%)"**.

**Expected**: Only companies at or above 100% budget shown (or empty state if none).

---

## Group D — Admin RA: Conversation Inspector (v1.1)

### TC-219 — Thread list shows user display name
**Steps**:
1. In Admin → Ask Innovatr → Company AI Settings, select a company with threads.
2. Find the conversation thread list for that company.
3. Look at each thread card.

**Expected**: A user display name appears in **violet** below each thread title.

---

### TC-220 — Thread list shows date and time
**Steps**:
1. In the same thread list, look at the date shown on each card.

**Expected**: Date includes time — e.g. `03 Jul 2026 09:24` — not just `03 Jul 2026`.

---

### TC-221 — Opening a thread shows the stats bar
**Steps**:
1. Click on any thread.
2. Look at the top of the message area (above the first message).

**Expected**: A compact bar shows three stats: **Queries**, **Tokens**, **Est. spend**.

---

### TC-222 — Stats bar Queries count is accurate
**Steps**:
1. Note the Queries number in the stats bar.
2. Count the violet (user) message bubbles in the conversation below.

**Expected**: Queries number matches the count of user messages.

---

### TC-223 — Stats bar shows Tokens count
**Expected**: A non-zero number is shown (assuming the thread has at least one AI response with token data).

---

### TC-224 — Est. spend colour is correct
**Expected**: Green when spend is < $0.01; coral/red when ≥ $0.01.

---

### TC-225 — AI messages show per-message token count and spend
**Steps**:
1. Look at AI (assistant) messages in the open conversation — left-aligned, grey background.

**Expected**: A small line beneath each AI message reads e.g. `1,234 tokens · $0.00046`.

---

### TC-226 — User messages have no token/spend footer
**Steps**:
1. Look at user messages — right-aligned, violet background.

**Expected**: No token count or spend line beneath user messages.

---

## Group E — Ask Innovatr Bar (v1.0 core)

### TC-227 — Ask bar opens with keyboard shortcut
**Steps**:
1. Log in, navigate to the portal dashboard.
2. Press `Ctrl+K` (Windows/Linux) or `⌘K` (Mac).

**Expected**: Ask Innovatr floating bar opens at the bottom of the screen.

---

### TC-228 — Ask bar present on Explore phase page
**Steps**:
1. Navigate to the Explore phase.
2. Look at the bottom of the screen.

**Expected**: Ask Innovatr bar is visible or accessible via keyboard shortcut.

---

### TC-229 — Submitting a question returns a streamed response
**Steps**:
1. Open the Ask bar.
2. Type `What are the latest consumer trends?`
3. Press Enter or click Send.

**Expected**: Response streams in word by word. No error message.

---

### TC-230 — No raw source annotations in response
**Steps**:
1. After TC-229, read through the full response text.

**Expected**: No text like `(Source: [COMPANY DATA] absence)` or `(Source: [TRENDS] absence)` anywhere.

---

### TC-231 — "Training Knowledge" capitalisation is correct
**Steps**:
1. Ask a question likely answered from base training, e.g. `What is market segmentation?`
2. Look at any source labels in the response.

**Expected**: Label reads `(Source: Training Knowledge)` with capital T and K — never all-lowercase.

---

### TC-232 — Source selector changes data source
**Steps**:
1. Open the Ask bar.
2. Select **"Innovatr Trend Library"** as the source.
3. Submit a question about market trends.

**Expected**: Response references Innovatr reports. Citations panel shows report titles.

---

## Group F — Data Manager (v1.0 core + v1.1 fixes)

### TC-233 — Data Manager page loads
**Steps**:
1. Log in as admin.
2. Navigate to Ask Innovatr → Documents tab.

**Expected**: Data Manager pipeline board loads with status columns and any existing documents.

---

### TC-234 — Upload PDF button always visible
**Steps**:
1. In the document list, find a document that already has a PDF attached.

**Expected**: Button reads **"Replace PDF"** — not hidden. For documents with no file, button reads **"Upload PDF"**.

---

### TC-235 — Upload a new PDF
**Steps**:
1. Click **"Upload PDF"** on a document row with no file.
2. Select a PDF from your computer.

**Expected**: Document row updates; status begins changing as processing starts.

---

### TC-236 — Link two documents
**Steps**:
1. Open any document's detail view.
2. Find the Links section.
3. Select another document and click **"Add link"**.

**Expected**: Linked document appears in the links list immediately without page reload.

---

### TC-237 — Document link persists after page reload
**Steps**:
1. After TC-236, reload the page.
2. Re-open the same document's detail view.

**Expected**: The link from TC-236 is still there.

---

### TC-238 — Remove a document link
**Steps**:
1. In the links list, click the remove/unlink button.

**Expected**: Link disappears from the list immediately without page reload.

---

### TC-239 — Migration Readiness panel is last on the page
**Steps**:
1. On the Data Manager page, scroll from top to bottom.

**Expected**: Pipeline board and document list appear **above** the Migration Readiness panel. Readiness panel is the last element.

---

## Group G — Research Assistant (v1.0 core)

### TC-240 — Research Assistant accessible from Explore phase
**Steps**:
1. Navigate to the Explore phase.
2. Look for a Research Assistant chat panel.

**Expected**: Chat interface is visible with text input and source selector.

---

### TC-241 — Sending a message in a new thread works
**Steps**:
1. Type a message in the Research Assistant and press Send.

**Expected**: New thread created. AI response streams back.

---

### TC-242 — Thread is visible on Conversations page
**Steps**:
1. After TC-241, navigate to `/portal/conversations` (sidebar: "Conversations").

**Expected**: Thread from TC-241 appears in the list with a message preview.

---

### TC-243 — Archiving a thread removes it from the active list
**Steps**:
1. On the Conversations page, click the archive/delete icon on the thread from TC-241.

**Expected**: Thread disappears from the active list. No error.

---

## Group H — My Documents (v1.0 core)

### TC-244 — My Documents page loads
**Steps**:
1. Log in as a member (non-admin).
2. Navigate to `/portal/my-documents` via the sidebar.

**Expected**: My Documents page loads.

---

### TC-245 — Upload a document
**Steps**:
1. Click the upload button.
2. Select a PDF, DOCX, or CSV file.

**Expected**: Document appears in the list with a processing status indicator.

---

### TC-246 — Uploaded document appears in Ask bar source selector
**Steps**:
1. After TC-245, wait for status to reach "AI Ready" (refresh to check).
2. Open the Ask bar.
3. Check the source selector options.

**Expected**: "My Documents" is available as a source.

---

## Group I — Regression: Core Site Pages

### TC-247 — Homepage loads
Navigate to the root URL.
**Expected**: Innovatr homepage renders with hero, services, and pricing sections.

### TC-248 — Contact page loads
Navigate to `/contact`.
**Expected**: Contact form renders without errors.

### TC-249 — Portal redirects unauthenticated users
While logged out, navigate to `/portal`.
**Expected**: Redirected to login — not a white screen or 404.

### TC-250 — Ask Innovatr standalone page loads
Navigate to `/portal/ask`.
**Expected**: Full-page Ask Innovatr experience renders with source selector and input bar.

---

## Pass Criteria Summary

| Group | TCs | Gate |
|---|---|---|
| A — Environment setup | TC-201 – TC-207 | All must pass before continuing |
| B — Admin navigation (v1.1) | TC-208 – TC-210 | All must pass |
| C — Token budget chart (v1.1) | TC-211 – TC-218 | All must pass |
| D — Conversation inspector (v1.1) | TC-219 – TC-226 | All must pass |
| E — Ask bar core | TC-227 – TC-232 | TC-229, TC-230, TC-231 are critical |
| F — Data Manager core + fixes | TC-233 – TC-239 | TC-234, TC-237 are v1.1 regression checks |
| G — Research Assistant | TC-240 – TC-243 | Smoke test — TC-241 is critical |
| H — My Documents | TC-244 – TC-246 | Smoke test |
| I — Regression | TC-247 – TC-250 | All must pass |
