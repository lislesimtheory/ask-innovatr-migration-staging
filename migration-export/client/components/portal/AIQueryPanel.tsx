import { useState, useRef, useEffect, useCallback } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Sparkles, Send, BookOpen, FlaskConical, Layers, ChevronDown, ChevronUp, ExternalLink, Lightbulb, ListChecks, Quote, ArrowRight, Phone, FileSearch, SlidersHorizontal, Check, AlertTriangle, Download, Loader2 } from "lucide-react";

const VDK   = "#1E1B3A";
const VIO   = "#5566EE";
const CORAL = "#E8503A";
const N100  = "#F5F5F5";
const N200  = "#EBEBEB";
const N400  = "#A89078";
const N500  = "#8A7260";
const CREAM = "#FAFAFA";

const SERIES_COLOR: Record<string, string> = {
  IRL: "#5566EE",
  Insights: "#2A9E5C",
  Launch: "#E8503A",
  Public: "#1A8FAD",
  "My Research": "#B8911A",
  "Data Manager": "#0E7C6A",
  "Client Report": "#7C3E8F",
  "AI": "#5A6B7C",
};

type Source = "trends" | "research" | "combined";

interface AIFinding { text: string; sourceTitle: string; series: string; }
interface AICitation { id: string; title: string; series: string; excerpt: string; url: string; score: number; }

interface AIRecommendation {
  action: string;
  cta?: string;
  ctaType?: "launch_brief" | "book_consult" | "view_report" | "contact";
}

interface AIMeta {
  query: string;
  sources: Source;
  findings: AIFinding[];
  citations: AICitation[];
  recommendations: Array<string | AIRecommendation>;
  reportsAnalysed: number;
  sectionsReviewed: number;
  /** Full-context summary recomputed once client data is available */
  summaryFinal?: string;
}

// ── SSE event protocol types ───────────────────────────────────────────────
type SSETokenEvent  = { type: "token"; text: string };
type SSEMetaEvent   = { type: "meta" } & AIMeta;
type SSEDoneEvent   = { type: "done" };
type SSEErrorEvent  = { type: "error"; message: string };
type SSEEvent       = SSETokenEvent | SSEMetaEvent | SSEDoneEvent | SSEErrorEvent;

function parseSSEEvent(raw: string): SSEEvent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      "type" in parsed &&
      typeof (parsed as Record<string, unknown>).type === "string"
    ) {
      return parsed as SSEEvent;
    }
  } catch { /* malformed JSON — skip */ }
  return null;
}

interface ChatMessage {
  role: "user" | "ai";
  text?: string;
  /** Fully assembled meta from the stream */
  meta?: AIMeta;
  /** Summary text accumulated from token events */
  summary?: string;
  /** True while stream is still open */
  streaming?: boolean;
  error?: string;
}

interface Props {
  accentColor?: string;
  suggestedPrompts?: string[];
  label?: string;
  defaultSource?: Source;
}

const SOURCE_OPTIONS: { value: Source; label: string; icon: any; desc: string }[] = [
  { value: "trends",   label: "Trend Library",  icon: BookOpen,     desc: "All IRL, Insights & Launch reports" },
  { value: "research", label: "My Research",     icon: FlaskConical, desc: "Your reports, raw study data & linked studies" },
  { value: "combined", label: "Combined",        icon: Layers,       desc: "Trend + research sources" },
];

/** Map a series name to a human-readable library label */
function getLibraryLabel(series: string): string {
  if (!series) return "Source";
  const s = series.toLowerCase();
  if (s === "irl" || s === "insights" || s === "launch" || s === "inside" || s === "public") return "Trends Library";
  if (s === "client report") return "Client Report";
  if (s === "data manager" || s === "raw data" || s === "csv" || s === "raw") return "Data Manager";
  if (s === "my research") return "My Research";
  if (s === "web" || s === "web data") return "Web Data";
  if (s === "ai") return "AI Synthesis";
  return series;
}

function SourceBadge({ series }: { series: string }) {
  const color = SERIES_COLOR[series] ?? "#8A7260";
  const label = getLibraryLabel(series);
  return (
    <span
      className="text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0"
      style={{ background: color + "20", color, border: `1px solid ${color}40` }}
    >
      {label}
    </span>
  );
}

