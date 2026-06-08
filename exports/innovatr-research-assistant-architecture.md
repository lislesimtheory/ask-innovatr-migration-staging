# Innovatr — Research Assistant Integration Architecture

## Overview

The Research Assistant is a persistent, streaming AI chat feature integrated across two surfaces:
1. **Portal (members-only)** — full thread history, source toggles, starter questions
2. **Homepage (public)** — embedded "Ask Innovatr AI" section, no auth required

---

## Changes by Layer

### 1. Database Schema — `shared/schema.ts`

Two new tables were added:

```
ra_threads
├── id          (uuid, primary key)
├── userId      (uuid → users.id)
├── companyId   (uuid, nullable)
├── title       (text)
├── sources     (text — "trends" | "all")
└── createdAt   (timestamp)

ra_messages
├── id          (uuid, primary key)
├── threadId    (uuid → ra_threads.id)
├── role        (text — "user" | "assistant")
├── content     (text)
└── createdAt   (timestamp)
```

**Insert schemas** (`insertRaThreadSchema`, `insertRaMessageSchema`) also added via `drizzle-zod`.

---

### 2. Storage Layer — `server/storage.ts`

New methods added to `IStorage` interface and `DatabaseStorage` class:

| Method | Description |
|--------|-------------|
| `getRaThreadsByUserId(userId)` | List all threads for a user |
| `getRaThread(id)` | Get single thread |
| `createRaThread(data)` | Create new thread |
| `updateRaThread(id, data)` | Update thread title/sources |
| `deleteRaThread(id)` | Delete thread + messages |
| `getRaMessagesByThreadId(threadId)` | Get all messages in a thread |
| `createRaMessage(data)` | Append a message |

---

### 3. Backend API — `server/routes.ts`

Two new route groups under `/api/ai/ra/`:

```
GET  /api/ai/ra/threads              → list threads for authenticated user
POST /api/ai/ra/threads              → create new thread
GET  /api/ai/ra/threads/:id          → get thread + messages
DELETE /api/ai/ra/threads/:id        → delete thread
POST /api/ai/ra/threads/:id/chat     → SSE streaming chat endpoint
```

#### SSE Streaming Chat (`POST /api/ai/ra/threads/:id/chat`)

- Accepts `{ message, sources }` in request body
- Saves the user message to `ra_messages`
- Calls the AI query handler with the message
- Streams response tokens back as Server-Sent Events:
  ```
  data: { "type": "token", "text": "..." }
  data: { "type": "done" }
  ```
- Saves the completed AI response to `ra_messages`
- Requires `requireAuth` middleware

#### Public AI Query (`POST /api/ai/query`)
- Used by the homepage embedded chat
- No auth required
- Same SSE streaming format
- `sources` scoped to `"trends"` for public access

---

### 4. Admin Access — `server/middleware.ts` + `shared/access.ts` + `client/src/contexts/AuthContext.tsx`

`lisle@simulationtheory.co.za` added to admin email whitelists in **three places**:

| File | What it controls |
|------|-----------------|
| `server/middleware.ts` — `ADMIN_EMAILS` | `requireAdmin` middleware gate on all `/api/admin/*` routes |
| `server/routes.ts` — local `isAdminUser()` | Per-route company data access guards |
| `shared/access.ts` — `isAdminUser()` | Shared server + client access checks |
| `client/src/contexts/AuthContext.tsx` — `applyAuthPayload()` | Client-side `isAdmin` flag (controls sidebar System section visibility) |

---

### 5. Portal UI — `client/src/components/portal/ResearchAssistant.tsx`

**New component** — full Research Assistant chat panel:

```
ResearchAssistant
├── Thread sidebar (list, create, delete, rename)
├── Source toggle ("Trends" | "All Sources")
├── Message stream (user bubbles violet, AI bubbles white card)
├── Starter question chips (shown on empty thread)
├── Streaming cursor indicator
└── SSE fetch → /api/ai/ra/threads/:id/chat
```

Styled to match the Planning Assistant layout in `ActPage.tsx`:
- Header: `darkMid` background, coral icon
- User messages: violet `#3A2FBF` background, white text
- AI messages: white card, `1px solid #EBEBEB` border
- Input: `#F5F5F5` background, coral focus border + send button

---

### 6. Portal Wiring — `client/src/pages/portal/ActPage.tsx`

`ResearchAssistant` added as a new tab in the **Act Phase** page:

```
Act Page Tabs
├── Gaps
├── Next Steps  
├── Planning    ← Planning Assistant chat (existing)
├── Research    ← Research Assistant (NEW)  ← added here
└── Insights AI
```

---

### 7. Homepage Section — `client/src/pages/InnovatrHome.tsx`

**New embedded section** `HomeAISection` added between `HomeMembershipSection` and `HomeTrendsSection`:

```
Homepage Section Order
├── Hero
├── Brand Strip
├── Insights / Services
├── Pricing
├── Membership (coral background)
├── Ask Innovatr AI  ← NEW (dark background, two-column)
│   ├── Left: headline + 4 starter prompt buttons
│   └── Right: embedded chat panel
│       ├── Header: darkMid bar, coral icon, "Live" badge
│       ├── Messages: same bubble style as Planning Assistant
│       └── Input: coral send button, coral focus border
└── Trends & Insights Carousel
```

Streams from `POST /api/ai/query` with `sources: "trends"` — no login required.

---

### 8. Admin Company Switcher — `client/src/pages/portal/PortalLayout.tsx`

New **"View as Company…"** picker added to portal sidebar under **System** section (admin-only):

```
Sidebar — System section (admin, not impersonating)
├── [Shield] Admin              → /portal/admin
└── [Building2] View as Company…  ← NEW
    └── Popover (opens upward)
        ├── Search input
        └── Company list (all companies from /api/admin/companies)
            └── Click → impersonateCompany(id) → redirect to /portal/dashboard
```

When a company is selected, the existing impersonation system takes over:
- Amber banner appears: "Viewing: [Company Name]"
- All API calls scoped to that company
- "Back to Companies" exits the view

---

## Data Flow Diagram

```
User types message
       │
       ▼
ResearchAssistant.tsx (client)
  POST /api/ai/ra/threads/:id/chat
       │
       ▼
server/routes.ts
  requireAuth → storage.createRaMessage (user msg)
       │
       ▼
AI Query Handler (server/ai-query-handler.ts)
  Fetches context from reports/trends library
       │
       ▼  SSE stream tokens
client receives tokens → renders streaming bubble
       │
       ▼  SSE "done"
storage.createRaMessage (assistant msg saved)
Thread sidebar updates via invalidateQueries
```

---

## Files Modified / Created

| File | Status | Change |
|------|--------|--------|
| `shared/schema.ts` | Modified | Added `ra_threads`, `ra_messages` tables |
| `server/storage.ts` | Modified | Added 7 RA storage methods |
| `server/routes.ts` | Modified | Added 5 RA routes + admin email |
| `server/middleware.ts` | Modified | Added admin email |
| `server/db.ts` | Modified | Switched to WebSocket Pool driver |
| `shared/access.ts` | Modified | Added admin email |
| `client/src/contexts/AuthContext.tsx` | Modified | Added admin email |
| `client/src/pages/portal/PortalLayout.tsx` | Modified | Added admin company switcher |
| `client/src/pages/portal/ActPage.tsx` | Modified | Added Research Assistant tab |
| `client/src/pages/InnovatrHome.tsx` | Modified | Added HomeAISection |
| `client/src/components/portal/ResearchAssistant.tsx` | **Created** | Full RA chat component |
