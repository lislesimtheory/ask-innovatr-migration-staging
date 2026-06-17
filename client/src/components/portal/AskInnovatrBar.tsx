import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Send, Info, X, BookOpen, FlaskConical, Layers, ChevronDown, ChevronUp } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const VDK   = "#1E1B3A";
const VIO   = "#5566EE";
const CORAL = "#E8503A";
const N200  = "#EBEBEB";
const N300  = "#D4CBC2";
const N400  = "#A89078";
const N500  = "#8A7260";

type Phase = "explore" | "test" | "act";

interface RaStatus { tokensUsed: number; monthlyTokenBudget: number; isEnabled: boolean }

// ── Phase-aware suggested prompts ────────────────────────────────────────────
const SUGGESTED: Record<Phase, Record<"trends" | "research" | "combined", string[]>> = {
  explore: {
    trends: [
      "What are the biggest category trends I should explore before deciding what to test?",
      "Which market signals are most relevant to my industry right now?",
      "What's the most underserved consumer need showing up in the trends library?",
    ],
    research: [
      "What gaps exist in my past research coverage?",
      "Which areas haven't I explored yet based on my portfolio?",
      "What patterns keep recurring across my existing reports?",
    ],
    combined: [
      "How do current market trends compare to what I've already researched?",
      "Where should I focus my exploration to find the best test opportunity?",
      "What's the biggest blind spot between the trends library and my research?",
    ],
  },
  test: {
    trends: [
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
    trends: [
      "Which market trends should I be acting on right now?",
      "What market moves would have the fastest time-to-value?",
      "Where is the biggest opportunity in the trends I haven't addressed yet?",
    ],
    research: [
      "What do my research results say I should do next?",
      "What's the highest-priority action from my completed studies?",
      "Where is the biggest performance gap I need to close?",
    ],
    combined: [
      "Based on all my data, what's the clearest action I should take?",
      "Where is the gap between market trends and my current research position?",
      "What should I do in the next 30 days based on everything I know?",
    ],
  },
};

// ── Source pill definitions ───────────────────────────────────────────────────
const PILLS = [
  { key: "trends"   as const, label: "Trends Library", Icon: BookOpen     },
  { key: "research" as const, label: "My Reports",     Icon: FlaskConical },
  { key: "deep"     as const, label: "Deep Research",  Icon: Layers       },
] as const;
type PillKey = (typeof PILLS)[number]["key"];

function deriveSource(t: boolean, r: boolean, d: boolean): "trends" | "research" | "combined" {
  if (d || (t && r)) return "combined";
  if (r) return "research";
  return "trends"; // default even if nothing selected
}

// ── Conversation ──────────────────────────────────────────────────────────────
interface ChatMessage {
  role: "user" | "ai";
  content: string;
  streaming?: boolean;
  error?: string;
}

interface SSETokenEvent { type: "token"; text: string }
interface SSEDoneEvent  { type: "done" }
interface SSEErrorEvent { type: "error"; message: string }
type SSEEvent = SSETokenEvent | SSEDoneEvent | SSEErrorEvent;

function parseSSE(raw: string): SSEEvent | null {
  try {
    const p = JSON.parse(raw) as unknown;
    if (p && typeof p === "object" && "type" in p) return p as SSEEvent;
  } catch { /* skip */ }
  return null;
}

function StreamingCursor({ color }: { color: string }) {
  return (
    <span
      className="inline-block w-0.5 h-3 ml-0.5 align-middle animate-pulse rounded-sm"
      style={{ background: color }}
    />
  );
}

// ── Component ─────────────────────────────────────────────────────────────────
interface Props {
  phase: Phase;
  placeholder?: string;
  infoText?: string;
  accentColor?: string;
  testIdPrefix?: string;
}

export function AskInnovatrBar({
  phase,
  placeholder = "Ask anything about your research…",
  infoText,
  accentColor = VIO,
  testIdPrefix = "ask-innovatr",
}: Props) {
  // Default active sources per phase
  const [trendsOn,   setTrendsOn]   = useState(phase !== "test");
  const [reportsOn,  setReportsOn]  = useState(phase !== "explore");
  const [deepOn,     setDeepOn]     = useState(false);
  const [showSuggest, setShowSuggest] = useState(false);

  const [input, setInput]       = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [isPending, setIsPending] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef    = useRef<AbortController | null>(null);
  const bottomRef   = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  // ── Fetch token budget ───────────────────────────────────────────────────
  const { data: raStatus } = useQuery<RaStatus>({
    queryKey: ["/api/member/ra/status"],
    queryFn: async () => {
      const r = await fetch("/api/member/ra/status", { credentials: "include" });
      if (!r.ok) throw new Error("status unavailable");
      return r.json() as Promise<RaStatus>;
    },
    staleTime: 30_000,
  });

  // ── Fetch report counts ──────────────────────────────────────────────────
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

  const trendCount = trendReports.length;
  const myCount    = myReports.length;

  // ── Derived state ────────────────────────────────────────────────────────
  const sources    = deriveSource(trendsOn, reportsOn, deepOn);
  const tokensLeft = raStatus ? Math.max(0, raStatus.monthlyTokenBudget - raStatus.tokensUsed) : null;
  const tokenColor = tokensLeft === null ? N400 : tokensLeft < 5000 ? CORAL : tokensLeft < 20000 ? "#B8911A" : N400;
  const hasMessages = messages.length > 0;

  const suggestedPrompts = SUGGESTED[phase][sources];
  const defaultInfoText  = `Ask Innovatr is phase-aware — in ${phase.charAt(0).toUpperCase() + phase.slice(1)} mode it focuses on ${
    phase === "explore" ? "discovering what to test" :
    phase === "test"    ? "interpreting your research results" :
    "deciding what to do next"
  }. Toggle sources above to control which library is searched.`;

  // ── Effects ──────────────────────────────────────────────────────────────
  useEffect(() => { return () => { abortRef.current?.abort(); }; }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, []);

  // ── Toggle pill handler ──────────────────────────────────────────────────
  const togglePill = (key: PillKey) => {
    if (key === "trends")   { setTrendsOn(p => !p); setDeepOn(false); }
    if (key === "research") { setReportsOn(p => !p); setDeepOn(false); }
    if (key === "deep")     {
      const next = !deepOn;
      setDeepOn(next);
      if (next) { setTrendsOn(true); setReportsOn(true); }
    }
  };

  // ── Send ─────────────────────────────────────────────────────────────────
  const handleSend = useCallback(async (overrideText?: string) => {
    const q = (overrideText ?? input).trim();
    if (!q || isPending) return;

    setInput("");
    setShowSuggest(false);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setExpanded(true);

    const userMsg: ChatMessage = { role: "user", content: q };
    const aiMsg:   ChatMessage = { role: "ai",   content: "", streaming: true };
    setMessages(prev => [...prev, userMsg, aiMsg]);
    setIsPending(true);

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
        body: JSON.stringify({ query: q, sources, history, phase }),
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
  }, [input, isPending, sources, phase, messages, queryClient]);

  const handleClear = () => {
    abortRef.current?.abort();
    setMessages([]);
    setExpanded(false);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  // ── Pill count label ─────────────────────────────────────────────────────
  const pillCount = (key: PillKey) => {
    if (key === "trends")   return trendCount > 0 ? `${trendCount}` : null;
    if (key === "research") return myCount > 0    ? `${myCount}`    : null;
    return null;
  };

  const pillActive = (key: PillKey) =>
    key === "trends" ? trendsOn : key === "research" ? reportsOn : deepOn;

  return (
    <TooltipProvider delayDuration={200}>
      <div
        className="rounded-xl mb-5 transition-shadow"
        style={{
          border: `1.5px solid ${expanded || hasMessages ? accentColor + "40" : N200}`,
          background: "#fff",
          boxShadow: expanded || hasMessages ? `0 2px 12px ${accentColor}12` : "none",
        }}
        data-testid={`${testIdPrefix}-bar`}
      >
        {/* ── Header: logo + source pills + info ── */}
        <div
          className="flex items-center gap-2 px-3 py-2.5 flex-wrap gap-y-1.5"
          style={{ borderBottom: `1px solid ${N200}` }}
        >
          {/* Logo */}
          <div
            className="w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0"
            style={{ background: accentColor }}
          >
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="text-xs font-bold flex-shrink-0" style={{ color: VDK }}>Ask Innovatr</span>

          {/* Divider */}
          <div className="w-px h-4 flex-shrink-0" style={{ background: N300 }} />

          {/* Multi-select source pills */}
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
                {infoText ?? defaultInfoText}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* ── Conversation thread ── */}
        {hasMessages && (
          <div className="px-4 py-3 flex flex-col gap-3 max-h-80 overflow-y-auto">
            {messages.map((msg, i) => (
              <div key={i} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
                {msg.role === "user" ? (
                  <div
                    className="text-xs px-3 py-2 rounded-xl max-w-[85%] leading-relaxed"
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
                    ) : (
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <Sparkles className="w-3 h-3 flex-shrink-0" style={{ color: accentColor }} />
                          <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: accentColor }}>
                            {msg.streaming ? "Thinking…" : "Ask Innovatr"}
                          </span>
                        </div>
                        <p className="text-sm leading-relaxed" style={{ color: VDK, whiteSpace: "pre-wrap" }}>
                          {msg.content || (msg.streaming ? <span style={{ color: N500 }}>Analysing…</span> : null)}
                          {msg.streaming && <StreamingCursor color={accentColor} />}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        )}

        {/* ── Suggested prompts (collapsible) ── */}
        {!hasMessages && (expanded || showSuggest) && (
          <div className="px-4 pt-3 pb-1 flex flex-wrap gap-1.5">
            {suggestedPrompts.map((p, i) => (
              <button
                key={i}
                onClick={() => void handleSend(p)}
                className="text-[11px] px-2.5 py-1 rounded-full text-left transition-colors"
                style={{
                  background: accentColor + "10",
                  color: accentColor,
                  border: `1px solid ${accentColor}30`,
                }}
                data-testid={`${testIdPrefix}-suggest-${i}`}
              >
                {p}
              </button>
            ))}
          </div>
        )}

        {/* ── Input area ── */}
        <div className="px-4 py-3" style={hasMessages ? { borderTop: `1px solid ${N200}` } : {}}>
          <div className="flex gap-2 items-end">
            <textarea
              ref={textareaRef}
              value={input}
              placeholder={hasMessages ? "Ask a follow-up question…" : placeholder}
              rows={1}
              disabled={isPending}
              data-testid={`input-${testIdPrefix}`}
              onFocus={() => { setExpanded(true); setShowSuggest(true); }}
              onBlur={() => { if (!input.trim()) setShowSuggest(false); }}
              onChange={e => { setInput(e.target.value); autoResize(); }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              className="flex-1 resize-none text-sm outline-none leading-relaxed bg-transparent"
              style={{ color: VDK, minHeight: 24, maxHeight: 160, overflowY: "auto" }}
            />
            {/* Suggest toggle (only when no messages) */}
            {!hasMessages && !isPending && (
              <button
                onClick={() => setShowSuggest(s => !s)}
                className="mb-0.5 flex-shrink-0 opacity-50 hover:opacity-100 transition-opacity"
                title="Suggested questions"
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
              disabled={!input.trim() || isPending}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white flex-shrink-0 mb-0.5 transition-opacity disabled:opacity-35"
              style={{ background: accentColor }}
              data-testid={`button-${testIdPrefix}-send`}
            >
              {isPending
                ? <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                : <Send className="w-3.5 h-3.5" />
              }
            </button>
          </div>

          {/* Token counter — from DB, shown when expanded */}
          {(expanded || hasMessages || input.length > 0) && (
            <div className="flex justify-end mt-1">
              {tokensLeft === null ? (
                <span className="text-[10px]" style={{ color: N400 }}>—</span>
              ) : (
                <span className="text-[10px]" style={{ color: tokenColor }}>
                  {tokensLeft.toLocaleString()} tokens left this month
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
