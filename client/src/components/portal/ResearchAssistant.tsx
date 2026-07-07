import { useState, useRef, useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/contexts/AuthContext";
import {
  MessageSquare, Send, Plus, Trash2, ChevronRight,
  BookOpen, FlaskConical, ExternalLink, RotateCcw,
  Brain, AlertTriangle, Lock, FileText,
  ArrowRight, Phone, FileSearch, Download, Loader2,
  Microscope,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

/* ── Design tokens (match ActPage) ─────────────────────────── */
const VDK    = "#1E1B3A";
const VIO    = "#5566EE";
const VIO_LT = "#E8ECFF";
const CORAL  = "#E8503A";
const N200   = "#EBEBEB";
const N400   = "#A89078";
const N500   = "#8A7260";
const SUCCESS = "#2A9E5C";
const SUC_LT  = "#D1FAE5";
const AMBER_DK = "#B8911A";
const AMBER_LT = "#FEF6D6";

/* ── Series colours + library label helpers (mirrors AIQueryPanel) ────── */
const SERIES_COLOR: Record<string, string> = {
  IRL: "#5566EE",
  Insights: "#2A9E5C",
  Launch: "#E8503A",
  Public: "#1A8FAD",
  "My Research": "#B8911A",
  "Raw Data": "#0E7C6A",
  "Client Report": "#7C3E8F",
  "AI": "#5A6B7C",
};

function getLibraryLabel(series: string): string {
  if (!series) return "Source";
  const s = series.toLowerCase();
  if (s === "irl" || s === "insights" || s === "launch" || s === "inside" || s === "public") return "Trends Library";
  if (s === "client report") return "Client Report";
  if (s === "raw data" || s === "csv" || s === "raw") return "Raw Data";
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

/* ── CTA config (mirrors AIQueryPanel) ───────────────────────── */
const CTA_CONFIG = {
  launch_brief: { label: "Launch Brief",      Icon: ArrowRight, href: "/portal/test/launch-brief" },
  book_consult:  { label: "Book a Call",       Icon: Phone,      href: "/consult" },
  view_report:   { label: "View Reports",      Icon: FileSearch, href: "/portal/intelligence" },
  contact:       { label: "Contact Innovatr",  Icon: Phone,      href: "/contact" },
} as const;

/* ── Types ─────────────────────────────────────────────────── */
type Source = "trends" | "studies" | "client_reports" | "combined";

interface RaThread {
  id: string;
  userId: string;
  title: string | null;
  sources: string;
  createdAt: string;
  updatedAt: string;
  userEmail?: string | null;
}

/* Stable empty-array constants — prevents useEffect re-fire on every render
   when a query's data is still undefined (inline [] creates a new ref each time) */
const EMPTY_THREADS: RaThread[] = [];
const EMPTY_MESSAGES: RaMessage[] = [];

interface RaMessage {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
  meta: string | null;
  createdAt: string;
}

interface AIRecommendation {
  action: string;
  motivation?: string;
  cta?: string;
  ctaType?: "launch_brief" | "book_consult" | "view_report" | "contact";
}

interface AIMeta {
  findings: { text: string; sourceTitle: string; series: string }[];
  citations: { id: string; title: string; series: string; excerpt: string; url: string; score: number }[];
  recommendations: Array<string | AIRecommendation>;
  reportsAnalysed: number;
  deepResearch?: boolean;
}

interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
}

interface StreamMessage {
  role: "user" | "assistant";
  content: string;
  meta?: AIMeta;
  streaming?: boolean;
  usage?: TokenUsage | null;
}

interface RaStatus {
  isEnabled: boolean;
  tokensUsed: number;
  monthlyTokenBudget: number;
  pctUsed: number;
  budgetResetAt: string | null;
  creditMode: "queries" | "tokens" | "usd";
  queriesUsed: number;
  monthlyQueryBudget: number;
  queriesRemaining: number;
  queryPctUsed: number;
  raTier: string | null;
  enableMyDocs?: boolean;
}

/* ── Starter questions (generated from studies context) ─────── */
const STARTER_QUESTIONS = [
  "Why did my top concept score the way it did?",
  "What are the biggest risks before our next launch?",
  "Which consumer segments responded best to our research?",
  "How should I prioritise my next research brief?",
  "What gaps in my evidence base should I close first?",
  "How do my results compare to market benchmarks?",
];

/* ── Derive source string from independent toggles (matches ASK logic) ── */
function deriveRaSource(trends: boolean, studies: boolean, cr: boolean): Source {
  const count = [trends, studies, cr].filter(Boolean).length;
  if (count === 0) return "combined";
  if (count === 1) {
    if (trends) return "trends";
    if (studies) return "studies";
    return "client_reports";
  }
  return "combined";
}

/* ── Independent source pills (matching ASK bar style) ─────── */
interface SourcePillsProps {
  trendsOn: boolean; setTrendsOn: (v: boolean) => void; trendsCount: number;
  studiesOn: boolean; setStudiesOn: (v: boolean) => void; studiesCount: number;
  clientReportsOn: boolean; setClientReportsOn: (v: boolean) => void; clientReportsCount: number;
  memberDocsOn: boolean; setMemberDocsOn: (v: boolean) => void; memberDocsCount: number;
  showMemberDocs?: boolean;
}
function RaSourcePills({
  trendsOn, setTrendsOn, trendsCount,
  studiesOn, setStudiesOn, studiesCount,
  clientReportsOn, setClientReportsOn, clientReportsCount,
  memberDocsOn, setMemberDocsOn, memberDocsCount,
  showMemberDocs = true,
}: SourcePillsProps) {
  const allPills = [
    { key: "trends",         label: "Trend Library",  Icon: BookOpen,     on: trendsOn,        toggle: () => setTrendsOn(!trendsOn),               count: trendsCount },
    { key: "studies",        label: "My Studies",     Icon: FlaskConical, on: studiesOn,       toggle: () => setStudiesOn(!studiesOn),             count: studiesCount },
    { key: "client_reports", label: "Client Reports", Icon: FileText,     on: clientReportsOn, toggle: () => setClientReportsOn(!clientReportsOn), count: clientReportsCount },
    { key: "member_docs",    label: "My Documents",   Icon: FileText,     on: memberDocsOn,    toggle: () => setMemberDocsOn(!memberDocsOn),       count: memberDocsCount },
  ] as const;
  const pills = allPills.filter(p => p.key !== "member_docs" || showMemberDocs);
  return (
    <div className="flex items-center gap-1">
      {pills.map(({ key, label, Icon, on, toggle, count }) => (
        <button
          key={key}
          onClick={toggle}
          className="flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold transition-colors"
          style={on ? { background: VIO, color: "#fff" } : { background: `${VIO}15`, color: VIO }}
          data-testid={`ra-source-${key}`}
        >
          <Icon className="w-3 h-3" />
          {label}
          <span
            className="text-[10px] font-bold px-1 py-0.5 rounded-full leading-none ml-0.5"
            style={on ? { background: "rgba(255,255,255,0.25)", color: "#fff" } : { background: `${VIO}20`, color: VIO }}
          >
            {count}
          </span>
        </button>
      ))}
    </div>
  );
}

/* ── Citation card ──────────────────────────────────────────── */
function CitationCard({ c }: { c: AIMeta["citations"][0] }) {
  return (
    <div
      className="rounded-lg p-3 text-xs"
      style={{ background: "#F9F9F9", border: `1px solid ${N200}` }}
    >
      <div className="flex items-start justify-between gap-2 mb-1 flex-wrap">
        <span className="font-semibold" style={{ color: VDK }}>{c.title}</span>
        <SourceBadge series={c.series} />
      </div>
      <p className="leading-relaxed" style={{ color: N500 }}>{c.excerpt.slice(0, 160)}{c.excerpt.length > 160 ? "…" : ""}</p>
      {c.url && (
        <a href={c.url} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1 mt-1.5 font-semibold"
          style={{ color: VIO }}
        >
          View Full Report <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </div>
  );
}

/* ── Thinking indicator (shown before first token arrives) ─── */
const THINKING_PHASES = [
  "Scanning the trend library…",
  "Reading your research…",
  "Connecting the dots…",
  "Synthesising insights…",
  "Almost there…",
];

function ThinkingIndicator() {
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const interval = setInterval(() => {
      setVisible(false);
      setTimeout(() => {
        setPhaseIdx(i => (i + 1) % THINKING_PHASES.length);
        setVisible(true);
      }, 250);
    }, 1800);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex flex-col gap-3 py-1">
      {/* Bouncing dots */}
      <div className="flex items-center gap-1.5">
        {[0, 1, 2].map(i => (
          <span
            key={i}
            className="inline-block w-2 h-2 rounded-full animate-bounce"
            style={{
              background: i === 0 ? CORAL : i === 1 ? VIO : CORAL,
              opacity: i === 1 ? 0.7 : 1,
              animationDelay: `${i * 160}ms`,
              animationDuration: "900ms",
            }}
          />
        ))}
      </div>
      {/* Cycling phase text */}
      <span
        className="text-xs font-medium transition-opacity duration-200"
        style={{
          color: N400,
          opacity: visible ? 1 : 0,
        }}
      >
        {THINKING_PHASES[phaseIdx]}
      </span>
    </div>
  );
}

/* ── Download PDF button ────────────────────────────────────── */
function DownloadPdfButton({ msg, query }: { msg: StreamMessage; query?: string }) {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (!msg.meta || busy) return;
    setBusy(true);
    try {
      const { downloadAiPdf } = await import("@/lib/downloadAiPdf");
      await downloadAiPdf({
        query:           query ?? "Research Query",
        summary:         msg.content,
        findings:        msg.meta.findings,
        recommendations: msg.meta.recommendations,
        citations:       msg.meta.citations,
        reportsAnalysed: msg.meta.reportsAnalysed,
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
        background: `${VIO}10`,
        color:      VIO,
        border:     `1px solid ${VIO}20`,
        opacity:    busy ? 0.6 : 1,
      }}
      title="Download as PDF"
      data-testid="ra-download-pdf"
    >
      {busy
        ? <Loader2 className="w-3 h-3 animate-spin" />
        : <Download className="w-3 h-3" />}
      {busy ? "Generating…" : "PDF"}
    </button>
  );
}

/* ── Message bubble ─────────────────────────────────────────── */
function MessageBubble({ msg, isAdmin, query }: { msg: StreamMessage; isAdmin: boolean; query?: string }) {
  const [expandedRecs, setExpandedRecs] = useState<Record<number, boolean>>({});

  const toggleRec = (i: number) =>
    setExpandedRecs(prev => ({ ...prev, [i]: !prev[i] }));

  if (msg.role === "user") {
    return (
      <div className="flex justify-end">
        <div
          className="max-w-[78%] px-4 py-3 rounded-2xl text-sm text-white"
          style={{ background: VIO }}
          data-testid="ra-user-message"
        >
          {msg.content}
        </div>
      </div>
    );
  }

  const isThinking = msg.streaming && !msg.content;

  return (
    <div className="flex items-start gap-3 max-w-[90%]">
      <div
        className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 transition-all${msg.streaming ? " animate-pulse" : ""}`}
        style={{ background: CORAL }}
      >
        <Brain className="w-4 h-4 text-white" />
      </div>
      <div className="flex-1 min-w-0">
        <div
          className="px-4 py-3 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap"
          style={{ background: "#F5F5F5", border: `1px solid ${N200}`, color: VDK }}
          data-testid="ra-assistant-message"
        >
          {isThinking ? (
            <ThinkingIndicator />
          ) : msg.streaming ? (
            <span className="flex items-center gap-2">
              {msg.content}
              <span
                className="inline-block w-2 h-4 rounded-sm animate-pulse"
                style={{ background: CORAL }}
              />
            </span>
          ) : msg.content}
        </div>

        {msg.meta && !msg.streaming && (
          <div className="mt-3 space-y-3">
            {/* Key Findings — always first */}
            {msg.meta.findings.length > 0 && (
              <div>
                <div className="text-[10px] font-bold tracking-widest uppercase mb-2" style={{ color: N400 }}>
                  Key Findings ({msg.meta.reportsAnalysed} source{msg.meta.reportsAnalysed !== 1 ? "s" : ""} analysed)
                </div>
                <div className="space-y-2">
                  {msg.meta.findings.slice(0, 3).map((f, i) => {
                    const fTitle = f.sourceTitle.toLowerCase();
                    const fSeries = f.series.toLowerCase();
                    const matchedCitation = msg.meta!.citations.find(c => {
                      const cTitle = c.title.toLowerCase();
                      const cSeries = c.series.toLowerCase();
                      return cTitle === fTitle || cTitle.includes(fTitle) || fTitle.includes(cTitle) || cSeries === fSeries;
                    });
                    const sourceUrl = matchedCitation?.url || null;
                    return (
                    <div key={i} className="rounded-lg p-3 text-xs"
                      style={{ background: "#FAFAFA", border: `1px solid ${N200}` }}>
                      {/* Quote */}
                      <div className="flex items-start gap-2 mb-2">
                        <div
                          className="w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 text-[10px] font-bold mt-0.5"
                          style={{ background: SERIES_COLOR[f.series] ? SERIES_COLOR[f.series] + "20" : SUC_LT, color: SERIES_COLOR[f.series] ?? SUCCESS }}
                        >
                          {i + 1}
                        </div>
                        <p className="leading-relaxed" style={{ color: VDK }}>{f.text}</p>
                      </div>
                      {/* Source attribution */}
                      <div className="ml-7 flex items-center gap-1.5 flex-wrap">
                        <SourceBadge series={f.series} />
                        {sourceUrl ? (
                          <a
                            href={sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] flex items-center gap-0.5 hover:underline"
                            style={{ color: VIO }}
                            data-testid={`ra-finding-source-link-${i}`}
                          >
                            {f.sourceTitle}
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : (
                          <span className="text-[10px]" style={{ color: N400 }}>{f.sourceTitle}</span>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Recommended Next Steps — always after findings */}
            {msg.meta.recommendations.length > 0 && (
              <div className="rounded-xl p-4" style={{ background: VIO_LT, border: `1px solid rgba(85,102,238,0.15)` }}>
                <div className="text-[10px] font-bold tracking-widest uppercase mb-2" style={{ color: VIO }}>
                  Recommended Next Steps
                </div>
                <ul className="space-y-2">
                  {msg.meta.recommendations.map((r, i) => {
                    const text = typeof r === "string" ? r : r.action;
                    const motivation = typeof r === "object" ? r.motivation : undefined;
                    const ctaType = typeof r === "object" && r.ctaType ? r.ctaType as keyof typeof CTA_CONFIG : null;
                    const ctaConfig = ctaType ? CTA_CONFIG[ctaType] : null;
                    const ctaLabel = (typeof r === "object" && r.cta ? r.cta : ctaConfig?.label) ?? null;
                    const ctaHref = ctaConfig?.href ?? null;
                    const CtaIcon = ctaConfig?.Icon ?? null;
                    const isExpanded = expandedRecs[i] ?? false;
                    return (
                      <li key={i} className="flex flex-col gap-1.5">
                        <div className="flex items-start gap-2 text-xs" style={{ color: VDK }}>
                          {motivation ? (
                            <button
                              type="button"
                              onClick={() => toggleRec(i)}
                              className="mt-0.5 flex-shrink-0 rounded transition-transform duration-200"
                              style={{ color: VIO, transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)" }}
                              data-testid={`ra-rec-expand-${i}`}
                              title={isExpanded ? "Hide motivation" : "Why this step?"}
                            >
                              <ChevronRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <ChevronRight className="w-3 h-3 mt-0.5 flex-shrink-0" style={{ color: VIO }} />
                          )}
                          {text}
                        </div>
                        {motivation && isExpanded && (
                          <div
                            className="ml-5 text-xs leading-relaxed rounded-lg px-3 py-2"
                            style={{ background: "rgba(85,102,238,0.08)", color: VDK, borderLeft: `2px solid ${VIO}` }}
                            data-testid={`ra-rec-motivation-${i}`}
                          >
                            {motivation}
                          </div>
                        )}
                        {ctaLabel && ctaHref && (
                          <a
                            href={ctaHref}
                            className="ml-5 self-start flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                            style={{ background: CORAL }}
                            data-testid={`ra-rec-cta-${ctaType}`}
                          >
                            {CtaIcon && <CtaIcon className="w-3 h-3" />}
                            {ctaLabel}
                          </a>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Citations */}
            {msg.meta.citations.length > 0 && (
              <div>
                <div className="text-[10px] font-bold tracking-widest uppercase mb-2" style={{ color: N400 }}>
                  Sources
                </div>
                <div className="space-y-2">
                  {msg.meta.citations.slice(0, 3).map(c => (
                    <CitationCard key={c.id} c={c} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Action row: deep-research badge + token footnote + PDF download */}
        {!msg.streaming && (msg.usage || msg.meta) && (
          <div className="mt-1.5 flex items-center gap-2 flex-wrap">
            {msg.meta?.deepResearch && (
              <div
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium"
                style={{ background: "rgba(85,102,238,0.08)", color: VIO, border: "1px solid rgba(85,102,238,0.18)" }}
                data-testid="ra-deep-research-badge"
              >
                <Microscope className="w-2.5 h-2.5" />
                Deep Research
              </div>
            )}
            {msg.usage && (
              <div
                className="flex items-center gap-1 text-[10px]"
                style={{ color: N400 }}
                data-testid="ra-token-footnote"
              >
                <span>{msg.usage.totalTokens.toLocaleString()} tokens</span>
                {isAdmin && msg.usage.estimatedCostUsd != null && (
                  <>
                    <span style={{ color: N200 }}>·</span>
                    <span>~${msg.usage.estimatedCostUsd.toFixed(5)}</span>
                  </>
                )}
              </div>
            )}
            {msg.meta && <DownloadPdfButton msg={msg} query={query} />}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Thread list sidebar ────────────────────────────────────── */
function ThreadList({
  threads,
  activeId,
  currentUserId,
  onSelect,
  onNew,
  onDelete,
  source,
  studies,
  clientReports,
  trendReports,
}: {
  threads: RaThread[];
  activeId: string | null;
  currentUserId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  source: Source;
  studies: { id: string; title: string; status: string }[];
  clientReports: { id: string; title: string }[];
  trendReports: { id: string; title: string }[];
}) {
  const showStudies        = (source === "combined" || source === "studies")        && studies.length > 0;
  const showClientReports  = (source === "combined" || source === "client_reports") && clientReports.length > 0;
  const showLibrary        = (source === "combined" || source === "trends")         && trendReports.length > 0;

  return (
    <div className="w-60 flex-shrink-0 flex flex-col gap-3">
      <button
        onClick={onNew}
        className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-semibold text-white"
        style={{ background: CORAL }}
        data-testid="ra-new-thread"
      >
        <Plus className="w-4 h-4" />
        New conversation
      </button>
      <div className="space-y-1 overflow-y-auto" style={{ maxHeight: 220 }}>
        {threads.length === 0 && (
          <p className="text-xs text-center py-4" style={{ color: N500 }}>
            No conversations yet
          </p>
        )}
        {threads.map(t => (
          <div
            key={t.id}
            className="flex items-center gap-2 px-3 py-2.5 rounded-xl cursor-pointer group"
            style={{
              background: activeId === t.id ? VIO_LT : "transparent",
              border: `1px solid ${activeId === t.id ? "rgba(85,102,238,0.2)" : "transparent"}`,
            }}
            onClick={() => onSelect(t.id)}
            data-testid={`ra-thread-${t.id}`}
          >
            <MessageSquare className="w-3.5 h-3.5 flex-shrink-0" style={{ color: activeId === t.id ? VIO : N400 }} />
            <div className="flex-1 min-w-0">
              <div
                className="text-xs font-medium truncate"
                style={{ color: activeId === t.id ? VIO : VDK }}
              >
                {t.title ?? `Chat · ${new Date(t.createdAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}`}
              </div>
              {t.userEmail && t.userId !== currentUserId && (
                <div className="text-[10px] truncate" style={{ color: N500 }}>
                  {t.userEmail.split("@")[0]}
                </div>
              )}
            </div>
            <button
              onClick={e => { e.stopPropagation(); onDelete(t.id); }}
              className="opacity-0 group-hover:opacity-100 transition-opacity"
              data-testid={`ra-delete-thread-${t.id}`}
            >
              <Trash2 className="w-3 h-3" style={{ color: N400 }} />
            </button>
          </div>
        ))}
      </div>

      {/* Sources panel */}
      {(showStudies || showLibrary) && (
        <div className="rounded-xl p-3 flex flex-col gap-2" style={{ background: "#F9F9F9", border: `1px solid ${N200}` }}>
          <div className="text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>
            Sources
          </div>

          {showStudies && (
            <div className="flex flex-col gap-1.5">
              {studies.map(s => (
                <div key={s.id} className="flex items-start gap-1.5 min-w-0">
                  <FlaskConical className="w-3 h-3 flex-shrink-0 mt-0.5" style={{ color: CORAL }} />
                  <div className="min-w-0">
                    <div className="text-[11px] leading-tight truncate font-medium" style={{ color: VDK }}>{s.title}</div>
                    <div className="text-[10px]" style={{ color: N500 }}>{s.status}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {showClientReports && (
            <div className="flex flex-col gap-1.5">
              {clientReports.map(r => (
                <div key={r.id} className="flex items-center gap-1.5 min-w-0">
                  <FileText className="w-3 h-3 flex-shrink-0" style={{ color: VIO }} />
                  <span className="text-[11px] truncate font-medium" style={{ color: VDK }}>{r.title}</span>
                </div>
              ))}
            </div>
          )}

          {showLibrary && (
            <div className="flex items-center gap-1.5">
              <BookOpen className="w-3 h-3 flex-shrink-0" style={{ color: VIO }} />
              <span className="text-[11px] font-medium" style={{ color: VDK }}>Innovatr reports library</span>
              <span
                className="text-[10px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0 ml-auto"
                style={{ background: `${VIO}15`, color: VIO }}
              >
                {trendReports.length}
              </span>
            </div>
          )}
        </div>
      )}

      {source !== "trends" && studies.length === 0 && clientReports.length === 0 && (
        <div className="rounded-xl p-3 text-center" style={{ background: "#F9F9F9", border: `1px solid ${N200}` }}>
          <p className="text-[10px]" style={{ color: N500 }}>No private studies yet — launch a brief in Test to get started.</p>
        </div>
      )}
    </div>
  );
}

/* ── Act-phase Insights Query starter questions ─────────────── */
const INSIGHTS_QUERY_STARTER_QUESTIONS = [
  "What is the biggest gap in my research evidence right now?",
  "Which study scores reveal a competitive positioning opportunity?",
  "What go-to-market move should we prioritise this quarter?",
  "Are there any verbatims that point to an unmet need?",
  "Where is our evidence weakest before the next launch window?",
  "Which competitor positioning angle is most exposed by our data?",
];

/* ── Main component ─────────────────────────────────────────── */
export default function ResearchAssistant({
  defaultSource = "combined",
  systemPromptHint,
}: {
  defaultSource?: Source;
  systemPromptHint?: string;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<StreamMessage[]>([]);
  const [input, setInput] = useState("");
  const [trendsOn, setTrendsOn] = useState(defaultSource === "combined" || defaultSource === "trends");
  const [studiesOn, setStudiesOn] = useState(defaultSource === "combined" || defaultSource === "studies");
  const [clientReportsOn, setClientReportsOn] = useState(defaultSource === "combined" || defaultSource === "client_reports");
  const [memberDocsOn, setMemberDocsOn] = useState(false);
  const source: Source = deriveRaSource(trendsOn, studiesOn, clientReportsOn);
  const [deepOn, setDeepOn] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [showStarters, setShowStarters] = useState(true);

  /* ── RA status (enabled + budget) ── */
  const { data: raStatus } = useQuery<RaStatus>({
    queryKey: ["/api/member/ra/status", user?.companyId],
    queryFn: async () => {
      const res = await fetch("/api/member/ra/status", { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    enabled: !!user,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });

  /* ── Queries ── */
  const { data: threads = EMPTY_THREADS, isLoading: threadsLoading } = useQuery<RaThread[]>({
    queryKey: ["/api/ai/ra/threads", user?.companyId],
    queryFn: async () => {
      const res = await fetch("/api/ai/ra/threads", { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    enabled: !!user,
  });

  const { data: savedMessages = EMPTY_MESSAGES } = useQuery<RaMessage[]>({
    queryKey: ["/api/ai/ra/threads", activeThreadId, "messages"],
    queryFn: async () => {
      if (!activeThreadId) return [];
      const res = await fetch(`/api/ai/ra/threads/${activeThreadId}/messages`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!activeThreadId,
  });

  /* Sync saved messages into local state when thread changes */
  useEffect(() => {
    if (!activeThreadId) return;
    const mapped: StreamMessage[] = savedMessages.map(m => ({
      role: m.role as "user" | "assistant",
      content: m.content,
      meta: m.meta ? JSON.parse(m.meta) as AIMeta : undefined,
    }));
    setMessages(mapped);
    setShowStarters(mapped.length === 0);
  }, [savedMessages, activeThreadId]);

  /* Sync memberDocsOn with company enableMyDocs setting */
  useEffect(() => {
    if (raStatus) setMemberDocsOn(raStatus.enableMyDocs !== false);
  }, [raStatus?.enableMyDocs]);

  /* Auto-scroll */
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  /* ── Mutations ── */
  const createThreadMutation = useMutation({
    mutationFn: async (src: Source) => {
      const res = await apiRequest("POST", "/api/ai/ra/threads", { sources: src });
      return res.json() as Promise<RaThread>;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/ai/ra/threads"] }),
  });

  const deleteThreadMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/ai/ra/threads/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/ai/ra/threads"] }),
  });

  /* ── Handlers ── */
  const handleNewThread = useCallback(async () => {
    const thread = await createThreadMutation.mutateAsync(source);
    setActiveThreadId(thread.id);
    setMessages([]);
    setShowStarters(true);
    setInput("");
  }, [createThreadMutation, source]);

  const handleSelectThread = useCallback((id: string) => {
    if (abortRef.current) { abortRef.current.abort(); abortRef.current = null; }
    setActiveThreadId(id);
    setInput("");
    setIsStreaming(false);
  }, []);

  const handleDeleteThread = useCallback(async (id: string) => {
    await deleteThreadMutation.mutateAsync(id);
    if (activeThreadId === id) {
      setActiveThreadId(null);
      setMessages([]);
      setShowStarters(true);
    }
  }, [deleteThreadMutation, activeThreadId]);

  const handleSend = useCallback(async (overrideMsg?: string) => {
    const msg = (overrideMsg ?? input).trim();
    if (!msg || isStreaming) return;

    /* Ensure we have an active thread */
    let threadId = activeThreadId;
    if (!threadId) {
      const thread = await createThreadMutation.mutateAsync(source);
      threadId = thread.id;
      setActiveThreadId(threadId);
    }

    setInput("");
    setShowStarters(false);
    setMessages(prev => [
      ...prev,
      { role: "user", content: msg },
      { role: "assistant", content: "", streaming: true },
    ]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`/api/ai/ra/threads/${threadId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ message: msg, sources: source, systemPromptHint, deepResearch: deepOn, includeMemberDocs: memberDocsOn }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errorData = await res.json().catch(() => ({}));
        if (errorData.code === "RA_DISABLED") {
          setMessages(prev => prev.slice(0, -1));
          toast({ title: "Ask Innovatr unavailable", description: "This feature has been disabled for your account.", variant: "destructive" });
          qc.invalidateQueries({ queryKey: ["/api/member/ra/status"] });
          setIsStreaming(false);
          return;
        }
        if (errorData.code === "RA_LIMIT_REACHED") {
          setMessages(prev => prev.slice(0, -1));
          toast({ title: "Monthly limit reached", description: "Your Ask Innovatr token budget is exhausted. Contact your account manager.", variant: "destructive" });
          qc.invalidateQueries({ queryKey: ["/api/member/ra/status"] });
          setIsStreaming(false);
          return;
        }
        if (errorData.code === "RA_QUERY_LIMIT_REACHED") {
          setMessages(prev => prev.slice(0, -1));
          toast({
            title: "Query limit reached",
            description: errorData.error ?? "You've used all your AI queries this month. Upgrade your plan to continue.",
            variant: "destructive",
          });
          qc.invalidateQueries({ queryKey: ["/api/member/ra/status"] });
          setIsStreaming(false);
          return;
        }
        throw new Error("Stream failed");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accText = "";
      let finalMeta: AIMeta | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6));
            if (event.type === "token") {
              accText += event.text;
              setMessages(prev => {
                const next = [...prev];
                const last = next[next.length - 1];
                if (last?.role === "assistant") next[next.length - 1] = { ...last, content: accText };
                return next;
              });
            } else if (event.type === "meta") {
              accText = event.summaryFinal ?? accText;
              finalMeta = {
                findings: event.findings ?? [],
                citations: event.citations ?? [],
                recommendations: event.recommendations ?? [],
                reportsAnalysed: event.reportsAnalysed ?? 0,
                deepResearch: event.deepResearch ?? false,
              };
            } else if (event.type === "done") {
              const doneUsage: TokenUsage | null = event.usage ?? null;
              setMessages(prev => {
                const next = [...prev];
                const last = next[next.length - 1];
                if (last?.role === "assistant") {
                  next[next.length - 1] = { role: "assistant", content: accText, meta: finalMeta, streaming: false, usage: doneUsage };
                }
                return next;
              });
              qc.invalidateQueries({ queryKey: ["/api/ai/ra/threads"] });
              qc.invalidateQueries({ queryKey: ["/api/ai/ra/threads", threadId, "messages"] });
              qc.invalidateQueries({ queryKey: ["/api/member/ra/status"] });
            }
          } catch { /* skip malformed */ }
        }
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast({ title: "Error", description: "Could not reach Ask Innovatr. Please try again.", variant: "destructive" });
        setMessages(prev => prev.slice(0, -1));
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  }, [input, isStreaming, activeThreadId, source, deepOn, createThreadMutation, qc, toast]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void handleSend(); }
  };

  /* ── Context count: studies + client reports + reports library ── */
  const { data: studies = [] } = useQuery<{ id: string; title: string; status: string }[]>({
    queryKey: ["/api/member/studies", user?.companyId],
    queryFn: async () => {
      const res = await fetch("/api/member/studies", { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    enabled: !!user,
    placeholderData: keepPreviousData,
  });
  const { data: clientReports = [] } = useQuery<{ id: string; title: string }[]>({
    queryKey: ["/api/member/client-reports", user?.companyId],
    queryFn: async () => {
      const res = await fetch("/api/member/client-reports", { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    enabled: !!user,
    placeholderData: keepPreviousData,
  });
  const { data: trendReports = [] } = useQuery<{ id: string; title: string }[]>({
    queryKey: ["/api/reports"],
    enabled: !!user,
  });
  const { data: memberDocs = [] } = useQuery<{ id: string; title: string; status: string; isAiReady: boolean }[]>({
    queryKey: ["/api/member/documents", user?.companyId],
    queryFn: async () => {
      const res = await fetch("/api/member/documents", { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    enabled: !!user,
    placeholderData: keepPreviousData,
  });
  const aiReadyMemberDocs = memberDocs.filter(d => d.isAiReady);
  const contextCount =
    (trendsOn        ? trendReports.length       : 0) +
    (studiesOn       ? studies.length            : 0) +
    (clientReportsOn ? clientReports.length      : 0) +
    (memberDocsOn    ? aiReadyMemberDocs.length  : 0);

  /* ── Disabled state ── */
  if (raStatus && !raStatus.isEnabled) {
    return (
      <div className="flex gap-5 min-h-[560px]">
        {/* Faded thread sidebar */}
        <div className="w-60 flex-shrink-0 flex flex-col gap-3 opacity-30 pointer-events-none select-none">
          <div className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-semibold text-white" style={{ background: CORAL }}>
            <Plus className="w-4 h-4" /> New conversation
          </div>
          {[1, 2, 3].map(i => (
            <div key={i} className="h-9 rounded-xl" style={{ background: N200 }} />
          ))}
        </div>

        {/* Locked panel */}
        <div
          className="flex-1 min-w-0 flex flex-col portal-card overflow-hidden items-center justify-center gap-0"
          style={{ minHeight: 560 }}
        >
          {/* Icon */}
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
            style={{ background: `${VIO}12` }}
          >
            <Lock className="w-7 h-7" style={{ color: VIO }} />
          </div>

          {/* Heading */}
          <div className="text-xl font-bold mb-2 text-center" style={{ color: VDK }}>
            Ask Innovatr not included
          </div>
          <p className="text-sm leading-relaxed text-center mb-6 max-w-xs" style={{ color: N500 }}>
            Your current plan doesn't include access to Ask Innovatr.
            Upgrade or talk to the team to unlock real-time answers from your research data.
          </p>

          {/* Feature bullets */}
          <div className="flex flex-col gap-2 mb-8 w-full max-w-xs">
            {[
              "Chat with your study data in real time",
              "Ask about trends, gaps and growth signals",
              "Get strategic answers grounded in your briefs",
            ].map(f => (
              <div key={f} className="flex items-start gap-2.5">
                <div className="w-4 h-4 rounded-full flex-shrink-0 flex items-center justify-center mt-0.5" style={{ background: SUC_LT }}>
                  <ChevronRight className="w-2.5 h-2.5" style={{ color: SUCCESS }} />
                </div>
                <span className="text-xs" style={{ color: N500 }}>{f}</span>
              </div>
            ))}
          </div>

          {/* CTAs */}
          <div className="flex flex-col sm:flex-row gap-3">
            <a
              href="https://calendly.com/innovatr"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 text-sm font-semibold px-5 py-2.5 rounded-xl text-white"
              style={{ background: CORAL }}
              data-testid="ra-book-call"
            >
              <Brain className="w-4 h-4" />
              Book a call
            </a>
            <a
              href="mailto:hello@innovatr.co.za"
              className="inline-flex items-center justify-center gap-2 text-sm font-semibold px-5 py-2.5 rounded-xl"
              style={{ background: VIO_LT, color: VIO }}
              data-testid="ra-email-team"
            >
              Talk to the team
            </a>
          </div>
        </div>
      </div>
    );
  }

  /* ── Limit exhausted state ── */
  const isQueryMode = !raStatus || raStatus.creditMode === "queries";
  const isLimitExhausted = raStatus && (
    isQueryMode ? raStatus.queriesUsed >= raStatus.monthlyQueryBudget : raStatus.pctUsed >= 100
  );
  if (isLimitExhausted) {
    const resetDate = raStatus!.budgetResetAt
      ? new Date(raStatus!.budgetResetAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
      : null;
    const tierLabel = raStatus!.raTier
      ? { STARTER: "Starter", GROWTH: "Growth", SCALE: "Scale", ENTERPRISE: "Enterprise" }[raStatus!.raTier] ?? raStatus!.raTier
      : null;
    return (
      <div className="flex items-center justify-center min-h-[420px]">
        <div className="text-center max-w-sm">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4"
            style={{ background: AMBER_LT }}
          >
            <AlertTriangle className="w-8 h-8" style={{ color: AMBER_DK }} />
          </div>
          <div className="text-base font-semibold mb-2" style={{ color: VDK }}>Monthly query limit reached</div>
          {tierLabel && (
            <div className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full mb-3"
              style={{ background: `${VIO}15`, color: VIO }}>
              {tierLabel} plan
            </div>
          )}
          <p className="text-sm leading-relaxed mb-1" style={{ color: VDK }}>
            <strong>{raStatus!.queriesUsed} of {raStatus!.monthlyQueryBudget} queries used</strong> this month
          </p>
          <p className="text-sm leading-relaxed mb-4" style={{ color: N500 }}>
            {resetDate ? `Your limit resets on ${resetDate}.` : "Contact your account manager to increase your query allowance."}
          </p>
          <a
            href="mailto:hannah@innovatr.co.za"
            className="inline-flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-lg text-white"
            style={{ background: CORAL }}
          >
            Contact us to upgrade
          </a>
        </div>
      </div>
    );
  }

  const isNearLimit = raStatus && (
    isQueryMode
      ? raStatus.queriesRemaining <= Math.max(2, Math.ceil(raStatus.monthlyQueryBudget * 0.2)) && raStatus.queriesUsed > 0
      : raStatus.pctUsed >= 80 && raStatus.pctUsed < 100
  );

  return (
    <div className="flex gap-5 min-h-[560px]">
      {/* Thread list */}
      <ThreadList
        threads={threads}
        activeId={activeThreadId}
        currentUserId={user?.id ?? ""}
        onSelect={handleSelectThread}
        onNew={handleNewThread}
        onDelete={handleDeleteThread}
        source={source}
        studies={studies}
        clientReports={clientReports}
        trendReports={trendReports}
      />

      {/* Chat panel */}
      <div className="flex-1 min-w-0 flex flex-col portal-card overflow-hidden" style={{ minHeight: 560 }}>

        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between gap-3 flex-shrink-0"
          style={{ borderBottom: `1px solid ${N200}` }}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
              style={{ background: CORAL }}>
              <Brain className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold" style={{ color: VDK }}>
                Ask Innovatr
              </div>
              <div className="text-xs truncate" style={{ color: N500 }}>
                {systemPromptHint === "insights_query"
                  ? `Gaps · Competitive positioning · Go-to-market · ${contextCount} ${contextCount === 1 ? "source" : "sources"}`
                  : `${contextCount} ${contextCount === 1 ? "source" : "sources"} in context · ${source === "combined" ? "Combined" : source === "research" ? "My studies" : "Reports library"}`
                }
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 flex-shrink-0">
            <RaSourcePills
              trendsOn={trendsOn}           setTrendsOn={setTrendsOn}           trendsCount={trendReports.length}
              studiesOn={studiesOn}         setStudiesOn={setStudiesOn}         studiesCount={studies.length}
              clientReportsOn={clientReportsOn} setClientReportsOn={setClientReportsOn} clientReportsCount={clientReports.length}
              memberDocsOn={memberDocsOn}   setMemberDocsOn={setMemberDocsOn}   memberDocsCount={aiReadyMemberDocs.length}
              showMemberDocs={raStatus?.enableMyDocs !== false}
            />
            {isStreaming && (
              <button
                onClick={() => { abortRef.current?.abort(); setIsStreaming(false); }}
                className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg flex-shrink-0"
                style={{ background: "#FFF0EE", color: CORAL, border: `1px solid ${CORAL}30` }}
                data-testid="ra-stop"
              >
                <RotateCcw className="w-3 h-3" /> Stop
              </button>
            )}
          </div>
        </div>

        {/* Near-limit warning banner */}
        {isNearLimit && raStatus && (
          <div
            className="px-5 py-2.5 flex items-center gap-2 text-xs flex-shrink-0"
            style={{ background: AMBER_LT, borderBottom: `1px solid rgba(184,145,26,0.2)` }}
            data-testid="ra-budget-warning"
          >
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" style={{ color: AMBER_DK }} />
            <span style={{ color: AMBER_DK }}>
              {isQueryMode ? (
                <>
                  <strong>{raStatus.queriesRemaining} {raStatus.queriesRemaining === 1 ? "query" : "queries"} left</strong> this month
                  {" "}({raStatus.queriesUsed} of {raStatus.monthlyQueryBudget} used)
                  {raStatus.raTier ? ` · ${raStatus.raTier} plan` : ""}
                </>
              ) : (
                <>
                  <strong>{raStatus.monthlyTokenBudget - raStatus.tokensUsed > 0
                    ? `${Math.max(0, Math.floor((raStatus.monthlyTokenBudget - raStatus.tokensUsed) / 500))} queries left`
                    : "Budget nearly full"}</strong> — {raStatus.pctUsed}% of monthly budget used
                </>
              )}
            </span>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">

          {/* Empty / starter state */}
          {showStarters && messages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full min-h-[300px] gap-5">
              <div className="text-center">
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto mb-3"
                  style={{ background: `${CORAL}15` }}>
                  <Brain className="w-7 h-7" style={{ color: CORAL }} />
                </div>
                <div className="text-sm font-semibold mb-1" style={{ color: VDK }}>
                  Ask Innovatr
                </div>
                <p className="text-xs max-w-xs text-center" style={{ color: N500 }}>
                  {systemPromptHint === "insights_query"
                    ? "Ask me about gaps, competitive positioning, and go-to-market moves. I'll ground every answer in your study data — scores, verbatims, and all."
                    : "Ask me anything about your research. I'll search across the sources below."
                  }
                </p>
              </div>

              {/* Sources in context */}
              {contextCount > 0 && (
                <div className="w-full max-w-lg rounded-xl p-3" style={{ background: "#F9F9F9", border: `1px solid ${N200}` }}>
                  <div className="text-[10px] font-bold tracking-widest uppercase mb-2" style={{ color: N400 }}>
                    Sources in context
                  </div>
                  <div className="space-y-1.5">
                    {/* Private: studies */}
                    {source !== "trends" && studies.map(s => (
                      <div key={s.id} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <FlaskConical className="w-3 h-3 flex-shrink-0" style={{ color: CORAL }} />
                          <span className="text-xs truncate" style={{ color: VDK }}>{s.title}</span>
                        </div>
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
                          style={{ background: `${CORAL}15`, color: CORAL }}
                        >
                          {s.status}
                        </span>
                      </div>
                    ))}
                    {/* Private: client reports */}
                    {source !== "trends" && clientReports.map(r => (
                      <div key={r.id} className="flex items-center gap-2 min-w-0">
                        <FileText className="w-3 h-3 flex-shrink-0" style={{ color: VIO }} />
                        <span className="text-xs truncate" style={{ color: VDK }}>{r.title}</span>
                      </div>
                    ))}
                    {/* Reports library row */}
                    {source !== "research" && trendReports.length > 0 && (
                      <div className="flex items-center gap-2 min-w-0">
                        <BookOpen className="w-3 h-3 flex-shrink-0" style={{ color: VIO }} />
                        <span className="text-xs" style={{ color: VDK }}>
                          Innovatr reports library
                        </span>
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
                          style={{ background: `${VIO}15`, color: VIO }}
                        >
                          {trendReports.length} reports
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {contextCount === 0 && source === "research" && (
                <div className="w-full max-w-lg rounded-xl p-3 text-center" style={{ background: "#F9F9F9", border: `1px solid ${N200}` }}>
                  <p className="text-xs" style={{ color: N500 }}>No studies or reports yet — launch a brief in the Test phase to get started.</p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full max-w-lg">
                {(systemPromptHint === "insights_query" ? INSIGHTS_QUERY_STARTER_QUESTIONS : STARTER_QUESTIONS).map((q, i) => (
                  <button
                    key={i}
                    onClick={() => void handleSend(q)}
                    className="text-left px-4 py-3 rounded-xl text-xs font-medium transition-colors"
                    style={{ background: VIO_LT, color: VIO, border: `1px solid rgba(85,102,238,0.15)` }}
                    data-testid={`ra-starter-${i}`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Message thread */}
          {messages.map((msg, i) => (
            <MessageBubble
              key={i}
              msg={msg}
              isAdmin={!!user?.isAdmin}
              query={i > 0 && messages[i - 1]?.role === "user" ? messages[i - 1].content : undefined}
            />
          ))}
          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        <div className="p-4 flex-shrink-0" style={{ borderTop: `1px solid ${N200}` }}>
          <div className="flex gap-2">
            <textarea
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              className="flex-1 rounded-xl px-4 py-3 text-sm focus:outline-none resize-none"
              style={{ background: "#F5F5F5", border: `1.5px solid ${N200}`, color: VDK, minHeight: 44, maxHeight: 120 }}
              placeholder={systemPromptHint === "insights_query"
                ? "Ask about gaps, competitive positioning, scores, or go-to-market moves…"
                : "Ask about your research results, gaps, or next moves…"
              }
              data-testid="ra-input"
              onFocus={e => (e.target.style.borderColor = CORAL)}
              onBlur={e => (e.target.style.borderColor = N200)}
              disabled={isStreaming || raStatus?.isEnabled === false}
            />
            <button
              onClick={() => void handleSend()}
              disabled={!input.trim() || isStreaming || raStatus?.isEnabled === false}
              className="w-12 h-12 rounded-xl flex items-center justify-center text-white flex-shrink-0 transition-opacity"
              style={{ background: CORAL, opacity: (!input.trim() || isStreaming || raStatus?.isEnabled === false) ? 0.4 : 1 }}
              data-testid="ra-send"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <button
              onClick={() => setDeepOn(v => !v)}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium transition-colors"
              style={{
                background: deepOn ? "rgba(85,102,238,0.10)" : "transparent",
                color: deepOn ? VIO : N400,
                border: `1px solid ${deepOn ? "rgba(85,102,238,0.22)" : "transparent"}`,
              }}
              data-testid="ra-deep-research-toggle"
              title="Deep Research: slower but more thorough multi-step analysis"
            >
              <Microscope className="w-2.5 h-2.5" />
              Deep Research
            </button>
            <p className="text-[10px]" style={{ color: N400 }}>
              Enter to send · Shift+Enter for new line
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
