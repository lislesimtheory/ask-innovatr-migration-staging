import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Send, Info, X, BookOpen, FlaskConical, Layers, ChevronDown, ChevronUp, Lightbulb, ListChecks, Quote } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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

interface RaStatus { tokensUsed: number; monthlyTokenBudget: number; isEnabled: boolean }

interface AIFinding {
  text:        string;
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
  role:        "user" | "ai";
  content:     string;
  streaming?:  boolean;
  error?:      string;
  meta?:       MetaPayload;
}

// ── Phase config ──────────────────────────────────────────────────────────────
const NEXT_STEPS_LABEL: Record<Phase, string> = {
  explore: "Suggested Tests",
  test:    "What to Watch",
  act:     "Next Steps",
};

// ── Suggested prompts per phase × source ─────────────────────────────────────
type SourceKey = "trends" | "research" | "combined";
const SUGGESTED: Record<Phase, Record<SourceKey, string[]>> = {
  explore: {
    trends:   [
      "What are the biggest signals in my category I should explore before testing?",
      "Which market trends are most relevant to my industry right now?",
      "What's the most underserved consumer need in the trends library?",
    ],
    research: [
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
    trends:   [
      "What benchmarks should I test my concept against?",
      "What has category research typically shown about consumer acceptance?",
      "What's a strong hypothesis worth putting to the test right now?",
    ],
    research: [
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
    trends:   [
      "Which market trends should I be acting on right now?",
      "What market moves would have the fastest time-to-value?",
      "Where is the biggest opportunity in the trends I haven't addressed?",
    ],
    research: [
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
  { key: "trends"   as const, label: "Trends Library", Icon: BookOpen     },
  { key: "research" as const, label: "My Reports",     Icon: FlaskConical },
  { key: "deep"     as const, label: "Deep Research",  Icon: Layers       },
] as const;
type PillKey = (typeof PILLS)[number]["key"];

function deriveSource(t: boolean, r: boolean, d: boolean): SourceKey {
  if (d || (t && r)) return "combined";
  if (r) return "research";
  return "trends";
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
  const [trendsOn,  setTrendsOn]  = useState(phase !== "test");
  const [reportsOn, setReportsOn] = useState(phase !== "explore");
  const [deepOn,    setDeepOn]    = useState(false);
  const [showSuggest, setShowSuggest] = useState(false);

  const [input,     setInput]     = useState("");
  const [messages,  setMessages]  = useState<ChatMessage[]>([]);
  const [expanded,  setExpanded]  = useState(false);
  const [isPending, setIsPending] = useState(false);

  const textareaRef  = useRef<HTMLTextAreaElement>(null);
  const abortRef     = useRef<AbortController | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const queryClient  = useQueryClient();

  // ── Data fetches ─────────────────────────────────────────────────────────
  const { data: raStatus } = useQuery<RaStatus>({
    queryKey: ["/api/member/ra/status"],
    queryFn: async () => {
      const r = await fetch("/api/member/ra/status", { credentials: "include" });
      if (!r.ok) throw new Error("unavailable");
      return r.json() as Promise<RaStatus>;
    },
    staleTime: 30_000,
  });

  const { data: trendReports = [] } = useQuery<{ id: string }[]>({
    queryKey: ["/api/reports"],
    queryFn: async () => {
      const r = await fetch("/api/reports");
      if (!r.ok) throw new Error("failed");
      return r.json() as Promise<{ id: string }[]>;
    },
    staleTime: 60_000,
  });

  const { data: myReports = [] } = useQuery<{ id: string }[]>({
    queryKey: ["/api/member/client-reports"],
    queryFn: async () => {
      const r = await fetch("/api/member/client-reports", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<{ id: string }[]>;
    },
    staleTime: 60_000,
  });

  // ── Derived ───────────────────────────────────────────────────────────────
  const sources       = deriveSource(trendsOn, reportsOn, deepOn);
  const noneSelected  = !trendsOn && !reportsOn && !deepOn;
  const tokensLeft    = raStatus ? Math.max(0, raStatus.monthlyTokenBudget - raStatus.tokensUsed) : null;
  const tokenColor    = tokensLeft === null ? N400 : tokensLeft < 5000 ? CORAL : tokensLeft < 20000 ? "#B8911A" : N400;
  const hasMessages   = messages.length > 0;
  const prompts       = SUGGESTED[phase][sources];
  const defaultInfo   = `Ask Innovatr is phase-aware. In ${phase.charAt(0).toUpperCase() + phase.slice(1)} it focuses on ${
    phase === "explore" ? "discovery — what to test" :
    phase === "test"    ? "interpretation — what your results mean" :
    "action — what to do next"
  }. Toggle sources above to control which library is searched.`;

  // ── Cleanup ───────────────────────────────────────────────────────────────
  useEffect(() => { return () => { abortRef.current?.abort(); }; }, []);

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, []);

  // ── Pill toggle ───────────────────────────────────────────────────────────
  const togglePill = (key: PillKey) => {
    if (key === "deep") {
      const next = !deepOn;
      setDeepOn(next);
      if (next) { setTrendsOn(true); setReportsOn(true); }
      else      { setTrendsOn(false); setReportsOn(false); }
    } else {
      if (key === "trends")   setTrendsOn(p => !p);
      if (key === "research") setReportsOn(p => !p);
      setDeepOn(false);
    }
  };

  // ── Send ──────────────────────────────────────────────────────────────────
  const handleSend = useCallback(async (overrideText?: string) => {
    const q = (overrideText ?? input).trim();
    if (!q || isPending || noneSelected) return;

    setInput("");
    setShowSuggest(false);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setExpanded(true);

    const userMsg: ChatMessage = { role: "user", content: q };
    const aiMsg:   ChatMessage = { role: "ai",   content: "", streaming: true };
    setMessages(prev => [...prev, userMsg, aiMsg]);
    setIsPending(true);

    // Scroll so the top of the Ask Innovatr box stays in view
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
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, content: last.content + t };
              return copy;
            });
          } else if (event.type === "meta") {
            const { findings, recommendations, citations } = event;
            setMessages(prev => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last?.role === "ai") copy[copy.length - 1] = { ...last, meta: { findings, recommendations, citations } };
              return copy;
            });
          } else if (event.type === "error") {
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
  }, [input, isPending, noneSelected, sources, phase, deepOn, messages, queryClient]);

  const handleClear = () => {
    abortRef.current?.abort();
    setMessages([]);
    setExpanded(false);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  // ── Count badges ──────────────────────────────────────────────────────────
  const pillCount = (key: PillKey): string | null => {
    if (key === "trends"   && trendReports.length > 0) return String(trendReports.length);
    if (key === "research" && myReports.length > 0)    return String(myReports.length);
    return null;
  };
  const pillActive = (key: PillKey) =>
    key === "trends" ? trendsOn : key === "research" ? reportsOn : deepOn;

  // ── Render helpers ────────────────────────────────────────────────────────
  function renderAiContent(msg: ChatMessage) {
    const isThinking = msg.streaming && !msg.content;

    return (
      <div>
        {/* Main answer */}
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

        {/* Structured panels — shown once streaming is done */}
        {!msg.streaming && msg.meta && (
          <div className="mt-3 flex flex-col gap-2">
            {/* Insights */}
            {msg.meta.findings && msg.meta.findings.length > 0 && (
              <div className="rounded-lg p-3" style={{ background: accentColor + "08", border: `1px solid ${accentColor}20` }}>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Lightbulb className="w-3 h-3 flex-shrink-0" style={{ color: accentColor }} />
                  <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: accentColor }}>Insights</span>
                </div>
                <ul className="flex flex-col gap-1">
                  {msg.meta.findings.slice(0, 4).map((f, i) => (
                    <li key={i} className="text-xs leading-snug flex gap-1.5" style={{ color: VDK }}>
                      <span className="flex-shrink-0 mt-0.5 w-1 h-1 rounded-full" style={{ background: accentColor, marginTop: 6 }} />
                      {findingText(f)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Next Steps (phase-labelled) */}
            {msg.meta.recommendations && msg.meta.recommendations.length > 0 && (
              <div className="rounded-lg p-3" style={{ background: CORAL + "08", border: `1px solid ${CORAL}20` }}>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <ListChecks className="w-3 h-3 flex-shrink-0" style={{ color: CORAL }} />
                  <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: CORAL }}>
                    {NEXT_STEPS_LABEL[phase]}
                  </span>
                </div>
                <ul className="flex flex-col gap-1">
                  {msg.meta.recommendations.slice(0, 4).map((rec, i) => {
                    const text = typeof rec === "string" ? rec : rec.action;
                    return (
                      <li key={i} className="text-xs leading-snug flex gap-1.5" style={{ color: VDK }}>
                        <span className="flex-shrink-0 font-bold text-[10px]" style={{ color: CORAL, minWidth: 12 }}>{i + 1}.</span>
                        {text}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Sources */}
            {msg.meta.citations && msg.meta.citations.length > 0 && (
              <div className="rounded-lg p-3" style={{ background: N200 + "60", border: `1px solid ${N200}` }}>
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Quote className="w-3 h-3 flex-shrink-0" style={{ color: N500 }} />
                  <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: N500 }}>Sources</span>
                </div>
                <ul className="flex flex-col gap-0.5">
                  {msg.meta.citations.slice(0, 6).map((c, i) => (
                    <li key={i} className="text-[11px] leading-snug" style={{ color: N500 }}>
                      {c.label}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div
        ref={containerRef}
        className="rounded-xl mb-5 transition-shadow"
        style={{
          border: `1.5px solid ${expanded || hasMessages ? accentColor + "40" : N200}`,
          background: "#fff",
          boxShadow: expanded || hasMessages ? `0 2px 16px ${accentColor}10` : "none",
        }}
        data-testid={`${testIdPrefix}-bar`}
      >
        {/* ── Header ── */}
        <div
          className="flex items-center gap-2 px-3 py-2.5 flex-wrap"
          style={{ borderBottom: `1px solid ${N200}` }}
        >
          {/* Logo */}
          <img
            src={innovatrLogo}
            alt="Ask Innovatr"
            className="h-5 w-auto object-contain flex-shrink-0"
            style={{ maxWidth: 80 }}
          />

          {/* Divider */}
          <div className="w-px h-4 flex-shrink-0" style={{ background: N300 }} />

          {/* Source pills */}
          <div className="flex items-center gap-1 flex-wrap flex-1">
            {PILLS.map(({ key, label, Icon }) => {
              const active = pillActive(key);
              const count  = pillCount(key);
              return (
                <button
                  key={key}
                  onClick={() => togglePill(key)}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-all flex-shrink-0"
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

          {/* Actions */}
          <div className="flex items-center gap-1.5 ml-auto flex-shrink-0">
            {hasMessages && (
              <button
                onClick={handleClear}
                className="w-5 h-5 flex items-center justify-center rounded-full opacity-50 hover:opacity-100 transition-opacity"
                style={{ background: N200 }}
                data-testid={`${testIdPrefix}-clear`}
                title="Clear conversation"
              >
                <X className="w-3 h-3" style={{ color: VDK }} />
              </button>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button className="w-5 h-5 flex items-center justify-center opacity-50 hover:opacity-100 transition-opacity">
                  <Info className="w-3.5 h-3.5" style={{ color: N400 }} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-xs text-xs">
                {infoText ?? defaultInfo}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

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

        {/* ── Suggested prompts (shown when expanded, no messages yet) ── */}
        {!hasMessages && showSuggest && (
          <div className="px-4 pt-3 pb-1 flex flex-wrap gap-1.5">
            {prompts.map((p, i) => (
              <button
                key={i}
                onClick={() => void handleSend(p)}
                disabled={noneSelected}
                className="text-[11px] px-2.5 py-1 rounded-full text-left transition-colors disabled:opacity-40"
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

          {/* No-source warning */}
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

            {/* Suggest toggle */}
            {!hasMessages && !isPending && (
              <button
                onClick={() => setShowSuggest(s => !s)}
                className="mb-0.5 flex-shrink-0 opacity-40 hover:opacity-80 transition-opacity"
                title={showSuggest ? "Hide suggestions" : "Show suggestions"}
                data-testid={`${testIdPrefix}-suggest-toggle`}
              >
                {showSuggest
                  ? <ChevronUp className="w-3.5 h-3.5" style={{ color: N400 }} />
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

          {/* Token counter */}
          {(expanded || hasMessages || input.length > 0) && tokensLeft !== null && (
            <div className="flex justify-end mt-1">
              <span className="text-[10px]" style={{ color: tokenColor }}>
                {tokensLeft.toLocaleString()} tokens left this month
              </span>
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