function CitationCard({ c }: { c: AICitation }) {
  const [open, setOpen] = useState(false);
  const color = SERIES_COLOR[c.series] ?? "#8A7260";
  const libLabel = getLibraryLabel(c.series);
  return (
    <div
      className="rounded-md overflow-hidden"
      style={{ border: `1px solid ${N200}`, background: "#fff" }}
    >
      <button
        className="w-full flex items-center gap-2 px-3 py-2 text-left"
        onClick={() => setOpen(o => !o)}
        data-testid={`citation-${c.id}`}
      >
        <Quote className="w-3.5 h-3.5 flex-shrink-0" style={{ color }} />
        <div className="flex-1 min-w-0">
          <span className="text-xs font-semibold leading-snug block" style={{ color: VDK }}>{c.title}</span>
        </div>
        <span
          className="text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap flex-shrink-0"
          style={{ background: color + "20", color, border: `1px solid ${color}40` }}
        >
          {libLabel}
        </span>
        {open ? <ChevronUp className="w-3.5 h-3.5 flex-shrink-0" style={{ color: N400 }} /> : <ChevronDown className="w-3.5 h-3.5 flex-shrink-0" style={{ color: N400 }} />}
      </button>
      {open && (
        <div className="px-3 pb-3" style={{ borderTop: `1px solid ${N200}` }}>
          <p className="text-xs leading-relaxed mt-2" style={{ color: N500 }}>{c.excerpt}</p>
          {c.url ? (
            <a
              href={c.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 mt-2 text-[11px] font-semibold"
              style={{ color: VIO }}
            >
              View Full Report <ExternalLink className="w-3 h-3" />
            </a>
          ) : null}
        </div>
      )}
    </div>
  );
}

function StreamingCursor() {
  return (
    <span
      className="inline-block w-0.5 h-3.5 ml-0.5 align-middle animate-pulse rounded-sm"
      style={{ background: "rgba(255,255,255,0.7)" }}
    />
  );
}

const CTA_CONFIG = {
  launch_brief: { label: "Launch Brief", icon: ArrowRight, href: "/portal/test/launch-brief" },
  book_consult:  { label: "Book a Call",  icon: Phone,      href: "/consult" },
  view_report:   { label: "View Reports", icon: FileSearch, href: "/portal/intelligence" },
  contact:       { label: "Contact Innovatr", icon: Phone, href: "/contact" },
};

function RecCTA({ rec }: { rec: string | { action: string; cta?: string; ctaType?: string } }) {
  const [, navigate] = useLocation();
  const text = typeof rec === "string" ? rec : rec.action;
  const ctaType = typeof rec === "object" && rec.ctaType ? rec.ctaType as keyof typeof CTA_CONFIG : null;
  const ctaLabel = typeof rec === "object" && rec.cta ? rec.cta : (ctaType ? CTA_CONFIG[ctaType]?.label : null) ?? "Contact Innovatr";
  const ctaHref = ctaType ? CTA_CONFIG[ctaType]?.href : "/contact";
  const CtaIcon = ctaType ? CTA_CONFIG[ctaType]?.icon : Phone;

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs leading-relaxed" style={{ color: VDK }}>{text}</p>
      <button
        onClick={() => navigate(ctaHref ?? "/contact")}
        className="self-start flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
        style={{ background: CORAL }}
        data-testid={`rec-cta-${ctaType ?? "contact"}`}
      >
        {CtaIcon && <CtaIcon className="w-3 h-3" />}
        {ctaLabel}
      </button>
    </div>
  );
}

