/**
 * ROUTES PATCH — "Ask Innovatr" AI Feature Set
 * =============================================
 * This file documents every API route that must be registered in your
 * Express application (server/routes.ts) to support the Ask Innovatr bar,
 * Research Assistant, Data Manager, and Dig ETL proxy.
 *
 * Each route block shows:
 *   METHOD  PATH                             AUTH        DESCRIPTION
 *
 * The full route handler implementations live in your server/routes.ts.
 * Use this file as a registration checklist when merging into a new project.
 *
 * Required middleware & helpers assumed to already exist:
 *   - requireAuth(req, res, next)  — session auth middleware
 *   - requireAdmin(req, res, next) — admin role check middleware
 *   - optionalAuth(req, res, next) — sets req.user if session present, never blocks
 *   - multer upload instances for multipart/form-data
 *
 * Required npm packages:
 *   openai, @anthropic-ai/sdk, jszip, pdf-parse, multer
 *   (pdf-vision extraction also needs pdftoppm system binary — poppler-utils)
 *
 * Required environment secrets:
 *   OPENAI_API_KEY        — used by Ask Innovatr bar and Data Manager analysis
 *   ANTHROPIC_API_KEY     — used when aiProvider = "anthropic" in ra_settings
 *   DIG_ETL_SERVICE_TOKEN — used by Dig ETL proxy routes
 */

// ═══════════════════════════════════════════════════════════════════════════════
// 1. ASK INNOVATR — Public AI Query Bar
// ═══════════════════════════════════════════════════════════════════════════════
// These routes serve the homepage/portal AI query bar. The main query route
// streams a Server-Sent Events (SSE) response and runs an LLM prompt against
// the Innovatr PDF catalogue plus the authenticated user's company data.

export const ASK_INNOVATR_ROUTES = [
  {
    method: "POST",
    path: "/api/ai/query",
    auth: "optionalAuth",           // works for anonymous + logged-in users
    description: [
      "Main Ask Innovatr query endpoint. Streams SSE chunks.",
      "Body: { query, sources, phase?, deepResearch?, conversationHistory?,",
      "        companyId?, trendReportIds?, clientReportIds?, studyIds?,",
      "        memberDocIds?, providerConfig? }",
      "Checks monthly query budget (ra_settings), runs PDF search, fetches",
      "company studies + client reports, calls LLM (OpenAI/Anthropic/Ollama),",
      "saves response to ra_threads/ra_messages, increments queriesUsed.",
      "SSE events: data: {type:'chunk',text}, data: {type:'meta',...}, data: [DONE]",
    ].join("\n"),
  },
] as const;

// ═══════════════════════════════════════════════════════════════════════════════
// 2. RESEARCH ASSISTANT — Member Thread Management
// ═══════════════════════════════════════════════════════════════════════════════

export const RA_MEMBER_ROUTES = [
  {
    method: "GET",
    path: "/api/ai/ra/threads",
    auth: "requireAuth",
    description: "List all non-archived RA threads for the authenticated user.",
  },
  {
    method: "POST",
    path: "/api/ai/ra/threads",
    auth: "requireAuth",
    description: "Create a new RA thread. Body: { sources, title?, companyId? }",
  },
  {
    method: "GET",
    path: "/api/ai/ra/threads/:threadId/messages",
    auth: "requireAuth",
    description: "Return all messages for a thread. User must own the thread.",
  },
  {
    method: "DELETE",
    path: "/api/ai/ra/threads/:threadId",
    auth: "requireAuth",
    description: "Soft-delete (archive) a thread. User must own the thread.",
  },
  {
    method: "POST",
    path: "/api/ai/ra/threads/:threadId/chat",
    auth: "requireAuth",
    description: [
      "Stream an RA chat turn. Loads thread history from ra_messages,",
      "fetches company context (studies, reports, member docs), runs LLM,",
      "saves user + assistant messages to ra_messages, updates thread preview.",
      "Same SSE protocol as /api/ai/query.",
    ].join("\n"),
  },
] as const;

// ═══════════════════════════════════════════════════════════════════════════════
// 3. ADMIN — Research Assistant Settings & Analytics
// ═══════════════════════════════════════════════════════════════════════════════

