# Innovatr Platform — "Ask Innovatr" Feature Update Brief
### Version 2.0 — Full Build Complete
**Date**: 3 July 2026  
**Status**: Production-ready  
**Prepared for**: Internal team / stakeholder review

---

## Overview

This document is a complete record of everything built and shipped in the "Ask Innovatr" AI feature set. It supersedes all previous brief notes and reflects the final state of the platform as of this release.

The feature set covers four major capability areas:
1. **Ask Innovatr** — AI query bar for members
2. **Research Assistant** — persistent multi-turn AI conversations
3. **Data Manager** — document upload, extraction, and AI enrichment pipeline
4. **Admin AI Dashboard** — usage monitoring, budget control, and conversation visibility

---

## Part 1 — Ask Innovatr (Member-Facing AI Query Bar)

### What it does
Ask Innovatr is a floating text bar available on every portal page. Members type a question and receive a structured AI response drawing from Innovatr's research library, company-specific documents, and/or study data. Responses are streamed in real-time.

### Where it appears
Available on: Dashboard, Explore, Test, Act, and as a dedicated full-page experience at `/portal/ask`.

### Key features completed

**Query bar**
- Fixed-position floating bar at the bottom of every portal page
- Global keyboard shortcut: `Ctrl+K` / `⌘K` opens the bar from anywhere in the portal
- Works for both anonymous visitors (using a global query limit) and logged-in members

**Source selection**
Members choose which data the AI draws from:
- **Innovatr Trend Library** — Innovatr's curated public reports (IRL, Insights, Launch series)
- **Client Reports** — company-specific documents managed via Data Manager
- **My Documents** — documents uploaded directly by the member
- **Combined** — all available sources together

Members can also pin specific individual reports from a list below the input field. Pinned reports are always included regardless of count limits.

**Deep Research mode**
Toggling Deep Research instructs the AI to use a larger context window and produce a more detailed, citation-rich response. Useful for strategic questions.

**Stage awareness**
The AI is context-aware of where the member is in the research journey (Explore / Test / Act) and adjusts suggested questions and framing accordingly.

**Response format**
- Streaming text response (appears word-by-word, not all at once)
- Key findings displayed as expandable cards below the main response
- Citations panel shows the source reports used, with series badges and relevant excerpts
- "Training Knowledge" is clearly labelled when the AI draws on its base model rather than Innovatr data

**Response quality fix (v1.1)**
AI responses previously included raw inline annotations like `(Source: [COMPANY DATA] absence)` when no matching source was found. These are now automatically stripped before display. The label "Training Knowledge" is also consistently capitalised.

**Query counting**
Each successful query increments the member's query counter. Budget limits are enforced before the AI call is made, so members see a clear message when their allocation is exhausted rather than an error.

**Error handling**
If the AI provider returns an error, the member sees a friendly message. An automated alert email is sent to the admin via Resend so the issue can be investigated immediately.

---

## Part 2 — Research Assistant (Persistent AI Conversations)

### What it does
The Research Assistant provides a full multi-turn chat experience. Conversations are saved, can be continued across sessions, and are accessible to admins for monitoring.

### Where it appears
- Embedded panel: available in each of the three portal phases (Explore, Test, Act)
- Conversation history page: `/portal/conversations`

### Key features completed

**Conversation threads**
- Every conversation is stored as a thread tied to the member's user account and company
- Threads persist across sessions — members can return to an earlier conversation and continue it
- The AI always has full memory of prior turns within a thread; history is never reset

**Thread management**
- Members can view all their active threads from the conversations page
- Each thread shows a preview, the source type used, message count, and timestamp
- Members can archive (soft-delete) conversations they no longer need
- Archived conversations are not permanently deleted — admins can retrieve them

**Source and phase context**
Each thread is tagged with the source type used (Trends, Research, Combined) and the portal phase it was started from. This helps the AI maintain relevant context.

**Per-message token tracking**
Every AI response records how many tokens were used. This feeds into the budget management system.

---

## Part 3 — Data Manager (Document Pipeline)

### What it does
Data Manager is the admin tool for uploading, processing, and managing documents that the AI draws from when answering member queries.

### Where it appears
Admin portal → Ask Innovatr → Documents tab

### Key features completed

**Supported file formats**
PDF, PPTX, DOCX, CSV

**Processing pipeline**
Documents move through the following stages automatically after upload:

```
Uploaded → Extracted → Analysing → AI Ready
```