function AiPdfDownloadButton({ msg }: { msg: ChatMessage }) {
  const [busy, setBusy] = useState(false);
  const meta = msg.meta;

  const handleClick = async () => {
    if (!meta || busy) return;
    setBusy(true);
    try {
      const { downloadAiPdf } = await import("@/lib/downloadAiPdf");
      await downloadAiPdf({
        query:           meta.query ?? "Research Query",
        summary:         meta.summaryFinal ?? msg.summary ?? "",
        findings:        meta.findings,
        recommendations: meta.recommendations,
        citations:       meta.citations,
        reportsAnalysed: meta.reportsAnalysed,
      });
    } catch (err) {
      console.error("PDF generation failed:", err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      onClick={handleClick}
      disabled={busy}
      className="inline-flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-md transition-opacity"
      style={{
        background: busy ? N100 : `${VIO}10`,
        color:      busy ? N400 : VIO,
        border:     `1px solid ${VIO}20`,
        opacity:    busy ? 0.6 : 1,
      }}
      title="Download as PDF"
      data-testid="aiqp-download-pdf"
    >
      {busy
        ? <Loader2 className="w-3 h-3 animate-spin" />
        : <Download className="w-3 h-3" />}
      {busy ? "Generating\u2026" : "PDF"}
    </button>
  );
}

function AIMessageBubble({ msg }: { msg: ChatMessage }) {
  const meta = msg.meta;
  // Once meta arrives it carries the full-context summary; prefer it over
  // the early streamed version which was built without client report/CSV data.
  const summary = meta?.summaryFinal ?? msg.summary ?? "";
  const isStreaming = msg.streaming ?? false;

  if (msg.error) {
    return (
      <div
        className="px-3 py-2 rounded-xl text-xs"
        style={{ background: "#FDECEA", color: "#E8503A", border: "1px solid #FBBEBE" }}
      >
        {msg.error}
      </div>
    );
  }

  const sourcesLabel = meta
    ? meta.sources === "trends" ? "Trend Library" : meta.sources === "research" ? "My Research" : "Combined"
    : "—";
  const sourcesKey = meta?.sources === "trends" ? "IRL" : meta?.sources === "research" ? "My Research" : "IRL";

  return (
    <div className="flex flex-col gap-3 mt-2" data-testid="ai-response-card">
      {/* Summary — streams in token by token first (before meta arrives) */}
      {(summary.length > 0 || isStreaming) && (
        <div
          className="rounded-md px-4 py-3"
          style={{ background: `linear-gradient(135deg, ${VDK} 0%, #2D2660 100%)` }}
        >
          <div className="flex items-center gap-1.5 mb-2">
            <Lightbulb className="w-3.5 h-3.5 text-amber-300" />
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-300">Summary</span>
          </div>
          <p className="text-sm leading-relaxed text-white/90">
            {summary || <span className="opacity-40">Analysing sources…</span>}
            {isStreaming && <StreamingCursor />}
          </p>
        </div>
      )}

      {/* Structured sections — appear once meta event arrives (after summary streams) */}
      {meta && (
        <>
          {/* Meta banner */}
          <div
            className="flex items-center gap-2 px-3 py-2 rounded-md text-[11px]"
            style={{ background: VIO + "10", border: `1px solid ${VIO}25` }}
          >
            <Sparkles className="w-3.5 h-3.5 flex-shrink-0" style={{ color: VIO }} />
            <span style={{ color: VIO }}>
              <strong>{meta.reportsAnalysed}</strong> {meta.reportsAnalysed === 1 ? "report" : "reports"} analysed ·{" "}
              <strong>{meta.sectionsReviewed}+</strong> sections reviewed
            </span>
            <span className="ml-auto rounded-full px-2 py-0.5 font-semibold" style={{ background: SERIES_COLOR[sourcesKey] + "20", color: SERIES_COLOR[sourcesKey] }}>
              {sourcesLabel}
            </span>
          </div>

          {/* Key findings */}
          {meta.findings.length > 0 && (
            <div className="rounded-md overflow-hidden" style={{ border: `1px solid ${N200}`, background: "#fff" }}>
              <div className="flex items-center gap-2 px-3 py-2" style={{ borderBottom: `1px solid ${N200}` }}>
                <ListChecks className="w-3.5 h-3.5" style={{ color: VIO }} />
                <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: VDK }}>Key Findings</span>
              </div>
              <div className="flex flex-col divide-y" style={{ "--tw-divide-opacity": 1 } as any}>
                {meta.findings.map((f, i) => {
                  const fTitle = f.sourceTitle.toLowerCase();
                  const fSeries = f.series.toLowerCase();
                  const matchedCitation = meta.citations.find(c => {
                    const cTitle = c.title.toLowerCase();
                    const cSeries = c.series.toLowerCase();
                    // Title-based match first, then series fallback
                    return cTitle === fTitle ||
                           cTitle.includes(fTitle) ||
                           fTitle.includes(cTitle) ||
                           cSeries === fSeries;
                  });
                  const sourceUrl = matchedCitation?.url || null;
                  return (
                    <div key={i} className="flex gap-2.5 px-3 py-2.5 items-start">
                      <div
                        className="w-4 h-4 rounded-full flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0 mt-0.5"
                        style={{ background: SERIES_COLOR[f.series] ?? VIO }}
                      >
                        {i + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs leading-snug" style={{ color: VDK }}>{f.text}</p>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <SourceBadge series={f.series} />
                          {sourceUrl ? (
                            <a
                              href={sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] flex items-center gap-0.5 hover:underline"
                              style={{ color: VIO }}
                              data-testid={`finding-source-link-${i}`}
                            >
                              {f.sourceTitle}
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ) : (
                            <span className="text-[10px]" style={{ color: N400 }}>{f.sourceTitle}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recommendations — directly after findings */}
          {meta.recommendations.length > 0 && (
            <div className="rounded-md overflow-hidden" style={{ border: `1px solid ${N200}`, background: "#fff" }}>
              <div className="flex items-center gap-2 px-3 py-2" style={{ background: "#FFF8F0", borderBottom: `1px solid ${N200}` }}>
                <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: CORAL }}>Recommended Next Steps</span>
              </div>
              <div className="flex flex-col divide-y p-0">
                {meta.recommendations.map((r, i) => (
                  <div key={i} className="flex gap-2.5 items-start p-3">
                    <span
                      className="text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 text-white"
                      style={{ background: CORAL }}
                    >
                      {i + 1}
                    </span>
                    <RecCTA rec={r} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Source citations — after next steps */}
          {meta.citations.length > 0 && (
            <div className="rounded-md overflow-hidden" style={{ border: `1px solid ${N200}` }}>
              <div className="flex items-center gap-2 px-3 py-2" style={{ background: N100, borderBottom: `1px solid ${N200}` }}>
                <BookOpen className="w-3.5 h-3.5" style={{ color: CORAL }} />
                <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: VDK }}>Source Reports</span>
                <span className="ml-auto text-[10px]" style={{ color: N400 }}>{meta.citations.length} matched</span>
              </div>
              <div className="flex flex-col gap-1 p-2">
                {meta.citations.map(c => <CitationCard key={c.id} c={c} />)}
              </div>
            </div>
          )}
        </>
      )}

      {/* Download PDF — visible once response is complete */}
      {!isStreaming && meta && (
        <div className="flex justify-end">
          <AiPdfDownloadButton msg={msg} />
        </div>
      )}
    </div>
  );
}

export default function AIQueryPanel({
  accentColor = VIO,
  suggestedPrompts = [],
  label = "Ask Innovatr",
  defaultSource = "combined",
}: Props) {
  const [source, setSource]               = useState<Source>(defaultSource);
  const [input, setInput]                 = useState("");
  const [messages, setMessages]           = useState<ChatMessage[]>([]);
  const [showSources, setShowSources]               = useState(false);
  const [showReportFilter, setShowReportFilter]     = useState(false);
  const [selectedReports, setSelectedReports]       = useState<Set<string>>(new Set());
  const [showClientFilter, setShowClientFilter]     = useState(false);
  const [selectedClientReports, setSelectedClientReports] = useState<Set<string>>(new Set());
  const [isPending, setIsPending]         = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const abortRef  = useRef<AbortController | null>(null);

  // Fetch trends library reports for the report filter panel
  const { data: trendReports = [] } = useQuery<{ id: string; title: string; series?: string; category?: string; industry?: string; tags?: string[] }[]>({
    queryKey: ["/api/member/reports"],
    queryFn: async () => {
      const r = await fetch("/api/member/reports");
      if (!r.ok) throw new Error("Failed to fetch reports");
      return r.json();
    },
  });

  // Fetch company's client reports for the My Research filter panel
  const { data: clientReports = [] } = useQuery<{
    id: string; title: string; studyType?: string; industry?: string;
    pdfUrl?: string; verbatim1?: string; topIdeaLabel?: string;
    description?: string; csvFiles?: unknown[];
  }[]>({
    queryKey: ["/api/member/client-reports"],
    queryFn: async () => {
      const r = await fetch("/api/member/client-reports", { credentials: "include" });
      if (!r.ok) return [];
      return r.json();
    },
  });

  const clientReportHasContent = (r: { pdfUrl?: string; verbatim1?: string; topIdeaLabel?: string; description?: string; csvFiles?: unknown[] }) =>
    !!(
      (r.pdfUrl && r.pdfUrl !== "") ||
      (r.verbatim1 && r.verbatim1 !== "") ||
      (r.topIdeaLabel && r.topIdeaLabel !== "") ||
      (r.description && r.description !== "") ||
      (r.csvFiles && r.csvFiles.length > 0)
    );

  const toggleClientReport = (id: string) => {
    setSelectedClientReports(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleReport = (title: string) => {
    setSelectedReports(prev => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Abort any in-flight SSE request when the panel unmounts
  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  const handleSend = useCallback(async (text?: string) => {
    const q = (text ?? input).trim();
    if (!q || isPending) return;
    setInput("");

    // Cancel any in-flight request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Add user message
    setMessages(prev => [...prev, { role: "user", text: q }]);

    // Add placeholder AI message that will be filled in via the stream
    setMessages(prev => [...prev, { role: "ai", streaming: true }]);
    setIsPending(true);

    try {
      const res = await fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          query: q,
          sources: source,
          ...(selectedReports.size > 0 ? { reportFilter: Array.from(selectedReports) } : {}),
          ...(selectedClientReports.size > 0 ? { clientReportFilter: Array.from(selectedClientReports) } : {}),
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errJson: unknown = await res.json().catch(() => ({}));
        const errMsg =
          typeof errJson === "object" && errJson !== null && "message" in errJson
            ? String((errJson as { message: unknown }).message)
            : `Request failed: ${res.status}`;
        throw new Error(errMsg);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // SSE lines are separated by \n\n
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data: ")) continue;
          const event = parseSSEEvent(line.slice("data: ".length));
          if (!event) continue;

          if (event.type === "meta") {
            const metaPayload: AIMeta = event;
            setMessages(prev => {
              const next = [...prev];
              const idx = next.length - 1;
              next[idx] = { ...next[idx], meta: metaPayload };
              return next;
            });
          } else if (event.type === "token") {
            const tokenText = event.text;
            setMessages(prev => {
              const next = [...prev];
              const idx = next.length - 1;
              next[idx] = { ...next[idx], summary: (next[idx].summary ?? "") + tokenText };
              return next;
            });
          } else if (event.type === "error") {
            const errorMsg = event.message;
            setMessages(prev => {
              const next = [...prev];
              const idx = next.length - 1;
              next[idx] = { role: "ai", error: errorMsg };
              return next;
            });
          } else if (event.type === "done") {
            setMessages(prev => {
              const next = [...prev];
              const idx = next.length - 1;
              next[idx] = { ...next[idx], streaming: false };
              return next;
            });
          }
        }
      }

      // Ensure streaming flag is cleared even if "done" event was in the last chunk
      setMessages(prev => {
        const next = [...prev];
        const idx = next.length - 1;
        if (next[idx]?.streaming) next[idx] = { ...next[idx], streaming: false };
        return next;
      });
    } catch (e: unknown) {
      if (e instanceof Error && e.name === "AbortError") return;
      const msg = e instanceof Error ? e.message : "Something went wrong.";
      setMessages(prev => {
        const next = [...prev];
        const idx = next.length - 1;
        next[idx] = { role: "ai", error: msg };
        return next;
      });
    } finally {
      setIsPending(false);
    }
  }, [input, source, isPending, selectedReports]);

  const currentOption = SOURCE_OPTIONS.find(s => s.value === source)!;
  const Icon = currentOption.icon;

  return (
    <div className="flex flex-col h-full" style={{ minHeight: 0 }}>
      {/* Header */}
      <div
        className="flex items-center gap-2 px-3 py-2.5 flex-shrink-0"
        style={{ background: VDK, borderBottom: `1px solid rgba(255,255,255,0.08)` }}
      >
        <div
          className="w-5 h-5 rounded-sm flex items-center justify-center flex-shrink-0"
          style={{ background: accentColor }}
        >
          <Sparkles className="w-3 h-3 text-white" />
        </div>
        <span className="text-sm font-semibold text-white flex-1">{label}</span>
        <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold" style={{ background: accentColor + "30", color: "#fff" }}>
          AI
        </span>
      </div>

      {/* Source selector + report filter */}
      <div className="flex-shrink-0" style={{ background: N100, borderBottom: `1px solid ${N200}` }}>
        {/* Source type row */}
        <button
          className="w-full flex items-center gap-2 px-3 py-2 text-left"
          onClick={() => setShowSources(o => !o)}
          data-testid="button-ai-source-toggle"
        >
          <Icon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: accentColor }} />
          <span className="text-[11px] font-semibold flex-1" style={{ color: VDK }}>
            Source: <span style={{ color: accentColor }}>{currentOption.label}</span>
          </span>
          <span className="text-[10px]" style={{ color: N400 }}>{currentOption.desc}</span>
          {showSources ? <ChevronUp className="w-3 h-3" style={{ color: N400 }} /> : <ChevronDown className="w-3 h-3" style={{ color: N400 }} />}
        </button>
        {showSources && (
          <div className="px-2 pb-2 flex flex-col gap-1">
            {SOURCE_OPTIONS.map(opt => {
              const OIcon = opt.icon;
              const active = source === opt.value;
              return (
                <button
                  key={opt.value}
                  onClick={() => { setSource(opt.value); setShowSources(false); }}
                  className="flex items-center gap-2 px-3 py-2 rounded-md text-left w-full transition-colors"
                  style={{
                    background: active ? accentColor + "15" : "transparent",
                    border: `1px solid ${active ? accentColor + "40" : "transparent"}`,
                  }}
                  data-testid={`button-ai-source-${opt.value}`}
                >
                  <OIcon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: active ? accentColor : N400 }} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-semibold" style={{ color: active ? accentColor : VDK }}>{opt.label}</div>
                    <div className="text-[10px]" style={{ color: N500 }}>{opt.desc}</div>
                  </div>
                  {active && (
                    <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: accentColor }} />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Trend report filter — visible when source includes trends */}
        {(source === "trends" || source === "combined") && trendReports.length > 0 && (
          <>
            <div style={{ borderTop: `1px solid ${N200}` }}>
              <button
                className="w-full flex items-center gap-2 px-3 py-2 text-left"
                onClick={() => setShowReportFilter(o => !o)}
                data-testid="button-ai-report-filter-toggle"
              >
                <SlidersHorizontal className="w-3 h-3 flex-shrink-0" style={{ color: selectedReports.size > 0 ? accentColor : N400 }} />
                <span className="text-[11px] font-semibold flex-1" style={{ color: selectedReports.size > 0 ? accentColor : VDK }}>
                  {selectedReports.size > 0 ? `${selectedReports.size} report${selectedReports.size > 1 ? "s" : ""} selected` : "Filter reports"}
                </span>
                {selectedReports.size > 0 && (
                  <button
                    onClick={e => { e.stopPropagation(); setSelectedReports(new Set()); }}
                    className="text-[10px] px-1.5 py-0.5 rounded"
                    style={{ background: accentColor + "20", color: accentColor }}
                    data-testid="button-ai-report-filter-clear"
                  >
                    Clear
                  </button>
                )}
                {showReportFilter
                  ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                  : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                }
              </button>
            </div>
            {showReportFilter && (
              <div className="px-2 pb-2 flex flex-col gap-0.5">
                {/* Select all / clear row */}
                <div
                  className="flex items-center justify-between px-1 py-1 sticky top-0 z-10"
                  style={{ background: "#fff", borderBottom: `1px solid ${N200}` }}
                >
                  <span className="text-[10px]" style={{ color: N400 }}>{trendReports.length} report{trendReports.length !== 1 ? "s" : ""}</span>
                  <button
                    onClick={() => {
                      const allSelected = trendReports.every(r => selectedReports.has(r.title));
                      if (allSelected) {
                        setSelectedReports(new Set());
                      } else {
                        setSelectedReports(new Set(trendReports.map(r => r.title)));
                      }
                    }}
                    className="text-[10px] font-semibold px-2 py-0.5 rounded"
                    style={{ background: accentColor + "15", color: accentColor }}
                    data-testid="button-ai-report-select-all"
                  >
                    {trendReports.every(r => selectedReports.has(r.title)) ? "Deselect All" : "Select All"}
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto flex flex-col gap-0.5 pt-1">
                {trendReports.map(r => {
                  const isOn = selectedReports.has(r.title);
                  const series = r.series || r.category || "";
                  const seriesColor = SERIES_COLOR[series] ?? N400;
                  const industryTag = r.industry && r.industry.trim() ? r.industry.trim() : null;
                  return (
                    <button
                      key={r.id}
                      onClick={() => toggleReport(r.title)}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-md text-left w-full transition-colors"
                      style={{
                        background: isOn ? accentColor + "10" : "transparent",
                        border: `1px solid ${isOn ? accentColor + "30" : "transparent"}`,
                      }}
                      data-testid={`button-report-toggle-${r.id}`}
                    >
                      <div
                        className="w-4 h-4 rounded flex items-center justify-center flex-shrink-0"
                        style={{
                          background: isOn ? accentColor : "#fff",
                          border: `1.5px solid ${isOn ? accentColor : N200}`,
                        }}
                      >
                        {isOn && <Check className="w-2.5 h-2.5 text-white" />}
                      </div>
                      <span className="text-[11px] flex-1 leading-tight" style={{ color: VDK }}>{r.title}</span>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {industryTag && (
                          <span
                            className="text-[9px] font-medium px-1.5 py-0.5 rounded-full"
                            style={{ background: N200, color: N500 }}
                          >
                            {industryTag}
                          </span>
                        )}
                        {series && (
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                            style={{ background: seriesColor + "20", color: seriesColor }}
                          >
                            {series}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
                </div>
              </div>
            )}
          </>
        )}

        {/* Client report filter — visible when source includes research */}
        {(source === "research" || source === "combined") && clientReports.length > 0 && (
          <>
            <div style={{ borderTop: `1px solid ${N200}` }}>
              <button
                className="w-full flex items-center gap-2 px-3 py-2 text-left"
                onClick={() => setShowClientFilter(o => !o)}
                data-testid="button-ai-client-filter-toggle"
              >
                <SlidersHorizontal className="w-3 h-3 flex-shrink-0" style={{ color: selectedClientReports.size > 0 ? CORAL : N400 }} />
                <span className="text-[11px] font-semibold flex-1" style={{ color: selectedClientReports.size > 0 ? CORAL : VDK }}>
                  {selectedClientReports.size > 0
                    ? `${selectedClientReports.size} study${selectedClientReports.size > 1 ? " studies" : ""} selected`
                    : "Filter my studies"}
                </span>
                {selectedClientReports.size > 0 && (
                  <button
                    onClick={e => { e.stopPropagation(); setSelectedClientReports(new Set()); }}
                    className="text-[10px] px-1.5 py-0.5 rounded"
                    style={{ background: CORAL + "20", color: CORAL }}
                    data-testid="button-ai-client-filter-clear"
                  >
                    Clear
                  </button>
                )}
                {showClientFilter
                  ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                  : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                }
              </button>
            </div>
            {showClientFilter && (
              <div className="px-2 pb-2 flex flex-col gap-0.5">
                <div
                  className="flex items-center justify-between px-1 py-1 sticky top-0 z-10"
                  style={{ background: "#fff", borderBottom: `1px solid ${N200}` }}
                >
                  <span className="text-[10px]" style={{ color: N400 }}>
                    {clientReports.length} stud{clientReports.length !== 1 ? "ies" : "y"}
                  </span>
                  <button
                    onClick={() => {
                      const contentReports = clientReports.filter(r => clientReportHasContent(r));
                      const allSelected = contentReports.length > 0 && contentReports.every(r => selectedClientReports.has(r.id));
                      if (allSelected) {
                        setSelectedClientReports(new Set());
                      } else {
                        setSelectedClientReports(new Set(contentReports.map(r => r.id)));
                      }
                    }}
                    className="text-[10px] font-semibold px-2 py-0.5 rounded"
                    style={{ background: CORAL + "15", color: CORAL }}
                    data-testid="button-ai-client-select-all"
                  >
                    {clientReports.filter(r => clientReportHasContent(r)).every(r => selectedClientReports.has(r.id)) && clientReports.some(r => clientReportHasContent(r))
                      ? "Deselect All"
                      : "Select All"}
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto flex flex-col gap-0.5 pt-1">
                  {clientReports.map(r => {
                    const hasContent = clientReportHasContent(r);
                    const isOn = selectedClientReports.has(r.id);
                    const studyType = r.studyType?.replace(/_/g, " ").replace(/test24/i, "Test24") || "";
                    return (
                      <button
                        key={r.id}
                        onClick={() => hasContent && toggleClientReport(r.id)}
                        className="flex items-center gap-2 px-2.5 py-2 rounded-md text-left w-full"
                        style={{
                          background: isOn ? CORAL + "10" : "transparent",
                          border: `1px solid ${isOn ? CORAL + "30" : "transparent"}`,
                          opacity: hasContent ? 1 : 0.45,
                          cursor: hasContent ? "pointer" : "default",
                        }}
                        data-testid={`button-client-report-toggle-${r.id}`}
                        title={hasContent ? undefined : "No data available for AI queries"}
                      >
                        <div
                          className="w-4 h-4 rounded flex items-center justify-center flex-shrink-0"
                          style={{
                            background: isOn ? CORAL : "#fff",
                            border: `1.5px solid ${isOn ? CORAL : N200}`,
                          }}
                        >
                          {isOn && <Check className="w-2.5 h-2.5 text-white" />}
                        </div>
                        <span className="text-[11px] flex-1 leading-tight" style={{ color: VDK }}>{r.title}</span>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {!hasContent && (
                            <span
                              className="flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                              style={{ background: "#FFF3CD", color: "#856404" }}
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              No data
                            </span>
                          )}
                          {studyType && (
                            <span
                              className="text-[9px] font-medium px-1.5 py-0.5 rounded-full"
                              style={{ background: CORAL + "15", color: CORAL }}
                            >
                              {studyType}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Chat area */}
      <div className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-3" style={{ background: CREAM }}>
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center py-8 gap-2 text-center">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: `linear-gradient(135deg, ${accentColor}, ${accentColor}99)` }}
            >
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <p className="text-xs font-semibold" style={{ color: VDK }}>Ask anything about your research</p>
            <p className="text-[11px]" style={{ color: N500 }}>
              Pulls insights from{" "}
              {source === "trends" ? "Innovatr trend reports" : source === "research" ? "your research studies" : "trend reports + your research"}
            </p>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            {msg.role === "user" ? (
              <div
                className="max-w-[85%] px-3 py-2 rounded-xl text-sm text-white"
                style={{ background: accentColor }}
                data-testid={`ai-user-message-${i}`}
              >
                {msg.text}
              </div>
            ) : (
              <div className="w-full">
                {msg.streaming && !msg.meta && !msg.summary ? (
                  /* Initial loading state before first SSE event */
                  <div
                    className="flex items-center gap-2 px-3 py-2 rounded-xl w-fit"
                    style={{ background: "#fff", border: `1px solid ${N200}` }}
                    data-testid="ai-loading-indicator"
                  >
                    <Sparkles className="w-3.5 h-3.5 animate-pulse" style={{ color: accentColor }} />
                    <span className="text-xs" style={{ color: N500 }}>Analysing reports…</span>
                  </div>
                ) : (
                  <AIMessageBubble msg={msg} />
                )}
              </div>
            )}
          </div>
        ))}

        <div ref={bottomRef} />
      </div>

      {/* Suggested prompts */}
      {suggestedPrompts.length > 0 && messages.length === 0 && (
        <div
          className="flex-shrink-0 px-3 py-2 flex flex-wrap gap-1.5"
          style={{ background: N100, borderTop: `1px solid ${N200}` }}
        >
          {suggestedPrompts.map((p, i) => (
            <button
              key={i}
              onClick={() => handleSend(p)}
              className="text-[11px] px-2.5 py-1 rounded-full whitespace-nowrap"
              style={{ background: "#fff", border: `1px solid ${N200}`, color: N500 }}
              data-testid={`ai-prompt-${i}`}
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <div
        className="flex-shrink-0 flex items-center gap-2 px-3 py-2"
        style={{ background: "#fff", borderTop: `1px solid ${N200}` }}
      >
        <input
          className="flex-1 text-sm bg-transparent outline-none"
          style={{ color: VDK }}
          placeholder={`Ask ${label}…`}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === "Enter" && !isPending && handleSend()}
          disabled={isPending}
          data-testid="input-ai-query"
        />
        <button
          onClick={() => handleSend()}
          disabled={!input.trim() || isPending}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-white flex-shrink-0 transition-opacity disabled:opacity-40"
          style={{ background: accentColor }}
          data-testid="button-send-ai-query"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