export const RA_ADMIN_ROUTES = [
  {
    method: "GET",
    path: "/api/admin/ra/settings",
    auth: "requireAdmin",
    description: "Return global RA settings row (companyId = null).",
  },
  {
    method: "GET",
    path: "/api/admin/ra/settings/:companyId",
    auth: "requireAdmin",
    description: "Return per-company RA settings. Creates row from global defaults if missing.",
  },
  {
    method: "PUT",
    path: "/api/admin/ra/settings/:companyId",
    auth: "requireAdmin",
    description: "Update RA settings for a company. Body: Partial<RaSettings>.",
  },
  {
    method: "POST",
    path: "/api/admin/ra/reset-tokens/:companyId",
    auth: "requireAdmin",
    description: "Reset tokensUsed and queriesUsed to 0 for the given company.",
  },
  {
    method: "GET",
    path: "/api/admin/ra/prompts",
    auth: "requireAdmin",
    description: "List all ra_prompt_templates rows.",
  },
  {
    method: "GET",
    path: "/api/admin/ra/prompts/:key",
    auth: "requireAdmin",
    description: "Return a single prompt template by key.",
  },
  {
    method: "PUT",
    path: "/api/admin/ra/prompts/:key",
    auth: "requireAdmin",
    description: "Update the body of a prompt template. Body: { body: string }.",
  },
  {
    method: "GET",
    path: "/api/admin/ra/notification-log",
    auth: "requireAdmin",
    description: "Return the last 100 budget-alert notification log rows.",
  },
  {
    method: "GET",
    path: "/api/admin/ra/stats/:companyId",
    auth: "requireAdmin",
    description: "Return thread count + total messages for a company.",
  },
  {
    method: "GET",
    path: "/api/admin/ra/companies/:companyId/threads",
    auth: "requireAdmin",
    description: "Return non-archived threads for a company (admin view).",
  },
  {
    method: "GET",
    path: "/api/admin/ra/companies/:companyId/threads/archived",
    auth: "requireAdmin",
    description: "Return archived threads for a company.",
  },
  {
    method: "PATCH",
    path: "/api/admin/ra/threads/:threadId/archive",
    auth: "requireAdmin",
    description: "Toggle the archived flag on a thread.",
  },
  {
    method: "GET",
    path: "/api/admin/ra/companies/:companyId/declined",
    auth: "requireAdmin",
    description: "Return threads where the last assistant message was a budget decline.",
  },
  {
    method: "PATCH",
    path: "/api/admin/ra/companies/:companyId/threads/archive-all",
    auth: "requireAdmin",
    description: "Archive all non-archived threads for a company.",
  },
  {
    method: "GET",
    path: "/api/admin/ra/threads/:threadId/messages",
    auth: "requireAdmin",
    description: "Admin view of all messages in a thread (no ownership check).",
  },
  {
    method: "GET",
    path: "/api/admin/ra/analytics/:companyId",
    auth: "requireAdmin",
    description: "Return per-day query counts for the last 30 days for a company.",
  },
] as const;

// ═══════════════════════════════════════════════════════════════════════════════
// 4. ADMIN — Data Manager (Document Pipeline)
// ═══════════════════════════════════════════════════════════════════════════════
// Handles upload → text extraction → AI analysis → push-to-library pipeline.
// Uses multer with a disk/object-storage strategy for binary uploads.

export const DATA_MANAGER_ROUTES = [
  {
    method: "POST",
    path: "/api/admin/data-manager/upload",
    auth: "requireAdmin",
    description: [
      "Upload a document (PDF/PPTX/DOCX/CSV) to the Data Manager pipeline.",
      "Multipart: field name 'file'. Triggers async extraction.",
      "Body fields: docType ('trend'|'client'|'study'), companyId?, reportCategory?",
    ].join("\n"),
  },
  {
    method: "GET",
    path: "/api/admin/data-manager",
    auth: "requireAdmin",
    description: "List all Data Manager documents. Query: ?docType=, ?companyId=, ?status=",
  },
  {
    method: "GET",
    path: "/api/admin/data-manager/reports",
    auth: "requireAdmin",
    description: "List DM documents with docType='trend', enriched with library push status.",
  },
  {
    method: "GET",
    path: "/api/admin/data-manager/studies",
    auth: "requireAdmin",
    description: "List DM documents with docType='study'.",
  },
  {
    method: "GET",
    path: "/api/admin/data-manager/readiness",
    auth: "requireAdmin",
    description: "Return pipeline readiness summary: counts by status, ai_ready count.",
  },
  {
    method: "POST",
    path: "/api/admin/data-manager/reports/:id/analyse",
    auth: "requireAdmin",
    description: "Trigger AI analysis on a report-type DM doc.",
  },
  {
    method: "PATCH",
    path: "/api/admin/data-manager/reports/:id",
    auth: "requireAdmin",
    description: "Update metadata (friendlyName, reportCategory, companyId) on a report doc.",
  },
  {
    method: "POST",
    path: "/api/admin/data-manager/studies/:id/analyse",
    auth: "requireAdmin",
    description: "Trigger AI analysis on a study-type DM doc.",
  },
  {
    method: "PATCH",
    path: "/api/admin/data-manager/studies/:id",
    auth: "requireAdmin",
    description: "Update metadata on a study-type DM doc.",
  },
  {
    method: "GET",
    path: "/api/admin/data-manager/files/:id",
    auth: "requireAdmin",
    description: "Stream the original uploaded file binary for a DM document.",
  },
  {
    method: "GET",
    path: "/api/admin/data-manager/links",
    auth: "requireAdmin",
    description: "List all document link pairs.",
  },
  {
    method: "POST",
    path: "/api/admin/data-manager/bulk-process",
    auth: "requireAdmin",
    description: "Bulk-trigger extraction + AI analysis on selected document IDs. Body: { ids: string[] }",
  },
  {
    method: "GET",
    path: "/api/admin/data-manager/:id",
    auth: "requireAdmin",
    description: "Get a single DM document with full extracted text and links.",
  },
  {
    method: "PATCH",
    path: "/api/admin/data-manager/:id",
    auth: "requireAdmin",
    description: "Update any fields on a DM document (friendlyName, docType, companyId, etc.).",
  },
  {
    method: "DELETE",
    path: "/api/admin/data-manager/:id",
    auth: "requireAdmin",
    description: "Delete a DM document and its storage key.",
  },
  {
    method: "POST",
    path: "/api/admin/data-manager/:id/analyse",
    auth: "requireAdmin",
    description: "Trigger AI analysis for any DM document by ID.",
  },
  {
    method: "POST",
    path: "/api/admin/data-manager/:id/re-extract",
    auth: "requireAdmin",
    description: "Re-run text extraction for a DM document (e.g. after upload fix).",
  },
  {
    method: "POST",
    path: "/api/admin/data-manager/:id/push-to-library",
    auth: "requireAdmin",
    description: "Create a report record in the Insights Library from this DM document.",
  },
  {
    method: "DELETE",
    path: "/api/admin/data-manager/:id/remove-from-library",
    auth: "requireAdmin",
    description: "Remove the library report created from this DM document.",
  },
  {
    method: "GET",
    path: "/api/admin/data-manager/:id/links",
    auth: "requireAdmin",
    description: "List document links for a specific DM document.",
  },
  {
    method: "POST",
    path: "/api/admin/data-manager/:id/links",
    auth: "requireAdmin",
    description: "Create a link between two DM documents. Body: { targetDocId: string }",
  },
  {
    method: "DELETE",
    path: "/api/admin/data-manager/:id/links/:linkedId",
    auth: "requireAdmin",
    description: "Remove a specific link between two DM documents.",
  },
] as const;

