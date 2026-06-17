import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles, Send, Info, X, BookOpen, FlaskConical, Layers } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const VDK   = "#1E1B3A";
const VIO   = "#5566EE";
const CORAL = "#E8503A";
const N200  = "#EBEBEB";
const N400  = "#A89078";
const N500  = "#8A7260";

type Source = "trends" | "research" | "combined";

interface RaStatus { tokensUsed: number; monthlyTokenBudget: number; isEnabled: boolean }

const SOURCE_PILLS: { value: Source; label: string; Icon: React.ElementType }[] = [
  { value: "trends",   label: "Trends",        Icon: BookOpen     },
  { value: "research", label: "My Reports",    Icon: FlaskConical },
  { value: "combined", label: "Deep Research", Icon: Layers       },
];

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

interface Props {
  placeholder?: string;
  helperText?: string;
  infoText?: string;
  accentColor?: string;
  defaultSource?: Source;
  testIdPrefix?: string;
}

export function AskInnovatrBar({
  placeholder = "Ask anything about your research…",
  helperText,
  infoText = "Ask Innovatr uses your Trends Library and research data to answer questions directly in this tab. Follow-up questions are supported.",
  accentColor = VIO,
  defaultSource = "trends",
  testIdPrefix = "ask-innovatr",
}: Props) {
  const [source, setSource]       = useState<Source>(defaultSource);
  const [input, setInput]         = useState("");
  const [messages, setMessages]   = useState<ChatMessage[]>([]);
  const [expanded, setExpanded]   = useState(false);
  const [isPending, setIsPending] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef    = useRef<AbortController | null>(null);
  const bottomRef   = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const { data: raStatus } = useQuery<RaStatus>({
    queryKey: ["/api/member/ra/status"],
    queryFn: async () => {
      const r = await fetch("/api/member/ra/status", { credentials: "include" });
      if (!r.ok) throw new Error("status unavailable");
      return r.json() as Promise<RaStatus>;
    },
    staleTime: 30_000,
  });

  const tokensLeft  = raStatus ? Math.max(0, raStatus.monthlyTokenBudget - raStatus.tokensUsed) : null;
  const tokenColor  = tokensLeft === null ? N400 : tokensLeft < 5000 ? CORAL : tokensLeft < 20000 ? "#B8911A" : N400;

  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, []);

  const handleSend = useCallback(async () => {
    const q = input.trim();
    if (!q || isPending) return;

    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setExpanded(true);

    const userMsg: ChatMessage = { role: "user", content: q };
    const aiMsg:   ChatMessage = { role: "ai",   content: "", streaming: true };

    setMessages(prev => [...prev, userMsg, aiMsg]);
    setIsPending(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Build history from settled messages (exclude any currently-streaming placeholder)
    const history = messages
      .filter(m => !m.streaming)
      .map(m => ({ role: m.role, content: m.content }));

    try {
      const res = await fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ query: q, sources: source, history }),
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

      // Refresh token count after a query completes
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
  }, [input, isPending, source, messages, queryClient]);

  const handleClear = () => {
    abortRef.current?.abort();
    setMessages([]);
    setExpanded(false);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  const hasMessages = messages.length > 0;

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
        {/* ── Header: logo + source pills + actions ── */}
        <div
          className="flex items-center gap-2 px-3 py-2 flex-wrap"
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

          {/* Source pills */}
          <div className="flex items-center gap-1 flex-wrap">
            {SOURCE_PILLS.map(({ value, label, Icon }) => {
              const active = source === value;
              return (
                <button
                  key={value}
                  onClick={() => setSource(value)}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors flex-shrink-0"
                  style={{
                    background: active ? accentColor : N200,
                    color:      active ? "#fff" : N500,
                  }}
                  data-testid={`${testIdPrefix}-source-${value}`}
                >
                  <Icon className="w-3 h-3" />
                  {label}
                </button>
              );
            })}
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-1.5 ml-auto">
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
            {helperText && (
              <span className="text-[10px] hidden sm:inline" style={{ color: N500 }}>{helperText}</span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button className="w-5 h-5 flex items-center justify-center opacity-50 hover:opacity-100 transition-opacity">
                  <Info className="w-3.5 h-3.5" style={{ color: N400 }} />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left" className="max-w-xs text-xs">
                {infoText}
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
              onFocus={() => setExpanded(true)}
              onChange={e => { setInput(e.target.value); autoResize(); }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              className="flex-1 resize-none text-sm outline-none leading-relaxed bg-transparent"
              style={{
                color: VDK,
                minHeight: 24,
                maxHeight: 160,
                overflowY: "auto",
              }}
            />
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

          {/* Tokens left — pulled from monthly budget in DB */}
          {(expanded || hasMessages || input.length > 0) && (
            <div className="flex justify-end mt-1">
              {tokensLeft === null ? (
                <span className="text-[10px]" style={{ color: N400 }}>Loading…</span>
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
