import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Send, Info, X, BookOpen, Layers, BookMarked, FileText,
  ChevronDown, ChevronUp, Lightbulb, ListChecks, Quote,
  Clock, ArrowUpRight, Sparkles, ExternalLink, Trash2, Lock,
  Download, Loader2, Microscope, Copy, Check,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import innovatrLogo from "@assets/Innovatr_logo-01_for_light_1774947393282.png";

// ── Design tokens ─────────────────────────────────────────────────────────────
const VDK   = "#1E1B3A";
const VIO   = "#5566EE";
const CORAL = "#E8503A";
const N200  = "#EBEBEB";
const N300  = "#D4CBC2";
const N400  = "#A89078";
const N500  = "#8A7260";

// ── Types ─────────────────────────────────────────────────────────────────────
type Phase = "explore" | "test" | "act" | "dashboard";

interface RaStatus {
  isEnabled: boolean;
  tokensUsed: number;
  monthlyTokenBudget: number;
  estimatedSpendUsd?: number;
  creditMode?: string;
  queriesUsed?: number;
  monthlyQueryBudget?: number;
  queriesRemaining?: number;
  queryPctUsed?: number;
  raTier?: string | null;
  enableMyDocs?: boolean;
  showSpend?: boolean;
  showTokensLeft?: boolean;
  showQueriesLeft?: boolean;
}

interface TrendReport {
  id:            string | number;
  title:         string;
  teaser?:       string;
  description?:  string;
  category:      string;
  industry?:     string;
  industryTag?:  string;
  themeTags?:    string[];
  topics?:       string[];
  slug?:         string;
  coverImageUrl?: string;
  thumbnailUrl?:  string;
  tags?:         string[];
  accessLevel?:  string;
  isFeatured?:   boolean;
}

interface AIFinding {
  text:         string;
  sourceTitle?: string;
  series?:      string;
}

interface MetaPayload {
  findings?:        Array<string | AIFinding>;
  recommendations?: Array<string | { action: string; cta?: string; ctaType?: string }>;
  citations?:       Array<{ type: string; label: string; url?: string }>;
  deepResearch?:    boolean;
}

function findingText(f: string | AIFinding): string {
  return typeof f === "string" ? f : f.text;
}

interface ChatMessage {
  role:       "user" | "ai";
  content:    string;
  streaming?: boolean;
  error?:     string;
  meta?:      MetaPayload;
  usage?: {
    totalTokens:      number;
    promptTokens?:    number;
    completionTokens?: number;
    estimatedCostUsd: number | null;
  } | null;
}

// ── Phase config ──────────────────────────────────────────────────────────────
const NEXT_STEPS_LABEL: Record<Phase, string> = {
  explore:   "Suggested Tests",
  test:      "What to Watch",
  act:       "Next Steps",
  dashboard: "Key Actions",
};

// ── Category use-case descriptions ────────────────────────────────────────────
const CATEGORY_USE_CASE: Record<string, string> = {
  insights: "Use to understand consumer mindsets, sentiment shifts, and what's driving purchase decisions in your category.",
  launch:   "Use to validate product concepts, explore naming and positioning, and de-risk innovation before launch.",
  irl:      "Use to learn how consumers behave in real-world purchase contexts — shelf navigation, in-store triggers, and decision drivers.",
  inside:   "Use to track category health, brand perception, and competitor positioning over time.",
};

function getCategoryUseCase(category: string | undefined): string {
  const key = (category ?? "").toLowerCase().trim().replace("innovatr ", "");
  return CATEGORY_USE_CASE[key] ?? "Use to surface relevant intelligence for your research question.";
}

// ── Suggested prompts per phase × source ─────────────────────────────────────
type SourceKey = "trends" | "research" | "studies" | "combined";

// Generic prompts — shown to all companies by default
const SUGGESTED: Record<Phase, Record<SourceKey, string[]>> = {
  explore: {
    trends:   [
      "What emerging trends in my category haven't been addressed yet?",
      "Are there signals in the market pointing to an underserved consumer segment?",
      "What does the IRL library show about shifting consumer behaviour in my market?",
    ],
    studies:  [
      "Which product categories have the least study coverage in my portfolio?",
      "What patterns keep recurring across my past studies?",
      "Are there consumer segments I've consistently underexplored in my past briefs?",
    ],
    research: [
      "Which categories have the weakest research coverage in my reports?",
      "What patterns keep coming up across my research portfolio?",
      "Are there product areas in my portfolio with no supporting research yet?",
    ],
    combined: [
      "Where do market trends point to gaps that my existing research doesn't cover?",
      "Which category signals haven't been picked up in any of my past studies?",
      "What's the biggest blind spot between the trends library and my research?",
    ],
  },
  test: {
    trends:   [
      "What category benchmarks should my next concept be tested against?",
      "What have IRL reports typically shown about consumer acceptance of new launches?",
      "What's a strong hypothesis worth putting into a Test24 brief right now?",
    ],
    studies:  [
      "How did my most recent Test24 study score on purchase intent and IDEA?",
      "Which concept has scored highest across my study portfolio?",
      "What should my next Test24 brief focus on based on my study results?",
    ],
    research: [
      "How do my most recent reports compare on purchase-intent scores?",
      "What's the top-scoring concept across all my research briefs?",
      "What should my next Test24 brief focus on based on gaps in my research portfolio?",
    ],
    combined: [
      "Am I testing the right hypotheses given what the IRL reports are showing?",
      "How do my Test24 scores compare to category benchmarks?",
      "What's the most important concept still left to validate with consumers?",
    ],
  },
  act: {
    trends:   [
      "Which IRL signals point to the fastest growth opportunity in my category?",
      "What market moves would have the fastest time-to-value for my brand?",
      "Where is the biggest untapped opportunity in category trends we haven't acted on?",
    ],
    studies:  [
      "What do my Test24 results say I should prioritise next?",
      "Which completed study has the highest-priority action for my category?",
      "Where is the biggest performance gap between consumer segments I need to close?",
    ],
    research: [
      "What do my research reports say I should prioritise next?",
      "Which research area has the clearest recommendation I haven't acted on yet?",
      "Where is the biggest purchase-intent gap across my completed research?",
    ],
    combined: [
      "Based on my Test24 results and IRL trends, what's the clearest next move?",
      "Where is the gap between category trends and my current brand positioning?",
      "What should I do in the next 30 days to capitalise on the strongest signal?",
    ],
  },
  dashboard: {
    trends: [
      "What are the most important category signals I should act on this month?",
      "Which trends are accelerating fastest in the IRL library right now?",
      "What consumer shifts should be on my radar right now?",
    ],
    studies: [
      "What's the status of my active Test24 studies?",
      "What have my most recent studies revealed about consumer intent?",
      "Which product category needs the most research attention right now?",
    ],
    research: [
      "What's the status of my current research projects?",
      "What have my most recent reports revealed about my category?",
      "Which product category in my portfolio has the weakest research backing?",
    ],
    combined: [
      "What's the most important insight I should focus on today?",
      "Where is the biggest opportunity based on trends and my research?",
      "What are the key signals across my category right now?",
    ],
  },
};

// Revlon-specific prompts — only shown when the logged-in company is Revlon
const REVLON_SUGGESTED: Record<Phase, Record<SourceKey, string[]>> = {
  explore: {
    trends:   [
      "What hair colour trends are emerging that Revlon hasn't addressed yet?",
      "Are there signals in the cosmetics market pointing to an underserved female segment?",
      "What does the IRL library show about shifting male consumer behaviour in personal care?",
    ],
    studies:  [
      "Which Revlon product categories have the least study coverage in my portfolio?",
      "What patterns keep recurring across my hair colour and cosmetics studies?",
      "Are there consumer segments I've consistently underexplored in my past briefs?",
    ],
    research: [
      "Which Revlon categories have the weakest research coverage in my reports?",
      "What patterns keep coming up across my cosmetics and personal care research?",
      "Are there product areas in my portfolio with no supporting research yet?",
    ],
    combined: [
      "Where do market trends point to gaps that my existing Revlon research doesn't cover?",
      "Which hair colour or cosmetics signals haven't been picked up in any of my past studies?",
      "What's the biggest blind spot between the trends library and my Revlon research?",
    ],
  },
  test: {
    trends:   [
      "What category benchmarks should my next Revlon concept be tested against?",
      "What have IRL reports typically shown about female acceptance of new hair colour launches?",
      "What's a strong Revlon hypothesis worth putting into a Test24 brief right now?",
    ],
    studies:  [
      "How did my most recent Test24 study score on purchase intent and IDEA?",
      "Which Revlon concept has scored highest across my study portfolio?",
      "What should my next Test24 brief focus on — hair colour, cosmetics, or personal care?",
    ],
    research: [
      "How do my most recent Revlon reports compare on purchase-intent scores?",
      "What's the top-scoring concept across all my research briefs?",
      "What should my next Test24 brief focus on based on gaps in my research portfolio?",
    ],
    combined: [
      "Am I testing the right Revlon hypotheses given what the IRL reports are showing?",
      "How do my Test24 scores compare to category benchmarks for hair colour?",
      "What's the most important Revlon concept still left to validate with consumers?",
    ],
  },
  act: {
    trends:   [
      "Which IRL signals point to the fastest growth opportunity in Revlon's hair colour range?",
      "What market moves in cosmetics would have the fastest time-to-value for Revlon?",
      "Where is the biggest untapped opportunity in personal care trends we haven't acted on?",
    ],
    studies:  [
      "What do my Test24 results say I should prioritise in the Revlon portfolio next?",
      "Which completed study has the highest-priority action for the hair colour category?",
      "Where is the biggest performance gap between male and female consumers I need to close?",
    ],
    research: [
      "What do my Revlon research reports say I should prioritise next?",
      "Which research area has the clearest recommendation I haven't acted on yet?",
      "Where is the biggest purchase-intent gap across my completed Revlon research?",
    ],
    combined: [
      "Based on my Test24 results and IRL trends, what's the clearest next move for Revlon?",
      "Where is the gap between category trends and Revlon's current positioning?",
      "What should I do in the next 30 days to capitalise on the strongest Revlon signal?",
    ],
  },
  dashboard: {
    trends: [
      "What are the most important beauty and personal care signals Revlon should act on this month?",
      "Which hair colour or cosmetics trends are accelerating fastest in the IRL library?",
      "What consumer shifts in the male segment should be on Revlon's radar right now?",
    ],
    studies: [
      "What's the status of my active Revlon Test24 studies?",
      "What have my most recent studies revealed about hair colour consumer intent?",
      "Which Revlon product category needs the most research attention right now?",
    ],
    research: [
      "What's the status of my current Revlon research projects?",
      "What have my most recent Revlon reports revealed about the cosmetics category?",
      "Which product category in the Revlon portfolio has the weakest research backing?",
    ],
    combined: [
      "What's the most important Revlon insight I should focus on today?",
      "Where is the biggest opportunity for Revlon based on trends and my research?",
      "What are the key signals across hair colour, cosmetics, and personal care right now?",
    ],
  },
};

// ── Source pills ──────────────────────────────────────────────────────────────
const PILLS = [
  { key: "trends"   as const, label: "Trend Library", Icon: BookOpen   },
  { key: "research" as const, label: "My Research",   Icon: BookMarked },
  { key: "docs"     as const, label: "My Documents",  Icon: FileText   },
  { key: "deep"     as const, label: "Deep Research", Icon: Layers     },
] as const;
type PillKey = (typeof PILLS)[number]["key"];

// Short description shown below active source pills
const PILL_DESC: Record<PillKey, string> = {
  trends:   "IRL, Insights & Launch trend reports",
  research: "Your research docs & past studies",
  docs:     "Your uploaded documents & files",
  deep:     "Broad market knowledge beyond your library",
};