// ═══════════════════════════════════════════════════════════════════════════════
// 5. MEMBER — Dig ETL API Proxy
// ═══════════════════════════════════════════════════════════════════════════════
// These routes are a server-side proxy to the Innovatr Dig ETL API at
// https://innovatr-dig-etl.vercel.app/api/dig/*
// Auth is passed as "Authorization: Service <DIG_ETL_SERVICE_TOKEN>" header.
// Company ID is resolved from the authenticated session.

export const DIG_PROXY_ROUTES = [
  {
    method: "GET",
    path: "/api/member/dig/studies",
    auth: "requireAuth",
    description: "List all Dig studies for the authenticated user's company.",
  },
  {
    method: "GET",
    path: "/api/member/dig/studies/:id",
    auth: "requireAuth",
    description: "Get a single Dig study by ID.",
  },
  {
    method: "GET",
    path: "/api/member/dig/studies/:id/concepts",
    auth: "requireAuth",
    description: "List concepts for a Dig study.",
  },
  {
    method: "GET",
    path: "/api/member/dig/studies/:id/concepts/:cid",
    auth: "requireAuth",
    description: "Get a single concept from a Dig study.",
  },
  {
    method: "GET",
    path: "/api/member/dig/studies/:id/concepts/:cid/heatmap",
    auth: "requireAuth",
    description: "Get heatmap click data for a concept.",
  },
  {
    method: "GET",
    path: "/api/member/dig/studies/:id/ranking",
    auth: "requireAuth",
    description: "Get concept ranking for a Dig study.",
  },
  {
    method: "GET",
    path: "/api/member/dig/studies/:id/demographics",
    auth: "requireAuth",
    description: "Get demographics breakdown for a Dig study.",
  },
  {
    method: "GET",
    path: "/api/member/dig/studies/:id/themes",
    auth: "requireAuth",
    description: "Get theme summaries for a Dig study.",
  },
  {
    method: "POST",
    path: "/api/member/dig/search",
    auth: "requireAuth",
    description: [
      "Vector search across Dig study respondent data.",
      "Body: { query: string, study_id?: string, concept_id?: string, limit?: number }",
    ].join("\n"),
  },
] as const;

// ═══════════════════════════════════════════════════════════════════════════════
// REGISTRATION ORDER
// ═══════════════════════════════════════════════════════════════════════════════
// Register routes in this order inside your registerRoutes(app) function:
//
//  1. ASK_INNOVATR_ROUTES  (POST /api/ai/query)
//  2. RA_MEMBER_ROUTES     (GET/POST/DELETE /api/ai/ra/*)
//  3. RA_ADMIN_ROUTES      (GET/PUT/PATCH /api/admin/ra/*)
//  4. DATA_MANAGER_ROUTES  (all /api/admin/data-manager/*)
//  5. DIG_PROXY_ROUTES     (all /api/member/dig/*)
//
// IMPORTANT: The parameterised routes under /api/admin/data-manager/:id
// must be registered AFTER the static sub-paths (/readiness, /reports, etc.)
// to prevent Express from matching ":id" for those static segments.
