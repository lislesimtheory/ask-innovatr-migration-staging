import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Send, Info, X, BookOpen, FlaskConical, Layers, FileText,
  ChevronDown, ChevronUp, Lightbulb, ListChecks, Quote,
  Clock, Trash2, ArrowUpRight, Sparkles,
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
type Phase = "explore" | "test" | "act";

interface ClientReportSummary { id: string; title: string; description?: string; industry?: string }

interface RaStatus { tokensUsed: number; monthlyTokenBudget: number; isEnabled: boolean }

interface TrendReport {
  id:            string | number;
  title:         string;
  teaser?:       string;
  description?:  string;
  category:      string;
  industry?:     string;
  slug?:         string;
  coverImageUrl?: string;
  thumbnailUrl?:  string;
  tags?:         string[];
  accessLevel?:  string;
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
}

// ── Phase config ──────────────────────────────────────────────────────────────
const NEXT_STEPS_LABEL: Record<Phase, string> = {
  explore: "Suggested Tests",
  test:    "What to Watch",
  act:     "Next Steps",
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
type SourceKey = "trends" | "research" | "studies" | "client_reports" | "combined";
const SUGGESTED: Record<Phase, Record<SourceKey, string[]>> = {
  explore: {
    trends:         [
      "What are the biggest signals in my category I should explore before testing?",
      "Which market trends are most relevant to my industry right now?",
      "What's the most underserved consumer need in the trends library?",
    ],
    studies:        [
      "What gaps exist in my past study coverage?",
      "Which areas haven't I explored yet based on my portfolio?",
      "What patterns keep recurring across my existing studies?",
    ],
    client_reports: [
      "What key findings stand out across my client reports?",
      "Which client report has the most actionable insights?",
      "What themes keep appearing in my client research?",
    ],
    research:       [
      "What gaps exist in my past research coverage?",
      "Which areas haven't I explored yet based on my portfolio?",
      "What patterns keep recurring across my existing reports?",
    ],
    combined: [
      "How do market trends compare to what I've already researched?",
      "Where should I focus to find the best test opportunity?",
      "What's the biggest blind spot between trends and my research?",
    ],
  },
  test: {
    trends:         [
      "What benchmarks should I test my concept against?",
      "What has category research typically shown about consumer acceptance?",
      "What's a strong hypothesis worth putting to the test right now?",
    ],
    studies:        [
      "How did my most recent study perform?",
      "Which concept scored highest across my study portfolio?",
      "What should my next Test24 brief focus on?",
    ],
    client_reports: [
      "What do my client reports reveal about concept performance?",
      "Which findings from my client reports should guide my next test?",
      "What consumer patterns in my reports should I validate?",
    ],
    research:       [
      "How did my most recent study perform?",
      "Which concept scored highest across my research portfolio?",
      "What should my next Test24 brief focus on?",
    ],
    combined: [
      "Am I testing the right hypotheses given current market trends?",
      "How do my study results compare to category benchmarks?",
      "What's the most important thing still left to test?",
    ],
  },
  act: {
    trends:         [
      "Which market trends should I be acting on right now?",
      "What market moves would have the fastest time-to-value?",
      "Where is the biggest opportunity in the trends I haven't addressed?",
    ],
    studies:        [
      "What do my study results say I should do next?",
      "What's the highest-priority action from my completed studies?",
      "Where is the biggest performance gap I need to close?",
    ],
    client_reports: [
      "What actions are recommended by my client reports?",
      "Which client report insights should I prioritise this quarter?",
      "What's the most urgent finding across my client reports?",
    ],
    research:       [
      "What do my research results say I should do next?",
      "What's the highest-priority action from my completed studies?",
      "Where is the biggest performance gap I need to close?",
    ],
    combined: [
      "Based on all my data, what's the clearest action to take?",
      "Where is the gap between market trends and my current position?",
      "What should I do in the next 30 days based on everything I know?",
    ],
  },
};

// ── Source pills ──────────────────────────────────────────────────────────────
const PILLS = [
  { key: "trends"         as const, label: "Trend Library",   Icon: BookOpen     },
  { key: "studies"        as const, label: "My Studies",      Icon: FlaskConical },
  { key: "client_reports" as const, label: "Client Reports",  Icon: FileText     },
  { key: "deep"           as const, label: "Deep Research",   Icon: Layers       },
] as const;
type PillKey = (typeof PILLS)[number]["key"];

// Short description shown below active source pills
const PILL_DESC: Record<PillKey, string> = {
  trends:         "IRL, Insights & Launch trend reports",
  studies:        "Your past Test24 study data",
  client_reports: "Your commissioned client research",
  deep:           "Broad market knowledge beyond your library",
};

// Deep Research is an add-on flag — sources are determined by trendsOn/studiesOn/clientReportsOn.
// When only deepOn (no other source), default to "combined" so server has data to search.
function deriveSource(t: boolean, s: boolean, cr: boolean): SourceKey {
  const hasPrivate = s || cr;
  if (t && hasPrivate) return "combined";
  if (s && cr)         return "research"; // both private types → combined private
  if (s)               return "studies";
  if (cr)              return "client_reports";
  if (t)               return "trends";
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

// ── Ask thread (DB-backed conversation history) ───────────────────────────────
interface AskThread {
  id:        string;
  title:     string | null;
  sources:   string;
  createdAt: string;
  updatedAt: string;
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
  const [studiesOn,       setStudiesOn]       = useState(phase !== "explore");
  const [clientReportsOn, setClientReportsOn] = useState(phase !== "explore");
  // Deep Research is fully independent — can be toggled alone or combined with other pills
  const [deepOn, setDeepOn] = useState(false);

  const [, navigate] = useLocation();

  const [showSuggest,            setShowSuggest]            = useState(false);
  const [showTrendList,          setShowTrendList]          = useState(false);
  const [showClientReportList,   setShowClientReportList]   = useState(false);
  const [showDataManagerList,    setShowDataManagerList]    = useState(false);
  const [expandedReportId,       setExpandedReportId]       = useState<string | null>(null);
  const [expandedClientRepId,    setExpandedClientRepId]    = useState<string | null>(null);
  const [expandedDmDocId,        setExpandedDmDocId]        = useState<string | null>(null);
  const [selectedTrendIds,       setSelectedTrendIds]       = useState<Set<string>>(new Set());
  const [selectedClientRepIds,   setSelectedClientRepIds]   = useState<Set<string>>(new Set());
  const [selectedDmDocIds,       setSelectedDmDocIds]       = useState<Set<string>>(new Set());
  const [autoSelected,           setAutoSelected]           = useState(false);
  const [input,              setInput]              = useState("");
  const [messages,           setMessages]           = useState<ChatMessage[]>([]);
  const [expanded,           setExpanded]           = useState(false);
  const [isPending,          setIsPending]          = useState(false);
  const [showHistory,        setShowHistory]        = useState(false);
  const [activeThreadId,     setActiveThreadId]     = useState<string | null>(null);

  const textareaRef  = useRef<HTMLTextAreaElement>(null);
  const abortRef     = useRef<AbortController | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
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

  // staleTime: 0 — always reflect the latest count, especially in view-as mode
  const { data: myReports = [] } = useQuery<ClientReportSummary[]>({
    queryKey: ["/api/member/client-reports", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/client-reports", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<ClientReportSummary[]>;
    },
    staleTime: 0,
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
  interface DmDoc { id: string; originalName: string; docType: string; fileType: string; aiSummary?: string | null; aiTags?: string[] | null; aiIndustry?: string | null }
  const { data: dmDocs = [] } = useQuery<DmDoc[]>({
    queryKey: ["/api/member/data-manager/docs", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/data-manager/docs", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<DmDoc[]>;
    },
    staleTime: 60_000,
  });
  // Show all AI-ready DM docs (trend + client) — same pool as Test Chat
  const trendDmDocs = dmDocs;

  const { data: askThreads = [], refetch: refetchAskThreads } = useQuery<AskThread[]>({
    queryKey: ["/api/member/ask/threads", phase, effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch(`/api/member/ask/threads?phase=${phase}`, { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<AskThread[]>;
    },
    staleTime: 60_000,
  });

  // ── Auto-select reports by company industry ───────────────────────────────
  useEffect(() => {
    if (autoSelected || trendReports.length === 0) return;
    setAutoSelected(true);
    const industry = (company?.industry ?? "").toLowerCase().trim();
    if (!industry) {
      // Select all when industry unknown
      setSelectedTrendIds(new Set(trendReports.map(r => String(r.id))));
      return;
    }
    // Match reports whose category, industry, or title contains the industry term
    const matched = trendReports.filter(r => {
      const cat   = (r.category ?? "").toLowerCase();
      const title = (r.title    ?? "").toLowerCase();
      return cat.includes(industry) || industry.includes(cat) || title.includes(industry);
    });
    // Fallback: select all if nothing matched
    const toSelect = matched.length > 0 ? matched : trendReports;
    setSelectedTrendIds(new Set(toSelect.map(r => String(r.id))));
  }, [trendReports, company, autoSelected]);

  // ── Derived ───────────────────────────────────────────────────────────────
  const sources      = deriveSource(trendsOn, studiesOn, clientReportsOn);
  const noneSelected = !trendsOn && !studiesOn && !clientReportsOn && !deepOn;
  const tokensLeft   = raStatus ? Math.max(0, raStatus.monthlyTokenBudget - raStatus.tokensUsed) : null;
  const tokenColor   = tokensLeft === null ? N400 : tokensLeft < 5000 ? CORAL : tokensLeft < 20000 ? "#B8911A" : N400;
  const hasMessages  = messages.length > 0;
  const prompts      = SUGGESTED[phase][sources];
  const defaultInfo  = `Ask Innovatr is phase-aware. In ${phase.charAt(0).toUpperCase() + phase.slice(1)} it focuses on ${
    phase === "explore" ? "discovery — what to test" :
    phase === "test"    ? "interpretation — what your results mean" :
    "action — what to do next"
  }. Toggle sources above to control which library is searched. Deep Research adds general market knowledge on top of any selected sources.`;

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
    if (key === "trends")         setTrendsOn(p => !p);
    if (key === "studies")        setStudiesOn(p => !p);
    if (key === "client_reports") setClientReportsOn(p => !p);
    if (key === "deep")           setDeepOn(p => !p);
  };

  // ── Send ──────────────────────────────────────────────────────────────────
  const handleSend = useCallback(async (overrideText?: string) => {
    const q = (overrideText ?? input).trim();
    if (!q || isPending || noneSelected) return;

    setInput("");
    setShowSuggest(false);
    setShowTrendList(false);
    setShowClientReportList(false);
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
      .map(m => ({ role: m.role, content: m.content }));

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
          ...(selectedTrendIds.size > 0 && {
            reportFilter: Array.from(selectedTrendIds)
              .map(id => trendReports.find(r => String(r.id) === id)?.title)
              .filter(Boolean) as string[],
          }),
          ...(selectedClientRepIds.size > 0 && {
            clientReportFilter: Array.from(selectedClientRepIds),
          }),
          ...(selectedDmDocIds.size > 0 && {
            dataManagerDocIds: Array.from(selectedDmDocIds),
          }),
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errJson: unknown = await res.json().catch(() => ({}));
        const errMsg = typeof errJson === "object" && errJson !== null && "message" in errJson
          ? String((errJson as Record<string, unknown>).message)
          : `Request failed (${res.status})`;
        throw new Error(errMsg);
      }

      const reader  = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accContent = "";
      let accMeta: { findings?: unknown[]; recommendations?: unknown[]; citations?: unknown[] } | undefined;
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
            const { findings, recommendations, citations } = event;
            accMeta = { findings, recommendations, citations };
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, meta: { findings, recommendations, citations } };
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
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, streaming: false };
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

      void queryClient.invalidateQueries({ queryKey: ["/api/member/ra/status"] });
    } catch (e: unknown) {
      if (e instanceof Error && e.name === "AbortError") return;
      const msg = e instanceof Error ? e.message : "Something went wrong.";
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
    setShowClientReportList(false);
    setShowDataManagerList(false);
    setSelectedTrendIds(new Set());
    setSelectedClientRepIds(new Set());
    setSelectedDmDocIds(new Set());
    setAutoSelected(false);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  // ── Count badges ──────────────────────────────────────────────────────────
  const pillCount = (key: PillKey): string | null => {
    if (key === "trends")         return trendReports.length > 0 ? String(trendReports.length) : null;
    if (key === "studies")        return String(myStudies.length);
    if (key === "client_reports") return String(myReports.length);
    return null;
  };
  const pillActive = (key: PillKey) =>
    key === "trends" ? trendsOn : key === "studies" ? studiesOn : key === "client_reports" ? clientReportsOn : deepOn;

  // ── Trend reports list ────────────────────────────────────────────────────
  function renderTrendList() {
    const selCount = selectedTrendIds.size;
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
              Trends Library — {trendReports.length} report{trendReports.length !== 1 ? "s" : ""}
            </span>
            {selCount > 0 && (
              <span
                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                style={{ background: accentColor, color: "#fff" }}
              >
                {selCount} added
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
            {selCount > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedTrendIds(new Set()); }}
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
        {showTrendList && (
          <div className="max-h-56 overflow-y-auto" style={{ borderTop: `1px solid ${N200}` }}>
            {trendReports.length === 0 ? (
              <p className="text-xs px-4 py-3" style={{ color: N400 }}>No trend reports available.</p>
            ) : (
              trendReports.map(report => {
                const rid        = String(report.id);
                const isOpen     = expandedReportId === rid;
                const isSelected = selectedTrendIds.has(rid);
                const chip       = catChip(report.category);
                const teaser     = report.teaser ?? report.description ?? "";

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
              })
            )}
          </div>
        )}
      </div>
    );
  }

  // ── Client reports list ───────────────────────────────────────────────────
  function renderClientReportList() {
    const selCount = selectedClientRepIds.size;
    return (
      <div style={{ borderTop: `1px solid ${N200}` }}>
        <button
          onClick={() => setShowClientReportList(s => !s)}
          className="w-full flex items-center justify-between px-4 py-2.5 text-left transition-colors"
          style={{ background: CORAL + "06" }}
          data-testid={`${testIdPrefix}-client-report-list-toggle`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: CORAL }}>
              Client Reports — {myReports.length} report{myReports.length !== 1 ? "s" : ""}
            </span>
            {selCount > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: CORAL, color: "#fff" }}>
                {selCount} added
              </span>
            )}
            {myReports.length > 0 && selCount < myReports.length && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedClientRepIds(new Set(myReports.map(r => r.id))); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: CORAL + "20", color: CORAL }}
                data-testid={`${testIdPrefix}-client-report-select-all`}
              >
                Select all
              </button>
            )}
            {selCount > 0 && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedClientRepIds(new Set()); }}
                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full transition-opacity hover:opacity-80"
                style={{ background: CORAL + "20", color: CORAL }}
                data-testid={`${testIdPrefix}-client-report-deselect-all`}
              >
                Deselect all
              </button>
            )}
          </div>
          {showClientReportList
            ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: CORAL }} />
            : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: CORAL }} />
          }
        </button>

        {showClientReportList && (
          <div className="max-h-56 overflow-y-auto" style={{ borderTop: `1px solid ${N200}` }}>
            {myReports.length === 0 ? (
              <p className="text-xs px-4 py-3" style={{ color: N400 }}>No client reports available.</p>
            ) : (
              myReports.map(report => {
                const rid = report.id;
                const isOpen = expandedClientRepId === rid;
                const isSel = selectedClientRepIds.has(rid);
                return (
                  <div key={rid} style={{ borderBottom: `1px solid ${N200}` }}>
                    <div
                      className="flex items-center gap-2 px-4 py-2"
                      style={{ background: isOpen ? CORAL + "06" : isSel ? CORAL + "04" : "transparent" }}
                    >
                      <button
                        onClick={() => setExpandedClientRepId(isOpen ? null : rid)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                      >
                        <span className="flex-1 text-xs font-medium leading-snug line-clamp-1" style={{ color: VDK }}>
                          {report.title}
                        </span>
                        {isOpen
                          ? <ChevronUp className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                          : <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: N400 }} />
                        }
                      </button>
                      <button
                        onClick={() => setSelectedClientRepIds(prev => {
                          const next = new Set(prev);
                          if (next.has(rid)) next.delete(rid); else next.add(rid);
                          return next;
                        })}
                        className="flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full transition-all"
                        style={isSel
                          ? { background: CORAL, color: "#fff" }
                          : { background: CORAL + "15", color: CORAL, border: `1px solid ${CORAL}40` }
                        }
                        data-testid={`${testIdPrefix}-client-report-toggle-${rid}`}
                      >
                        {isSel ? "✓ Added" : "+ Add"}
                      </button>
                    </div>
                    {isOpen && (
                      <div className="px-4 py-2.5" style={{ background: CORAL + "04", borderTop: `1px solid ${CORAL}15` }}>
                        {report.description && (
                          <p className="text-[11px] leading-relaxed mb-1" style={{ color: N500 }}>{report.description}</p>
                        )}
                        {report.industry && (
                          <p className="text-[11px]" style={{ color: CORAL }}>Industry: {report.industry}</p>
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

  // ── Data Manager knowledge base list ─────────────────────────────────────
  function renderDataManagerList() {
    const DM_COLOR = "#0E7C6A"; // teal — distinct from violet accent and coral
    const selCount = selectedDmDocIds.size;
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
              Knowledge Base — {trendDmDocs.length} doc{trendDmDocs.length !== 1 ? "s" : ""}
            </span>
            {selCount > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: DM_COLOR, color: "#fff" }}>
                {selCount} added
              </span>
            )}
            {trendDmDocs.length > 0 && selCount < trendDmDocs.length && (
              <button
                onClick={(e) => { e.stopPropagation(); setSelectedDmDocIds(new Set(trendDmDocs.map(d => d.id))); }}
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
            {trendDmDocs.length === 0 ? (
              <p className="text-xs px-4 py-3" style={{ color: N400 }}>No knowledge base documents available.</p>
            ) : (
              trendDmDocs.map(doc => {
                const isOpen = expandedDmDocId === doc.id;
                const isSel  = selectedDmDocIds.has(doc.id);
                const name   = doc.originalName.replace(/\.[^.]+$/, "");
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
          <p className="text-sm leading-relaxed" style={{ color: VDK, whiteSpace: "pre-wrap" }}>
            {msg.content || null}
            {msg.streaming && (
              <span
                className="inline-block w-0.5 h-3.5 ml-0.5 align-middle rounded-sm"
                style={{ background: accentColor, animation: "pulse 1s cubic-bezier(0.4,0,0.6,1) infinite" }}
              />
            )}
          </p>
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
          </div>
        )}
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
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setShowHistory(s => !s)}
                    className="w-6 h-6 flex items-center justify-center rounded-full transition-opacity"
                    style={{
                      background: showHistory ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.15)",
                      opacity: showHistory ? 1 : 0.8,
                    }}
                    data-testid={`${testIdPrefix}-history-toggle`}
                    title="Previous conversations"
                  >
                    <Clock className="w-3 h-3" style={{ color: "#fff" }} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left" className="text-xs">Previous conversations</TooltipContent>
              </Tooltip>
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
                <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: N400 }}>Previous Conversations</span>
                <button
                  onClick={async () => {
                    for (const t of askThreads) {
                      await fetch(`/api/member/ask/threads/${t.id}`, { method: "DELETE", credentials: "include" });
                    }
                    void refetchAskThreads();
                    setShowHistory(false);
                  }}
                  className="flex items-center gap-1 text-[10px] opacity-50 hover:opacity-100 transition-opacity"
                  style={{ color: N500 }}
                  title="Clear history"
                >
                  <Trash2 className="w-3 h-3" /> Clear all
                </button>
              </div>
              <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                {askThreads.map((thread) => (
                  <button
                    key={thread.id}
                    onClick={async () => {
                      try {
                        const r = await fetch(`/api/member/ask/threads/${thread.id}/messages`, { credentials: "include" });
                        if (r.ok) {
                          const dbMsgs = await r.json() as { role: string; content: string; meta?: string | null }[];
                          const restored: ChatMessage[] = dbMsgs
                            .filter(m => m.role === "user" || m.role === "ai")
                            .map(m => {
                              let meta: ChatMessage["meta"];
                              if (m.meta) { try { meta = JSON.parse(m.meta) as ChatMessage["meta"]; } catch { /* skip */ } }
                              return { role: m.role as "user" | "ai", content: m.content, meta };
                            });
                          setMessages(restored);
                          setActiveThreadId(thread.id);
                          setExpanded(true);
                        }
                      } catch { /* non-fatal */ }
                      setShowHistory(false);
                    }}
                    className="text-left px-2.5 py-2 rounded-lg text-[11px] transition-colors hover:opacity-80 flex flex-col gap-0.5"
                    style={{ background: "#fff", border: `1px solid ${N200}`, color: VDK }}
                    data-testid={`${testIdPrefix}-history-item-${thread.id}`}
                  >
                    <span className="leading-snug line-clamp-2">{thread.title ?? "Conversation"}</span>
                    <span className="text-[10px]" style={{ color: N400 }}>
                      {new Date(thread.updatedAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Conversation thread ── */}
        {hasMessages && (
          <div className="px-4 py-3 flex flex-col gap-4 max-h-[520px] overflow-y-auto">
            {messages.map((msg, i) => (
              <div key={i} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
                {msg.role === "user" ? (
                  <div
                    className="text-sm px-3 py-2 rounded-xl max-w-[85%] leading-relaxed"
                    style={{ background: accentColor + "15", color: VDK, border: `1px solid ${accentColor}25` }}
                  >
                    {msg.content}
                  </div>
                ) : (
                  <div className="flex-1 min-w-0">
                    {msg.error ? (
                      <div className="text-xs px-3 py-2.5 rounded-lg" style={{ background: "#FDECEA", color: CORAL, border: "1px solid #FBBEBE" }}>
                        {msg.error}
                      </div>
                    ) : renderAiContent(msg)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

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
              disabled={!input.trim() || isPending || noneSelected}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white flex-shrink-0 mb-0.5 transition-opacity disabled:opacity-30"
              style={{ background: accentColor }}
              data-testid={`button-${testIdPrefix}-send`}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>

          {(expanded || hasMessages || input.length > 0) && tokensLeft !== null && (
            <div className="flex justify-end mt-1">
              <span className="text-[10px]" style={{ color: tokenColor }}>
                {tokensLeft.toLocaleString()} tokens left this month
              </span>
            </div>
          )}
        </div>

        {/* ── Trend reports list (below input when Trends Library is active) ── */}
        {trendsOn && trendReports.length > 0 && renderTrendList()}

        {/* ── Client reports list (below when Client Reports source is active) ── */}
        {clientReportsOn && myReports.length > 0 && renderClientReportList()}

        {/* ── Knowledge Base (Data Manager docs) — visible whenever AI-ready docs exist ── */}
        {trendDmDocs.length > 0 && renderDataManagerList()}
      </div>
    </TooltipProvider>
  );
}