// Deep Research is an add-on flag — sources are determined by trendsOn/studiesOn.
// When only deepOn (no other source), default to "combined" so server has data to search.
function deriveSource(t: boolean, s: boolean): SourceKey {
  if (t && s) return "combined";
  if (s)      return "studies";
  if (t)      return "trends";
  return "combined"; // deep-only → search everything
}

// ── SSE parsing ───────────────────────────────────────────────────────────────
interface SSEToken { type: "token"; text: string }
interface SSEDone  { type: "done" }
interface SSEError { type: "error"; message: string }
interface SSEMeta  extends MetaPayload { type: "meta" }
type SSEEvent = SSEToken | SSEDone | SSEError | SSEMeta;

function parseSSE(raw: string): SSEEvent | null {
  try {
    const p = JSON.parse(raw) as unknown;
    if (p && typeof p === "object" && "type" in p) return p as SSEEvent;
  } catch { /* skip */ }
  return null;
}

// ── Thinking indicator (mirrors RA) ──────────────────────────────────────────
const THINKING_PHASES = [
  "Scanning the trend library…",
  "Reading your research…",
  "Connecting the dots…",
  "Synthesising insights…",
  "Almost there…",
];

function ThinkingIndicator({ color }: { color: string }) {
  const [idx, setIdx]         = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const iv = setInterval(() => {
      setVisible(false);
      setTimeout(() => { setIdx(i => (i + 1) % THINKING_PHASES.length); setVisible(true); }, 220);
    }, 1700);
    return () => clearInterval(iv);
  }, []);

  return (
    <div className="flex flex-col gap-2 py-1">
      <div className="flex items-center gap-1.5">
        {[0, 1, 2].map(i => (
          <span
            key={i}
            className="inline-block w-1.5 h-1.5 rounded-full animate-bounce"
            style={{
              background: i === 1 ? color : CORAL,
              opacity: i === 1 ? 0.65 : 1,
              animationDelay: `${i * 150}ms`,
              animationDuration: "850ms",
            }}
          />
        ))}
      </div>
      <span
        className="text-[11px] transition-opacity duration-200"
        style={{ color: N400, opacity: visible ? 1 : 0 }}
      >
        {THINKING_PHASES[idx]}
      </span>
    </div>
  );
}

// ── Category colour chips ─────────────────────────────────────────────────────
const CAT_COLORS: Record<string, { bg: string; text: string }> = {
  insights: { bg: "#EEF0FE", text: "#5566EE" },
  launch:   { bg: "#FFF3E0", text: "#C2410C" },
  inside:   { bg: "#F3E8FF", text: "#7C3AED" },
  irl:      { bg: "#FFF1F2", text: "#E11D48" },
};
function catChip(category: string | undefined) {
  const key = (category ?? "").toLowerCase().trim().replace("innovatr ", "");
  return CAT_COLORS[key] ?? { bg: "#F5F5F5", text: "#6B7280" };
}

// ── CTA navigation map ────────────────────────────────────────────────────────
const CTA_ROUTES: Record<string, string> = {
  explore:      "/portal/explore",
  test:         "/portal/test",
  act:          "/portal/act",
  launch_brief: "/portal/launch",
  view_report:  "/portal/insights",
  upload:       "/portal/launch",
  contact:      "/portal/act?tab=planning",
  credits:      "/portal/billing",
  deals:        "/portal/deals",
};

// ── Area label helpers (shared with ConversationsPage) ────────────────────────
export function getAreaLabel(sources: string): string {
  const map: Record<string, string> = {
    ask_explore:   "Explore",
    ask_test:      "Test",
    ask_act:       "Act",
    ask_dashboard: "Dashboard",
    ask_combined:  "Ask Innovatr",
  };
  return map[sources] ?? sources.replace("ask_", "");
}

export function getAreaColors(sources: string): { bg: string; text: string } {
  const map: Record<string, { bg: string; text: string }> = {
    ask_explore:   { bg: "#EEF0FE", text: "#5566EE" },
    ask_test:      { bg: "#E6F7EF", text: "#2A9E5C" },
    ask_act:       { bg: "#FEF0EE", text: "#E8503A" },
    ask_dashboard: { bg: "#F3E8FF", text: "#7C3AED" },
    ask_combined:  { bg: "#F5F5F5", text: "#6B7280" },
  };
  return map[sources] ?? { bg: "#F5F5F5", text: "#6B7280" };
}

export function getAreaPath(sources: string): string {
  const map: Record<string, string> = {
    ask_explore:   "/portal/explore",
    ask_test:      "/portal/test",
    ask_act:       "/portal/act",
    ask_dashboard: "/portal/dashboard",
    ask_combined:  "/portal/ask",
  };
  return map[sources] ?? "/portal";
}

// ── Ask thread (DB-backed conversation history) ───────────────────────────────
export interface AskThread {
  id:               string;
  userId:           string;
  title:            string | null;
  preview:          string | null;
  sources:          string;
  createdAt:        string;
  updatedAt:        string;
  userName?:        string | null;
  hasDeepResearch?: boolean;
}