- **Extracted**: Text is pulled from the document (text layer for most PDFs; visual OCR for image-heavy/scanned PDFs)
- **Analysing**: GPT-4o-mini generates a plain-language summary, detects the industry, and produces 5–10 descriptive tags
- **AI Ready**: Document is available for use in Ask Innovatr queries

**Scanned PDF support**
If a PDF has fewer than 30 words per page (image-heavy or scanned), the system automatically switches to a vision-based extraction method. Pages are rasterised and sent to GPT-4o vision for text recognition. Up to 30 pages are processed per document.

**Pipeline board UI**
The admin UI shows all documents grouped by status, with word counts, page counts, and character counts for a quick visual check of extraction quality. Admins can also view the extracted text in full to verify accuracy.

**Push to Insights Library**
Once a document is AI Ready, admins can push it directly into the Innovatr Insights Library. The document becomes searchable and citable by the Ask Innovatr AI. Removing from the library is a one-click operation.

**Document linking**
Documents can be linked to each other (e.g. a trend report linked to a related client report). Links are bidirectional — linking A to B automatically makes B link back to A. Linked documents are surfaced together in AI context assembly.

**Bulk processing**
Multiple documents can be selected and run through extraction + AI analysis in a single operation.

**Document types**
- `Trend` — goes into the Innovatr Trends Library (available to all companies in queries)
- `Client` — scoped to a specific company (only available to that company's members)
- `Study` — linked to a research study

**Upload PDF button (v1.1 fix)**
The "Upload PDF" button is now always visible on each document row. If a file already exists, the label reads "Replace PDF" instead.

**Document linking persistence fix (v1.1)**
A bug where linked documents did not persist after the page was refreshed has been fixed. The links list now updates immediately after adding or removing a link, without requiring a page reload.

**Readiness panel position (v1.1)**
The Migration Readiness panel now appears at the bottom of the page, keeping the actionable pipeline board and document list at the top.

---

## Part 4 — My Documents (Member Self-Upload)

### What it does
Members can upload their own documents to a personal library, which can then be used as a source in Ask Innovatr queries.

### Where it appears
`/portal/my-documents`

### Key features completed
- Upload PDF, DOCX, or CSV directly from the member portal
- Documents go through the same extraction and AI analysis pipeline as admin-uploaded documents
- Once AI Ready, documents appear as an option in the Ask Innovatr source selector under "My Documents"
- Members can delete documents from their library
- Documents are company-scoped — visible only to members of the same company

---

## Part 5 — AI Engine (Backend)

### What it does
The AI engine handles all AI provider connections, query routing, context assembly, budget enforcement, and response streaming.

### Key features completed

**Multi-provider support**
- **OpenAI**: GPT-4o, GPT-4o-mini, GPT-5 and other listed models
- **Anthropic**: Claude Sonnet (claude-sonnet-4-5) via the Anthropic SDK
- **Ollama**: Local models for self-hosted deployments
- Provider is configurable per company via admin settings

**Context assembly**
Before sending a query to the AI, the system:
1. Searches the Innovatr trend catalogue using BM25-style scoring
2. Fetches relevant client reports and member documents
3. Extracts and trims text proportionally to stay within the configured character limit
4. Assembles a prompt with the right richness tier (no data / sparse data / good data / custom)

**Configurable limits**
All context limits — maximum characters, number of trend results, number of client reports — are set in admin settings per company. Nothing is hardcoded.

**Budget enforcement**
Three budget modes are supported:
- **Queries**: cap the number of queries per month
- **Tokens**: cap the total LLM tokens used per month
- **USD**: cap estimated spend per month

Budget is checked before every AI call. If the limit is reached, the member sees a clear message. Admins can reset the counter at any time.

**Query limit hierarchy**
Limits resolve in order: explicit company override → membership tier hard limit → global editable limits → hardcoded fallback. This ensures every company always has a limit in force.

**80% alert**
When a company reaches 80% of their token budget, an automated alert email is sent to the admin via Resend. The alert is logged and won't re-fire until the budget resets.

---

## Part 6 — Admin AI Dashboard (Company AI Settings)

### What it appears
Admin portal → Ask Innovatr → Company AI Settings tab

*Note (v1.1): This section was previously labelled "Knowledge" in the top navigation and "Ask Innovatr" in the sub-tab. Both labels have been updated for clarity — the top tab is now "Ask Innovatr" and the sub-tab is "Company AI Settings". The Company AI Settings tab is now the default landing view.*

### Key features completed

**Per-company AI settings**
Each company can have its own AI configuration, or inherit from the global default:
- AI provider and model
- API key override (if the company uses their own key)
- Monthly token budget and query budget
- Context limits (max characters, max reports in context)
- Feature flags: show token counter, show spend, show queries remaining

**Prompt template editor**
Four system prompt templates are editable by admins, selected automatically based on data richness:
- No reports available
- Few reports (1–2)
- Good data (3+ reports with extracted text)
- Default fallback

**Token Budget Overview**
A bar chart shows all companies' token consumption as a percentage of their budget.

*New in v1.1:*
- **Collapsible**: click the chevron to collapse/expand the chart
- **Search**: filter companies by name using the live search input
- **Tier filters**: three buttons — All / At risk (≥80%) / Over budget (≥100%) — to quickly surface companies that need attention
- Chart height and axis scale update dynamically to match the filtered view

**Company analytics**
A 30-day query activity chart shows daily usage for the selected company.

**Conversation inspector**
Admins can open a conversation panel for any company and view:
- All active conversation threads
- Archived threads
- Declined queries (queries blocked by the budget guardrail)

*New in v1.1 — Thread list now shows:*
- The name of the user who started each conversation (shown in violet)
- Full date and time (not just date)

*New in v1.1 — Conversation view now shows:*
- A stats summary bar at the top: **Queries** (user message count), **Tokens** (total), **Est. spend** (in USD, coloured green or coral by size)
- Per AI message: token count and estimated cost (e.g. `1,234 tokens · $0.00046`)
- The conversation header shows user name, date, and time

**Declined query log**
Queries blocked by the budget guardrail are logged and visible in the admin panel, tagged with the user and timestamp. Useful for tuning sensitivity.

**Notification log**
The last 100 budget-alert emails are listed in the admin panel with company name, percentage used, and send timestamp.

**Budget reset**
One-click reset of both token and query counters for any company.

---

## Part 7 — Dig ETL API Integration

### What it does
Connects the member portal to the Innovatr Dig research database via a secure server-side proxy. Dig data can be used as a source in Ask Innovatr queries (vector search) and surfaced in dedicated UI components.

### Key features completed
- 9 proxy routes covering: studies, study detail, concepts, concept detail, heatmap, ranking, demographics, themes, and vector search
- All routes require authentication; company ID is passed as a header to scope results
- 6 UI components: Concept Detail Panel, Concept Ranking Table, Demographics Charts, Heatmap Overlay, Theme Summary, Verbatim Search Box
- Vector search endpoint powers semantic search within Ask Innovatr when Dig is the selected source

---

## Summary of Changes by Version

### v1.0 — Initial Build (Migration Pack)
Full implementation of all features described in Parts 1–7 above.

### v1.1 — Admin Portal Polish
| # | Change |
|---|---|
| 1 | Top-level admin tab renamed from "Knowledge" → **"Ask Innovatr"** |
| 2 | Sub-tab order reversed; default landing is now **"Company AI Settings"** |
| 3 | Credential fix on document link/unlink requests (was silently failing in production) |
| 4 | Upload PDF button always visible; shows **"Replace PDF"** when a file already exists |
| 5 | Migration Readiness panel moved to bottom of Data Manager page |
| 6 | AI response cleanup: absent-source annotations stripped; "Training Knowledge" capitalised |
| 7 | Document link list refreshes immediately after add/remove (cache invalidation fix) |
| 8 | Token Budget Overview is **collapsible** via a chevron toggle |
| 9 | Token Budget Overview has **search + tier filters** (All / ≥80% / ≥100%); dynamic chart |
| 10 | Conversation inspector shows **user name, date+time, query count, tokens, estimated spend** |

---

## Outstanding Items (Carried Forward)

The following items were noted in earlier brief versions and remain open:

1. **My Studies integration** — confirming where study data is pulled from and ensuring Dig/study data is correctly mapped for all companies
2. **Full accessibility audit** — keyboard navigation and screen reader testing across new components
3. **Responsiveness** — mobile/tablet layout pass on Data Manager and Admin RA panels
4. **Analytics expansion** — deeper engagement metrics for the new AI flows (per-user breakdown, source selection patterns)
5. **Tier mapping** — formal mapping of membership tiers to AI feature access levels
6. **Final UX/UI pass** — visual polish and copy review across all new pages
7. **Feedback collection** — in-product feedback mechanism for AI response quality
