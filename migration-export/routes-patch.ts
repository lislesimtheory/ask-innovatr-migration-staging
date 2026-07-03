/**
 * ROUTES PATCH — "Ask Innovatr" AI Feature Set
 * =============================================
 * This file contains the EXACT route handler blocks extracted from
 * server/routes.ts that implement the full Ask Innovatr, Research Assistant,
 * Data Manager, and Dig ETL proxy feature sets.
 *
 * HOW TO USE
 * ----------
 * 1. Paste each section into your registerRoutes(app) function in server/routes.ts.
 * 2. Add the required imports at the top of routes.ts (see "Required imports" below).
 * 3. Register static /api/admin/data-manager/* routes BEFORE the parameterised /:id routes.
 * 4. Run `npm run db:push` if you haven't already applied schema-additions.ts.
 *
 * REQUIRED IMPORTS (add to top of server/routes.ts)
 * --------------------------------------------------
 * import { raSettings, raThreads, raMessages } from "@shared/schema";
 * import multer from "multer";
 * import { extractAndStore } from "./pdf-extractor";
 * import { extractDataManagerDocument, runDataManagerAnalysis } from "./data-manager-analysis";
 * import { digApi, DigApiError } from "./integrations/dig-etl";
 *
 * REQUIRED ENV SECRETS
 * --------------------
 * OPENAI_API_KEY        — Ask Innovatr bar + Data Manager AI analysis (GPT-4o-mini)
 * ANTHROPIC_API_KEY     — Claude-based RA (set if aiProvider = "anthropic")
 * ANTHROPIC_API_KEY     — Add to Replit Secrets; checkProviderAccess falls back to env var
 * DIG_ETL_SERVICE_TOKEN — Dig ETL proxy routes (all /api/member/dig/*)
 * INTERNAL_FILE_SECRET  — pdf-extractor HTTP fallback (set automatically or add manually)
 * SESSION_SECRET        — session management (if not already present)
 *
 * ROUTE REGISTRATION ORDER (critical for Express path matching)
 * -------------------------------------------------------------
 * 1. POST   /api/ai/query
 * 2. GET    /api/ai/ra/threads
 * 3. POST   /api/ai/ra/threads
 * 4. GET    /api/ai/ra/threads/:threadId/messages
 * 5. DELETE /api/ai/ra/threads/:threadId
 * 6. GET    /api/admin/ra/settings
 * 7. GET    /api/admin/ra/settings/:companyId
 * 8. PUT    /api/admin/ra/settings/:companyId
 * 9. POST   /api/admin/ra/reset-tokens/:companyId
 * 10. GET   /api/admin/ra/prompts
 * 11. GET   /api/admin/ra/notification-log
 * 12. GET   /api/admin/ra/stats/:companyId
 * 13. GET   /api/admin/ra/companies/:companyId/threads
 * 14. GET   /api/admin/ra/companies/:companyId/threads/archived
 * 15. PATCH /api/admin/ra/threads/:threadId/archive
 * 16. GET   /api/admin/ra/companies/:companyId/declined
 * 17. PATCH /api/admin/ra/companies/:companyId/threads/archive-all
 * 18. GET   /api/admin/ra/threads/:threadId/messages
 * 19. GET   /api/admin/ra/prompts/:key
 * 20. PUT   /api/admin/ra/prompts/:key
 * 21. GET   /api/admin/ra/analytics/:companyId
 * 22. POST  /api/ai/ra/threads/:threadId/chat
 * 23. GET   /api/member/dig/studies
 * 24. GET   /api/member/dig/studies/:id
 * 25. GET   /api/member/dig/studies/:id/concepts
 * 26. GET   /api/member/dig/studies/:id/concepts/:cid
 * 27. GET   /api/member/dig/studies/:id/concepts/:cid/heatmap
 * 28. GET   /api/member/dig/studies/:id/ranking
 * 29. GET   /api/member/dig/studies/:id/demographics
 * 30. GET   /api/member/dig/studies/:id/themes
 * 31. POST  /api/member/dig/search
 * 32. POST  /api/admin/data-manager/upload
 * 33. GET   /api/admin/data-manager          (list all)
 * 34. GET   /api/admin/data-manager/reports
 * 35. GET   /api/admin/data-manager/studies
 * 36. POST  /api/admin/data-manager/reports/:id/analyse
 * 37. PATCH /api/admin/data-manager/reports/:id
 * 38. POST  /api/admin/data-manager/studies/:id/analyse
 * 39. PATCH /api/admin/data-manager/studies/:id
 * 40. GET   /api/admin/data-manager/files/:id
 * 41. GET   /api/admin/data-manager/links
 * 42. GET   /api/admin/data-manager/readiness
 * 43. POST  /api/admin/data-manager/bulk-process
 * 44. GET   /api/admin/data-manager/:id       ← AFTER all static sub-paths
 * 45. PATCH /api/admin/data-manager/:id
 * 46. DELETE /api/admin/data-manager/:id
 * 47. POST  /api/admin/data-manager/:id/analyse
 * 48. POST  /api/admin/data-manager/:id/re-extract
 * 49. POST  /api/admin/data-manager/:id/push-to-library
 * 50. DELETE /api/admin/data-manager/:id/remove-from-library
 * 51. GET   /api/admin/data-manager/:id/links
 * 52. POST  /api/admin/data-manager/:id/links
 * 53. DELETE /api/admin/data-manager/:id/links/:linkedId
 */

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 1 — POST /api/ai/query  (Ask Innovatr bar — SSE stream)
// ═══════════════════════════════════════════════════════════════════════════════
  app.post("/api/ai/query", optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = aiQuerySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      }

      const { query, sources, reportFilter, skipTrends, dataManagerDocIds, libraryReportIds, libraryStudyIds, history, phase, deepResearch, skipKnowledgeBase, memberDocIds } = parsed.data;
      const companyId = req.user?.companyId;

      // Switch to Server-Sent Events immediately so the client can start rendering
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      // Typed flush helper for compression-middleware compatibility
      type FlushableResponse = Response & { flush?: () => void };
      const sendEvent = (data: object) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        (res as FlushableResponse).flush?.();
      };

      const {
        buildSummary,
        extractKeyPointsFromProse,
        buildRecommendations,
        buildCitations,
        fetchAndSummarizeAsset,
        capAggregateExtractedText,
        DEFAULT_CONTEXT_LIMITS: DQL,
      } = await import("./ai-query-handler");

      // ── Phase 1 (parallel): gather studies + company/industry info + RA settings ──
      // RA settings are fetched early so ctxLimits is available to per-doc slice
      // callbacks defined in Phase 2 — avoiding hardcoded character caps.
      const [studiesRaw, company, companyRaSet, globalRaSet] = await Promise.all([
        (companyId && (sources === "research" || sources === "studies" || sources === "combined"))
          ? storage.getStudiesByCompanyId(companyId).catch((): Study[] => [])
          : Promise.resolve([] as Study[]),
        companyId
          ? storage.getCompany(companyId).catch(() => null)
          : Promise.resolve(null),
        companyId
          ? storage.getExactRaSettings(companyId).catch(() => null)
          : Promise.resolve(null),
        storage.getExactRaSettings(null).catch(() => null),
      ]);
      const raSet = companyRaSet ?? globalRaSet;

      // Compute context limits once — used in Phase 2 promise callbacks and LLM call.
      const ctxLimits = {
        maxAggregateChars:         raSet?.maxAggregateChars         ?? DQL.maxAggregateChars,
        maxClientReportsInContext: raSet?.maxClientReportsInContext  ?? DQL.maxClientReportsInContext,
        maxStudiesInContext:       raSet?.maxStudiesInContext        ?? DQL.maxStudiesInContext,
        maxTrendResultsInContext:  raSet?.maxTrendResultsInContext   ?? DQL.maxTrendResultsInContext,
        maxExtractedTextPerDoc:    raSet?.maxExtractedTextPerDoc     ?? DQL.maxExtractedTextPerDoc,
        maxCitationsPerSource:     raSet?.maxCitationsPerSource      ?? DQL.maxCitationsPerSource,
        maxTotalCitations:         raSet?.maxTotalCitations          ?? DQL.maxTotalCitations,
        maxChatHistoryExchanges:   raSet?.maxChatHistoryExchanges    ?? DQL.maxChatHistoryExchanges,
      };

      const studies: ResearchStudy[] = studiesRaw.map((s: Study) => ({
        title: s.title,
        status: s.status,
        type: s.studyType ?? undefined,
        description: s.description ?? undefined,
        // scores is a JSON column not yet reflected in the TS type; safe cast
        scores: (s as Study & { scores?: Record<string, number> }).scores,
      }));

      let allowedIndustries: string[] | null = null;
      try {
        const { resolveIndustryGroups } = await import("./pdf-library");
        allowedIndustries = resolveIndustryGroups(company?.industry ?? null);
      } catch { /* no restriction */ }

      // ── Phase 2 (parallel): PDF search AND client-data gathering ───────────
      // These two pipelines run concurrently. PDF search is the primary source
      // for "trends"/"combined" modes; client reports + CSV parsing is the slow
      // I/O path for "research"/"combined" modes. By running them in parallel
      // we can start emitting summary tokens as soon as PDFs are ready, while
      // client data finishes loading in the background.

      const { searchPDFs, PDF_CATALOG } = await import("./pdf-library");

      // When the caller has made explicit report selections, retrieve the entire
      // catalog so the subsequent title-filter can guarantee every selected entry
      // is included regardless of its semantic ranking position.
      // For non-explicit queries, honour the admin-configurable limit.
      const pdfSearchLimit = (reportFilter && reportFilter.length > 0)
        ? PDF_CATALOG.length
        : ctxLimits.maxTrendResultsInContext;

      const pdfSearchPromise: Promise<SearchResult[]> =
        (!skipTrends && (sources === "trends" || sources === "combined"))
          ? searchPDFs(query, "trends", pdfSearchLimit, allowedIndustries).catch((): SearchResult[] => [])
          : Promise.resolve([] as SearchResult[]);

      // Inject full extracted text of admin-uploaded library reports via the extract cache.
      // Only inject reports the current requester is permitted to access:
      //   - Authenticated members (companyId set): published + non-archived + any access level except companyOnly
      //   - Unauthenticated / public: published + non-archived + access level "public" only
      const libraryExtractPromise: Promise<CsvDataSummary[]> =
        (!skipTrends && (sources === "trends" || sources === "combined"))
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const [allReports, allExtracts] = await Promise.all([
                  storage.getAllReports(),
                  storage.listReportExtracts(),
                ]);
                // Build set of IDs for reports this requester may see
                const authorizedIds = new Set(
                  allReports
                    .filter(r => {
                      if (r.status !== "published" || (r as any).isArchived) return false;
                      if (r.accessLevel === "companyOnly") {
                        const allowed: string[] = Array.isArray(r.clientCompanyIds) ? r.clientCompanyIds : [];
                        return !!(companyId && allowed.includes(companyId));
                      }
                      if (companyId) return true;
                      return r.accessLevel === "public";
                    })
                    .map(r => r.id)
                );
                return allExtracts
                  .filter(e => e.sourceType === "report" && e.status === "extracted" && e.extractedText && authorizedIds.has(e.sourceId))
                  .map(e => ({
                    filename: e.fileName,
                    reportTitle: e.fileName.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "),
                    rowCount: 0,
                    columns: [] as string[],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: e.extractedText!,
                  } as CsvDataSummary));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch AI-ready Data Manager documents as additional context.
      // Security: only inject for authenticated users (req.user set).
      // - If the caller provides explicit dataManagerDocIds:
      //   - Admin: fetch by ID with no company scoping (can test any doc)
      //   - Member: fetch by ID within company scope (same as Test Chat for members)
      // - No explicit IDs: load all company-scoped AI-ready docs (auto-context)
      const isAuthenticated = !!req.user;
      const isAdmin = isAdminUser(req.user?.email);
      const dataManagerDocsPromise: Promise<CsvDataSummary[]> =
        (isAuthenticated && !skipKnowledgeBase)
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                let docs: any[];
                if (dataManagerDocIds && dataManagerDocIds.length > 0) {
                  // Expand each selected doc with its linked companion docs
                  const linksMap = await storage.getDocumentLinksMap(dataManagerDocIds);
                  const expandedIds = Array.from(new Set([
                    ...dataManagerDocIds,
                    ...Object.values(linksMap).flat(),
                  ]));
                  if (isAdmin) {
                    // Admin: fetch by ID, no company scoping — can test any doc
                    docs = await storage.getDataManagerDocumentsByIds(expandedIds);
                  } else {
                    // Member: fetch by ID but restrict to company-scoped docs for security
                    const allDocs = await storage.listAiReadyDataManagerDocuments(companyId ?? undefined);
                    docs = allDocs.filter(d => expandedIds.includes(d.id));
                  }
                } else {
                  // No explicit selection: auto-inject all company-scoped AI-ready docs
                  docs = await storage.listAiReadyDataManagerDocuments(companyId ?? undefined);
                }
                const eligible = docs.filter((d: any) => d.extractedText && d.extractedText.length > 0);
                // Bulk-fetch pushed report slugs so pushed DM docs can link to the Insights Library
                const pushedIds = eligible.map((d: any) => d.pushedReportId).filter(Boolean) as string[];
                const slugMap = new Map<string, string>();
                if (pushedIds.length > 0) {
                  try {
                    const allReports = await storage.getAllReports();
                    for (const r of allReports) {
                      if (r.slug && pushedIds.includes(r.id)) slugMap.set(r.id, r.slug);
                    }
                  } catch { /* best-effort */ }
                }
                return eligible.map((d: any) => {
                  const displayName = d.friendlyName || d.originalName;
                  const slug = d.pushedReportId ? slugMap.get(d.pushedReportId) : undefined;
                  return {
                    filename: displayName,
                    reportTitle: displayName.replace(/\.[^.]+$/, ""),
                    rowCount: 0,
                    columns: [],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: d.extractedText!,
                    aiSummary: d.aiSummary ?? null,
                    sourceUrl: slug ? `/portal/insights/${slug}` : undefined,
                    dmDocId: d.id,
                    dmDocStatus: d.extractionStatus ?? undefined,
                  } as CsvDataSummary;
                });
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch explicit report/study records by ID for Data Manager test chat (admin only).
      // These are NOT data_manager_documents — they come from the reports and studies tables.
      const explicitLibraryContextPromise: Promise<CsvDataSummary[]> =
        (isAdmin && ((libraryReportIds && libraryReportIds.length > 0) || (libraryStudyIds && libraryStudyIds.length > 0)))
          ? (async (): Promise<CsvDataSummary[]> => {
              const results: CsvDataSummary[] = [];
              try {
                if (libraryReportIds && libraryReportIds.length > 0) {
                  const allReports = await storage.getAllReports();
                  const requested = allReports.filter(r => libraryReportIds!.includes(r.id));
                  // Safety gate: only include reports explicitly marked available
                  const selected = requested.filter(r => (r as any).dmAvailable === true);
                  const excluded = requested.filter(r => (r as any).dmAvailable !== true);
                  if (excluded.length > 0) {
                    sendEvent({ type: "warning", message: `${excluded.length} report(s) excluded from AI context (marked unavailable): ${excluded.map(r => r.title).join(", ")}` });
                  }
                  for (const r of selected) {
                    const text = [r.teaser, r.body].filter(Boolean).join("\n\n");
                    if (text) results.push({
                      filename: r.title,
                      reportTitle: r.title,
                      rowCount: 0, columns: [], numericStats: {}, categoricalStats: {},
                      extractedText: text,
                      aiSummary: (r as any).dmAiSummary ?? null,
                    } as CsvDataSummary);
                  }
                }
                if (libraryStudyIds && libraryStudyIds.length > 0) {
                  const allStudies = await storage.getAllStudies();
                  const requested = allStudies.filter(s => libraryStudyIds!.includes(s.id));
                  // Safety gate: only include studies explicitly marked available
                  const selected = requested.filter(s => (s as any).dmAvailable === true);
                  const excluded = requested.filter(s => (s as any).dmAvailable !== true);
                  if (excluded.length > 0) {
                    sendEvent({ type: "warning", message: `${excluded.length} study/studies excluded from AI context (marked unavailable): ${excluded.map(s => s.title).join(", ")}` });
                  }
                  for (const s of selected) {
                    const text = [`Study: ${s.title}`, s.description].filter(Boolean).join("\n\n");
                    if (text) results.push({
                      filename: s.title,
                      reportTitle: `${s.title} (${s.companyName})`,
                      rowCount: 0, columns: [], numericStats: {}, categoricalStats: {},
                      extractedText: text,
                      aiSummary: (s as any).dmAiSummary ?? null,
                    } as CsvDataSummary);
                  }
                }
              } catch { /* best-effort */ }
              return results;
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Auto-inject industry-matched reports for members when company has an industry set.
      // Feature flag: off by default. Enable via env var DM_INDUSTRY_INJECT_ENABLED=true.
      const DM_INDUSTRY_INJECT_ENABLED = process.env.DM_INDUSTRY_INJECT_ENABLED === "true";
      const industryReportContextPromise: Promise<CsvDataSummary[]> =
        (DM_INDUSTRY_INJECT_ENABLED && isAuthenticated && !isAdmin && sources === "combined" && company?.industry)
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const allReports = await storage.getAllReports();
                const companyIndustry = company!.industry!.toLowerCase();
                const matched = allReports
                  .filter(r =>
                    !r.isArchived &&
                    r.status === "published" &&
                    (r as any).dmAvailable === true &&
                    (r as any).dmAiIndustry &&
                    (r as any).dmAiIndustry.toLowerCase() === companyIndustry &&
                    ((r.teaser && r.teaser.length > 0) || (r.body && r.body.length > 0))
                  )
                  .sort((a, b) => {
                    const aDate = (a as any).dmAnalysedAt ? new Date((a as any).dmAnalysedAt).getTime() : 0;
                    const bDate = (b as any).dmAnalysedAt ? new Date((b as any).dmAnalysedAt).getTime() : 0;
                    return bDate - aDate;
                  })
                  .slice(0, 3);
                return matched.map(r => {
                  const text = [r.teaser, r.body].filter(Boolean).join("\n\n");
                  return {
                    filename: r.title,
                    reportTitle: r.title,
                    rowCount: 0,
                    columns: [],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: text.slice(0, ctxLimits.maxExtractedTextPerDoc),
                    aiSummary: (r as any).dmAiSummary ?? null,
                  } as CsvDataSummary;
                });
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch member-uploaded documents by explicit IDs, scoped to the authenticated user's company.
      // Only honoured when the requester is an authenticated member and the IDs belong to their company.
      const memberDocContextPromise: Promise<CsvDataSummary[]> =
        (isAuthenticated && !isAdmin && companyId && memberDocIds && memberDocIds.length > 0)
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const companyDocs = await storage.getMemberDocumentsByCompanyId(companyId!);
                const aiReadyIds  = new Set(companyDocs.filter(d => d.isAiReady).map(d => d.id));
                const requested   = memberDocIds!.filter(id => aiReadyIds.has(id));
                const docs        = companyDocs.filter(d => requested.includes(d.id));
                return docs.map(d => ({
                  filename:         d.title || d.filename,
                  reportTitle:      d.title || d.filename,
                  rowCount:         0,
                  columns:          [],
                  numericStats:     {},
                  categoricalStats: {},
                  extractedText:    d.extractedText ?? d.aiSummary ?? "",
                  aiSummary:        d.aiSummary ?? null,
                } as CsvDataSummary));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      // Fetch company client reports so the ASK endpoint has the same structural
      // context as the RA thread handler.  When the caller provides explicit
      // clientReportIds, only those reports are included (bypass count cap);
      // otherwise all company reports are fetched and capped by ctxLimits.
      const clientReportContextPromise: Promise<ClientReportContext[]> =
        (companyId && (sources === "research" || sources === "client_reports" || sources === "combined"))
          ? (async (): Promise<ClientReportContext[]> => {
              try {
                const allReports = await storage.getClientReportsByCompanyId(companyId!);
                const clientReportIds = parsed.data.clientReportIds;
                const selected = (clientReportIds && clientReportIds.length > 0)
                  ? allReports.filter((r: ClientReport) => clientReportIds.includes(r.id))
                  : allReports;
                return selected.map((cr: ClientReport) => ({
                  title: cr.title,
                  description: cr.description ?? undefined,
                  studyType: cr.studyType ?? undefined,
                  industry: cr.industry ?? undefined,
                  verbatim1: cr.verbatim1 ?? undefined,
                  verbatim2: cr.verbatim2 ?? undefined,
                  topIdeaLabel: cr.topIdeaLabel ?? undefined,
                  topIdeaIdeaScore: cr.topIdeaIdeaScore ?? undefined,
                  topIdeaInterest: cr.topIdeaInterest ?? undefined,
                  pdfUrl: cr.pdfUrl ?? undefined,
                }));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as ClientReportContext[]);

      // ── Phase 3: gather all data, then decide whether to use LLM ──────────
      // Authenticated company users get a real LLM response that reads their
      // actual report PDFs. Public/unauthenticated users get the fast template path.
      const [trendResults, libraryExtractContext, dataManagerContext, explicitLibraryContext, industryReportContext, memberDocContext, clientReportContextFromASK] = await Promise.all([
        pdfSearchPromise,
        libraryExtractPromise,
        dataManagerDocsPromise,
        explicitLibraryContextPromise,
        industryReportContextPromise,
        memberDocContextPromise,
        clientReportContextPromise,
      ]);
      const csvDataContext = capAggregateExtractedText([...libraryExtractContext, ...dataManagerContext, ...explicitLibraryContext, ...industryReportContext, ...memberDocContext], ctxLimits.maxAggregateChars);

      // Apply optional report title filter — only used when the user has selected
      // specific trend reports from the library selector in the UI.
      const filteredTrendResults = (reportFilter && reportFilter.length > 0)
        ? trendResults.filter(r => reportFilter.some(f =>
            (r.entry.title ?? "").toLowerCase().includes(f.toLowerCase()) ||
            f.toLowerCase().includes((r.entry.title ?? "").toLowerCase())
          ))
        : trendResults;

      const hasClientData = csvDataContext.length > 0;

      let finalSummary: string;
      let llmRecommendations: Array<string | { action: string; cta?: string; ctaType?: string }> = [];

      // ── Resolve provider config: company settings → global defaults ──────────
      const { checkProviderAccess } = await import("./ra-llm");
      // raSet and ctxLimits were computed in Phase 1 (above) so they are already available.
      // Compute providerConfig from the phase-1 values (companyRaSet / globalRaSet are the
      // same variables captured in Phase 1 — no second DB round-trip needed).
      const providerConfig = companyId ? {
        provider: (companyRaSet?.aiProvider || globalRaSet?.aiProvider || null) as any,
        model:    companyRaSet?.aiModel    || globalRaSet?.aiModel    || null,
        apiKey:   companyRaSet?.aiApiKey   || globalRaSet?.aiApiKey   || null,
        baseUrl:  companyRaSet?.aiBaseUrl  || globalRaSet?.aiBaseUrl  || null,
      } : undefined;

      const providerCheck = checkProviderAccess(providerConfig);
      if (!providerCheck.ok) {
        sendEvent({ type: "error", message: "Contact Innovatr for further access to this AI model." });
        sendEvent({ type: "done" });
        res.end();
        return;
      }

      if (companyId) {
        // ── LLM path: authenticated company users always use the provider ──
        // Even with no client data, the LLM gives onboarding/portal-action guidance
        const { streamRaResponse } = await import("./ra-llm");
        const { textStream } = await streamRaResponse({
          query,
          sources,
          companyId,
          companyName: company?.name,
          companyIndustry: company?.industry,
          studies,
          clientReportContext: clientReportContextFromASK,
          csvDataContext,
          trendResults: filteredTrendResults,
          conversationHistory: (history ?? []).map(m => ({ role: m.role === "ai" ? "assistant" : "user" as const, content: m.content })),
          phase: (phase === "dashboard" ? undefined : phase) as import("./ra-llm").PortalPhase | undefined,
          deepResearch,
          providerConfig,
          maxTokens: raSet?.maxTokens ?? null,
          contextLimits: ctxLimits,
          // When the user explicitly selected specific sources, bypass count caps so
          // all user-chosen items are always fully included in the LLM prompt.
          explicitTrendSelection:        !!(reportFilter && reportFilter.length > 0),
          explicitClientReportSelection: !!(parsed.data.clientReportIds && parsed.data.clientReportIds.length > 0),
          explicitStudySelection:        !!(parsed.data.libraryStudyIds && parsed.data.libraryStudyIds.length > 0),
        });

        // Flexible delimiter regex — handles LLM whitespace/newline variations
        const RA_DELIM_RE = /---\s*RECOMMENDATIONS\s*---/;
        const RA_DELIM_HOLD = 30; // hold back chars in case delimiter spans chunks
        let fullText = "";
        let streamedUpTo = 0;
        let delimiterFound = false;

        for await (const chunk of textStream) {
          fullText += chunk;
          if (!delimiterFound) {
            const match = RA_DELIM_RE.exec(fullText);
            if (match) {
              delimiterFound = true;
              const toEmit = fullText.slice(streamedUpTo, match.index);
              if (toEmit) sendEvent({ type: "token", text: toEmit });
              streamedUpTo = match.index;
            } else {
              const safeEnd = Math.max(streamedUpTo, fullText.length - RA_DELIM_HOLD);
              if (safeEnd > streamedUpTo) {
                sendEvent({ type: "token", text: fullText.slice(streamedUpTo, safeEnd) });
                streamedUpTo = safeEnd;
              }
            }
          }
        }
        if (!delimiterFound && streamedUpTo < fullText.length) {
          sendEvent({ type: "token", text: fullText.slice(streamedUpTo) });
        }

        const match = RA_DELIM_RE.exec(fullText);
        if (match) {
          finalSummary = fullText.slice(0, match.index).trimEnd();
          const recsRaw = fullText.slice(match.index + match[0].length).trim();
          try {
            const parsed = JSON.parse(recsRaw);
            if (Array.isArray(parsed)) {
              llmRecommendations = parsed
                .filter((r: unknown) => {
                  if (typeof r === "string") return r.trim().length > 0;
                  if (typeof r === "object" && r !== null && "action" in r) return true;
                  return false;
                })
                .slice(0, 4);
            }
          } catch { /* fall back to template recs */ }
        } else {
          finalSummary = fullText;
        }
      } else {
        // ── Template path: unauthenticated or no company data ───────────────
        const earlySummary = buildSummary(query, filteredTrendResults, studies, sources, [], []);
        for (const chunk of earlySummary.split(/(\s+)/)) {
          if (!chunk) continue;
          sendEvent({ type: "token", text: chunk });
          await new Promise(r => setImmediate(r));
        }
        finalSummary = buildSummary(query, filteredTrendResults, studies, sources, [], csvDataContext);
      }

      // Detect guardrail declines and log them for admin visibility
      const RA_DECLINE_PHRASE = "I can only answer from the information made available to me";
      if (companyId && req.user?.id && finalSummary.includes(RA_DECLINE_PHRASE)) {
        storage.createActivityEvent({
          userId: req.user.id,
          companyId,
          actionType: "askbar_declined",
          entityType: "query",
          entityName: query.slice(0, 200),
          metadata: { query: query.slice(0, 500) },
        }).catch(() => { /* best-effort */ });
      }

      const findings = extractKeyPointsFromProse(finalSummary);
      const templateRecs = buildRecommendations(query, filteredTrendResults, studies, [], csvDataContext);
      const recommendations = llmRecommendations.length > 0 ? llmRecommendations : templateRecs;
      const rawCitations = buildCitations(csvDataContext, [], filteredTrendResults, studies, ctxLimits);
      const citations = rawCitations.map((c: any) => ({
        label: c.title ?? c.label ?? "Source",
        type: c.series ?? c.type ?? "",
        url: c.url || undefined,
        excerpt: c.excerpt || undefined,
      }));
      const reportsAnalysed = trendResults.length + studies.length + csvDataContext.length;
      const sectionsReviewed = Math.max(trendResults.length * 12, trendResults.length * 8);

      // Emit which Data Manager documents were injected as context for this answer
      // Include a lightweight excerpt: the sentence most relevant to the AI response.
      function findBestExcerpt(docText: string, response: string, maxLen = 180): string {
        const sentences = docText.match(/[^.!?\n]+[.!?]+/g) ?? [];
        if (sentences.length === 0) {
          const s = docText.trim().slice(0, maxLen);
          return s.length < docText.trim().length ? s + "…" : s;
        }
        const stop = new Set(["that","this","with","from","have","been","were","will","they","their","there","when","what","which","where","then","than","these","those","about","into","some","more"]);
        const respWords = new Set(
          response.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 3 && !stop.has(w))
        );
        let best = sentences[0].trim();
        let bestScore = 0;
        for (const s of sentences) {
          const score = s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => respWords.has(w)).length;
          if (score > bestScore) { bestScore = score; best = s.trim(); }
        }
        return best.length > maxLen ? best.slice(0, maxLen).trimEnd() + "…" : best;
      }

      const dmSourcesList = dataManagerContext
        .filter(d => d.dmDocId)
        .map(d => ({
          id: d.dmDocId!,
          name: d.filename,
          status: d.dmDocStatus ?? "ai_ready",
          excerpt: d.extractedText ? findBestExcerpt(d.extractedText, finalSummary) : undefined,
        }));
      if (dmSourcesList.length > 0) {
        sendEvent({ type: "dm_sources", sources: dmSourcesList });
      }

      sendEvent({
        type: "meta",
        query,
        sources,
        summaryFinal: finalSummary,
        findings,
        citations,
        recommendations,
        reportsAnalysed,
        sectionsReviewed,
        deepResearch: deepResearch ?? false,
      });

      sendEvent({ type: "done" });
      res.end();

      // Increment query counter for authenticated users when creditMode is "queries"
      if (req.user) {
        const askTrackingId = companyId ?? req.user.id;
        const askCreditMode = (raSet as any)?.creditMode ?? "queries";
        if (askCreditMode === "queries") {
          storage.incrementRaQueries(askTrackingId).catch(e => console.error("Ask query increment failed:", e));
        }
      }
    } catch (error: any) {
      console.error("AI query error:", error);
      const statusCode: number = error?.status ?? error?.statusCode ?? 0;
      const isOpenAiError = statusCode === 429 || statusCode === 401 || statusCode === 403 || statusCode >= 500 || error?.code === "insufficient_quota";
      const friendlyMessage = statusCode === 429 || error?.code === "insufficient_quota"
        ? "The AI service is temporarily over its usage limit. Our team has been alerted and will resolve this shortly. Please try again in a few minutes."
        : statusCode === 401 || statusCode === 403
        ? "The AI service credentials need attention. Our team has been notified. Please try again shortly."
        : statusCode >= 500
        ? "The AI service is experiencing issues right now. Our team has been notified. Please try again in a moment."
        : isOpenAiError
        ? "The AI service returned an unexpected error. Our team has been alerted. Please try again shortly."
        : (error?.message ?? "Query processing failed");
      try {
        res.write(`data: ${JSON.stringify({ type: "error", message: friendlyMessage })}\n\n`);
      } catch { /* headers already sent */ }
      res.end();
      if (isOpenAiError) {
        import("./emails/email-service").then(({ sendOpenAiErrorAlert }) => {
          sendOpenAiErrorAlert({
            statusCode,
            errorMessage: error?.message ?? "Unknown error",
            source: "ask_innovatr",
            timestamp: new Date().toISOString(),
          }).catch((e: any) => console.error("OpenAI error alert email failed:", e));
        }).catch(() => {});
      }
    }
  });

  // ── Research Assistant Routes ──────────────────────────
  // Persisted multi-turn AI chat scoped to the Act phase.

  // List threads for current user
  // ── RA member routes — scoped to the SESSION company (view-as aware) ─────
  // All member RA routes use req.user!.companyId so that threads created while
  // an admin is viewing-as a client company are stamped with the CLIENT's
  // companyId and appear in that client's thread list. Admins see the client's
  // threads while in view-as mode, and their own threads when not in view-as.


// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 2 — /api/ai/ra/threads  (RA thread management — member)
// ═══════════════════════════════════════════════════════════════════════════════
  app.get("/api/ai/ra/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      // companyId always comes from the auth middleware (handles view-as correctly).
      const companyId = req.user!.companyId ?? null;
      const threads = await storage.getRaThreadsForMember(userId, companyId);
      res.json(threads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create a new thread
  app.post("/api/ai/ra/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;

      // Block thread creation when RA is disabled for this company
      const raSet = await storage.getRaSettings(companyId);
      if (raSet && raSet.isEnabled === false) {
        return res.status(403).json({ error: "Research Assistant is disabled for your account", code: "RA_DISABLED" });
      }

      const { sources, title } = req.body;
      const thread = await storage.createRaThread({
        userId,
        companyId,
        sources: sources ?? "combined",
        title: title ?? null,
      });
      res.json(thread);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get messages for a thread
  app.get("/api/ai/ra/threads/:threadId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null ? thread.companyId === companyId : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      const messages = await storage.getRaMessagesByThread(threadId);
      res.json(messages);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete a thread
  app.delete("/api/ai/ra/threads/:threadId", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null ? thread.companyId === companyId : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      await storage.deleteRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Ask Innovatr Bar — DB-backed conversation history ──
  // List all company-scoped Ask threads (100 most recent, includes userName)
  app.get("/api/member/ask/threads/all", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? null;
      if (!companyId) {
        // No company: return user's own threads only
        const userId = req.user!.id;
        const all = await storage.getRaThreadsForMember(userId, null);
        return res.json(all.filter(t => t.sources.startsWith("ask_")).slice(0, 100));
      }
      const threads = await storage.getRaThreadsForCompany(companyId);
      res.json(threads.filter(t => t.sources.startsWith("ask_")));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // List threads for the current user/company filtered by phase
  app.get("/api/member/ask/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const phase = typeof req.query.phase === "string" ? req.query.phase : null;
      const allThreads = await storage.getRaThreadsForMember(userId, companyId);
      const prefix = phase ? `ask_${phase}` : null;
      const filtered = allThreads.filter(t =>
        prefix ? t.sources === prefix : t.sources.startsWith("ask_")
      );
      res.json(filtered.slice(0, 30));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Create a new Ask thread
  app.post("/api/member/ask/threads", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { phase, title } = req.body;
      const sources = phase ? `ask_${phase}` : "ask_combined";
      const thread = await storage.createRaThread({ userId, companyId, sources, title: title ?? null });
      res.json(thread);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Fetch messages for an Ask thread
  app.get("/api/member/ask/threads/:threadId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null
        ? thread.companyId === companyId
        : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      const msgs = await storage.getRaMessagesByThread(threadId);
      res.json(msgs);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Archive an Ask thread (soft-delete — any company member can archive; stored for admin review)
  app.patch("/api/member/ask/threads/:threadId/archive", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const companyId = sessionUser.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Not found" });
      const sameScope = companyId !== null
        ? thread.companyId === companyId
        : thread.userId === sessionUser.id && thread.companyId === null;
      if (!sameScope) return res.status(404).json({ error: "Not found" });
      await storage.archiveRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin-only: list archived threads for a company
  // requireAdmin: only platform admins can view archived Ask threads.
  // To view a specific company's archived threads, switch the admin's active company
  // first via POST /api/admin/session-company, then call this endpoint.
  // The ?companyId query param was removed to prevent IDOR — company scope is always
  // derived from the session's effective company.
  app.get("/api/member/ask/threads/archived", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? null;
      if (!companyId) return res.json([]);
      const threads = await storage.getArchivedRaThreadsForCompany(companyId);
      res.json(threads.filter(t => t.sources.startsWith("ask_")));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete an Ask thread (admin can delete any company thread; member can only delete their own)
  app.delete("/api/member/ask/threads/:threadId", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const sessionUser = req.user!;
      const userId    = sessionUser.id;
      const companyId = sessionUser.companyId ?? null;
      const adminUser = isAdminUser(sessionUser.email) || sessionUser.role === "ADMIN";
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Not found" });
      // Must belong to same company (or same user if no company)
      const sameScope = companyId !== null
        ? thread.companyId === companyId
        : thread.userId === userId && thread.companyId === null;
      if (!sameScope) return res.status(404).json({ error: "Not found" });
      // Within scope: admin can delete any thread, member can only delete their own
      if (!adminUser && thread.userId !== userId) {
        return res.status(403).json({ error: "You can only delete your own conversations" });
      }
      await storage.deleteRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Add messages to an Ask thread (batch — saves user+AI pair at once)
  app.post("/api/member/ask/threads/:threadId/messages", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (companyId !== null
        ? thread.companyId === companyId
        : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });
      const { messages } = req.body as { messages: { role: string; content: string; meta?: string | null }[] };
      if (!Array.isArray(messages)) return res.status(400).json({ error: "messages array required" });
      for (const msg of messages) {
        if (msg.role && msg.content) {
          await storage.createRaMessage({ threadId, role: msg.role, content: msg.content, meta: msg.meta ?? null, tokenCount: 0 });
        }
      }
      // Populate preview from first AI message if not already set
      if (!thread.preview) {
        const aiMsg = messages.find(m => m.role === "ai" && m.content);
        if (aiMsg) {
          const stripped = aiMsg.content.replace(/[#*_`>~\-]+/g, " ").replace(/\s+/g, " ").trim();
          await storage.updateRaThread(threadId, { preview: stripped.slice(0, 200) });
        }
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Research Assistant member status ──────────────────
  // ── Member: AI-ready trend Data Manager docs (for Ask Innovatr context selection) ──
  app.get("/api/member/data-manager/docs", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? undefined;
      const docs = await storage.listAiReadyDataManagerDocuments(companyId);
      // Return safe fields only — no extracted text (too large)
      const safe = docs.map(d => ({
        id: d.id,
        originalName: d.originalName,
        friendlyName: (d as any).friendlyName ?? null,
        docType: d.docType,
        reportCategory: d.reportCategory ?? null,
        fileType: d.fileType,
        aiSummary: d.aiSummary,
        aiTags: d.aiTags,
        aiIndustry: d.aiIndustry,
        characterCount: d.characterCount,
      }));
      res.json(safe);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/member/data-manager/links", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const companyId = req.user!.companyId ?? undefined;
      const docs = await storage.listAiReadyDataManagerDocuments(companyId);
      const docIds = docs.map(d => d.id);
      const linksMap = await storage.getDocumentLinksMap(docIds);
      // Only expose links between docs the user can see
      const visibleIds = new Set(docIds);
      const safeMap: Record<string, string[]> = {};
      for (const [srcId, targets] of Object.entries(linksMap)) {
        const visibleTargets = targets.filter(t => visibleIds.has(t));
        if (visibleTargets.length > 0) safeMap[srcId] = visibleTargets;
      }
      res.json(safeMap);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/member/ra/status", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      // Use per-user tracking: company users tracked by companyId, non-company users by userId.
      const userId = req.user!.id;
      const companyId = req.user!.companyId ?? null;
      const trackingId = companyId ?? userId;
      const settings = await storage.getRaSettings(trackingId);
      // getRaSettings falls back to the global row when no specific row exists; detect that.
      const hasOwnSettings = settings?.companyId === trackingId;

      // Always fetch global to read editable tier limits (nonMemberQueryLimit, memberQueryLimit)
      const globalRow = hasOwnSettings ? await storage.getExactRaSettings(null) : settings;

      const tier = (req.user as any)?.membershipTier ?? "FREE";
      const isEnabled = settings?.isEnabled ?? true;
      const tokensUsed = hasOwnSettings ? (settings?.tokensUsed ?? 0) : 0;
      const monthlyTokenBudget = settings?.monthlyTokenBudget ?? 100000;
      const pctUsed = monthlyTokenBudget > 0 ? Math.round((tokensUsed / monthlyTokenBudget) * 100) : 0;
      // Estimate spend from the tokensUsed counter (covers both AskBar and multi-turn RA).
      // Uses a blended GPT-4o-mini rate: midpoint of $0.15/1M input + $0.60/1M output
      // ≈ $0.000000375 per token. Accurate enough for a budget indicator.
      const estimatedSpendUsd = tokensUsed * 0.000000375;
      const creditMode   = (settings as any)?.creditMode ?? "queries";
      // For users without their own settings row, queriesUsed is 0 (no queries yet)
      const queriesUsed  = hasOwnSettings ? ((settings as any)?.queriesUsed ?? 0) : 0;
      // Resolve query budget: explicit company override > tier-based from global limits
      // Use req.user.companyId (not hasOwnSettings) to distinguish company vs solo users —
      // a FREE company user without their own row should still get memberQueryLimit.
      const monthlyQueryBudget = resolveTierQueryLimit(tier, globalRow, companyId !== null ? (hasOwnSettings ? settings : {}) : null);
      const queriesRemaining   = Math.max(0, monthlyQueryBudget - queriesUsed);
      const queryPctUsed = monthlyQueryBudget > 0
        ? Math.min(100, Math.round((queriesUsed / monthlyQueryBudget) * 100))
        : 0;
      const raTier = (settings as any)?.raTier ?? null;
      const enableMyDocs   = (settings as any)?.enableMyDocs   ?? true;
      const showSpend      = (settings as any)?.showSpend      ?? true;
      const showTokensLeft = (settings as any)?.showTokensLeft ?? true;
      const showQueriesLeft= (settings as any)?.showQueriesLeft?? true;
      res.json({
        isEnabled,
        tokensUsed,
        monthlyTokenBudget,
        pctUsed,
        budgetResetAt: hasOwnSettings ? (settings?.budgetResetAt ?? null) : null,
        estimatedSpendUsd,
        creditMode,
        queriesUsed,
        monthlyQueryBudget,
        queriesRemaining,
        queryPctUsed,
        raTier,
        enableMyDocs,
        showSpend,
        showTokensLeft,
        showQueriesLeft,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── Research Assistant public catalogue ─────────────────
  // Returns the full provider→model list so clients don't need to duplicate it
  app.get("/api/ra/models", async (_req, res) => {
    res.json(PROVIDER_MODELS);
  });

  // ── RA helper: resolve per-tier query limit ───────────────────────────────
  // Priority: explicit company override (queryBudgetOverridden) → tier-based from global row → hardcoded fallback
  function resolveTierQueryLimit(
    tier: string,
    globalRow: { nonMemberQueryLimit?: number | null; memberQueryLimit?: number | null } | null | undefined,
    companyRow: { queryBudgetOverridden?: boolean | null; monthlyQueryBudget?: number | null } | null | undefined,
  ): number {
    // Explicit override wins
    if (companyRow && (companyRow as any).queryBudgetOverridden === true) {
      return (companyRow as any).monthlyQueryBudget ?? 25;
    }
    // Tier-based limits
    const TIER_HARD: Record<string, number> = { STARTER: 100, GROWTH: 300, SCALE: 800, CUSTOM: 800, ADMIN: 99999 };
    if (TIER_HARD[tier] !== undefined) return TIER_HARD[tier];
    // FREE tier — read from editable global limits
    // Companies on FREE use memberQueryLimit; solo users (no company) use nonMemberQueryLimit.
    // We distinguish by whether companyRow is a non-null object (company user) or null (solo user).
    if (companyRow !== null && companyRow !== undefined) {
      return (globalRow as any)?.memberQueryLimit ?? 25;
    }
    return (globalRow as any)?.nonMemberQueryLimit ?? 25;
  }

  // ── Research Assistant admin routes ────────────────────
  // List all company settings
  app.get("/api/admin/ra/settings", requireAdmin, async (_req, res) => {
    try {
      const all = await storage.getAllRaSettings();
      // Never expose raw API keys to the client; return hasApiKey boolean instead
      const safe = all.map(({ aiApiKey, ...rest }) => ({ ...rest, hasApiKey: !!aiApiKey }));
      res.json(safe);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get or upsert settings for a specific company
  app.get("/api/admin/ra/settings/:companyId", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const settings = await storage.getRaSettings(companyId === "_global" ? null : companyId);
      if (!settings) {
        return res.json({ isEnabled: true, monthlyTokenBudget: 100000, tokensUsed: 0, pctUsed: 0, hasApiKey: false });
      }
      // Never expose the actual API key to the client — return a boolean presence flag only
      const { aiApiKey, ...safeSettings } = settings;
      return res.json({ ...safeSettings, hasApiKey: !!aiApiKey });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put("/api/admin/ra/settings/:companyId", requireAdmin, async (req, res) => {
    try {
      const rawId = req.params.companyId;
      const companyId = rawId === "_global" ? null : rawId;
      const { isEnabled, monthlyTokenBudget, systemPromptOverride, raTier,
              aiProvider, aiModel, aiApiKey, aiBaseUrl, maxTokens, removeApiKey,
              creditMode, monthlyQueryBudget, queryBudgetOverridden,
              enableMyDocs, showSpend, showTokensLeft, showQueriesLeft,
              nonMemberQueryLimit, memberQueryLimit,
              maxAggregateChars, maxClientReportsInContext, maxStudiesInContext,
              maxTrendResultsInContext, maxExtractedTextPerDoc, maxCitationsPerSource,
              maxTotalCitations, maxChatHistoryExchanges } = req.body;

      // Auto-clear stored key when provider is changing and no new key is supplied —
      // a key for provider A will 401 if used against provider B's endpoint
      let resolvedApiKeyPatch: { aiApiKey?: string | null } = {};
      if (removeApiKey === true) {
        resolvedApiKeyPatch = { aiApiKey: null };
      } else if (aiApiKey) {
        resolvedApiKeyPatch = { aiApiKey };
      } else if (aiProvider !== undefined) {
        // Provider is being updated — check whether it's actually changing
        const current = await storage.getRaSettings(companyId);
        if (current?.aiApiKey && current.aiProvider !== (aiProvider || null)) {
          resolvedApiKeyPatch = { aiApiKey: null };
        }
      }

      const updated = await storage.upsertRaSettings(companyId, {
        ...(isEnabled !== undefined ? { isEnabled: Boolean(isEnabled) } : {}),
        ...(monthlyTokenBudget !== undefined ? { monthlyTokenBudget: Number(monthlyTokenBudget) } : {}),
        ...(systemPromptOverride !== undefined ? { systemPromptOverride: systemPromptOverride || null } : {}),
        ...(raTier !== undefined ? { raTier: raTier || null } : {}),
        ...(aiProvider !== undefined ? { aiProvider: aiProvider || null } : {}),
        ...(aiModel !== undefined ? { aiModel: aiModel || null } : {}),
        ...resolvedApiKeyPatch,
        ...(aiBaseUrl !== undefined ? { aiBaseUrl: aiBaseUrl || null } : {}),
        ...(maxTokens !== undefined ? { maxTokens: Number(maxTokens) } : {}),
        ...(creditMode !== undefined ? { creditMode: creditMode || "queries" } : {}),
        ...(monthlyQueryBudget !== undefined ? { monthlyQueryBudget: Number(monthlyQueryBudget) } : {}),
        ...(queryBudgetOverridden !== undefined ? { queryBudgetOverridden: Boolean(queryBudgetOverridden) } : {}),
        ...(enableMyDocs !== undefined ? { enableMyDocs: Boolean(enableMyDocs) } : {}),
        ...(showSpend !== undefined ? { showSpend: Boolean(showSpend) } : {}),
        ...(showTokensLeft !== undefined ? { showTokensLeft: Boolean(showTokensLeft) } : {}),
        ...(showQueriesLeft !== undefined ? { showQueriesLeft: Boolean(showQueriesLeft) } : {}),
        ...(nonMemberQueryLimit !== undefined ? { nonMemberQueryLimit: Number(nonMemberQueryLimit) } : {}),
        ...(memberQueryLimit !== undefined ? { memberQueryLimit: Number(memberQueryLimit) } : {}),
        ...(maxAggregateChars !== undefined ? { maxAggregateChars: Number(maxAggregateChars) } : {}),
        ...(maxClientReportsInContext !== undefined ? { maxClientReportsInContext: Number(maxClientReportsInContext) } : {}),
        ...(maxStudiesInContext !== undefined ? { maxStudiesInContext: Number(maxStudiesInContext) } : {}),
        ...(maxTrendResultsInContext !== undefined ? { maxTrendResultsInContext: Number(maxTrendResultsInContext) } : {}),
        ...(maxExtractedTextPerDoc !== undefined ? { maxExtractedTextPerDoc: Number(maxExtractedTextPerDoc) } : {}),
        ...(maxCitationsPerSource !== undefined ? { maxCitationsPerSource: Number(maxCitationsPerSource) } : {}),
        ...(maxTotalCitations !== undefined ? { maxTotalCitations: Number(maxTotalCitations) } : {}),
        ...(maxChatHistoryExchanges !== undefined ? { maxChatHistoryExchanges: Number(maxChatHistoryExchanges) } : {}),
      });

      // When saving global defaults, cascade platform-level fields to all existing company rows.
      // This ensures that changes to provider, model, UI toggles, etc. apply to everyone immediately.
      if (companyId === null) {
        const cascadeData: Record<string, unknown> = {};
        if (isEnabled !== undefined) cascadeData.isEnabled = Boolean(isEnabled);
        if (aiProvider !== undefined) cascadeData.aiProvider = aiProvider || null;
        if (aiModel !== undefined) cascadeData.aiModel = aiModel || null;
        if (resolvedApiKeyPatch.aiApiKey !== undefined) cascadeData.aiApiKey = resolvedApiKeyPatch.aiApiKey;
        if (aiBaseUrl !== undefined) cascadeData.aiBaseUrl = aiBaseUrl || null;
        if (maxTokens !== undefined) cascadeData.maxTokens = Number(maxTokens);
        if (creditMode !== undefined) cascadeData.creditMode = creditMode || "queries";
        if (enableMyDocs !== undefined) cascadeData.enableMyDocs = Boolean(enableMyDocs);
        if (showSpend !== undefined) cascadeData.showSpend = Boolean(showSpend);
        if (showTokensLeft !== undefined) cascadeData.showTokensLeft = Boolean(showTokensLeft);
        if (showQueriesLeft !== undefined) cascadeData.showQueriesLeft = Boolean(showQueriesLeft);
        if (systemPromptOverride !== undefined) cascadeData.systemPromptOverride = systemPromptOverride || null;
        // Context limits — cascaded to all companies when global settings are saved
        const body = req.body as Record<string, unknown>;
        if (body.maxAggregateChars !== undefined)         cascadeData.maxAggregateChars         = Number(body.maxAggregateChars);
        if (body.maxClientReportsInContext !== undefined) cascadeData.maxClientReportsInContext  = Number(body.maxClientReportsInContext);
        if (body.maxStudiesInContext !== undefined)       cascadeData.maxStudiesInContext        = Number(body.maxStudiesInContext);
        if (body.maxTrendResultsInContext !== undefined)  cascadeData.maxTrendResultsInContext   = Number(body.maxTrendResultsInContext);
        if (body.maxExtractedTextPerDoc !== undefined)    cascadeData.maxExtractedTextPerDoc     = Number(body.maxExtractedTextPerDoc);
        if (body.maxCitationsPerSource !== undefined)     cascadeData.maxCitationsPerSource      = Number(body.maxCitationsPerSource);
        if (body.maxTotalCitations !== undefined)         cascadeData.maxTotalCitations          = Number(body.maxTotalCitations);
        if (body.maxChatHistoryExchanges !== undefined)   cascadeData.maxChatHistoryExchanges    = Number(body.maxChatHistoryExchanges);
        if (Object.keys(cascadeData).length > 0) {
          await storage.cascadeGlobalToCompanies(cascadeData as any);
        }
      }

      const { aiApiKey: _stripped, ...safeUpdated } = updated;
      res.json({ ...safeUpdated, hasApiKey: !!(updated as any).aiApiKey });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Reset token counter for a company
  app.post("/api/admin/ra/reset-tokens/:companyId", requireAdmin, async (req, res) => {
    try {
      const rawId = req.params.companyId;
      const companyId = rawId === "_global" ? null : rawId;
      const updated = await storage.upsertRaSettings(companyId, { tokensUsed: 0 });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Prompt template defaults
  const DEFAULT_PROMPT_TEMPLATES: Record<string, string> = {
    default: "You are the Innovatr Research Assistant — a sharp, commercially-minded intelligence partner for brand teams.",
    no_reports: "Your company doesn't have study data yet. I'm drawing on Innovatr's broader market intelligence to answer your question.",
    few_reports: "Based on your early-stage research portfolio, the analysis below combines your study results with broader Innovatr market signals.",
    good_data: "With multiple studies in your portfolio, the analysis draws on a rich evidence base — your company-specific data and broader Innovatr market intelligence.",
  };

  // List all prompt templates (with defaults merged)
  app.get("/api/admin/ra/prompts", requireAdmin, async (_req, res) => {
    try {
      const templates = await storage.getAllRaPromptTemplates();
      const byKey: Record<string, string> = { ...DEFAULT_PROMPT_TEMPLATES };
      templates.forEach(t => { byKey[t.key] = t.body; });
      const result = Object.entries(byKey).map(([key, body]) => ({ key, body }));
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Notification log (last 20 budget alerts sent)
  app.get("/api/admin/ra/notification-log", requireAdmin, async (_req, res) => {
    try {
      const log = await storage.getRaNotificationLog(20);
      res.json(log);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // RA message stats for a company
  app.get("/api/admin/ra/stats/:companyId", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const stats = await storage.getRaMessageStatsByCompanyId(companyId);
      res.json(stats);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: list threads for a company (newest first, max 100)
  app.get("/api/admin/ra/companies/:companyId/threads", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const threads = await storage.getRaThreadsByCompany(companyId);
      res.json(threads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: list archived threads for a company
  app.get("/api/admin/ra/companies/:companyId/threads/archived", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const threads = await storage.getArchivedRaThreadsForCompany(companyId);
      res.json(threads);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: archive (soft-delete) a single thread
  app.patch("/api/admin/ra/threads/:threadId/archive", requireAdmin, async (req, res) => {
    try {
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Not found" });
      await storage.archiveRaThread(threadId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: list declined guardrail events for a company
  app.get("/api/admin/ra/companies/:companyId/declined", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const events = await storage.getDeclinedRaEventsByCompany(companyId);
      res.json(events);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: archive all active threads for a company (clear all)
  app.patch("/api/admin/ra/companies/:companyId/threads/archive-all", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      await storage.archiveAllRaThreadsForCompany(companyId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: get messages for any thread (no company scoping needed — admin access)
  app.get("/api/admin/ra/threads/:threadId/messages", requireAdmin, async (req, res) => {
    try {
      const { threadId } = req.params;
      const thread = await storage.getRaThread(threadId);
      if (!thread) return res.status(404).json({ error: "Thread not found" });
      const messages = await storage.getRaMessagesByThread(threadId);
      res.json(messages);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Get prompt template by key (with default fallback)
  app.get("/api/admin/ra/prompts/:key", requireAdmin, async (req, res) => {
    try {
      const { key } = req.params;
      const template = await storage.getRaPromptTemplate(key);
      res.json({ key, body: template?.body ?? DEFAULT_PROMPT_TEMPLATES[key] ?? "" });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.put("/api/admin/ra/prompts/:key", requireAdmin, async (req, res) => {
    try {
      const { key } = req.params;
      const { body } = req.body;
      if (typeof body !== "string") return res.status(400).json({ error: "body is required" });
      const updated = await storage.upsertRaPromptTemplate(key, body);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Per-company deep analytics: per-user and per-thread token breakdown
  app.get("/api/admin/ra/analytics/:companyId", requireAdmin, async (req, res) => {
    try {
      const { companyId } = req.params;
      const data = await storage.getCompanyRaAnalytics(companyId);
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Stream a reply — saves user + assistant messages to DB, streams tokens via SSE
  app.post("/api/ai/ra/threads/:threadId/chat", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 3 — /api/admin/ra/* + /api/ai/ra/threads/:threadId/chat
// ═══════════════════════════════════════════════════════════════════════════════
  app.post("/api/ai/ra/threads/:threadId/chat", requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.user!.id;
      // activeCompanyId — session company, respects view-as mode.
      // Used for thread ownership check, data fetching, budget tracking, and
      // token tracking. Threads are stamped with the active company so admins
      // working in view-as mode create threads that belong to the client.
      const activeCompanyId = req.user!.companyId ?? undefined;
      const activeCompanyIdOrNull = activeCompanyId ?? null;
      const { threadId } = req.params;
      const { message, sources: sourcesParam, systemPromptHint, deepResearch: deepResearchParam, includeMemberDocs: includeMemberDocsParam } = req.body;
      const deepResearch: boolean = deepResearchParam === true;
      const includeMemberDocs: boolean = includeMemberDocsParam !== false; // default true

      if (!message || typeof message !== "string") {
        return res.status(400).json({ error: "message is required" });
      }

      const thread = await storage.getRaThread(threadId);
      const allowed = thread && (activeCompanyIdOrNull !== null ? thread.companyId === activeCompanyIdOrNull : thread.userId === userId && thread.companyId === null);
      if (!allowed) return res.status(404).json({ error: "Not found" });

      // ── Validate OPENAI_API_KEY before committing to SSE ──
      if (!process.env.OPENAI_API_KEY) {
        return res.status(500).json({
          error: "Research Assistant is not configured. Please contact your administrator.",
          code: "RA_NOT_CONFIGURED",
        });
      }

      // ── Check RA enabled + budget before switching to SSE ──
      // Per-user tracking: company users tracked by companyId, solo users by userId.
      const trackingId = activeCompanyId ?? userId;
      let raSet = await storage.getRaSettings(trackingId);
      // getRaSettings falls back to the global row when no specific row exists; detect that.
      const hasOwnRaSettings = raSet?.companyId === trackingId;

      if (hasOwnRaSettings && raSet && !raSet.isEnabled) {
        return res.status(403).json({ error: "Research Assistant is disabled for your account", code: "RA_DISABLED" });
      }

      // Auto-create per-user/per-company row with membership-tier defaults on first use
      if (!hasOwnRaSettings) {
        const tier = (req.user as any).membershipTier ?? "FREE";
        const globalRow = hasOwnRaSettings ? null : raSet; // reuse already-fetched global fallback
        const nextReset = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
        // Determine if this is a company user or solo user for limit resolution
        const isCompanyUser = !!activeCompanyId;
        const tierLimit = resolveTierQueryLimit(tier, globalRow, isCompanyUser ? {} : null);
        raSet = await storage.upsertRaSettings(trackingId, {
          isEnabled: globalRow?.isEnabled ?? true,
          monthlyTokenBudget: globalRow?.monthlyTokenBudget ?? 100000,
          creditMode: (globalRow as any)?.creditMode ?? "queries",
          monthlyQueryBudget: tierLimit,
          queryBudgetOverridden: false,
          queriesUsed: 0,
          tokensUsed: 0,
          budgetResetAt: nextReset,
        } as any);
      }

      if (raSet?.budgetResetAt && raSet.budgetResetAt < new Date()) {
        // Period has expired — reset now so the budget check below uses fresh counts
        const resetSettings = await storage.incrementRaTokens(trackingId, 0).catch(() => null);
        if (resetSettings) raSet = resetSettings;
      }

      // Credit-mode gate — enforced for all users regardless of company membership
      const raCreditMode = (raSet as any)?.creditMode ?? "queries";
      if (raCreditMode === "queries" && raSet) {
        const queriesUsed = (raSet as any).queriesUsed ?? 0;
        // Resolve the effective limit dynamically using global row tier limits
        const isCompanyUser = !!activeCompanyId;
        const gRow = hasOwnRaSettings ? await storage.getExactRaSettings(null) : raSet;
        const tier = (req.user as any).membershipTier ?? "FREE";
        const monthlyQueryBudget = resolveTierQueryLimit(tier, gRow, isCompanyUser ? raSet : null);
        if (queriesUsed >= monthlyQueryBudget) {
          const tierLabel = { FREE: "Non-Member", STARTER: "Starter", GROWTH: "Growth", SCALE: "Scale" }[tier] ?? tier;
          return res.status(429).json({
            error: `You've used all ${monthlyQueryBudget} AI queries included in your ${tierLabel} plan this month. Upgrade to continue.`,
            code: "RA_QUERY_LIMIT_REACHED",
            queriesUsed,
            monthlyQueryBudget,
            tier,
          });
        }
      } else if (raSet && raSet.tokensUsed >= raSet.monthlyTokenBudget) {
        return res.status(429).json({ error: "Monthly token budget reached. Please contact your account manager.", code: "RA_LIMIT_REACHED" });
      }

      const sources: AISource = (["trends", "research", "studies", "client_reports", "combined"].includes(sourcesParam) ? sourcesParam : thread.sources) as AISource;

      // Persist user message immediately
      await storage.createRaMessage({ threadId, role: "user", content: message, meta: null });

      // Auto-title thread from first user message
      if (!thread.title) {
        const title = message.length > 60 ? message.slice(0, 57) + "…" : message;
        await storage.updateRaThread(threadId, { title });
      }

      // Switch to SSE
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      type FlushableResponse = typeof res & { flush?: () => void };
      const sendEvent = (data: object) => {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
        (res as FlushableResponse).flush?.();
      };

      const {
        extractKeyPointsFromProse,
        buildCitations,
        fetchAndSummarizeAsset,
        capAggregateExtractedText,
      } = await import("./ai-query-handler");
      const { searchPDFs } = await import("./pdf-library");
      const { streamRaResponse } = await import("./ra-llm");

      // Load prior conversation — structured for LLM history, plain string for PDF search
      const priorMessages = await storage.getRaMessagesByThread(threadId);
      const chatHistoryDepth = (raSet?.maxChatHistoryExchanges ?? 5) * 2;
      const conversationHistory = priorMessages.slice(-chatHistoryDepth).map(m => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));
      const enrichedQuery = conversationHistory.length > 0
        ? conversationHistory.map(m => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`).join("\n") + `\nUser: ${message}`
        : message;

      const [studiesRaw, company] = await Promise.all([
        (activeCompanyId && (sources === "research" || sources === "studies" || sources === "combined"))
          ? storage.getStudiesByCompanyId(activeCompanyId).catch((): Study[] => [])
          : Promise.resolve([] as Study[]),
        activeCompanyId
          ? storage.getCompany(activeCompanyId).catch(() => null)
          : Promise.resolve(null),
      ]);

      const studies: ResearchStudy[] = studiesRaw.map((s: Study) => ({
        title: s.title,
        status: s.status,
        type: s.studyType ?? undefined,
        description: s.description ?? undefined,
        scores: (s as any).scores,
      }));

      let allowedIndustries: string[] | null = null;
      try {
        const { resolveIndustryGroups } = await import("./pdf-library");
        allowedIndustries = resolveIndustryGroups(company?.industry ?? null);
      } catch { /* no restriction */ }

      // ── Context limits for RA thread — derived from raSet (already loaded above) ──
      // Computed HERE (before pdfSearchPromise AND clientDataPromise) so both async
      // callbacks can reference threadCtxLimits without triggering a TDZ ReferenceError.
      const { DEFAULT_CONTEXT_LIMITS: DQL2 } = await import("./ai-query-handler");
      const threadCtxLimits = {
        maxAggregateChars:         raSet?.maxAggregateChars         ?? DQL2.maxAggregateChars,
        maxClientReportsInContext:  raSet?.maxClientReportsInContext  ?? DQL2.maxClientReportsInContext,
        maxStudiesInContext:        raSet?.maxStudiesInContext        ?? DQL2.maxStudiesInContext,
        maxTrendResultsInContext:   raSet?.maxTrendResultsInContext   ?? DQL2.maxTrendResultsInContext,
        maxExtractedTextPerDoc:     raSet?.maxExtractedTextPerDoc     ?? DQL2.maxExtractedTextPerDoc,
        maxCitationsPerSource:      raSet?.maxCitationsPerSource      ?? DQL2.maxCitationsPerSource,
        maxTotalCitations:          raSet?.maxTotalCitations          ?? DQL2.maxTotalCitations,
        maxChatHistoryExchanges:    raSet?.maxChatHistoryExchanges    ?? DQL2.maxChatHistoryExchanges,
      };

      // Kick off trend PDFs and company data fetches in parallel
      const pdfSearchPromise: Promise<SearchResult[]> =
        (sources === "trends" || sources === "combined")
          ? searchPDFs(enrichedQuery, "trends", threadCtxLimits.maxTrendResultsInContext, allowedIndustries).catch((): SearchResult[] => [])
          : Promise.resolve([] as SearchResult[]);

      // Inject full extracted text of admin-uploaded library reports via the extract cache.
      // RA thread is always authenticated; gate by published + non-archived + not companyOnly.
      const libraryExtractPromise2: Promise<CsvDataSummary[]> =
        (sources === "trends" || sources === "combined")
          ? (async (): Promise<CsvDataSummary[]> => {
              try {
                const [allReports, allExtracts] = await Promise.all([
                  storage.getAllReports(),
                  storage.listReportExtracts(),
                ]);
                const authorizedIds = new Set(
                  allReports
                    .filter(r => {
                      if (r.status !== "published" || (r as any).isArchived) return false;
                      if (r.accessLevel === "companyOnly") {
                        const allowed: string[] = Array.isArray(r.clientCompanyIds) ? r.clientCompanyIds : [];
                        return !!(activeCompanyId && allowed.includes(activeCompanyId));
                      }
                      return true;
                    })
                    .map(r => r.id)
                );
                return allExtracts
                  .filter(e => e.sourceType === "report" && e.status === "extracted" && e.extractedText && authorizedIds.has(e.sourceId))
                  .map(e => ({
                    filename: e.fileName,
                    reportTitle: e.fileName.replace(/\.[^.]+$/, "").replace(/[-_]/g, " "),
                    rowCount: 0,
                    columns: [] as string[],
                    numericStats: {},
                    categoricalStats: {},
                    extractedText: e.extractedText!,
                  } as CsvDataSummary));
              } catch {
                return [];
              }
            })()
          : Promise.resolve([] as CsvDataSummary[]);

      const clientDataPromise =
        (activeCompanyId && (sources === "research" || sources === "client_reports" || sources === "combined"))
          ? (async () => {
              try {
                const [companyReports, dataFiles] = await Promise.all([
                  storage.getClientReportsByCompanyId(activeCompanyId),
                  storage.getDataFilesByCompanyId(activeCompanyId),
                ]);
                const clientReportContext: ClientReportContext[] = companyReports.map((cr: ClientReport) => ({
                  title: cr.title,
                  description: cr.description ?? undefined,
                  studyType: cr.studyType ?? undefined,
                  industry: cr.industry ?? undefined,
                  verbatim1: cr.verbatim1 ?? undefined,
                  verbatim2: cr.verbatim2 ?? undefined,
                  topIdeaLabel: cr.topIdeaLabel ?? undefined,
                  topIdeaIdeaScore: cr.topIdeaIdeaScore ?? undefined,
                  topIdeaInterest: cr.topIdeaInterest ?? undefined,
                  pdfUrl: cr.pdfUrl ?? undefined,
                }));
                const reportIdToTitle = new Map(companyReports.map((r: ClientReport) => [r.id, r.title]));

                // Attached data files (CSV/PPTX/PDF) + main report PDFs — all in parallel
                const [assetResults, mainPdfResults] = await Promise.all([
                  Promise.all(
                    dataFiles.map((df: ClientReportDataFile) =>
                      fetchAndSummarizeAsset(df.fileUrl, df.filename, reportIdToTitle.get(df.clientReportId) ?? "Client Report").catch(() => null)
                    )
                  ),
                  Promise.all(
                    companyReports
                      .filter((cr: ClientReport) => !!cr.pdfUrl)
                      .map(async (cr: ClientReport) => {
                        // Use DB extract cache when available — avoids re-downloading on every query
                        const cached = await storage.getReportExtract("client_report", cr.id).catch(() => null);
                        if (cached?.status === "extracted" && cached.extractedText) {
                          const filename = cr.pdfUrl!.split("/").pop() ?? `${cr.title}.pdf`;
                          return {
                            filename,
                            reportTitle: cr.title,
                            rowCount: 0,
                            columns: [],
                            numericStats: {},
                            categoricalStats: {},
                            extractedText: cached.extractedText,
                          } as CsvDataSummary;
                        }
                        const filename = cr.pdfUrl!.split("/").pop() ?? `${cr.title}.pdf`;
                        return fetchAndSummarizeAsset(cr.pdfUrl!, filename, cr.title).catch(() => null);
                      })
                  ),
                ]);

                const allAssets = [
                  ...assetResults.filter((s): s is CsvDataSummary => s !== null),
                  ...mainPdfResults.filter((s): s is CsvDataSummary => s !== null),
                ];
                const csvDataContext = capAggregateExtractedText(allAssets, threadCtxLimits.maxAggregateChars);
                return { clientReportContext, csvDataContext };
              } catch {
                return { clientReportContext: [] as ClientReportContext[], csvDataContext: [] as CsvDataSummary[] };
              }
            })()
          : Promise.resolve({ clientReportContext: [] as ClientReportContext[], csvDataContext: [] as CsvDataSummary[] });

      // Await ALL data before calling LLM — eliminates contradictory partial responses
      const memberDocsPromise: Promise<CsvDataSummary[]> =
        (includeMemberDocs && activeCompanyId)
          ? storage.listAiReadyMemberDocuments(activeCompanyId).then(docs =>
              docs
                .filter(d => d.extractedText && d.extractedText.length > 0)
                .map(d => ({
                  series: "Member Upload",
                  title: d.title || d.filename,
                  text: d.extractedText ?? "",
                  characterCount: (d.extractedText ?? "").length,
                }))
            ).catch((): CsvDataSummary[] => [])
          : Promise.resolve([] as CsvDataSummary[]);

      const [trendResults, { clientReportContext, csvDataContext: clientCsvContext2 }, libraryExtractContext2, memberDocsContext] = await Promise.all([
        pdfSearchPromise,
        clientDataPromise,
        libraryExtractPromise2,
        memberDocsPromise,
      ]);
      // Keep company DM docs separate from Innovatr library extracts.
      // Library extracts are Innovatr-owned shared content — they must NOT be
      // merged into csvDataContext (company data) or the LLM mislabels them as
      // "[CompanyName]'s own document".
      // threadCtxLimits is already computed above (before clientDataPromise).

      const csvDataContext = capAggregateExtractedText([...clientCsvContext2, ...memberDocsContext], threadCtxLimits.maxAggregateChars);
      const libraryExtracts = capAggregateExtractedText(libraryExtractContext2, threadCtxLimits.maxAggregateChars);

      // ── Resolve provider config: company row → global defaults ──────────────
      // raSet here may already be the global row (if company has no row of its own).
      // If it IS a company row, coalesce its null fields with the global row's values.
      const globalRaSetForThread = raSet?.companyId ? await storage.getExactRaSettings(null) : null;
      const raProviderConfig = {
        provider: (raSet?.aiProvider || globalRaSetForThread?.aiProvider || null) as any,
        model:    raSet?.aiModel    || globalRaSetForThread?.aiModel    || null,
        apiKey:   raSet?.aiApiKey   || globalRaSetForThread?.aiApiKey   || null,
        baseUrl:  raSet?.aiBaseUrl  || globalRaSetForThread?.aiBaseUrl  || null,
      };

      const { checkProviderAccess: checkRaProviderAccess } = await import("./ra-llm");
      const raProviderCheck = checkRaProviderAccess(raProviderConfig);
      if (!raProviderCheck.ok) {
        sendEvent({ type: "error", message: "Contact Innovatr for further access to this AI model." });
        sendEvent({ type: "done" });
        res.end();
        return;
      }

      // Stream real LLM response — context is strictly isolated per activeCompanyId
      const { textStream, getUsage } = await streamRaResponse({
        query: message,
        sources,
        companyId: activeCompanyId,
        contextLimits: threadCtxLimits,
        companyName: company?.name,
        companyIndustry: company?.industry,
        studies,
        clientReportContext,
        csvDataContext,
        libraryExtracts,
        trendResults,
        conversationHistory,
        systemPromptOverride: raSet?.systemPromptOverride,
        providerConfig: raProviderConfig,
        systemPromptHint: typeof systemPromptHint === "string" ? systemPromptHint : undefined,
        maxTokens: raSet?.maxTokens ?? null,
        deepResearch,
      });

      // Flexible delimiter regex — handles LLM whitespace/newline variations
      const RA_DELIM_RE = /---\s*RECOMMENDATIONS\s*---/;
      const RA_DELIM_HOLD = 30;
      let fullAssistantText = "";
      let streamedUpTo = 0;
      let delimiterFound = false;

      for await (const chunk of textStream) {
        fullAssistantText += chunk;

        if (!delimiterFound) {
          const m = RA_DELIM_RE.exec(fullAssistantText);
          if (m) {
            delimiterFound = true;
            const toEmit = fullAssistantText.slice(streamedUpTo, m.index);
            if (toEmit) sendEvent({ type: "token", text: toEmit });
            streamedUpTo = m.index;
          } else {
            const safeEnd = Math.max(streamedUpTo, fullAssistantText.length - RA_DELIM_HOLD);
            if (safeEnd > streamedUpTo) {
              sendEvent({ type: "token", text: fullAssistantText.slice(streamedUpTo, safeEnd) });
              streamedUpTo = safeEnd;
            }
          }
        }
      }

      // Flush any held-back prose if the delimiter never appeared
      if (!delimiterFound && streamedUpTo < fullAssistantText.length) {
        sendEvent({ type: "token", text: fullAssistantText.slice(streamedUpTo) });
      }

      // ── Parse prose vs LLM recommendations ──────────────────────────────
      const delimMatch = RA_DELIM_RE.exec(fullAssistantText);
      let proseText = fullAssistantText;
      let llmRecommendations: Array<string | { action: string; cta?: string; ctaType?: string }> = [];
      if (delimMatch) {
        proseText = fullAssistantText.slice(0, delimMatch.index).trimEnd();
        const recsRaw = fullAssistantText.slice(delimMatch.index + delimMatch[0].length).trim();
        try {
          const parsed = JSON.parse(recsRaw);
          if (Array.isArray(parsed)) {
            llmRecommendations = parsed
              .filter((r: unknown) => {
                if (typeof r === "string") return r.trim().length > 0;
                if (typeof r === "object" && r !== null && "action" in r) return true;
                return false;
              })
              .slice(0, 4);
          }
        } catch { /* fall back to empty array — no crash */ }
      }

      // Build structured sidebar data from assembled sources
      const findings = extractKeyPointsFromProse(proseText);
      const citations = buildCitations(csvDataContext, clientReportContext, trendResults, studies, threadCtxLimits);
      const reportsAnalysed = trendResults.length + studies.length + clientReportContext.length + csvDataContext.length;

      const meta = { findings, citations, recommendations: llmRecommendations, reportsAnalysed, deepResearch };

      // summaryFinal uses prose-only text — corrects the client display (overrides any streamed delimiter/JSON)
      sendEvent({ type: "meta", summaryFinal: proseText, ...meta });

      // ── Token tracking — use real OpenAI token counts ───────
      const usageData = getUsage();
      const tokenCount = usageData?.totalTokens
        ?? Math.round((message.split(/\s+/).length + fullAssistantText.split(/\s+/).length) * 1.3);

      // Compute per-message cost using the active model's real per-token rates
      const { estimateRaCostUsd } = await import("./ra-llm");
      const estimatedCostUsd = usageData
        ? estimateRaCostUsd(usageData.promptTokens, usageData.completionTokens, raProviderConfig.model)
        : null;

      // Send done event with usage data so the client can display a token/cost footnote
      sendEvent({
        type: "done",
        usage: usageData
          ? {
              promptTokens: usageData.promptTokens,
              completionTokens: usageData.completionTokens,
              totalTokens: usageData.totalTokens,
              estimatedCostUsd,
            }
          : null,
      });
      res.end();

      // Track usage for all authenticated users (company and solo alike)
      try {
        const prevPct = raSet
          ? Math.round((raSet.tokensUsed / raSet.monthlyTokenBudget) * 100)
          : 0;
        const updated = await storage.incrementRaTokens(trackingId, tokenCount);
        if (updated && activeCompanyId) {
          // Budget alert emails only for company accounts (not solo users)
          const newPct = Math.round((updated.tokensUsed / updated.monthlyTokenBudget) * 100);
          if (newPct >= 80 && prevPct < 80) {
            const { sendRaBudgetAlert } = await import("./emails/email-service");
            const alertData = {
              companyId: activeCompanyId,
              companyName: company?.name ?? activeCompanyId,
              pctUsed: newPct,
              tokensUsed: updated.tokensUsed,
              monthlyTokenBudget: updated.monthlyTokenBudget,
              raTier: raSet?.raTier ?? null,
            };
            sendRaBudgetAlert(alertData).catch(e => console.error("RA budget alert email failed:", e));
            storage.logRaNotification(alertData).catch(e => console.error("RA notification log failed:", e));
          }
        }
      } catch (e) {
        console.error("RA token increment failed:", e);
      }
      // Increment query counter when credit mode is "queries"
      if (raCreditMode === "queries") {
        storage.incrementRaQueries(trackingId).catch(e => console.error("RA query increment failed:", e));
      }

      // Persist assistant reply after streaming — prose only (no delimiter/JSON)
      await storage.createRaMessage({
        threadId,
        role: "assistant",
        content: proseText,
        meta: JSON.stringify(meta),
        tokenCount,
      });

    } catch (err: any) {
      console.error("Research Assistant error:", err);
      const statusCode: number = err?.status ?? err?.statusCode ?? 0;
      const isOpenAiError = statusCode === 429 || statusCode === 401 || statusCode === 403 || statusCode >= 500 || err?.code === "insufficient_quota";
      const friendlyMessage = statusCode === 429 || err?.code === "insufficient_quota"
        ? "The AI service is temporarily over its usage limit. Our team has been alerted and will resolve this shortly. Please try again in a few minutes."
        : statusCode === 401 || statusCode === 403
        ? "The AI service credentials need attention. Our team has been notified. Please try again shortly."
        : statusCode >= 500
        ? "The AI service is experiencing issues right now. Our team has been notified. Please try again in a moment."
        : isOpenAiError
        ? "The AI service returned an unexpected error. Our team has been alerted. Please try again shortly."
        : (err?.message ?? "Failed");
      try { res.write(`data: ${JSON.stringify({ type: "error", message: friendlyMessage })}\n\n`); } catch { /* */ }
      res.end();
      if (isOpenAiError) {
        import("./emails/email-service").then(({ sendOpenAiErrorAlert }) => {
          sendOpenAiErrorAlert({
            statusCode,
            errorMessage: err?.message ?? "Unknown error",
            source: "research_assistant",
            timestamp: new Date().toISOString(),
          }).catch((e: any) => console.error("OpenAI error alert email failed:", e));
        }).catch(() => {});
      }
    }
  });

  // ── Dig ETL Proxy Routes ──────────────────────────────
  // These routes proxy through to the Innovatr Dig ETL read API.
  // Tenant isolation is enforced by passing req.user.companyId as X-Company-Id.

  function handleDigError(res: Response, err: unknown) {
    if (err instanceof DigApiError) {
      return res.status(err.status).json({ error: err.body });
    }
    console.error("dig-etl proxy error:", err);
    return res.status(500).json({
      error: { code: "INTERNAL", message: "Upstream Dig ETL error" },
    });
  }

  app.get("/api/member/dig/studies", requireAuth, async (req: AuthenticatedRequest, res) => {

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 4 — /api/member/dig/*  (Dig ETL proxy)
// ═══════════════════════════════════════════════════════════════════════════════
  app.get("/api/member/dig/studies", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.listStudies(companyId));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getStudy(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/concepts", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.listConcepts(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/concepts/:cid", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getConcept(companyId, req.params.id, req.params.cid));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/concepts/:cid/heatmap", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getHeatmap(companyId, req.params.id, req.params.cid));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/ranking", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getRanking(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/demographics", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getDemographics(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.get("/api/member/dig/studies/:id/themes", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      res.json(await digApi.getThemes(companyId, req.params.id));
    } catch (err) { handleDigError(res, err); }
  });

  app.post("/api/member/dig/search", requireAuth, async (req: AuthenticatedRequest, res) => {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "No company context" } });
    try {
      const searchBody = {
        query: typeof req.body?.query === "string" ? req.body.query : "",
        study_id: typeof req.body?.study_id === "string" ? req.body.study_id : undefined,
        concept_id: typeof req.body?.concept_id === "string" ? req.body.concept_id : undefined,
        limit: typeof req.body?.limit === "number" ? Math.min(Math.max(1, req.body.limit), 100) : undefined,
      };
      res.json(await digApi.search(companyId, searchBody));
    } catch (err) { handleDigError(res, err); }
  });

  // ── Data Manager API ──────────────────────────────────────────────────────────

  // Upload + extract, then auto-trigger analysis in background
  app.post("/api/admin/data-manager/upload", requireAdmin, dataManagerUpload.single("file"), async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided" });

      const { extractDocumentText, mimeToFileType } = await import("./data-manager-extractor");

// ═══════════════════════════════════════════════════════════════════════════════
// SECTION 5 — /api/admin/data-manager/*  (Data Manager pipeline)
// NOTE: static sub-paths registered here, BEFORE /:id routes at end of section
// ═══════════════════════════════════════════════════════════════════════════════
      const { extractDocumentText, mimeToFileType } = await import("./data-manager-extractor");
      const fileType = mimeToFileType(req.file.mimetype, req.file.originalname);
      const docType = (req.body.docType === "client") ? "client" : (req.body.docType === "study") ? "study" : "trend";
      const companyId = (docType === "client" || docType === "study") ? (req.body.companyId ?? null) : null;

      // Create the record immediately as "uploaded"
      const doc = await storage.createDataManagerDocument({
        originalName: req.file.originalname,
        fileType,
        mimeType: req.file.mimetype,
        fileSizeBytes: req.file.size,
        docType,
        companyId,
        extractionStatus: "uploaded",
      } as any);

      // Persist the original file so admins can download it later
      const storageKey = `dm/${doc.id}/${req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const uploadResult = await uploadFile(req.file.buffer, storageKey);
      if (uploadResult.ok) {
        await storage.updateDataManagerDocument(doc.id, {
          fileUrl: `/api/admin/data-manager/files/${doc.id}`,
          storageKey,
        } as any);
      }

      // Run extraction synchronously (buffers are in memory — fast)
      // Pass doc.id so vision extraction can create a uniquely-named temp directory
      try {
        const result = await extractDocumentText(req.file.buffer, fileType, req.file.originalname, doc.id);
        if (result.text && result.characterCount > 0) {
          const extracted = await storage.updateDataManagerDocument(doc.id, {
            extractedText: result.text,
            pageCount: result.pageCount,
            characterCount: result.characterCount,
            extractionStatus: "extracted",
            extractionMethod: result.extractionMethod,
            extractedAt: new Date(),
            errorMessage: null,
          } as any);
          // Respond immediately with "extracted" status so the UI can render
          res.json(extracted);
          // Auto-trigger AI analysis in background (uploaded → extracted → analysed → ai_ready)
          runDataManagerAnalysis(doc.id).catch(err =>
            console.error("[data-manager] Background analysis error:", err)
          );
          return;
        } else {
          const isVisualDoc = ["pdf", "pptx", "ppt"].includes(fileType);
          const updated = await storage.updateDataManagerDocument(doc.id, {
            extractionStatus: isVisualDoc ? "scanned_pdf" : "failed",
            errorMessage: isVisualDoc
              ? "No text found — this appears to be an image-only or scanned document. Text extraction was not possible."
              : (result.error ?? "No text could be extracted"),
          });
          return res.json(updated);
        }
      } catch (extractErr: any) {
        const updated = await storage.updateDataManagerDocument(doc.id, {
          extractionStatus: "failed",
          errorMessage: extractErr?.message ?? "Extraction error",
        });
        return res.json(updated);
      }
    } catch (err: any) {
      console.error("[data-manager] Upload error:", err);
      return res.status(500).json({ error: err?.message ?? "Upload failed" });
    }
  });

  // List all documents
  app.get("/api/admin/data-manager", requireAdmin, async (_req, res) => {
    try {
      const [docs, dataFiles] = await Promise.all([
        storage.listDataManagerDocuments(),
        storage.listAllClientReportDataFiles(),
      ]);

      // Normalise DM docs — omit full text for performance, add per-key storage chip
      const dmItems = await Promise.all(docs.map(async d => ({
        ...d,
        extractedText: d.extractedText ? `[${d.characterCount ?? 0} chars]` : null,
        storageLocation: await getStorageLocation((d as any).storageKey),
        source: "data_manager" as const,
      })));

      // Normalise client_reports via their report_extracts
      const [allClientReports, allExtracts, allLibraryReports] = await Promise.all([
        storage.getAllClientReports(),
        storage.listReportExtracts(),
        storage.getAllReports(),
      ]);
      const crExtractMap = new Map(
        allExtracts.filter(e => e.sourceType === "client_report").map(e => [e.sourceId, e])
      );
      const rptExtractMap = new Map(
        allExtracts.filter(e => e.sourceType === "report").map(e => [e.sourceId, e])
      );
      const crItems = allClientReports
        .filter(cr => !cr.isArchived)
        .map(cr => {
          const extract = crExtractMap.get(cr.id);
          const charCount = extract?.extractedText?.length ?? 0;
          const extractionStatus =
            (cr as any).dmAnalysedAt ? "ai_ready"
            : extract?.status === "scanned_pdf" ? "scanned_pdf"
            : extract?.status === "extracted" ? "extracted"
            : extract?.status === "failed" ? "failed"
            : extract?.status === "pending" ? "uploaded"
            : cr.pdfUrl ? "uploaded"
            : "extracted"; // no PDF — metadata-only, treat as extracted
          return {
            id: cr.id,
            originalName: cr.title,
            friendlyName: null,
            fileType: "pdf",
            mimeType: "application/pdf",
            fileSizeBytes: null,
            extractedText: extract?.extractedText ? `[${charCount} chars]` : null,
            pageCount: extract?.pageCount ?? null,
            characterCount: charCount || null,
            aiSummary: null,
            detectedIndustry: cr.industry ?? null,
            metaTags: cr.tags ?? null,
            extractionStatus,
            storageLocation: "disk" as const,
            errorMessage: extract?.errorMessage ?? null,
            fileUrl: cr.pdfUrl ?? null,
            storageKey: cr.pdfUrl ?? null,
            docType: "client" as const,
            reportCategory: null,
            companyId: cr.companyId,
            pushedToLibrary: true,
            pushedReportId: cr.id,
            uploadedAt: cr.uploadedAt?.toISOString() ?? cr.createdAt?.toISOString() ?? new Date().toISOString(),
            extractedAt: extract?.extractedAt?.toISOString() ?? null,
            analysedAt: null,
            source: "client_report" as const,
          };
        });

      // Normalise client_report_data_files into a compatible shape
      const dfItems = dataFiles.map(f => {
        const ext = f.filename.split(".").pop()?.toLowerCase() ?? "csv";
        const charCount = f.extractedText?.length ?? 0;
        return {
          id: f.id,
          originalName: f.filename,
          friendlyName: null,
          fileType: ext,
          mimeType: f.mimeType,
          fileSizeBytes: null,
          extractedText: f.extractedText ? `[${charCount} chars]` : null,
          pageCount: f.pageCount,
          characterCount: charCount || null,
          aiSummary: null,
          detectedIndustry: null,
          metaTags: null,
          extractionStatus: (f.extractedText ? "extracted" : "uploaded") as string,
          storageLocation: "disk" as const,
          errorMessage: null,
          fileUrl: f.fileUrl,
          storageKey: null,
          docType: "client" as const,
          reportCategory: null,
          companyId: f.companyId,
          pushedToLibrary: true,
          pushedReportId: f.clientReportId,
          uploadedAt: f.uploadedAt?.toISOString() ?? new Date().toISOString(),
          extractedAt: null,
          analysedAt: null,
          source: "data_file" as const,
        };
      });

      // Normalise Trend Library reports (reports table) — use report_extracts for PDF status,
      // or body text status for body-only reports.
      const rptItems = allLibraryReports
        .filter(r => !(r as any).isArchived)
        .map(r => {
          const extract = rptExtractMap.get(r.id);
          const hasPdf = !!r.pdfUrl;
          const hasBody = !!(r.body && r.body.length > 0);
          const dmAnalysedAt = (r as any).dmAnalysedAt as Date | null | undefined;

          let extractionStatus: string;
          if (hasPdf) {
            // PDF-backed report — status driven by report_extracts
            if (!extract || extract.status === "pending") extractionStatus = "uploaded";
            else if (extract.status === "failed") extractionStatus = "failed";
            else if (extract.status === "scanned_pdf") extractionStatus = "scanned_pdf";
            else if (extract.status === "extracted" && dmAnalysedAt) extractionStatus = "ai_ready";
            else extractionStatus = "extracted";
          } else if (hasBody) {
            // Body-only — text is already available, AI analysis drives status
            extractionStatus = dmAnalysedAt ? "ai_ready" : "extracted";
          } else {
            extractionStatus = "uploaded";
          }

          const extractCharCount = extract?.extractedText?.length ?? 0;
          const bodyCharCount = r.body?.length ?? 0;
          const charCount = extractCharCount || bodyCharCount;

          return {
            id: r.id,
            originalName: r.title,
            friendlyName: null,
            fileType: hasPdf ? "pdf" : "body",
            mimeType: "application/pdf",
            fileSizeBytes: null,
            extractedText: charCount ? `[${charCount} chars]` : null,
            pageCount: extract?.pageCount ?? null,
            characterCount: charCount || null,
            aiSummary: (r as any).dmAiSummary ?? null,
            detectedIndustry: (r as any).dmAiIndustry ?? null,
            metaTags: (r as any).dmMetaTags ?? null,
            extractionStatus,
            storageLocation: "disk" as const,
            errorMessage: extract?.errorMessage ?? null,
            fileUrl: r.pdfUrl ?? null,
            storageKey: null,
            docType: "trend" as const,
            reportCategory: r.category ?? null,
            companyId: null,
            pushedToLibrary: true,
            pushedReportId: r.id,
            uploadedAt: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
            extractedAt: extract?.extractedAt?.toISOString() ?? null,
            analysedAt: dmAnalysedAt ? dmAnalysedAt.toISOString() : null,
            source: "report" as const,
            accessLevel: (r as any).accessLevel ?? null,
          };
        });

      res.json([...dmItems, ...crItems, ...dfItems, ...rptItems]);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // List all reports (for Data Manager "Reports Library" tab) — must be before /:id route
  app.get("/api/admin/data-manager/reports", requireAdmin, async (_req, res) => {
    try {
      const reports = await storage.getAllReports();
      // Return lightweight fields only — body is too large for a list view
      res.json(reports
        .filter(r => !r.isArchived)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .map(r => ({
          id: r.id,
          title: r.title,
          category: r.category,
          industry: r.industry,
          accessLevel: r.accessLevel,
          status: r.status,
          date: r.date,
          teaser: r.teaser,
          hasBody: !!(r.body && r.body.length > 0),
          bodyLength: r.body?.length ?? 0,
          topics: r.topics ?? [],
          dmAvailable: (r as any).dmAvailable ?? true,
          dmAnalysedAt: (r as any).dmAnalysedAt ?? null,
          dmAiSummary: (r as any).dmAiSummary ?? null,
          dmAiIndustry: (r as any).dmAiIndustry ?? null,
          dmMetaTags: (r as any).dmMetaTags ?? [],
          pdfUrl: r.pdfUrl ?? null,
        })));
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // List all studies (for Data Manager "Studies" tab) — must be before /:id route
  app.get("/api/admin/data-manager/studies", requireAdmin, async (_req, res) => {
    try {
      const studies = await storage.getAllStudies();
      res.json(studies
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(s => ({
          id: s.id,
          title: s.title,
          companyId: s.companyId,
          companyName: s.companyName,
          studyType: s.studyType,
          status: s.status,
          description: s.description,
          tags: s.tags ?? [],
          createdAt: s.createdAt,
          dmAvailable: (s as any).dmAvailable ?? true,
          dmAnalysedAt: (s as any).dmAnalysedAt ?? null,
          dmAiSummary: (s as any).dmAiSummary ?? null,
          dmAiIndustry: (s as any).dmAiIndustry ?? null,
          dmMetaTags: (s as any).dmMetaTags ?? [],
          briefId: s.briefId ?? null,
        })));
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // AI analysis for a Reports Library item — must be before /:id route
  app.post("/api/admin/data-manager/reports/:id/analyse", requireAdmin, async (req, res) => {
    try {
      const report = await storage.getReport(req.params.id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      const text = [report.title, report.teaser, report.body].filter(Boolean).join("\n\n");
      if (!text || text.trim().length < 10) return res.status(422).json({ error: "Report has no usable text content to analyse" });

      const OpenAI = (await import("openai")).default;
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const snippet = text.slice(0, 8000);
      const prompt = `Analyse the following report text and return a JSON object with these exact fields:
- "summary": A 2–3 sentence summary of what this report contains and its key findings or purpose.
- "industry": The primary industry this report relates to (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").
- "tags": An array of 5–10 short, relevant meta tags (strings) that will help an AI retrieve this report when answering research questions. Include topic, methodology, geography, consumer segment, and category tags where applicable.

Respond with only valid JSON, no markdown.

Report text:
${snippet}`;

      const completion = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        max_completion_tokens: 600,
      });

      const raw = completion.choices[0]?.message?.content ?? "{}";
      let parsed: any = {};
      try {
        const m = raw.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(m?.[0] ?? "{}");
      } catch { parsed = {}; }

      await storage.updateReport(req.params.id, {
        dmAiSummary: parsed.summary ?? null,
        dmAiIndustry: parsed.industry ?? null,
        dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
        dmAnalysedAt: new Date(),
      } as any);

      const updated = await storage.getReport(req.params.id);
      res.json(updated);
    } catch (err: any) {
      console.error("[dm-reports] Analysis error:", err);
      res.status(500).json({ error: err?.message ?? "Analysis failed" });
    }
  });

  // Update DM metadata for a Reports Library item (dmAvailable, dmAiIndustry, dmMetaTags) — before /:id
  const dmReportPatchSchema = z.object({
    dmAvailable: z.boolean().optional(),
    dmAiIndustry: z.string().max(200).nullable().optional(),
    dmMetaTags: z.array(z.string().max(100)).optional(),
    dmAiSummary: z.string().max(2000).nullable().optional(),
  });
  app.patch("/api/admin/data-manager/reports/:id", requireAdmin, async (req, res) => {
    try {
      const report = await storage.getReport(req.params.id);
      if (!report) return res.status(404).json({ error: "Report not found" });
      const parsed = dmReportPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(422).json({ error: "Invalid payload", details: parsed.error.flatten() });
      await storage.updateReport(req.params.id, parsed.data as any);
      const updated = await storage.getReport(req.params.id);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // AI analysis for a Studies Library item — must be before /:id route
  app.post("/api/admin/data-manager/studies/:id/analyse", requireAdmin, async (req, res) => {
    try {
      const study = await storage.getStudy(req.params.id);
      if (!study) return res.status(404).json({ error: "Study not found" });
      const text = [study.title, study.description].filter(Boolean).join("\n\n");
      if (!text || text.trim().length < 10) return res.status(422).json({ error: "Study has no usable text content to analyse" });

      const OpenAI = (await import("openai")).default;
      const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const snippet = text.slice(0, 6000);
      const prompt = `Analyse the following research study and return a JSON object with these exact fields:
- "summary": A 2–3 sentence summary of what this study is about and its key findings.
- "industry": The primary industry this study relates to (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").
- "tags": An array of 5–10 short, relevant meta tags (strings) that will help an AI retrieve this study when answering research questions. Include topic, methodology, geography, consumer segment, and category tags where applicable.

Respond with only valid JSON, no markdown.

Study text:
${snippet}`;

      const completion = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        max_completion_tokens: 600,
      });

      const raw = completion.choices[0]?.message?.content ?? "{}";
      let parsed: any = {};
      try {
        const m = raw.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(m?.[0] ?? "{}");
      } catch { parsed = {}; }

      await storage.updateStudy(req.params.id, {
        dmAiSummary: parsed.summary ?? null,
        dmAiIndustry: parsed.industry ?? null,
        dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
        dmAnalysedAt: new Date(),
      } as any);

      const updated = await storage.getStudy(req.params.id);
      res.json(updated);
    } catch (err: any) {
      console.error("[dm-studies] Analysis error:", err);
      res.status(500).json({ error: err?.message ?? "Analysis failed" });
    }
  });

  // Update DM metadata for a Studies Library item — before /:id
  const dmStudyPatchSchema = z.object({
    dmAvailable: z.boolean().optional(),
    dmAiIndustry: z.string().max(200).nullable().optional(),
    dmMetaTags: z.array(z.string().max(100)).optional(),
    dmAiSummary: z.string().max(2000).nullable().optional(),
  });
  app.patch("/api/admin/data-manager/studies/:id", requireAdmin, async (req, res) => {
    try {
      const study = await storage.getStudy(req.params.id);
      if (!study) return res.status(404).json({ error: "Study not found" });
      const parsed = dmStudyPatchSchema.safeParse(req.body);
      if (!parsed.success) return res.status(422).json({ error: "Invalid payload", details: parsed.error.flatten() });
      await storage.updateStudy(req.params.id, parsed.data as any);
      const updated = await storage.getStudy(req.params.id);
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Serve original uploaded file — must be before /:id route
  app.get("/api/admin/data-manager/files/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Document not found" });
      const storageKey = (doc as any).storageKey as string | null;
      if (!storageKey) return res.status(404).json({ error: "No stored file for this document. It may have been uploaded before file storage was added." });
      const buffer = await downloadFile(storageKey);
      if (!buffer) return res.status(404).json({ error: "File not found on disk. It may have been cleaned up." });
      res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(doc.originalName)}"`);
      res.setHeader("Content-Length", buffer.length);
      res.send(buffer);
    } catch (err: any) {
      console.error("[data-manager] File serve error:", err);
      res.status(500).json({ error: "Failed to retrieve file" });
    }
  });

  // Full links map for all docs — must be before /:id to avoid "links" being matched as an id
  app.get("/api/admin/data-manager/links", requireAdmin, async (req, res) => {
    try {
      const allDocs = await storage.listDataManagerDocuments();
      const allIds = allDocs.map(d => d.id);
      const linksMap = allIds.length > 0 ? await storage.getDocumentLinksMap(allIds) : {};
      res.json(linksMap);
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  // Migration Readiness — status matrix, checklist, company fractions
  app.get("/api/admin/data-manager/readiness", requireAdmin, async (_req, res) => {
    try {
      const [dmDocs, allReports, allClientReports, allStudies, allMemberDocs, allExtracts, allCompanies] = await Promise.all([
        storage.listDataManagerDocuments(),
        storage.getAllReports(),
        storage.getAllClientReports(),
        storage.getAllStudies(),
        storage.getAllMemberDocuments(),
        storage.listReportExtracts(),
        storage.getAllCompanies(),
      ]);
      // Build fast lookups from sourceId → extract record
      const reportExtractMap = new Map<string, any>();
      const clientReportExtractMap = new Map<string, any>();
      for (const ex of allExtracts) {
        if (ex.sourceType === "report") reportExtractMap.set(ex.sourceId, ex);
        else if (ex.sourceType === "client_report") clientReportExtractMap.set(ex.sourceId, ex);
      }
      // DM docs that were pushed to library — their library report must not be double-counted
      const pushedReportIds = new Set(dmDocs.filter(d => d.pushedReportId).map(d => d.pushedReportId!));

      const now = Date.now();
      const TEN_MIN_MS = 10 * 60 * 1000;
      const VALID_CATS = new Set(["IRL", "INSIGHTS", "LAUNCH", "INSIDE"]);
      const STATUSES = ["uploaded", "extracted", "analysing", "analysed", "ai_ready", "failed", "scanned_pdf"] as const;
      type StatusKey = typeof STATUSES[number];
      const emptyRow = (): Record<StatusKey, number> & { total: number } =>
        Object.assign(Object.fromEntries(STATUSES.map(s => [s, 0])) as Record<StatusKey, number>, { total: 0 });

      const matrix: Record<string, ReturnType<typeof emptyRow>> = {
        IRL: emptyRow(), INSIGHTS: emptyRow(), LAUNCH: emptyRow(), INSIDE: emptyRow(),
        "No Category": emptyRow(), "Client Reports": emptyRow(), "Studies": emptyRow(),
        "Member Uploads": emptyRow(),
      };

      let totalDocs = 0;
      let totalAiReady = 0;

      for (const doc of dmDocs) {
        const st = (doc.extractionStatus ?? "uploaded") as StatusKey;
        if (doc.docType === "trend") {
          // Default missing category to INSIGHTS
          const cat = (doc.reportCategory && VALID_CATS.has(doc.reportCategory)) ? doc.reportCategory : "INSIGHTS";
          matrix[cat][st]++;
          matrix[cat].total++;
        } else if (doc.docType === "client") {
          matrix["Client Reports"][st]++;
          matrix["Client Reports"].total++;
        } else {
          matrix["Studies"][st]++;
          matrix["Studies"].total++;
        }
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const r of allReports.filter(r => !(r as any).isArchived)) {
        if (pushedReportIds.has(r.id)) continue; // already counted as a DM doc
        const dmAnalysedAt = (r as any).dmAnalysedAt;
        const hasBody = !!(r.body && r.body.length > 0);
        const extract = reportExtractMap.get(r.id);
        // Derive status from extract record when available; fall back to body/pdfUrl heuristic
        let st: StatusKey;
        if (dmAnalysedAt) {
          st = "ai_ready";
        } else if (extract) {
          const exSt = extract.status as string;
          if (exSt === "failed") st = "failed";
          else if (exSt === "scanned_pdf") st = "scanned_pdf";
          else if (exSt === "extracted" || hasBody) st = "extracted";
          else st = "uploaded";
        } else {
          st = hasBody ? "extracted" : (r.pdfUrl ? "uploaded" : "uploaded");
        }
        // Default missing category to INSIGHTS
        const cat = (r.category && VALID_CATS.has(r.category)) ? r.category : "INSIGHTS";
        matrix[cat][st]++;
        matrix[cat].total++;
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const cr of allClientReports.filter((cr: any) => !cr.isArchived)) {
        const extract = clientReportExtractMap.get(cr.id);
        const dmAnalysedAt = (cr as any).dmAnalysedAt;
        const hasPdf = !!(cr as any).pdfUrl;
        let st: StatusKey;
        if (dmAnalysedAt) {
          st = "ai_ready";
        } else if (extract) {
          const exSt = extract.status as string;
          if (exSt === "failed") st = "failed";
          else if (exSt === "scanned_pdf") st = "scanned_pdf";
          else if (exSt === "extracted") st = "extracted";
          else st = "uploaded";
        } else {
          // No extract record: same rule as the main list endpoint —
          // PDF present → uploaded (needs extraction); no PDF → metadata-only → extracted
          st = hasPdf ? "uploaded" : "extracted";
        }
        matrix["Client Reports"][st]++;
        matrix["Client Reports"].total++;
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const s of allStudies) {
        const hasText = !!(s.description && s.description.length > 10);
        const dmAnalysedAt = (s as any).dmAnalysedAt;
        const st: StatusKey = dmAnalysedAt ? "ai_ready" : hasText ? "extracted" : "uploaded";
        matrix["Studies"][st]++;
        matrix["Studies"].total++;
        totalDocs++;
        if (st === "ai_ready") totalAiReady++;
      }

      for (const md of allMemberDocs) {
        const st: StatusKey = (md as any).isAiReady ? "ai_ready" : (md as any).status ?? "uploaded";
        const validSt = STATUSES.includes(st as any) ? st : "uploaded";
        matrix["Member Uploads"][validSt as StatusKey]++;
        matrix["Member Uploads"].total++;
        totalDocs++;
        if ((md as any).isAiReady) totalAiReady++;
      }

      // Check failures/stuck across all tracked sources (scanned_pdf is a warning state, not "failed")
      const failedDmDocs = dmDocs.filter(d => d.extractionStatus === "failed");
      const failedExtracts = allExtracts.filter(ex =>
        ex.status === "failed" &&
        !pushedReportIds.has(ex.sourceId) // avoid double-counting DM-pushed reports
      );
      const failedMemberDocs = allMemberDocs.filter(md => (md as any).status === "failed");
      const failedDocs = [...failedDmDocs, ...failedExtracts, ...failedMemberDocs];

      const stuckDmDocs = dmDocs.filter(d =>
        d.extractionStatus === "analysing" &&
        (d as any).updatedAt && (now - new Date((d as any).updatedAt).getTime()) > TEN_MIN_MS
      );
      const stuckAnalysing = stuckDmDocs;
      const pushedWithoutReportId = dmDocs.filter(d => d.pushedToLibrary && !d.pushedReportId);

      // Per-company fraction: counts DM client/study docs + allClientReports so the
      // fraction reflects the full canonical corpus shown in the readiness matrix.
      const companyMap = new Map<string, { total: number; aiReady: number }>();
      const addToCompanyMap = (cid: string | null | undefined, isAiReady: boolean) => {
        const key = cid ?? "__none__";
        if (!companyMap.has(key)) companyMap.set(key, { total: 0, aiReady: 0 });
        const entry = companyMap.get(key)!;
        entry.total++;
        if (isAiReady) entry.aiReady++;
      };
      for (const doc of dmDocs.filter(d => d.docType === "client" || d.docType === "study")) {
        addToCompanyMap(doc.companyId, doc.extractionStatus === "ai_ready");
      }
      for (const cr of allClientReports.filter((cr: any) => !cr.isArchived)) {
        // Avoid double-counting DM docs that overlap with client_reports table
        addToCompanyMap((cr as any).companyId, !!(cr as any).dmAnalysedAt);
      }
      for (const s of allStudies) {
        addToCompanyMap((s as any).companyId, !!(s as any).dmAnalysedAt);
      }

      const companyFractions = [...companyMap.entries()]
        .filter(([, v]) => v.total > 0)
        .map(([companyId, v]) => ({
          companyId,
          total: v.total,
          aiReady: v.aiReady,
          pct: Math.round((v.aiReady / v.total) * 100),
        }))
        .sort((a, b) => a.pct - b.pct);

      // Check active registered companies only (exclude soft-deleted / inactive tenants)
      const activeCompanies = allCompanies.filter(c => (c as any).isActive !== false);
      const companiesWithNoReady = activeCompanies.map(c => {
        const entry = companyMap.get(c.id) ?? { total: 0, aiReady: 0 };
        return { companyId: c.id, total: entry.total, aiReady: entry.aiReady, pct: entry.total > 0 ? Math.round(entry.aiReady / entry.total * 100) : 0 };
      }).filter(c => c.aiReady === 0);

      res.json({
        matrix,
        overall: { total: totalDocs, aiReady: totalAiReady },
        checklist: {
          noFailed: { ok: failedDocs.length === 0, count: failedDocs.length, ids: failedDocs.map(d => d.id).slice(0, 10) },
          noStuckAnalysing: { ok: stuckAnalysing.length === 0, count: stuckAnalysing.length, ids: stuckAnalysing.map(d => d.id).slice(0, 10) },
          pushedHaveReportId: { ok: pushedWithoutReportId.length === 0, count: pushedWithoutReportId.length, ids: pushedWithoutReportId.map(d => d.id).slice(0, 10) },
          atLeastOneAiReadyPerCompany: { ok: companiesWithNoReady.length === 0, companiesWithNoReady },
        },
        companyFractions,
      });
    } catch (err: any) {
      console.error("[data-manager] Readiness error:", err);
      res.status(500).json({ error: err?.message ?? "Failed to compute readiness" });
    }
  });

  // Bulk process — sequential extraction/analysis for a category
  app.post("/api/admin/data-manager/bulk-process", requireAdmin, async (req, res) => {
    try {
      const { category, action, docType } = req.body as { category?: string; action: "extract" | "analyse"; docType?: string };
      if (!action) return res.status(400).json({ error: "action is required" });

      const docs = await storage.listDataManagerDocuments();
      const targets = docs.filter(d => {
        if (docType && d.docType !== docType) return false;
        if (category && category !== "ALL") {
          if (d.docType === "trend") {
            // Missing category defaults to INSIGHTS
            const effectiveCat = d.reportCategory || "INSIGHTS";
            if (effectiveCat !== category) return false;
          } else {
            if (d.docType !== docType) return false;
          }
        }
        if (action === "extract") return d.extractionStatus === "uploaded" && !!(d as any).storageKey;
        if (action === "analyse") return (d.extractionStatus === "extracted" || d.extractionStatus === "analysed");
        return false;
      });

      // --- Bulk-extract non-DM sources (library reports and client_reports with pdfUrl) ---
      // These appear in the readiness matrix as "uploaded" but are NOT DM documents,
      // so they must be included explicitly in the extract action.
      const allExtracts = action === "extract" ? await storage.listReportExtracts() : [];
      const extractedSet = new Set(allExtracts.filter(e => e.status === "extracted" || e.status === "ai_ready").map(e => e.sourceId));

      // Library reports with a pdfUrl that lack a successful extract record
      type LibraryExtractTarget = { type: "report"; id: string; storagePath: string; filename: string };
      const libraryExtractTargets: LibraryExtractTarget[] = [];
      const libraryExtractTargets: LibraryExtractTarget[] = [];
      if (action === "extract" && (!docType || docType === "trend")) {
        const allReports = await storage.getAllReports();
        for (const r of allReports) {
          if (!(r as any).pdfUrl) continue;
          if (extractedSet.has(r.id)) continue; // already extracted
          if (category && category !== "ALL" && (r as any).category !== category) continue;
          const raw = (r as any).pdfUrl as string;
          let sp = raw; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
          libraryExtractTargets.push({ type: "report", id: r.id, storagePath: sp, filename: sp.split("/").pop() ?? "report.pdf" });
        }
      }

      // Client reports with a pdfUrl that lack a successful extract record
      type ClientExtractTarget = { type: "client_report"; id: string; storagePath: string; filename: string };
      const clientExtractTargets: ClientExtractTarget[] = [];
      if (action === "extract" && (!docType || docType === "client")) {
        const allCrs = await storage.getAllClientReports();
        for (const cr of allCrs) {
          if (!(cr as any).pdfUrl) continue;
          if (extractedSet.has(cr.id)) continue; // already extracted
          if ((cr as any).isArchived) continue;
          const raw = (cr as any).pdfUrl as string;
          let sp = raw; while (sp.startsWith("/api/files/")) sp = sp.slice("/api/files/".length);
          clientExtractTargets.push({ type: "client_report", id: cr.id, storagePath: sp, filename: sp.split("/").pop() ?? "file.pdf" });
        }
      }
      // --- End non-DM extract targets ---

      // Also include library reports (reports table) for the "analyse" action
      // Only when not scoped to client/study docTypes (those are DM-only doc types)
      const libraryReportTargets: Array<{ id: string; title: string; body: string | null }> = [];
      if (action === "analyse" && (!docType || docType === "trend")) {
        const allReports = await storage.getAllReports();
        for (const r of allReports) {
          if ((r as any).isArchived) continue;
          if ((r as any).dmAnalysedAt) continue; // already analysed
          if (category && category !== "ALL" && r.category !== category) continue;
          const hasText = !!(r.body && r.body.length > 10);
          if (!hasText) continue;
          libraryReportTargets.push({ id: r.id, title: r.title, body: r.body });
        }
      }

      // Include client_reports table rows for the "analyse" action (same corpus as matrix)
      const clientReportTargets: Array<{ id: string; title: string; body: string | null }> = [];
      if (action === "analyse" && (!docType || docType === "client")) {
        const [allCrs, allExtracts] = await Promise.all([storage.getAllClientReports(), storage.listReportExtracts()]);
        const crExtractMap = new Map<string, any>();
        for (const ex of allExtracts) {
          if (ex.sourceType === "client_report" && ex.extractedText) crExtractMap.set(ex.sourceId, ex);
        }
        for (const cr of allCrs) {
          if ((cr as any).isArchived) continue;
          if ((cr as any).dmAnalysedAt) continue;
          const ext = crExtractMap.get(cr.id);
          const text = ext?.extractedText ?? (cr as any).description ?? null;
          if (!text || text.length < 50) continue;
          clientReportTargets.push({ id: cr.id, title: (cr as any).title ?? cr.id, body: text });
        }
      }

      // Include studies table rows for the "analyse" action (same corpus as matrix)
      const studyTargets: Array<{ id: string; title: string; body: string | null }> = [];
      if (action === "analyse" && (!docType || docType === "study")) {
        const allSt = await storage.getAllStudies();
        for (const s of allSt) {
          if ((s as any).dmAnalysedAt) continue;
          const text = (s as any).description ?? null;
          if (!text || text.length < 50) continue;
          studyTargets.push({ id: s.id, title: (s as any).title ?? s.id, body: text });
        }
      }

      const totalQueued = targets.length + libraryExtractTargets.length + clientExtractTargets.length + libraryReportTargets.length + clientReportTargets.length + studyTargets.length;
      res.json({ queued: totalQueued, dmCount: targets.length, reportCount: libraryReportTargets.length + clientReportTargets.length + studyTargets.length + libraryExtractTargets.length + clientExtractTargets.length, ids: targets.map(d => d.id) });

      const analyseWithOpenAI = async (id: string, title: string, body: string, updateFn: (parsed: any) => Promise<void>) => {
        try {
          const OpenAI = (await import("openai")).default;
          const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
          const snippet = body.slice(0, 8000);
          const completion = await client.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: `Analyse the following document text and return a JSON object with: "summary" (2-3 sentence summary), "industry" (primary industry), "tags" (5-10 relevant meta tags array). Respond with only valid JSON, no markdown.\n\n${snippet}` }],
            max_completion_tokens: 600,
          });
          const raw = completion.choices[0]?.message?.content ?? "{}";
          let parsed: any = {};
          try { const m = raw.match(/\{[\s\S]*\}/); parsed = JSON.parse(m?.[0] ?? "{}"); } catch { parsed = {}; }
          await updateFn(parsed);
        } catch (e: any) {
          console.error(`[bulk-process] analyse error for ${id}:`, e?.message);
        }
      };

      (async () => {
        const { extractDataManagerDocument } = await import("./data-manager-analysis");
        for (const doc of targets) {
          try {
            if (action === "extract") {
              // Canonical extraction pipeline: PDF / DOCX / PPTX / CSV all handled
              // inside extractDataManagerDocument (via data-manager-extractor + mammoth).
              // Do NOT auto-analyse here — bulk extract stops at "extracted" so the
              // operator can inspect before running AI analysis as a separate step.
              await extractDataManagerDocument(doc.id);
            } else {
              await runDataManagerAnalysis(doc.id);
            }
          } catch (e: any) {
            console.error(`[bulk-process] doc ${doc.id}:`, e?.message);
          }
        }
        // Bulk-extract library reports (reports table) that have pdfUrl but no extract record
        for (const r of libraryExtractTargets) {
          try {
            await extractAndStore(r.type, r.id, r.storagePath, r.filename);
          } catch (e: any) {
            console.error(`[bulk-process] extract library report ${r.id}:`, e?.message);
          }
        }
        // Bulk-extract client_reports that have pdfUrl but no extract record
        for (const cr of clientExtractTargets) {
          try {
            await extractAndStore(cr.type, cr.id, cr.storagePath, cr.filename);
          } catch (e: any) {
            console.error(`[bulk-process] extract client_report ${cr.id}:`, e?.message);
          }
        }
        // Process library reports for "analyse" action
        for (const r of libraryReportTargets) {
          await analyseWithOpenAI(r.id, r.title, r.body ?? "", async (parsed) => {
            await storage.updateReport(r.id, {
              dmAiSummary: parsed.summary ?? null,
              dmAiIndustry: parsed.industry ?? null,
              dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
              dmAnalysedAt: new Date(),
            } as any);
          });
        }
        // Process client_reports rows for "analyse" action
        for (const cr of clientReportTargets) {
          await analyseWithOpenAI(cr.id, cr.title, cr.body ?? "", async (parsed) => {
            await storage.updateClientReport(cr.id, {
              dmAiSummary: parsed.summary ?? null,
              dmAiIndustry: parsed.industry ?? null,
              dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
              dmAnalysedAt: new Date(),
            } as any);
          });
        }
        // Process studies rows for "analyse" action
        for (const s of studyTargets) {
          await analyseWithOpenAI(s.id, s.title, s.body ?? "", async (parsed) => {
            await storage.updateStudy(s.id, {
              dmAiSummary: parsed.summary ?? null,
              dmAiIndustry: parsed.industry ?? null,
              dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [],
              dmAnalysedAt: new Date(),
            } as any);
          });
        }
      })().catch(console.error);
    } catch (err: any) {
      console.error("[data-manager] Bulk process error:", err);
      res.status(500).json({ error: err?.message ?? "Bulk process failed" });
    }
  });

  // Get single document (with full extracted text)
  app.get("/api/admin/data-manager/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (doc) {
        return res.json({ ...doc, storageLocation: await getStorageLocation((doc as any).storageKey), source: "data_manager" });
      }
      // Fallback: check reports table
      const report = await storage.getReport(req.params.id);
      if (report) {
        const extract = await storage.getReportExtract("report", report.id);
        const hasPdf = !!report.pdfUrl;
        const hasBody = !!(report.body && report.body.length > 0);
        const dmAnalysedAt = (report as any).dmAnalysedAt as Date | null | undefined;
        let extractionStatus: string;
        if (hasPdf) {
          if (!extract || extract.status === "pending") extractionStatus = "uploaded";
          else if (extract.status === "failed") extractionStatus = "failed";
          else if (extract.status === "scanned_pdf") extractionStatus = "scanned_pdf";
          else if (extract.status === "extracted" && dmAnalysedAt) extractionStatus = "ai_ready";
          else extractionStatus = "extracted";
        } else if (hasBody) {
          extractionStatus = dmAnalysedAt ? "ai_ready" : "extracted";
        } else {
          extractionStatus = "uploaded";
        }
        const charCount = extract?.extractedText?.length ?? report.body?.length ?? 0;
        return res.json({
          id: report.id,
          originalName: report.title,
          friendlyName: null,
          fileType: hasPdf ? "pdf" : "body",
          mimeType: "application/pdf",
          fileSizeBytes: null,
          extractedText: charCount ? extract?.extractedText ?? report.body ?? null : null,
          pageCount: extract?.pageCount ?? null,
          characterCount: charCount || null,
          aiSummary: (report as any).dmAiSummary ?? null,
          detectedIndustry: (report as any).dmAiIndustry ?? null,
          metaTags: (report as any).dmMetaTags ?? null,
          extractionStatus,
          storageLocation: "disk",
          errorMessage: extract?.errorMessage ?? null,
          fileUrl: report.pdfUrl ?? null,
          storageKey: null,
          docType: "trend",
          reportCategory: report.category ?? null,
          companyId: null,
          pushedToLibrary: true,
          pushedReportId: report.id,
          uploadedAt: report.date ? new Date(report.date).toISOString() : new Date().toISOString(),
          extractedAt: extract?.extractedAt?.toISOString() ?? null,
          analysedAt: dmAnalysedAt ? dmAnalysedAt.toISOString() : null,
          source: "report",
        });
      }
      // Fallback: check studies table
      const study = await storage.getStudy(req.params.id);
      if (study) {
        const charCount = (study as any).description?.length ?? 0;
        const hasAnalysis = !!(study as any).dmAnalysedAt;
        return res.json({
          id: study.id,
          originalName: study.title,
          friendlyName: null,
          fileType: "description",
          mimeType: "text/plain",
          fileSizeBytes: null,
          extractedText: charCount ? ((study as any).description ?? null) : null,
          pageCount: null,
          characterCount: charCount || null,
          aiSummary: (study as any).dmAiSummary ?? null,
          detectedIndustry: (study as any).dmAiIndustry ?? null,
          metaTags: (study as any).dmMetaTags ?? null,
          extractionStatus: hasAnalysis ? "ai_ready" : charCount > 0 ? "extracted" : "uploaded",
          storageLocation: "disk",
          errorMessage: null,
          fileUrl: null,
          storageKey: null,
          docType: "study",
          reportCategory: null,
          companyId: study.companyId ?? null,
          pushedToLibrary: true,
          pushedReportId: study.id,
          uploadedAt: (study as any).createdAt ? new Date((study as any).createdAt).toISOString() : new Date().toISOString(),
          extractedAt: null,
          analysedAt: hasAnalysis ? new Date((study as any).dmAnalysedAt).toISOString() : null,
          source: "study",
        });
      }
      // Fallback: check member documents
      const memberDoc = await storage.getMemberDocument(req.params.id);
      if (memberDoc) {
        return res.json({
          id: memberDoc.id,
          originalName: (memberDoc as any).title || memberDoc.filename,
          friendlyName: null,
          fileType: memberDoc.filename.split(".").pop()?.toLowerCase() ?? "pdf",
          mimeType: (memberDoc as any).mimeType ?? "application/octet-stream",
          fileSizeBytes: (memberDoc as any).fileSize ?? null,
          extractedText: null,
          pageCount: null,
          characterCount: null,
          aiSummary: null,
          detectedIndustry: null,
          metaTags: null,
          extractionStatus: memberDoc.isAiReady ? "ai_ready" : "uploaded",
          storageLocation: "disk",
          errorMessage: null,
          fileUrl: (memberDoc as any).fileUrl ?? (memberDoc as any).storagePath ?? null,
          storageKey: null,
          docType: "client",
          reportCategory: null,
          companyId: memberDoc.companyId ?? null,
          pushedToLibrary: false,
          pushedReportId: null,
          uploadedAt: memberDoc.createdAt ? new Date(memberDoc.createdAt).toISOString() : new Date().toISOString(),
          extractedAt: null,
          analysedAt: null,
          source: "member",
        });
      }
      return res.status(404).json({ error: "Not found" });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Update document metadata (type, company, tags, summary)
  app.patch("/api/admin/data-manager/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (doc) {
        const allowed: Record<string, true> = { docType: true, companyId: true, metaTags: true, aiSummary: true, detectedIndustry: true, reportCategory: true, friendlyName: true };
        const updates: Record<string, any> = {};
        for (const key of Object.keys(req.body)) {
          if (allowed[key]) updates[key] = req.body[key];
        }
        if (updates.docType === "trend") updates.companyId = null;
        const updated = await storage.updateDataManagerDocument(req.params.id, updates);
        return res.json(updated);
      }
      // Fallback: handle reports table (update dm AI metadata)
      const report = await storage.getReport(req.params.id);
      if (report) {
        const allowedRpt = { metaTags: "dmMetaTags", aiSummary: "dmAiSummary", detectedIndustry: "dmAiIndustry" } as Record<string, string>;
        const updates: Record<string, any> = {};
        for (const [key, col] of Object.entries(allowedRpt)) {
          if (key in req.body) updates[col] = req.body[key];
        }
        if (Object.keys(updates).length > 0) await storage.updateReport(req.params.id, updates as any);
        return res.json({ ok: true });
      }
      // Fallback: handle studies table (update dm AI metadata)
      const studyForPatch = await storage.getStudy(req.params.id);
      if (studyForPatch) {
        const allowedStudy: Record<string, string> = { metaTags: "dmMetaTags", aiSummary: "dmAiSummary", detectedIndustry: "dmAiIndustry" };
        const updates: Record<string, any> = {};
        for (const [key, col] of Object.entries(allowedStudy)) {
          if (key in req.body) updates[col] = req.body[key];
        }
        if (Object.keys(updates).length > 0) await storage.updateStudy(req.params.id, updates as any);
        return res.json({ ok: true });
      }
      return res.status(404).json({ error: "Not found" });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Delete document
  app.delete("/api/admin/data-manager/:id", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Not found" });
      await storage.deleteDataManagerDocument(req.params.id);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message });
    }
  });

  // Manual re-analysis: runs the shared helper synchronously and returns updated doc
  app.post("/api/admin/data-manager/:id/analyse", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (doc) {
        if (!doc.extractedText) return res.status(400).json({ error: "Document has no extracted text" });
        await runDataManagerAnalysis(req.params.id);
        const updated = await storage.getDataManagerDocument(req.params.id);
        return res.json(updated);
      }
      // Fallback: report analysis (reuse the /reports/:id/analyse logic inline)
      const report = await storage.getReport(req.params.id);
      if (!report) {
        // Fallback: study analysis
        const studyForAnalyse = await storage.getStudy(req.params.id);
        if (!studyForAnalyse) return res.status(404).json({ error: "Not found" });
        const studyText = [studyForAnalyse.title, (studyForAnalyse as any).description].filter(Boolean).join("\n\n");
        if (!studyText || studyText.trim().length < 10) return res.status(422).json({ error: "Study has no usable text content to analyse" });
        const OpenAIStudy = (await import("openai")).default;
        const oaiStudy = new OpenAIStudy({ apiKey: process.env.OPENAI_API_KEY });
        const studySnippet = studyText.slice(0, 6000);
        const studyPrompt = `Analyse the following research study and return a JSON object with these exact fields:\n- "summary": A 2–3 sentence summary.\n- "industry": The primary industry (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").\n- "tags": An array of 5–10 short, relevant meta tags.\n\nRespond with only valid JSON, no markdown.\n\nStudy text:\n${studySnippet}`;
        const studyCompletion = await oaiStudy.chat.completions.create({ model: "gpt-4o-mini", messages: [{ role: "user", content: studyPrompt }], max_completion_tokens: 600 });
        const studyRaw = studyCompletion.choices[0]?.message?.content ?? "{}";
        let studyParsed: any = {};
        try { const m = studyRaw.match(/\{[\s\S]*\}/); studyParsed = JSON.parse(m?.[0] ?? "{}"); } catch { studyParsed = {}; }
        await storage.updateStudy(req.params.id, { dmAiSummary: studyParsed.summary ?? null, dmAiIndustry: studyParsed.industry ?? null, dmMetaTags: Array.isArray(studyParsed.tags) ? studyParsed.tags : [], dmAnalysedAt: new Date() } as any);
        return res.json({ ok: true, dmAiSummary: studyParsed.summary, dmAiIndustry: studyParsed.industry, dmMetaTags: studyParsed.tags });
      }
      const extract = await storage.getReportExtract("report", report.id);
      const text = extract?.extractedText ?? [report.title, report.teaser, report.body].filter(Boolean).join("\n\n");
      if (!text || text.trim().length < 10) return res.status(422).json({ error: "Report has no usable text content to analyse" });
      const OpenAI = (await import("openai")).default;
      const oaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const snippet = text.slice(0, 8000);
      const prompt = `Analyse the following report text and return a JSON object with these exact fields:\n- "summary": A 2–3 sentence summary.\n- "industry": The primary industry (e.g. "FMCG", "Retail", "Finance", "Healthcare", "Technology", "Beauty & Personal Care", "Food & Beverage", "Fashion", "Automotive", "Media & Entertainment", "Other").\n- "tags": An array of 5–10 short, relevant meta tags.\n\nRespond with only valid JSON, no markdown.\n\nReport text:\n${snippet}`;
      const completion = await oaiClient.chat.completions.create({ model: "gpt-4o-mini", messages: [{ role: "user", content: prompt }], max_completion_tokens: 600 });
      const raw = completion.choices[0]?.message?.content ?? "{}";
      let parsed: any = {};
      try { const m = raw.match(/\{[\s\S]*\}/); parsed = JSON.parse(m?.[0] ?? "{}"); } catch { parsed = {}; }
      await storage.updateReport(req.params.id, { dmAiSummary: parsed.summary ?? null, dmAiIndustry: parsed.industry ?? null, dmMetaTags: Array.isArray(parsed.tags) ? parsed.tags : [], dmAnalysedAt: new Date() } as any);
      return res.json({ ok: true, dmAiSummary: parsed.summary, dmAiIndustry: parsed.industry, dmMetaTags: parsed.tags });
    } catch (err: any) {
      console.error("[data-manager] Analysis error:", err);
      res.status(500).json({ error: err?.message ?? "Analysis failed" });
    }
  });

  // Re-extract: re-download from storage and attempt text extraction again, then auto-analyse
  app.post("/api/admin/data-manager/:id/re-extract", requireAdmin, async (req, res) => {
    try {
      const { extractDocumentText: extractDocText } = await import("./data-manager-extractor");

      // Check in order: DM doc → client_report → client_report_data_file
      let doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) {
        // Try client_report (uses the extractAndStore / report_extracts pipeline)
        const clientReport = await storage.getClientReport(req.params.id);
        if (clientReport) {
          if (!clientReport.pdfUrl) return res.status(400).json({ error: "Client report has no PDF URL for re-extraction" });
          const { extractAndStore } = await import("./pdf-extractor");
          // Strip all /api/files/ prefix repetitions so the extractor gets a clean storage key
          let crPath = clientReport.pdfUrl; while (crPath.startsWith("/api/files/")) crPath = crPath.slice("/api/files/".length);
          await extractAndStore("client_report", clientReport.id, crPath, clientReport.title);
          const updatedExtract = await storage.getReportExtract("client_report", clientReport.id);
          return res.json({ id: clientReport.id, source: "client_report", extractionStatus: updatedExtract?.status ?? "extracted" });
        }

        // Try library report (reports table)
        const libraryReport = await storage.getReport(req.params.id);
        if (libraryReport) {
          if (!libraryReport.pdfUrl) {
            // Body-text report: re-commit body to report_extracts
            if (!libraryReport.body || libraryReport.body.trim().length < 10) {
              return res.status(400).json({ error: "This report has no PDF and no body text to extract" });
            }
            const wordCount = libraryReport.body.split(/\s+/).filter(Boolean).length;
            await storage.upsertReportExtract({
              sourceType: "report",
              sourceId: libraryReport.id,
              storagePath: "",
              fileName: libraryReport.title,
              status: "extracted",
              extractedText: libraryReport.body,
              pageCount: null,
              wordCount,
              errorMessage: null,
              extractedAt: new Date(),
              extractionMethod: "text-layer",
            } as any);
            return res.json({ id: libraryReport.id, source: "report", extractionStatus: "extracted" });
          }
          const { extractAndStore: extractAndStoreRpt } = await import("./pdf-extractor");
          // Strip all /api/files/ prefix repetitions so the extractor gets a clean storage key
          let rptPath = libraryReport.pdfUrl; while (rptPath.startsWith("/api/files/")) rptPath = rptPath.slice("/api/files/".length);
          await extractAndStoreRpt("report", libraryReport.id, rptPath, libraryReport.title);
          const updatedExtract = await storage.getReportExtract("report", libraryReport.id);
          const extractionStatus = updatedExtract?.status ?? "extracted";
          if (extractionStatus === "failed") {
            return res.status(422).json({ error: updatedExtract?.errorMessage ?? "Could not extract text — the file may be missing or unreadable.", extractionStatus });
          }
          return res.json({ id: libraryReport.id, source: "report", extractionStatus });
        }

        // Try client_report_data_file
        const dataFile = await storage.getClientReportDataFile(req.params.id);
        if (!dataFile) return res.status(404).json({ error: "Not found" });
        if (!dataFile.fileUrl) return res.status(400).json({ error: "No file URL available for re-extraction" });
        const resp = await fetch(dataFile.fileUrl);
        if (!resp.ok) return res.status(502).json({ error: "Could not fetch file for re-extraction" });
        const buf = Buffer.from(await resp.arrayBuffer());
        const ext = dataFile.filename.split(".").pop()?.toLowerCase() ?? "";
        const result = await extractDocText(buf, ext, dataFile.filename, dataFile.id);
        if (result.text && result.characterCount > 0) {
          const updated = await storage.updateClientReportDataFile(dataFile.id, {
            extractedText: result.text,
            pageCount: result.pageCount ?? null,
          });
          return res.json({ ...updated, source: "data_file", extractionStatus: "extracted" });
        } else {
          return res.status(422).json({ error: result.error ?? "No text could be extracted from this file" });
        }
      }

      if (!(doc as any).storageKey) return res.status(400).json({ error: "No stored file available for re-extraction" });

      // Reset to uploaded state
      await storage.updateDataManagerDocument(req.params.id, {
        extractionStatus: "uploaded",
        errorMessage: null,
        extractedText: null,
      });

      const buffer = await downloadFile((doc as any).storageKey);
      if (!buffer) {
        const updated = await storage.updateDataManagerDocument(req.params.id, {
          extractionStatus: "failed",
          errorMessage: "Could not download file from storage for re-extraction",
        });
        return res.json(updated);
      }

      const result = await extractDocText(buffer, (doc as any).fileType, doc.originalName, doc.id);
      if (result.text && result.characterCount > 0) {
        const extracted = await storage.updateDataManagerDocument(req.params.id, {
          extractedText: result.text,
          pageCount: result.pageCount,
          characterCount: result.characterCount,
          extractionStatus: "extracted",
          extractionMethod: result.extractionMethod,
          extractedAt: new Date(),
          errorMessage: null,
        });
        res.json(extracted);
        // Auto-trigger AI analysis in background
        runDataManagerAnalysis(req.params.id).catch(err =>
          console.error("[data-manager] Background re-analysis error:", err)
        );
      } else {
        const isVisualDoc = ["pdf", "pptx", "ppt"].includes((doc as any).fileType ?? "");
        const updated = await storage.updateDataManagerDocument(req.params.id, {
          extractionStatus: isVisualDoc ? "scanned_pdf" : "failed",
          errorMessage: isVisualDoc
            ? "No text found — this appears to be an image-only or scanned document."
            : (result.error ?? "No text could be extracted"),
        });
        return res.json(updated);
      }
    } catch (err: any) {
      console.error("[data-manager] Re-extract error:", err);
      return res.status(500).json({ error: err?.message ?? "Re-extraction failed" });
    }
  });

  // Push trend document to the Insights Library
  app.post("/api/admin/data-manager/:id/push-to-library", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Not found" });
      const pushableStatuses = ["extracted", "analysed", "ai_ready"];
      if (!pushableStatuses.includes(doc.extractionStatus ?? "")) {
        return res.status(400).json({ error: "Document must be extracted before pushing to library" });
      }

      // Determine access level and category based on doc type
      const accessLevel = doc.docType === "trend" ? "member" : "companyOnly";
      const category = doc.docType === "trend"
        ? (doc.reportCategory ?? "Insights")
        : doc.docType === "study"
          ? "Study"
          : (doc.reportCategory ?? "Client Report");

      // Create a report entry in the intelligence library
      const report = await storage.createReport({
        title: (doc.friendlyName || doc.originalName.replace(/\.[^.]+$/, "")).replace(/[-_]/g, " "),
        slug: `dm-${doc.id.slice(0, 8)}-${Date.now()}`,
        category,
        industry: doc.detectedIndustry ?? undefined,
        teaser: doc.aiSummary?.slice(0, 300) ?? "Uploaded via Data Manager",
        body: doc.extractedText ?? "",
        accessLevel,
        status: "published",
        topics: Array.isArray(doc.metaTags) ? doc.metaTags : [],
        industryTag: doc.detectedIndustry ?? undefined,
        themeTags: Array.isArray(doc.metaTags) ? doc.metaTags.slice(0, 5) : [],
        isClientReport: doc.docType !== "trend",
        clientCompanyIds: doc.companyId ? [doc.companyId] : [],
      } as any);

      await storage.updateDataManagerDocument(doc.id, {
        pushedToLibrary: true,
        pushedReportId: report.id,
      });

      res.json({ ok: true, reportId: report.id });
    } catch (err: any) {
      console.error("[data-manager] Push to library error:", err);
      res.status(500).json({ error: err?.message ?? "Failed to push to library" });
    }
  });

  app.delete("/api/admin/data-manager/:id/remove-from-library", requireAdmin, async (req, res) => {
    try {
      const doc = await storage.getDataManagerDocument(req.params.id);
      if (!doc) return res.status(404).json({ error: "Not found" });
      if (!doc.pushedToLibrary) return res.status(400).json({ error: "Document is not in the library" });

      if (doc.pushedReportId) {
        await storage.deleteReport(doc.pushedReportId).catch(() => {});
      }

      await storage.updateDataManagerDocument(doc.id, {
        pushedToLibrary: false,
        pushedReportId: null,
      });

      res.json({ ok: true });
    } catch (err: any) {
      console.error("[data-manager] Remove from library error:", err);
      res.status(500).json({ error: err?.message ?? "Failed to remove from library" });
    }
  });

  // ── Document Links (admin) ─────────────────────────────────────────────────

  app.get("/api/admin/data-manager/:id/links", requireAdmin, async (req, res) => {
    try {
      const linked = await storage.getDocumentLinks(req.params.id);
      res.json(linked.map(d => ({
        id: d.id,
        originalName: d.originalName,
        friendlyName: d.friendlyName ?? null,
        fileType: d.fileType,
        docType: d.docType,
        extractionStatus: d.extractionStatus,
        aiSummary: d.aiSummary ?? null,
        companyId: d.companyId ?? null,
      })));
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  app.post("/api/admin/data-manager/:id/links", requireAdmin, async (req, res) => {
    try {
      const { targetId } = req.body as { targetId?: string };
      if (!targetId) return res.status(400).json({ error: "targetId required" });
      const source = await storage.getDataManagerDocument(req.params.id);
      const target = await storage.getDataManagerDocument(targetId);
      if (!source) return res.status(400).json({ error: "Linking is only supported for Data Manager documents (source not found)" });
      if (!target) return res.status(400).json({ error: "Linking is only supported for Data Manager documents (target not found)" });
      if (source.docType !== target.docType) {
        return res.status(400).json({ error: `Cannot link documents of different types. Both must be the same type (${source.docType}).` });
      }
      await storage.addDocumentLink(req.params.id, targetId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  app.delete("/api/admin/data-manager/:id/links/:linkedId", requireAdmin, async (req, res) => {
    try {
      await storage.removeDocumentLink(req.params.id, req.params.linkedId);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message ?? "Failed" });
    }
  });

  // ─── End Data Manager API ──────────────────────────────────────────────────

  const httpServer = createServer(app);

  return httpServer;
}