// ── PDF download button (per completed AI message) ────────────────────────────
function AskPdfDownloadButton({ msg, query }: { msg: ChatMessage; query: string }) {
  const [busy, setBusy] = useState(false);
  const meta = msg.meta;
  if (!meta) return null;

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { downloadAiPdf } = await import("@/lib/downloadAiPdf");
      await downloadAiPdf({
        query,
        summary: msg.content,
        findings: (meta.findings ?? []).map(f =>
          typeof f === "string"
            ? { text: f }
            : { text: f.text, sourceTitle: f.sourceTitle, series: f.series }
        ),
        recommendations: (meta.recommendations ?? []).map(r =>
          typeof r === "string" ? r : { action: r.action }
        ),
        citations: (meta.citations ?? []).map(c => ({
          title: (c as any).label ?? (c as any).title ?? "Source",
          series: (c as any).type ?? (c as any).series,
          excerpt: (c as any).excerpt,
          url:   (c as any).url,
        })),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      title="Download as PDF"
      data-testid="ask-pdf-download"
      className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-full transition-opacity"
      style={{
        background: "#3A2FBF14",
        color: "#3A2FBF",
        border: "1px solid #3A2FBF25",
        opacity: busy ? 0.6 : 1,
        cursor: busy ? "not-allowed" : "pointer",
      }}
    >
      {busy
        ? <Loader2 className="w-2.5 h-2.5 animate-spin" />
        : <Download className="w-2.5 h-2.5" />}
      {busy ? "Generating…" : "Download PDF"}
    </button>
  );
}

// ── Copy-to-clipboard button (per completed AI message) ───────────────────────
function buildCopyText(msg: ChatMessage): string {
  const meta = msg.meta;
  const lines: string[] = [];

  lines.push(msg.content.trim());

  const findings = meta?.findings ?? [];
  if (findings.length > 0) {
    lines.push("");
    lines.push("Key findings:");
    for (const f of findings) {
      const text  = typeof f === "string" ? f : (f as any).text ?? "";
      const src   = typeof f !== "string" ? ((f as any).sourceTitle ?? "") : "";
      const series = typeof f !== "string" ? ((f as any).series ?? "") : "";
      const suffix = [src, series].filter(Boolean).join(" — ");
      lines.push(`• ${text}${suffix ? ` (${suffix})` : ""}`);
    }
  }

  const citations = meta?.citations ?? [];
  if (citations.length > 0) {
    lines.push("");
    lines.push("Sources:");
    for (const c of citations) {
      const title  = (c as any).label ?? (c as any).title ?? "Source";
      const series = (c as any).type  ?? (c as any).series ?? "";
      lines.push(`• ${title}${series ? ` — ${series}` : ""}`);
    }
  }

  if (meta?.deepResearch) {
    lines.push("");
    lines.push("(Generated via Deep Research — cross-referenced multiple reports)");
  }

  return lines.join("\n");
}

function AskCopyButton({ msg }: { msg: ChatMessage }) {
  const [copied, setCopied] = useState(false);
  const meta = msg.meta;
  if (!meta) return null;

  const handleClick = async () => {
    if (copied) return;
    try {
      await navigator.clipboard.writeText(buildCopyText(msg));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable — silently ignore
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title="Copy answer to clipboard"
      data-testid="ask-copy-answer"
      className="flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-full transition-opacity"
      style={{
        background: copied ? "#16A34A14" : "#3A2FBF14",
        color:      copied ? "#16A34A"   : "#3A2FBF",
        border:     `1px solid ${copied ? "#16A34A25" : "#3A2FBF25"}`,
        cursor: "pointer",
      }}
    >
      {copied
        ? <Check className="w-2.5 h-2.5" />
        : <Copy  className="w-2.5 h-2.5" />}
      {copied ? "Copied!" : "Copy"}
    </button>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────
interface Props {
  phase:         Phase;
  placeholder?:  string;
  infoText?:     string;
  accentColor?:  string;
  testIdPrefix?: string;
}

export function AskInnovatrBar({
  phase,
  placeholder  = "Ask anything about your research…",
  infoText,
  accentColor  = VIO,
  testIdPrefix = "ask-innovatr",
}: Props) {
  // ── Source toggle state (smart defaults per phase) ───────────────────────
  const [trendsOn,        setTrendsOn]        = useState(phase !== "test");
  const [studiesOn,       setStudiesOn]       = useState(phase !== "explore" && phase !== "dashboard");
  const [reportsOn,       setReportsOn]       = useState(true);
  const [docsOn,          setDocsOn]          = useState(false);
  // Deep Research is fully independent — can be toggled alone or combined with other pills
  const [deepOn, setDeepOn] = useState(false);

  const [location, navigate] = useLocation();

  const [showSuggest,         setShowSuggest]         = useState(false);
  const [showTrendList,       setShowTrendList]       = useState(false);
  const [showDataManagerList, setShowDataManagerList] = useState(false);
  const [showStudyDmList,     setShowStudyDmList]     = useState(false);
  const [showMyDocsList,      setShowMyDocsList]      = useState(false);
  const [expandedReportId,    setExpandedReportId]    = useState<string | null>(null);
  const [expandedDmDocId,     setExpandedDmDocId]     = useState<string | null>(null);
  const [expandedMyDocId,     setExpandedMyDocId]     = useState<string | null>(null);
  const [selectedTrendIds,    setSelectedTrendIds]    = useState<Set<string>>(new Set());
  const [selectedDmDocIds,       setSelectedDmDocIds]       = useState<Set<string>>(new Set());
  const [selectedMyDocIds,       setSelectedMyDocIds]       = useState<Set<string>>(new Set());
  const [autoSelected,           setAutoSelected]           = useState(false);
  const [autoDmSelected,         setAutoDmSelected]         = useState(false);
  const [autoMyDocsSelected,     setAutoMyDocsSelected]     = useState(false);
  // Trends Library filters
  const [trendFilterRecommended, setTrendFilterRecommended] = useState(false);
  const [trendFilterIndustry,    setTrendFilterIndustry]    = useState<string | null>(null);
  const [trendFilterCategory,    setTrendFilterCategory]    = useState<string | null>(null);
  const [input,              setInput]              = useState("");
  const [messages,           setMessages]           = useState<ChatMessage[]>([]);
  const [expanded,           setExpanded]           = useState(false);
  const [isPending,          setIsPending]          = useState(false);
  const [showHistory,        setShowHistory]        = useState(false);
  const [activeThreadId,     setActiveThreadId]     = useState<string | null>(null);

  const textareaRef         = useRef<HTMLTextAreaElement>(null);
  const abortRef            = useRef<AbortController | null>(null);
  const containerRef        = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const latestUserMsgRef    = useRef<HTMLDivElement>(null);
  const queryClient  = useQueryClient();
  const { user, activeCompany } = useAuth();

  // Use activeCompany.id when available (covers admin view-as mode correctly)
  const effectiveCompanyId = activeCompany?.id ?? user?.companyId;

  // ── Data fetches ─────────────────────────────────────────────────────────
  const { data: raStatus } = useQuery<RaStatus>({
    queryKey: ["/api/member/ra/status", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/ra/status", { credentials: "include" });
      if (!r.ok) throw new Error("unavailable");
      return r.json() as Promise<RaStatus>;
    },
    staleTime: 30_000,
  });

  const { data: trendReports = [] } = useQuery<TrendReport[]>({
    queryKey: ["/api/reports"],
    queryFn: async () => {
      const r = await fetch("/api/reports");
      if (!r.ok) throw new Error("failed");
      return r.json() as Promise<TrendReport[]>;
    },
    staleTime: 60_000,
  });

  const { data: myStudies = [] } = useQuery<{ id: string }[]>({
    queryKey: ["/api/member/studies", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/studies", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<{ id: string }[]>;
    },
    staleTime: 60_000,
  });

  const { data: company } = useQuery<{ industry?: string; name?: string }>({
    queryKey: ["/api/member/company", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/company", { credentials: "include" });
      if (!r.ok) return {};
      return r.json() as Promise<{ industry?: string; name?: string }>;
    },
    staleTime: 30_000,
  });

  // AI-ready Data Manager trend docs available to this user
  interface DmDoc { id: string; originalName: string; friendlyName?: string | null; docType: string; reportCategory?: string | null; fileType: string; aiSummary?: string | null; aiTags?: string[] | null; aiIndustry?: string | null }
  const { data: dmDocs = [] } = useQuery<DmDoc[]>({
    queryKey: ["/api/member/data-manager/docs", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/data-manager/docs", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<DmDoc[]>;
    },
    staleTime: 60_000,
  });

  // Links map: docId → array of linked docIds. Used to auto-expand selections.
  const { data: dmDocLinksMap = {} } = useQuery<Record<string, string[]>>({
    queryKey: ["/api/member/data-manager/links", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/data-manager/links", { credentials: "include" });
      if (!r.ok) return {};
      return r.json() as Promise<Record<string, string[]>>;
    },
    staleTime: 60_000,
  });
  // DM docs with docType "trend" go into the Trends Library section.
  // DM docs with docType "client" go into the My Research section.
  // DM docs with docType "study" go into the My Studies section.
  const trendTypeDmDocs = dmDocs.filter(d => d.docType === "trend");
  const clientDmDocs    = dmDocs.filter(d => d.docType === "client");
  const studyDmDocs     = dmDocs.filter(d => d.docType === "study");
  // Keep legacy alias so auto-select and context-building code keeps working unchanged
  const trendDmDocs = dmDocs;

  // Member-uploaded documents (from the member documents table, separate from DM docs)
  interface MemberDoc { id: string; title: string; filename: string; aiSummary?: string | null; aiTags?: string[] | null; status: string; isAiReady: boolean; mimeType: string }
  const { data: myDocs = [] } = useQuery<MemberDoc[]>({
    queryKey: ["/api/member/documents", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/documents", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<MemberDoc[]>;
    },
    staleTime: 60_000,
  });
  const myAiDocs = myDocs.filter(d => d.isAiReady);

  const { data: askThreads = [], refetch: refetchAskThreads } = useQuery<AskThread[]>({
    queryKey: ["/api/member/ask/threads/all", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/ask/threads/all", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<AskThread[]>;
    },
    staleTime: 60_000,
  });

  // ── Auto-select all reports on load ──────────────────────────────────────
  useEffect(() => {
    if (autoSelected || trendReports.length === 0) return;
    setAutoSelected(true);
    setSelectedTrendIds(new Set(trendReports.map(r => String(r.id))));
  }, [trendReports, autoSelected]);

  // ── Auto-select all Knowledge Base docs on load ───────────────────────────
  useEffect(() => {
    if (autoDmSelected || trendDmDocs.length === 0) return;
    setAutoDmSelected(true);
    setSelectedDmDocIds(new Set(trendDmDocs.map(d => d.id)));
  }, [trendDmDocs, autoDmSelected]);

  // ── Auto-select all AI-ready member docs on load ──────────────────────────
  useEffect(() => {
    if (autoMyDocsSelected || myAiDocs.length === 0) return;
    setAutoMyDocsSelected(true);
    setSelectedMyDocIds(new Set(myAiDocs.map(d => d.id)));
  }, [myAiDocs, autoMyDocsSelected]);

  // ── Derived ───────────────────────────────────────────────────────────────
  const researchOn   = studiesOn || reportsOn;
  const sources      = deriveSource(trendsOn, studiesOn);
  const noneSelected = !trendsOn && !researchOn && !deepOn && !docsOn;
  // True when My Research is the only active source but contains no documents
  const emptyReportSource = researchOn && !trendsOn && !docsOn &&
    clientDmDocs.length === 0 && studyDmDocs.length === 0;
  const tokensLeft   = raStatus ? Math.max(0, raStatus.monthlyTokenBudget - raStatus.tokensUsed) : null;
  const tokenColor   = tokensLeft === null ? N400 : tokensLeft < 5000 ? CORAL : tokensLeft < 20000 ? "#B8911A" : N400;
  const hasMessages  = messages.length > 0;
  const isRevlon     = company?.name?.toLowerCase().includes("revlon") ?? false;
  const prompts      = (isRevlon ? REVLON_SUGGESTED : SUGGESTED)[phase][sources];
  const defaultInfo  = `Ask Innovatr is phase-aware. In ${phase === "dashboard" ? "Dashboard" : phase.charAt(0).toUpperCase() + phase.slice(1)} it focuses on ${
    phase === "explore"   ? "discovery — what to test" :
    phase === "test"      ? "interpretation — what your results mean" :
    phase === "dashboard" ? "overview — what matters most right now" :
    "action — what to do next"
  }. Toggle sources above to control which library is searched. Deep Research adds general market knowledge on top of any selected sources.`;

  // ── URL param thread resumption — reactive to location changes ───────────
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const threadParam = params.get("thread");
    if (!threadParam) return;
    // Remove only the thread param, preserve any other search params
    params.delete("thread");
    const remaining = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (remaining ? `?${remaining}` : ""));
    (async () => {
      try {
        const r = await fetch(`/api/member/ask/threads/${threadParam}/messages`, { credentials: "include" });
        if (!r.ok) return;
        const dbMsgs = await r.json() as { role: string; content: string; meta?: string | null }[];
        const restored: ChatMessage[] = dbMsgs
          .filter(m => m.role === "user" || m.role === "ai")
          .map(m => {
            let meta: ChatMessage["meta"];
            if (m.meta) { try { meta = JSON.parse(m.meta) as ChatMessage["meta"]; } catch { /* skip */ } }
            return { role: m.role as "user" | "ai", content: m.content, meta };
          });
        if (restored.length > 0) {
          setMessages(restored);
          setActiveThreadId(threadParam);
          setExpanded(true);
        }
      } catch { /* non-fatal */ }
    })();
  }, [location]); // re-run when route changes so ?thread= is caught after navigating

  // ── Sync activeThreadId to URL so back-navigation preserves context ───────
  useEffect(() => {
    const currentParams = new URLSearchParams(window.location.search);
    if (activeThreadId) {
      currentParams.set("thread", activeThreadId);
      window.history.replaceState({}, "", `${window.location.pathname}?${currentParams.toString()}`);
    } else {
      currentParams.delete("thread");
      const remaining = currentParams.toString();
      window.history.replaceState({}, "", window.location.pathname + (remaining ? `?${remaining}` : ""));
    }
  }, [activeThreadId]);

  // ── Scroll to top of latest response when a new query starts ─────────────
  // When isPending flips to true the new user message + empty AI reply have
  // already been added to `messages`.  We want the user message to sit at the
  // top of the scroll area so the AI answer streams into view below it.
  useEffect(() => {
    if (!isPending) return;
    const el        = latestUserMsgRef.current;
    const container = messagesContainerRef.current;
    if (!el || !container) return;
    const elTop        = el.getBoundingClientRect().top;
    const containerTop = container.getBoundingClientRect().top;
    container.scrollTop = container.scrollTop + (elTop - containerTop);
  }, [isPending]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Cleanup ───────────────────────────────────────────────────────────────
  useEffect(() => { return () => { abortRef.current?.abort(); }; }, []);

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, []);

  // ── Pill toggle — Deep Research is fully independent ──────────────────────
  const togglePill = (key: PillKey) => {
    if (key === "trends") setTrendsOn(p => !p);
    if (key === "research") {
      const next = !(studiesOn || reportsOn);
      setStudiesOn(next);
      setReportsOn(next);
    }
    if (key === "docs") setDocsOn(p => !p);
    if (key === "deep") {
      const next = !deepOn;
      setDeepOn(next);
      if (next && !trendsOn && !studiesOn && !reportsOn && !docsOn) {
        setTrendsOn(true);
      }
    }
  };

  // ── Send ──────────────────────────────────────────────────────────────────
  const handleSend = useCallback(async (overrideText?: string) => {
    const q = (overrideText ?? input).trim();
    if (!q || isPending || noneSelected || emptyReportSource) return;

    setInput("");
    setShowSuggest(false);
    setShowTrendList(false);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setExpanded(true);

    const userMsg: ChatMessage = { role: "user", content: q };
    const aiMsg:   ChatMessage = { role: "ai",   content: "", streaming: true };
    setMessages(prev => [...prev, userMsg, aiMsg]);
    setIsPending(true);

    containerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const history = messages
      .filter(m => !m.streaming)
      .map(m => ({ role: m.role, content: m.content.slice(0, 8000) }));

    try {
      const res = await fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          query: q,
          sources,
          history,
          phase,
          deepResearch: deepOn,
          ...(!trendsOn && { skipTrends: true }),
          ...(!reportsOn && { skipKnowledgeBase: true }),
          // Only send a reportFilter when Trends is ON and the user has
          // deselected at least one report (otherwise let the server return all).
          ...(trendsOn && selectedTrendIds.size > 0 && selectedTrendIds.size < trendReports.length && {
            reportFilter: Array.from(selectedTrendIds)
              .map(id => trendReports.find(r => String(r.id) === id)?.title)
              .filter(Boolean) as string[],
          }),
          ...(reportsOn && selectedDmDocIds.size > 0 && {
            dataManagerDocIds: Array.from(selectedDmDocIds),
          }),
          ...(docsOn && selectedMyDocIds.size > 0 && {
            memberDocIds: Array.from(selectedMyDocIds),
          }),
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errJson: Record<string, unknown> = await res.json().catch(() => ({}));
        const code = errJson.code as string | undefined;
        if (code === "RA_QUERY_LIMIT_REACHED") {
          setMessages(prev => prev.slice(0, -1));
          toast({
            title: "Query limit reached",
            description: (errJson.error as string) ?? "You've used all your AI queries this month. Upgrade your plan to continue.",
            variant: "destructive",
          });
          setIsStreaming(false);
          return;
        }
        if (code === "RA_LIMIT_REACHED") {
          setMessages(prev => prev.slice(0, -1));
          toast({ title: "Monthly limit reached", description: "Your AI token budget is exhausted. Contact your account manager.", variant: "destructive" });
          setIsStreaming(false);
          return;
        }
        const errMsg = typeof errJson.error === "string" ? errJson.error : `Request failed (${res.status})`;
        throw new Error(errMsg);
      }

      const reader  = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accContent = "";
      let accMeta: { findings?: unknown[]; recommendations?: unknown[]; citations?: unknown[]; deepResearch?: boolean } | undefined;
      let hadError = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data: ")) continue;
          const event = parseSSE(line.slice("data: ".length));
          if (!event) continue;

          if (event.type === "token") {
            const t = event.text;
            accContent += t;
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, content: last.content + t };
              return copy;
            });
          } else if (event.type === "meta") {
            const { findings, recommendations, citations, deepResearch } = event;
            accMeta = { findings, recommendations, citations, deepResearch };
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, meta: { findings, recommendations, citations, deepResearch } };
              return copy;
            });
          } else if (event.type === "error") {
            hadError = true;
            const m = event.message;
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, streaming: false, error: m };
              return copy;
            });
          } else if (event.type === "done") {
            const usagePayload = event.usage ?? null;
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, streaming: false, usage: usagePayload };
              return copy;
            });
          }
        }
      }

      setMessages(prev => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last?.role === "ai" && last.streaming) copy[copy.length - 1] = { ...last, streaming: false };
        return copy;
      });

      // ── Persist conversation to DB (fire-and-forget) ────────────────────────
      if (accContent && !hadError) {
        void (async () => {
          try {
            let threadId = activeThreadId;
            if (!threadId) {
              const preview = q.slice(0, 72) + (q.length > 72 ? "…" : "");
              const ct = await fetch("/api/member/ask/threads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ phase, title: preview }),
              });
              if (ct.ok) {
                const created = await ct.json() as AskThread;
                threadId = created.id;
                setActiveThreadId(threadId);
              }
            }
            if (threadId) {
              await fetch(`/api/member/ask/threads/${threadId}/messages`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({
                  messages: [
                    { role: "user", content: q },
                    { role: "ai",   content: accContent, meta: accMeta ? JSON.stringify(accMeta) : null },
                  ],
                }),
              });
              void refetchAskThreads();
            }
          } catch { /* non-fatal */ }
        })();
      }

      // Delay slightly so the server's fire-and-forget counter increment has time to persist
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["/api/member/ra/status"] });
      }, 800);
    } catch (e: unknown) {
      if (e instanceof Error && e.name === "AbortError") return;
      const rawMsg = e instanceof Error ? e.message : "Something went wrong.";
      // Safari says "Load failed", Chrome says "Failed to fetch" for network-level errors
      const isNetworkError = rawMsg === "Load failed" || rawMsg === "Failed to fetch" || rawMsg.startsWith("NetworkError");
      const msg = isNetworkError ? "Connection lost — please try again." : rawMsg;
      setMessages(prev => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last?.role === "ai") copy[copy.length - 1] = { ...last, streaming: false, error: msg };
        return copy;
      });
    } finally {
      setIsPending(false);
    }
  }, [input, isPending, noneSelected, sources, phase, deepOn, messages, queryClient, selectedTrendIds, trendReports, activeThreadId, refetchAskThreads]);

  const handleClear = () => {
    abortRef.current?.abort();
    setActiveThreadId(null);
    setMessages([]);
    setExpanded(false);
    setShowTrendList(false);
    setShowDataManagerList(false);
    setShowStudyDmList(false);
    setShowMyDocsList(false);
    setDocsOn(false);
    setSelectedTrendIds(new Set());
    setSelectedDmDocIds(new Set());
    setSelectedMyDocIds(new Set());
    setAutoSelected(false);
    setAutoDmSelected(false);
    setAutoMyDocsSelected(false);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  // ── Count badges ──────────────────────────────────────────────────────────
  const pillCount = (key: PillKey): string | null => {
    const totalTrends = trendReports.length + trendTypeDmDocs.length;
    if (key === "trends")   return totalTrends > 0 ? String(totalTrends) : null;
    if (key === "research") {
      const total = myStudies.length + clientDmDocs.length + studyDmDocs.length;
      return total > 0 ? String(total) : null;
    }
    if (key === "docs") {
      return myAiDocs.length > 0 ? String(myAiDocs.length) : null;
    }
    return null;
  };

  // ── "Recommended" fuzzy matching ────────────────────────────────────────────
  // Returns true when a report is a good fit for the company's industry/context.
  // Falls back to isFeatured when no company industry is set.
  function isRecommended(report: TrendReport): boolean {
    // Fallback: if no company industry, surface featured reports
    const ci = (company?.industry ?? "").toLowerCase().trim();
    if (!ci) return !!report.isFeatured;

    // Tokenise company industry into meaningful words (min 3 chars)
    const ciWords = ci.split(/[\s,/&]+/).filter(w => w.length >= 3);

    // Helper: does a corpus string contain any of the company words?
    const hits = (corpus: string) => ciWords.some(w => corpus.includes(w));

    // 1. Direct industry field
    if (hits((report.industry ?? "").toLowerCase())) return true;
    // 2. industryTag (e.g. "FMCG", "Retail", "Finance")
    if (hits((report.industryTag ?? "").toLowerCase())) return true;
    // 3. themeTags array (e.g. ["consumer goods", "beauty"])
    if ((report.themeTags ?? []).some(t => hits(t.toLowerCase()))) return true;
    // 4. topics array (e.g. ["Gen Z", "South Africa"])
    if ((report.topics ?? []).some(t => hits(t.toLowerCase()))) return true;
    // 5. tags (legacy field, might be populated differently)
    if ((report.tags ?? []).some(t => hits(t.toLowerCase()))) return true;

    return false;
  }

  function isDmRecommended(doc: DmDoc): boolean {
    const ci = (company?.industry ?? "").toLowerCase().trim();
    if (!ci) return false;
    const ciWords = ci.split(/[\s,/&]+/).filter(w => w.length >= 3);
    const hits = (corpus: string) => ciWords.some(w => corpus.includes(w));
    if (hits((doc.aiIndustry ?? "").toLowerCase())) return true;
    if ((doc.aiTags ?? []).some(t => hits(t.toLowerCase()))) return true;
    return false;
  }
  const pillActive = (key: PillKey) =>
    key === "trends" ? trendsOn : key === "research" ? researchOn : key === "docs" ? docsOn : deepOn;

  // ── Trend reports list ────────────────────────────────────────────────────
  function renderTrendList() {
    const totalCount = trendReports.length + trendTypeDmDocs.length;
    const selCount   = selectedTrendIds.size;
    // Also count any trend-type DM docs that are selected
    const selDmTrendCount = trendTypeDmDocs.filter(d => selectedDmDocIds.has(d.id)).length;
    const totalSelCount   = selCount + selDmTrendCount;
    const RECO_COLOR = "#16a34a"; // green for recommended badge

    return (
      <div style={{ borderTop: `1px solid ${N200}` }}>
        {/* Header row */}
        <button
          onClick={() => setShowTrendList(s => !s)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-left transition-colors"
          style={{ background: accentColor + "06" }}
          data-testid={`${testIdPrefix}-trend-list-toggle`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: accentColor }}>
              Trends Library — {totalCount} report{totalCount !== 1 ? "s" : ""}
            </span>
            {totalSelCount > 0 && (
              <span
                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                style={{ background: accentColor, color: "#fff" }}
              >
                {totalSelCount} added
              </span>
            )}
            {trendReports.length > 0 && selCount < trendReports.length && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedTrendIds(new Set(trendReports.map(r => String(r.id)))); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: accentColor + "20", color: accentColor }}
                data-testid={`${testIdPrefix}-trend-select-all`}
              >
                Select all
              </button>
            )}
            {totalSelCount > 0 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedTrendIds(new Set());
                  // Also deselect any trend-type DM docs
                  setSelectedDmDocIds(prev => {
                    const next = new Set(prev);
                    trendTypeDmDocs.forEach(d => next.delete(d.id));
                    return next;
                  });
                }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: accentColor + "20", color: accentColor }}
                data-testid={`${testIdPrefix}-trend-deselect-all`}
              >
                Deselect all
              </button>
            )}
          </div>
          {showTrendList
            ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: accentColor }} />
            : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: accentColor }} />
          }
        </button>

        {/* Expandable list */}
        {showTrendList && (() => {
          // ── Compute unique industries for filter pill row ──
          const uniqueIndustries = Array.from(new Set(
            trendReports
              .map(r => r.industryTag ?? r.industry)
              .filter((x): x is string => !!x)
          )).sort();
          const CATEGORIES = ["IRL", "Insights", "Launch", "Inside"];

          // ── Apply active filters ──
          const filteredTrendReports = trendReports.filter(r => {
            if (trendFilterRecommended && !isRecommended(r)) return false;
            if (trendFilterIndustry) {
              const ri = (r.industryTag ?? r.industry ?? "").toLowerCase();
              if (ri !== trendFilterIndustry.toLowerCase()) return false;
            }
            if (trendFilterCategory && r.category?.toLowerCase() !== trendFilterCategory.toLowerCase()) return false;
            return true;
          });
          const filteredTrendDmDocs = trendTypeDmDocs.filter(d => {
            if (trendFilterRecommended && !isDmRecommended(d)) return false;
            if (trendFilterCategory && d.reportCategory?.toLowerCase() !== trendFilterCategory.toLowerCase()) return false;
            return true;
          });
          const filteredTotal = filteredTrendReports.length + filteredTrendDmDocs.length;
          const hasAnyFilter = trendFilterRecommended || !!trendFilterIndustry || !!trendFilterCategory;

          const chipBase = (active: boolean) => ({
            padding: "1px 7px",
            borderRadius: 999,
            fontSize: 9,
            fontWeight: 700,
            cursor: "pointer",
            border: `1px solid ${active ? accentColor : N200}`,
            background: active ? accentColor : "transparent",
            color: active ? "#fff" : N500,
            textTransform: "uppercase" as const,
            letterSpacing: "0.05em",
            lineHeight: "1.6",
          });

          return (
            <>
              {/* Filter chips row */}
              <div
                className="flex items-center gap-1.5 px-3 py-2 flex-wrap"
                style={{ borderTop: `1px solid ${N200}`, background: accentColor + "04" }}
              >
                <span className="text-[9px] font-semibold uppercase tracking-widest flex-shrink-0" style={{ color: N400 }}>Filter:</span>
                <button
                  onClick={() => setTrendFilterRecommended(p => !p)}
                  style={chipBase(trendFilterRecommended)}
                  data-testid={`${testIdPrefix}-filter-recommended`}
                >
                  Recommended
                </button>
                {CATEGORIES.map(cat => (
                  <button
                    key={cat}
                    onClick={() => setTrendFilterCategory(p => p?.toLowerCase() === cat.toLowerCase() ? null : cat)}
                    style={chipBase(trendFilterCategory?.toLowerCase() === cat.toLowerCase())}
                    data-testid={`${testIdPrefix}-filter-cat-${cat.toLowerCase()}`}
                  >
                    {cat}
                  </button>
                ))}
                {uniqueIndustries.slice(0, 6).map(ind => (
                  <button
                    key={ind}
                    onClick={() => setTrendFilterIndustry(p => p?.toLowerCase() === ind.toLowerCase() ? null : ind)}
                    style={chipBase(trendFilterIndustry?.toLowerCase() === ind.toLowerCase())}
                    data-testid={`${testIdPrefix}-filter-ind-${ind.toLowerCase()}`}
                  >
                    {ind}
                  </button>
                ))}
                {hasAnyFilter && (
                  <button
                    onClick={() => { setTrendFilterRecommended(false); setTrendFilterIndustry(null); setTrendFilterCategory(null); }}
                    style={{ ...chipBase(false), color: CORAL, borderColor: CORAL + "50" }}
                    data-testid={`${testIdPrefix}-filter-clear`}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto" style={{ borderTop: `1px solid ${N200}` }}>
                {filteredTotal === 0 ? (
                  <p className="text-xs px-4 py-3" style={{ color: N400 }}>
                    {hasAnyFilter ? "No reports match the selected filters." : "No trend reports available."}
                  </p>
                ) : (
                  <>
                    {filteredTrendReports.map(report => {
                  const rid        = String(report.id);
                  const isOpen     = expandedReportId === rid;
                  const isSelected = selectedTrendIds.has(rid);
                  const chip       = catChip(report.category);
                  const teaser     = report.teaser ?? report.description ?? "";
                  const recommended = isRecommended(report);

                  return (
                    <div key={rid} style={{ borderBottom: `1px solid ${N200}` }}>
                      {/* Row */}
                      <div
                        className="flex items-center gap-2 px-4 py-2"
                        style={{ background: isOpen ? accentColor + "06" : isSelected ? accentColor + "04" : "transparent" }}
                      >
                        {/* Expand toggle */}
                        <button
                          onClick={() => setExpandedReportId(isOpen ? null : rid)}
                          className="flex items-center gap-2 flex-1 min-w-0 text-left"
                          data-testid={`${testIdPrefix}-report-${rid}`}
                        >
                          <span
                            className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                            style={{ background: chip.bg, color: chip.text }}
                          >
                            {report.category}
                          </span>
                          {(report.industryTag || report.industry) && (
                            <span
                              className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                              style={{ background: "#0E7C6A18", color: "#0E7C6A" }}
                            >
                              {report.industryTag ?? report.industry}
                            </span>
                          )}
                          {recommended && (
                            <span
                              className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                              style={{ background: RECO_COLOR + "18", color: RECO_COLOR }}
                            >
                              Recommended
                            </span>
                          )}
                          <span className="flex-1 text-xs font-medium leading-snug line-clamp-1" style={{ color: VDK }}>
                            {report.title}
                          </span>
                          {isOpen
                            ? <ChevronUp   className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                            : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                          }
                        </button>

                        {/* Add / Remove pill */}
                        <button
                          onClick={() => setSelectedTrendIds(prev => {
                            const next = new Set(prev);
                            if (next.has(rid)) next.delete(rid); else next.add(rid);
                            return next;
                          })}
                          className="flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full transition-all"
                          style={isSelected
                            ? { background: accentColor, color: "#fff" }
                            : { background: accentColor + "15", color: accentColor, border: `1px solid ${accentColor}40` }
                          }
                          data-testid={`${testIdPrefix}-add-report-${rid}`}
                        >
                          {isSelected ? "✓ Added" : "+ Add"}
                        </button>
                      </div>

                      {/* Expanded detail */}
                      {isOpen && (
                        <div className="px-4 py-2.5" style={{ background: accentColor + "04", borderTop: `1px solid ${accentColor}15` }}>
                          {teaser && (
                            <p className="text-[11px] leading-relaxed mb-1.5" style={{ color: N500 }}>
                              {teaser}
                            </p>
                          )}
                          <p className="text-[11px] leading-relaxed italic" style={{ color: accentColor }}>
                            {getCategoryUseCase(report.category)}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* DM trend documents shown inline in Trends Library */}
                {filteredTrendDmDocs.map(doc => {
                  const isOpen = expandedDmDocId === doc.id;
                  const isSel  = selectedDmDocIds.has(doc.id);
                  const name   = (doc.friendlyName || doc.originalName).replace(/\.[^.]+$/, "");
                  const recommended = isDmRecommended(doc);
                  const DM_CHIP_BG = accentColor + "15";

                  return (
                    <div key={doc.id} style={{ borderBottom: `1px solid ${N200}` }}>
                      <div
                        className="flex items-center gap-2 px-4 py-2"
                        style={{ background: isOpen ? accentColor + "06" : isSel ? accentColor + "04" : "transparent" }}
                      >
                        <button
                          onClick={() => setExpandedDmDocId(isOpen ? null : doc.id)}
                          className="flex items-center gap-2 flex-1 min-w-0 text-left"
                          data-testid={`${testIdPrefix}-trend-dm-${doc.id}`}
                        >
                          {doc.reportCategory ? (
                            <span
                              className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                              style={{ background: catChip(doc.reportCategory).bg, color: catChip(doc.reportCategory).text }}
                            >
                              {doc.reportCategory}
                            </span>
                          ) : (
                            <span
                              className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                              style={{ background: DM_CHIP_BG, color: accentColor }}
                            >
                              {doc.fileType ?? "pdf"}
                            </span>
                          )}
                          {recommended && (
                            <span
                              className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                              style={{ background: RECO_COLOR + "18", color: RECO_COLOR }}
                            >
                              Recommended
                            </span>
                          )}
                          <span className="flex-1 text-xs font-medium leading-snug line-clamp-1" style={{ color: VDK }}>
                            {name}
                          </span>
                          {isOpen
                            ? <ChevronUp   className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                            : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                          }
                        </button>
                        {isSel && (dmDocLinksMap[doc.id]?.length ?? 0) > 0 && (
                          <span
                            className="flex-shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                            style={{ background: accentColor + "20", color: accentColor }}
                            title="Linked documents are also included"
                          >
                            +{dmDocLinksMap[doc.id].length} linked
                          </span>
                        )}
                        <button
                          onClick={() => setSelectedDmDocIds(prev => {
                            const next = new Set(prev);
                            if (next.has(doc.id)) next.delete(doc.id); else next.add(doc.id);
                            return next;
                          })}
                          className="flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full transition-all"
                          style={isSel
                            ? { background: accentColor, color: "#fff" }
                            : { background: accentColor + "15", color: accentColor, border: `1px solid ${accentColor}40` }
                          }
                          data-testid={`${testIdPrefix}-add-trend-dm-${doc.id}`}
                        >
                          {isSel ? "✓ Added" : "+ Add"}
                        </button>
                      </div>
                      {isOpen && doc.aiSummary && (
                        <div className="px-4 py-2.5" style={{ background: accentColor + "04", borderTop: `1px solid ${accentColor}15` }}>
                          <p className="text-[11px] leading-relaxed" style={{ color: N500 }}>
                            {doc.aiSummary.slice(0, 300)}{doc.aiSummary.length > 300 ? "…" : ""}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
            </>
          );
        })()}
      </div>
    );
  }

  // ── Data Manager knowledge base list ─────────────────────────────────────
  function renderDataManagerList() {
    const DM_COLOR = "#0E7C6A"; // teal — distinct from violet accent and coral
    // Only count client-type docs (trend-type DM docs are shown in Trends Library section)
    const selCount = clientDmDocs.filter(d => selectedDmDocIds.has(d.id)).length;
    return (
      <div style={{ borderTop: `1px solid ${N200}` }}>
        <button
          onClick={() => setShowDataManagerList(s => !s)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-left transition-colors"
          style={{ background: DM_COLOR + "06" }}
          data-testid={`${testIdPrefix}-dm-list-toggle`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: DM_COLOR }}>
              My Research — {clientDmDocs.length} report{clientDmDocs.length !== 1 ? "s" : ""}
            </span>
            {selCount > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: DM_COLOR, color: "#fff" }}>
                {selCount} added
              </span>
            )}
            {clientDmDocs.length > 0 && selCount < clientDmDocs.length && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedDmDocIds(new Set(clientDmDocs.map(d => d.id))); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: DM_COLOR + "20", color: DM_COLOR }}
                data-testid={`${testIdPrefix}-dm-select-all`}
              >
                Select all
              </button>
            )}
            {selCount > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedDmDocIds(new Set()); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: DM_COLOR + "20", color: DM_COLOR }}
                data-testid={`${testIdPrefix}-dm-deselect-all`}
              >
                Deselect all
              </button>
            )}
          </div>
          {showDataManagerList
            ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: DM_COLOR }} />
            : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: DM_COLOR }} />
          }
        </button>

        {showDataManagerList && (
          <div className="max-h-56 overflow-y-auto" style={{ borderTop: `1px solid ${N200}` }}>
            {clientDmDocs.length === 0 ? (
              <p className="text-xs px-4 py-3" style={{ color: N400 }}>No research documents available.</p>
            ) : (
              clientDmDocs.map(doc => {
                const isOpen = expandedDmDocId === doc.id;
                const isSel  = selectedDmDocIds.has(doc.id);
                const name   = (doc.friendlyName || doc.originalName).replace(/\.[^.]+$/, "");
                return (
                  <div key={doc.id} style={{ borderBottom: `1px solid ${N200}` }}>
                    <div
                      className="flex items-center gap-2 px-4 py-2"
                      style={{ background: isOpen ? DM_COLOR + "06" : isSel ? DM_COLOR + "04" : "transparent" }}
                    >
                      <button
                        onClick={() => setExpandedDmDocId(isOpen ? null : doc.id)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                        data-testid={`${testIdPrefix}-dm-doc-${doc.id}`}
                      >
                        <span
                          className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                          style={{ background: DM_COLOR + "15", color: DM_COLOR }}
                        >
                          {doc.fileType ?? "doc"}
                        </span>
                        <span className="flex-1 text-xs font-medium leading-snug line-clamp-1" style={{ color: VDK }}>
                          {name}
                        </span>
                        {doc.docType === "client" && (
                          <span className="flex-shrink-0 text-[8px] font-semibold px-1 py-0.5 rounded" style={{ background: CORAL + "18", color: CORAL }}>
                            client
                          </span>
                        )}
                        {isOpen
                          ? <ChevronUp   className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                          : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                        }
                      </button>
                      {isSel && (dmDocLinksMap[doc.id]?.length ?? 0) > 0 && (
                        <span
                          className="flex-shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                          style={{ background: DM_COLOR + "20", color: DM_COLOR }}
                          title="Linked documents are also included"
                        >
                          +{dmDocLinksMap[doc.id].length} linked
                        </span>
                      )}
                      <button
                        onClick={() => setSelectedDmDocIds(prev => {
                          const next = new Set(prev);
                          if (next.has(doc.id)) next.delete(doc.id); else next.add(doc.id);
                          return next;
                        })}
                        className="flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full transition-all"
                        style={isSel
                          ? { background: DM_COLOR, color: "#fff" }
                          : { background: DM_COLOR + "15", color: DM_COLOR, border: `1px solid ${DM_COLOR}40` }
                        }
                        data-testid={`${testIdPrefix}-dm-toggle-${doc.id}`}
                      >
                        {isSel ? "✓ Added" : "+ Add"}
                      </button>
                    </div>
                    {isOpen && (
                      <div className="px-4 py-2.5" style={{ background: DM_COLOR + "04", borderTop: `1px solid ${DM_COLOR}15` }}>
                        {doc.aiSummary && (
                          <p className="text-[11px] leading-relaxed mb-1" style={{ color: N500 }}>{doc.aiSummary}</p>
                        )}
                        {doc.aiIndustry && (
                          <p className="text-[11px]" style={{ color: DM_COLOR }}>Industry: {doc.aiIndustry}</p>
                        )}
                        {doc.aiTags && doc.aiTags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {doc.aiTags.slice(0, 5).map(tag => (
                              <span key={tag} className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: DM_COLOR + "12", color: DM_COLOR }}>
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  }

  // ── My Studies (Data Manager study docs) list ─────────────────────────────
  function renderStudyDmList() {
    const STUDY_COLOR = "#2563EB"; // blue-600 — distinct from violet (trend) and teal (client)
    const selCount = studyDmDocs.filter(d => selectedDmDocIds.has(d.id)).length;
    return (
      <div style={{ borderTop: `1px solid ${N200}` }}>
        <button
          onClick={() => setShowStudyDmList(s => !s)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-left transition-colors"
          style={{ background: STUDY_COLOR + "06" }}
          data-testid={`${testIdPrefix}-study-dm-toggle`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: STUDY_COLOR }}>
              My Studies — {studyDmDocs.length} doc{studyDmDocs.length !== 1 ? "s" : ""}
            </span>
            {selCount > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: STUDY_COLOR, color: "#fff" }}>
                {selCount} added
              </span>
            )}
            {studyDmDocs.length > 0 && selCount < studyDmDocs.length && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedDmDocIds(prev => { const next = new Set(prev); studyDmDocs.forEach(d => next.add(d.id)); return next; }); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: STUDY_COLOR + "20", color: STUDY_COLOR }}
                data-testid={`${testIdPrefix}-study-dm-select-all`}
              >
                Select all
              </button>
            )}
            {selCount > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedDmDocIds(prev => { const next = new Set(prev); studyDmDocs.forEach(d => next.delete(d.id)); return next; }); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: STUDY_COLOR + "20", color: STUDY_COLOR }}
                data-testid={`${testIdPrefix}-study-dm-deselect-all`}
              >
                Deselect all
              </button>
            )}
          </div>
          {showStudyDmList
            ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: STUDY_COLOR }} />
            : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: STUDY_COLOR }} />
          }
        </button>

        {showStudyDmList && (
          <div className="max-h-56 overflow-y-auto" style={{ borderTop: `1px solid ${N200}` }}>
            {studyDmDocs.length === 0 ? (
              <p className="text-xs px-4 py-3" style={{ color: N400 }}>No study documents available.</p>
            ) : (
              studyDmDocs.map(doc => {
                const isOpen = expandedDmDocId === doc.id;
                const isSel  = selectedDmDocIds.has(doc.id);
                const name   = (doc.friendlyName || doc.originalName).replace(/\.[^.]+$/, "");
                return (
                  <div key={doc.id} style={{ borderBottom: `1px solid ${N200}` }}>
                    <div
                      className="flex items-center gap-2 px-4 py-2"
                      style={{ background: isOpen ? STUDY_COLOR + "06" : isSel ? STUDY_COLOR + "04" : "transparent" }}
                    >
                      <button
                        onClick={() => setExpandedDmDocId(isOpen ? null : doc.id)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                        data-testid={`${testIdPrefix}-study-doc-${doc.id}`}
                      >
                        <span
                          className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                          style={{ background: STUDY_COLOR + "15", color: STUDY_COLOR }}
                        >
                          {doc.fileType ?? "doc"}
                        </span>
                        <span className="flex-1 text-xs font-medium leading-snug line-clamp-1" style={{ color: VDK }}>
                          {name}
                        </span>
                        {isOpen
                          ? <ChevronUp   className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                          : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                        }
                      </button>
                      {isSel && (dmDocLinksMap[doc.id]?.length ?? 0) > 0 && (
                        <span
                          className="flex-shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                          style={{ background: STUDY_COLOR + "20", color: STUDY_COLOR }}
                          title="Linked documents are also included"
                        >
                          +{dmDocLinksMap[doc.id].length} linked
                        </span>
                      )}
                      <button
                        onClick={() => setSelectedDmDocIds(prev => {
                          const next = new Set(prev);
                          if (next.has(doc.id)) next.delete(doc.id); else next.add(doc.id);
                          return next;
                        })}
                        className="flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full transition-all"
                        style={isSel
                          ? { background: STUDY_COLOR, color: "#fff" }
                          : { background: STUDY_COLOR + "15", color: STUDY_COLOR, border: `1px solid ${STUDY_COLOR}40` }
                        }
                        data-testid={`${testIdPrefix}-study-dm-toggle-${doc.id}`}
                      >
                        {isSel ? "✓ Added" : "+ Add"}
                      </button>
                    </div>
                    {isOpen && (
                      <div className="px-4 py-2.5" style={{ background: STUDY_COLOR + "04", borderTop: `1px solid ${STUDY_COLOR}15` }}>
                        {doc.aiSummary && (
                          <p className="text-[11px] leading-relaxed mb-1" style={{ color: N500 }}>{doc.aiSummary}</p>
                        )}
                        {doc.aiIndustry && (
                          <p className="text-[11px]" style={{ color: STUDY_COLOR }}>Industry: {doc.aiIndustry}</p>
                        )}
                        {doc.aiTags && doc.aiTags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {doc.aiTags.slice(0, 5).map(tag => (
                              <span key={tag} className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: STUDY_COLOR + "12", color: STUDY_COLOR }}>
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  }

  // ── My Documents (member-uploaded docs) list ──────────────────────────────
  function renderMyDocsList() {
    const DOC_COLOR = "#7C3AED"; // purple — distinct from teal (research) and blue (studies)
    const selCount = myAiDocs.filter(d => selectedMyDocIds.has(d.id)).length;
    return (
      <div style={{ borderTop: `1px solid ${N200}` }}>
        <button
          onClick={() => setShowMyDocsList(s => !s)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-left transition-colors"
          style={{ background: DOC_COLOR + "06" }}
          data-testid={`${testIdPrefix}-my-docs-toggle`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: DOC_COLOR }}>
              My Documents — {myAiDocs.length} file{myAiDocs.length !== 1 ? "s" : ""}
            </span>
            {selCount > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: DOC_COLOR, color: "#fff" }}>
                {selCount} added
              </span>
            )}
            {myAiDocs.length > 0 && selCount < myAiDocs.length && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedMyDocIds(new Set(myAiDocs.map(d => d.id))); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: DOC_COLOR + "20", color: DOC_COLOR }}
                data-testid={`${testIdPrefix}-my-docs-select-all`}
              >
                Select all
              </button>
            )}
            {selCount > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedMyDocIds(new Set()); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: DOC_COLOR + "20", color: DOC_COLOR }}
                data-testid={`${testIdPrefix}-my-docs-deselect-all`}
              >
                Deselect all
              </button>
            )}
          </div>
          {showMyDocsList
            ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: DOC_COLOR }} />
            : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: DOC_COLOR }} />
          }
        </button>

        {showMyDocsList && (
          <div className="max-h-56 overflow-y-auto" style={{ borderTop: `1px solid ${N200}` }}>
            {myAiDocs.length === 0 ? (
              <p className="text-xs px-4 py-3" style={{ color: N400 }}>No uploaded documents ready for AI use.</p>
            ) : (
              myAiDocs.map(doc => {
                const isOpen = expandedMyDocId === doc.id;
                const isSel  = selectedMyDocIds.has(doc.id);
                const ext    = doc.filename.split(".").pop()?.toLowerCase() ?? "doc";
                return (
                  <div key={doc.id} style={{ borderBottom: `1px solid ${N200}` }}>
                    <div
                      className="flex items-center gap-2 px-4 py-2"
                      style={{ background: isOpen ? DOC_COLOR + "06" : isSel ? DOC_COLOR + "04" : "transparent" }}
                    >
                      <button
                        onClick={() => setExpandedMyDocId(isOpen ? null : doc.id)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                        data-testid={`${testIdPrefix}-my-doc-${doc.id}`}
                      >
                        <span
                          className="flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                          style={{ background: DOC_COLOR + "15", color: DOC_COLOR }}
                        >
                          {ext}
                        </span>
                        <span className="flex-1 text-xs font-medium leading-snug line-clamp-1" style={{ color: VDK }}>
                          {doc.title || doc.filename}
                        </span>
                        {isOpen
                          ? <ChevronUp   className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                          : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                        }
                      </button>
                      <button
                        onClick={() => setSelectedMyDocIds(prev => {
                          const next = new Set(prev);
                          if (next.has(doc.id)) next.delete(doc.id); else next.add(doc.id);
                          return next;
                        })}
                        className="flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full transition-all"
                        style={isSel
                          ? { background: DOC_COLOR, color: "#fff" }
                          : { background: DOC_COLOR + "15", color: DOC_COLOR, border: `1px solid ${DOC_COLOR}40` }
                        }
                        data-testid={`${testIdPrefix}-my-doc-toggle-${doc.id}`}
                      >
                        {isSel ? "✓ Added" : "+ Add"}
                      </button>
                    </div>
                    {isOpen && (
                      <div className="px-4 py-2.5" style={{ background: DOC_COLOR + "04", borderTop: `1px solid ${DOC_COLOR}15` }}>
                        {doc.aiSummary && (
                          <p className="text-[11px] leading-relaxed mb-1" style={{ color: N500 }}>{doc.aiSummary.slice(0, 300)}{doc.aiSummary.length > 300 ? "…" : ""}</p>
                        )}
                        {doc.aiTags && doc.aiTags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {doc.aiTags.slice(0, 5).map(tag => (
                              <span key={tag} className="text-[9px] px-1.5 py-0.5 rounded-full" style={{ background: DOC_COLOR + "12", color: DOC_COLOR }}>
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  }

  // ── Inline markdown helpers ────────────────────────────────────────────────
  function cleanSourceAnnotations(text: string): string {
    return text
      // Remove (Source: ...) when the source text indicates absence / unavailability
      .replace(
        /\(Source:\s*(?:[^\)]*\babsence\b[^\)]*|\[COMPANY DATA\][^\)]*)\)/gi,
        ""
      )
      // Capitalise known lowercase source labels
      .replace(/\(Source:\s*training knowledge\s*\)/gi, "(Source: Training Knowledge)")
      // Strip any double spaces left behind after removal
      .replace(/  +/g, " ")
      .trim();
  }

  function renderInlineMd(text: string, key?: number) {
    const cleaned = cleanSourceAnnotations(text);
    const parts = cleaned.split(/\*\*(.+?)\*\*/g);
    return (
      <span key={key}>
        {parts.map((part, i) =>
          i % 2 === 1 ? <strong key={i}>{part}</strong> : part
        )}
      </span>
    );
  }

  function renderMarkdownContent(content: string, streaming: boolean) {
    const lines = content.split("\n");
    const elements: JSX.Element[] = [];
    const bulletBuffer: string[] = [];
    const numberedBuffer: { n: string; text: string }[] = [];
    let keyIdx = 0;

    const flushBullets = () => {
      if (bulletBuffer.length > 0) {
        elements.push(
          <ul key={`ul-${keyIdx++}`} className="flex flex-col gap-0.5 my-1 pl-1">
            {bulletBuffer.map((b, i) => (
              <li key={i} className="flex gap-1.5 items-start text-sm leading-relaxed" style={{ color: VDK }}>
                <span className="flex-shrink-0 w-1 h-1 rounded-full mt-[0.45em]" style={{ background: accentColor }} />
                <span>{renderInlineMd(b)}</span>
              </li>
            ))}
          </ul>
        );
        bulletBuffer.length = 0;
      }
    };

    const flushNumbered = () => {
      if (numberedBuffer.length > 0) {
        elements.push(
          <ol key={`ol-${keyIdx++}`} className="flex flex-col gap-0.5 my-1 pl-1">
            {numberedBuffer.map((item, i) => (
              <li key={i} className="flex gap-1.5 items-start text-sm leading-relaxed" style={{ color: VDK }}>
                <span className="flex-shrink-0 text-xs font-semibold mt-[0.1em] min-w-[14px]" style={{ color: accentColor }}>{item.n}.</span>
                <span>{renderInlineMd(item.text)}</span>
              </li>
            ))}
          </ol>
        );
        numberedBuffer.length = 0;
      }
    };

    const flushAll = () => { flushBullets(); flushNumbered(); };

    for (const line of lines) {
      if (/^#{3}\s+/.test(line)) {
        flushAll();
        elements.push(
          <div key={keyIdx++} className="font-medium text-sm mt-2 mb-0.5" style={{ color: accentColor }}>
            {renderInlineMd(line.replace(/^#{3}\s*/, "").trim())}
          </div>
        );
      } else if (/^#{2}\s+/.test(line)) {
        flushAll();
        elements.push(
          <div key={keyIdx++} className="font-semibold text-sm mt-3 mb-0.5" style={{ color: VDK }}>
            {renderInlineMd(line.replace(/^#{2}\s*/, "").trim())}
          </div>
        );
      } else if (/^#{1}\s+/.test(line)) {
        flushAll();
        elements.push(
          <div key={keyIdx++} className="font-bold text-base mt-4 mb-1 border-b pb-0.5" style={{ color: VDK, borderColor: accentColor + "30" }}>
            {renderInlineMd(line.replace(/^#{1}\s*/, "").trim())}
          </div>
        );
      } else if (/^[-*] /.test(line)) {
        flushNumbered();
        bulletBuffer.push(line.slice(2).trim());
      } else if (/^\d+\. /.test(line)) {
        flushBullets();
        const m = line.match(/^(\d+)\. (.+)/);
        if (m) numberedBuffer.push({ n: m[1], text: m[2].trim() });
      } else if (line.trim() === "") {
        flushAll();
        if (elements.length > 0) {
          elements.push(<div key={keyIdx++} className="h-1.5" />);
        }
      } else {
        flushAll();
        elements.push(
          <p key={keyIdx++} className="text-sm leading-relaxed" style={{ color: VDK }}>
            {renderInlineMd(line)}
          </p>
        );
      }
    }
    flushAll();

    return (
      <div className="flex flex-col gap-0.5">
        {elements}
        {streaming && (
          <span
            className="inline-block w-0.5 h-3.5 ml-0.5 align-middle rounded-sm"
            style={{ background: accentColor, animation: "pulse 1s cubic-bezier(0.4,0,0.6,1) infinite" }}
          />
        )}
      </div>
    );
  }

  // ── AI response renderer ──────────────────────────────────────────────────
  function renderAiContent(msg: ChatMessage) {
    const isThinking = msg.streaming && !msg.content;
    return (
      <div>
        <div className="flex items-start gap-2 mb-2">
          <img
            src={innovatrLogo}
            alt="Innovatr"
            className="h-4 w-auto object-contain flex-shrink-0 mt-0.5 opacity-80"
            style={{ maxWidth: 64 }}
          />
        </div>

        {isThinking ? (
          <ThinkingIndicator color={accentColor} />
        ) : (
          renderMarkdownContent(msg.content || "", msg.streaming ?? false)
        )}

        {!msg.streaming && msg.meta && (
          <div className="mt-3 flex flex-col gap-2">
            {msg.meta.findings && msg.meta.findings.length > 0 && (
              <div className="rounded-lg p-3" style={{ background: accentColor + "08", border: `1px solid ${accentColor}20` }}>
                <div className="flex items-center gap-1.5 mb-2">
                  <Lightbulb className="w-3 h-3 flex-shrink-0" style={{ color: accentColor }} />
                  <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: accentColor }}>Key Insights</span>
                </div>
                <ul className="flex flex-col gap-1.5">
                  {msg.meta.findings.slice(0, 5).map((f, i) => (
                    <li key={i} className="text-xs leading-snug flex gap-2" style={{ color: VDK }}>
                      <span className="flex-shrink-0 w-1 h-1 rounded-full mt-1.5" style={{ background: accentColor }} />
                      {findingText(f)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {msg.meta.recommendations && msg.meta.recommendations.length > 0 && (
              <div className="rounded-lg p-3" style={{ background: CORAL + "08", border: `1px solid ${CORAL}20` }}>
                <div className="flex items-center gap-1.5 mb-2">
                  <ListChecks className="w-3 h-3 flex-shrink-0" style={{ color: CORAL }} />
                  <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: CORAL }}>Next Actions</span>
                </div>
                <ul className="flex flex-col gap-2">
                  {msg.meta.recommendations.slice(0, 5).map((rec, i) => {
                    const text    = typeof rec === "string" ? rec : rec.action;
                    const ctaType = typeof rec === "string" ? undefined : rec.ctaType;
                    const route   = ctaType ? (CTA_ROUTES[ctaType] ?? null) : null;
                    return (
                      <li key={i} className="flex flex-col gap-1">
                        <div className="text-xs leading-snug flex gap-2" style={{ color: VDK }}>
                          <span className="flex-shrink-0 font-bold text-[10px] mt-0.5" style={{ color: CORAL, minWidth: 14 }}>{i + 1}.</span>
                          {text}
                        </div>
                        {route && (
                          <button
                            onClick={() => navigate(route)}
                            className="ml-4 self-start flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full transition-opacity hover:opacity-80"
                            style={{ background: CORAL + "18", color: CORAL, border: `1px solid ${CORAL}30` }}
                          >
                            <ArrowUpRight className="w-2.5 h-2.5" />
                            {ctaType === "launch_brief" ? "Launch a Brief" :
                             ctaType === "view_report"  ? "View Reports" :
                             ctaType === "explore"      ? "Go to Explore" :
                             ctaType === "test"         ? "Go to Test" :
                             ctaType === "act"          ? "Go to Act" :
                             ctaType === "credits"      ? "View Credits" :
                             ctaType === "deals"        ? "View Deals" :
                             "Go there"}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {msg.meta.citations && msg.meta.citations.length > 0 && (
              <div className="rounded-lg p-3" style={{ background: N200 + "60", border: `1px solid ${N200}` }}>
                <div className="flex items-center gap-1.5 mb-2">
                  <Quote className="w-3 h-3 flex-shrink-0" style={{ color: N500 }} />
                  <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: N500 }}>Sources</span>
                </div>
                <ul className="flex flex-col gap-1.5">
                  {msg.meta.citations.slice(0, 6).map((c, i) => {
                    const label = (c as any).label || (c as any).title || "Source";
                    const url   = (c as any).url;
                    const type  = (c as any).type || (c as any).series;
                    const excerpt = (c as any).excerpt;
                    return (
                      <li key={i} className="text-[11px] leading-snug flex flex-col gap-0.5">
                        <div className="flex items-start gap-1.5">
                          <span className="flex-shrink-0 mt-0.5 opacity-50" style={{ color: N500 }}>›</span>
                          <span className="flex flex-col gap-0.5 min-w-0">
                            {url ? (
                              <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline font-medium truncate" style={{ color: accentColor }}>
                                {label}
                              </a>
                            ) : (
                              <span className="font-medium" style={{ color: VDK }}>{label}</span>
                            )}
                            {type && <span className="text-[10px] opacity-60" style={{ color: N500 }}>{type}</span>}
                            {excerpt && <span className="text-[10px] opacity-70 line-clamp-2" style={{ color: N500 }}>{excerpt}</span>}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {msg.meta.deepResearch && (
              <div className="flex items-center gap-1 self-start px-1.5 py-0.5 rounded text-[10px] font-medium"
                style={{ background: "rgba(85,102,238,0.07)", color: "#5566EE", border: "1px solid rgba(85,102,238,0.16)" }}
                data-testid="ask-deep-research-badge"
              >
                <Microscope className="w-2.5 h-2.5 flex-shrink-0" />
                Deep Research
              </div>
            )}
            {msg.usage && (
              <div
                className="flex items-center gap-2 self-start px-1.5 py-0.5 rounded text-[10px]"
                style={{ color: N400, background: N200 + "50", border: `1px solid ${N200}` }}
                data-testid="ask-token-cost-badge"
              >
                <span>{msg.usage.totalTokens.toLocaleString()} tokens</span>
                {msg.usage.estimatedCostUsd !== null && (
                  <>
                    <span style={{ color: N200 }}>·</span>
                    <span>${msg.usage.estimatedCostUsd.toFixed(4)}</span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ── Disabled gate ─────────────────────────────────────────────────────────
  if (raStatus && !raStatus.isEnabled) {
    return (
      <div
        className="rounded-xl mb-5 flex flex-col items-center justify-center gap-0 py-10 px-6"
        style={{
          border: `2px solid ${accentColor}25`,
          background: "#fff",
          minHeight: 180,
        }}
        data-testid={`${testIdPrefix}-bar`}
      >
        <div
          className="w-12 h-12 rounded-2xl flex items-center justify-center mb-4"
          style={{ background: `${accentColor}12` }}
        >
          <Lock className="w-5 h-5" style={{ color: accentColor }} />
        </div>
        <div className="text-sm font-bold mb-1 text-center" style={{ color: VDK }}>
          Ask Innovatr not included
        </div>
        <p className="text-xs leading-relaxed text-center max-w-xs" style={{ color: N500 }}>
          Ask Innovatr is not enabled for your account. Contact the Innovatr team to unlock AI-powered research assistance.
        </p>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <TooltipProvider delayDuration={200}>
      <div
        ref={containerRef}
        className="rounded-xl mb-5 transition-shadow overflow-hidden"
        style={{
          border: `2px solid ${expanded || hasMessages ? accentColor + "70" : accentColor + "35"}`,
          background: "#fff",
          boxShadow: expanded || hasMessages ? `0 4px 20px ${accentColor}18` : `0 1px 6px ${accentColor}10`,
        }}
        data-testid={`${testIdPrefix}-bar`}
      >
        {/* ── Prominent "Ask Innovatr" header bar ── */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ background: accentColor }}
        >
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 flex-shrink-0" style={{ color: "rgba(255,255,255,0.8)" }} />
            <span className="font-bold text-[15px] tracking-tight" style={{ color: "#fff" }}>
              Ask Innovatr
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {askThreads.length > 0 && (
              <button
                onClick={() => setShowHistory(s => !s)}
                className="flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-semibold transition-opacity flex-shrink-0"
                style={{
                  background: showHistory ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.15)",
                  color: "#fff",
                  opacity: showHistory ? 1 : 0.85,
                }}
                data-testid={`${testIdPrefix}-history-toggle`}
              >
                <Clock className="w-3 h-3 flex-shrink-0" style={{ color: "#fff" }} />
                My Conversations
              </button>
            )}
            {hasMessages && (
              <button
                onClick={handleClear}
                className="w-6 h-6 flex items-center justify-center rounded-full transition-opacity"
                style={{ background: "rgba(255,255,255,0.15)", opacity: 0.8 }}
                data-testid={`${testIdPrefix}-clear`}
                title="Clear conversation"
              >
                <X className="w-3 h-3" style={{ color: "#fff" }} />
              </button>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  className="w-6 h-6 flex items-center justify-center transition-opacity"
                  style={{ opacity: 0.7 }}
                >
                  <Info className="w-3.5 h-3.5" style={{ color: "#fff" }} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-xs text-xs">
                {infoText ?? defaultInfo}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* ── Source pills row ── */}
        <div
          className="flex items-center gap-1.5 px-4 py-2.5 flex-wrap"
          style={{ borderBottom: `1px solid ${N200}` }}
        >
          {PILLS.map(({ key, label, Icon }) => {
            const active = pillActive(key);
            const count  = pillCount(key);
            return (
              <button
                key={key}
                onClick={() => togglePill(key)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold transition-all flex-shrink-0"
                style={{
                  background: active ? accentColor : N200,
                  color:      active ? "#fff" : N500,
                  outline:    active ? `1.5px solid ${accentColor}` : "1.5px solid transparent",
                }}
                data-testid={`${testIdPrefix}-source-${key}`}
              >
                <Icon className="w-2.5 h-2.5" />
                {label}
                {count !== null && (
                  <span
                    className="ml-0.5 rounded-full px-1 text-[9px] font-bold"
                    style={{
                      background: active ? "rgba(255,255,255,0.25)" : N300,
                      color: active ? "#fff" : N500,
                    }}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ── Active source descriptions ── */}
        {PILLS.some(p => pillActive(p.key)) && (
          <div className="px-4 py-1.5 flex flex-wrap gap-x-3 gap-y-0.5" style={{ borderBottom: `1px solid ${N200}` }}>
            {PILLS.filter(p => pillActive(p.key)).map(p => (
              <span key={p.key} className="text-[10px]" style={{ color: N400 }}>
                <span className="font-semibold" style={{ color: N500 }}>{p.label}:</span> {PILL_DESC[p.key]}
              </span>
            ))}
          </div>
        )}

        {/* ── History panel ── */}
        {showHistory && askThreads.length > 0 && (
          <div style={{ borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}>
            <div className="px-4 pt-3 pb-2">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: N400 }}>My Conversations</span>
                <button
                  onClick={() => navigate("/portal/conversations")}
                  className="flex items-center gap-1 text-[10px] transition-opacity hover:opacity-70"
                  style={{ color: accentColor }}
                  data-testid={`${testIdPrefix}-view-all-conversations`}
                >
                  <ExternalLink className="w-3 h-3" /> View all
                </button>
              </div>
              <div className="flex flex-col gap-1">
                {askThreads.slice(0, 5).map((thread) => {
                  const areaColors = getAreaColors(thread.sources);
                  const areaLabel  = getAreaLabel(thread.sources);
                  return (
                    <div
                      key={thread.id}
                      className="flex items-center gap-1 rounded-lg"
                      style={{ background: "#fff", border: `1px solid ${N200}` }}
                      data-testid={`${testIdPrefix}-history-item-${thread.id}`}
                    >
                      <button
                        onClick={async () => {
                          try {
                            const r = await fetch(`/api/member/ask/threads/${thread.id}/messages`, { credentials: "include" });
                            if (!r.ok) return;
                            const dbMsgs = await r.json() as { role: string; content: string; meta?: string | null }[];
                            const restored: ChatMessage[] = dbMsgs
                              .filter(m => m.role === "user" || m.role === "ai")
                              .map(m => {
                                let meta: ChatMessage["meta"];
                                if (m.meta) { try { meta = JSON.parse(m.meta) as ChatMessage["meta"]; } catch { /* skip */ } }
                                return { role: m.role as "user" | "ai", content: m.content, meta };
                              });
                            if (restored.length > 0) {
                              setMessages(restored);
                              setActiveThreadId(thread.id);
                              setExpanded(true);
                            }
                          } catch { /* non-fatal */ }
                          setShowHistory(false);
                        }}
                        className="flex-1 min-w-0 text-left px-2.5 py-2 text-[11px] flex flex-col gap-1"
                        data-testid={`${testIdPrefix}-continue-thread-${thread.id}`}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide flex-shrink-0"
                            style={{ background: areaColors.bg, color: areaColors.text }}
                          >
                            {areaLabel}
                          </span>
                          {thread.userName && (
                            <span className="text-[10px] flex-shrink-0" style={{ color: N500 }}>{thread.userName}</span>
                          )}
                          <span className="text-[10px] ml-auto flex-shrink-0" style={{ color: N400 }}>
                            {new Date(thread.updatedAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}
                          </span>
                        </div>
                        <span className="leading-snug line-clamp-1 text-[11px] font-medium" style={{ color: VDK }}>
                          {thread.title ?? "Conversation"}
                        </span>
                        {thread.preview && (
                          <span className="leading-snug line-clamp-2 text-[10px]" style={{ color: N400 }}>
                            {thread.preview}
                          </span>
                        )}
                        <span className="text-[10px] font-semibold mt-0.5" style={{ color: accentColor }}>
                          Continue →
                        </span>
                      </button>
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          try {
                            await fetch(`/api/member/ask/threads/${thread.id}/archive`, {
                              method: "PATCH",
                              credentials: "include",
                            });
                            refetchAskThreads();
                          } catch { /* non-fatal */ }
                        }}
                        className="flex-shrink-0 flex items-center justify-center w-6 h-6 mr-1.5 rounded transition-opacity hover:opacity-70"
                        style={{ color: "#C0392B", background: "#C0392B12" }}
                        aria-label="Archive conversation"
                        data-testid={`${testIdPrefix}-history-delete-${thread.id}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
              {askThreads.length > 5 && (
                <button
                  onClick={() => { navigate("/portal/conversations"); setShowHistory(false); }}
                  className="mt-2 w-full text-center text-[10px] font-semibold py-1.5 rounded-lg transition-opacity hover:opacity-70"
                  style={{ background: accentColor + "10", color: accentColor }}
                  data-testid={`${testIdPrefix}-view-all-btn`}
                >
                  View all {askThreads.length} conversations →
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── Conversation thread ── */}
        {hasMessages && (() => {
          // Index of the last user message — used to attach latestUserMsgRef
          // so the scroll-to-top effect can position the container correctly.
          const lastUserIdx = messages.reduce<number>((acc, m, i) => m.role === "user" ? i : acc, -1);
          return (
          <div ref={messagesContainerRef} className="px-4 py-3 flex flex-col gap-4 max-h-[520px] overflow-y-auto">
            {messages.map((msg, i) => (
              <div key={i} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
                {msg.role === "user" ? (
                  <div
                    ref={i === lastUserIdx ? latestUserMsgRef : undefined}
                    className="text-sm px-3 py-2 rounded-xl max-w-[85%] leading-relaxed"
                    style={{ background: accentColor + "15", color: VDK, border: `1px solid ${accentColor}25` }}
                  >
                    {msg.content}
                  </div>
                ) : (
                  <div className="flex-1 min-w-0">
                    {msg.error ? (
                      <div className="text-xs px-3 py-2.5 rounded-lg flex flex-col gap-1" style={{ background: "#FDECEA", color: CORAL, border: "1px solid #FBBEBE" }}>
                        <span>{msg.error.length > 200 ? msg.error.slice(0, 197) + "…" : msg.error}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const lastUserMsg = [...messages].reverse().find(m => m.role === "user");
                            if (!lastUserMsg || isPending) return;
                            setMessages(prev => prev.slice(0, -2));
                            void handleSend(lastUserMsg.content);
                          }}
                          className="text-[10px] font-semibold self-start"
                          style={{ color: CORAL, textDecoration: "underline" }}
                          data-testid="ask-retry-button"
                        >
                          Try again
                        </button>
                      </div>
                    ) : (
                      <>
                        {renderAiContent(msg)}
                        {!msg.streaming && msg.meta && (
                          <div className="mt-2 flex justify-end gap-2">
                            <AskCopyButton msg={msg} />
                            <AskPdfDownloadButton
                              msg={msg}
                              query={i > 0 && messages[i - 1]?.role === "user" ? messages[i - 1].content : "Research Query"}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          );
        })()}

        {/* ── Suggested prompts ── */}
        {!hasMessages && showSuggest && (
          <div className="px-4 pt-3 pb-1 flex flex-wrap gap-1.5">
            {prompts.map((p, i) => (
              <button
                key={i}
                onMouseDown={(e) => {
                  e.preventDefault(); // prevent textarea blur before click registers
                  if (noneSelected) {
                    // Auto-enable trends as the default source then send
                    setTrendsOn(true);
                  }
                  void handleSend(p);
                }}
                className="text-[11px] px-2.5 py-1 rounded-full text-left transition-colors"
                style={{ background: accentColor + "10", color: accentColor, border: `1px solid ${accentColor}30` }}
                data-testid={`${testIdPrefix}-suggest-${i}`}
              >
                {p}
              </button>
            ))}
          </div>
        )}

        {/* ── Input area ── */}
        <div className="px-4 py-3" style={hasMessages ? { borderTop: `1px solid ${N200}` } : {}}>
          {noneSelected && (
            <p className="text-[11px] mb-2" style={{ color: CORAL }}>
              Select at least one source above to send a question.
            </p>
          )}
          {emptyReportSource && (
            <p className="text-[11px] mb-2" style={{ color: CORAL }}>
              No reports in your library yet.{" "}
              <button
                onClick={() => { setTrendsOn(true); setStudiesOn(false); setReportsOn(false); }}
                className="underline font-semibold"
                style={{ color: accentColor }}
              >
                Switch to Trends Library
              </button>
              {" "}or{" "}
              <a href="/portal/test/brief" className="underline font-semibold" style={{ color: accentColor }}>
                launch a brief
              </a>
              {" "}to build your research base.
            </p>
          )}

          <div className="flex gap-2 items-end">
            <textarea
              ref={textareaRef}
              value={input}
              placeholder={hasMessages ? "Ask a follow-up…" : placeholder}
              rows={1}
              disabled={isPending}
              data-testid={`input-${testIdPrefix}`}
              onFocus={() => { setExpanded(true); setShowSuggest(true); }}
              onBlur={() => { if (!input.trim()) setShowSuggest(false); }}
              onChange={e => { setInput(e.target.value); autoResize(); }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void handleSend(); }
              }}
              className="flex-1 resize-none text-sm outline-none leading-relaxed bg-transparent"
              style={{ color: VDK, minHeight: 24, maxHeight: 160, overflowY: "auto" }}
            />

            {!hasMessages && !isPending && (
              <button
                onClick={() => setShowSuggest(s => !s)}
                className="mb-0.5 flex-shrink-0 opacity-40 hover:opacity-80 transition-opacity"
                title={showSuggest ? "Hide suggestions" : "Show suggestions"}
                data-testid={`${testIdPrefix}-suggest-toggle`}
              >
                {showSuggest
                  ? <ChevronUp   className="w-3.5 h-3.5" style={{ color: N400 }} />
                  : <ChevronDown className="w-3.5 h-3.5" style={{ color: N400 }} />
                }
              </button>
            )}

            <button
              onClick={() => void handleSend()}
              disabled={!input.trim() || isPending || noneSelected || emptyReportSource}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white flex-shrink-0 mb-0.5 transition-opacity disabled:opacity-30"
              style={{ background: accentColor }}
              data-testid={`button-${testIdPrefix}-send`}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>

          {(expanded || hasMessages || input.length > 0) && raStatus && (
            <div className="flex items-center justify-end gap-3 mt-1">
              {(raStatus.showSpend ?? true) && raStatus.estimatedSpendUsd !== undefined && (
                <span className="text-[10px]" style={{ color: N400 }}>
                  ~${raStatus.estimatedSpendUsd.toFixed(4)} spent
                </span>
              )}
              {(raStatus.showTokensLeft ?? true) && tokensLeft !== null && raStatus.creditMode !== "queries" && (
                <span className="text-[10px]" style={{ color: tokenColor }}>
                  {tokensLeft.toLocaleString()} tokens left
                </span>
              )}
              {(raStatus.showQueriesLeft ?? true) && raStatus.creditMode === "queries" && raStatus.queriesRemaining !== undefined && (
                <span
                  className="text-[10px]"
                  style={{ color: (raStatus.queriesRemaining ?? 0) <= 5 ? CORAL : (raStatus.queriesRemaining ?? 0) <= 20 ? "#B8911A" : N400 }}
                >
                  {raStatus.queriesRemaining} {raStatus.queriesRemaining === 1 ? "query" : "queries"} left
                </span>
              )}
            </div>
          )}
        </div>

        {/* ── Trend reports list (below input when Trends Library is active) ── */}
        {trendsOn && (trendReports.length > 0 || trendTypeDmDocs.length > 0) && renderTrendList()}

        {/* ── My Research (Data Manager client docs) — visible when My Research is on ── */}
        {researchOn && clientDmDocs.length > 0 && renderDataManagerList()}

        {/* ── My Studies (Data Manager study docs) — visible when My Research is on ── */}
        {researchOn && studyDmDocs.length > 0 && renderStudyDmList()}

        {/* ── My Documents (member-uploaded docs) — visible when My Documents pill is on and admin hasn't disabled it ── */}
        {docsOn && myAiDocs.length > 0 && (raStatus?.enableMyDocs ?? true) && renderMyDocsList()}
      </div>
    </TooltipProvider>
  );
}
