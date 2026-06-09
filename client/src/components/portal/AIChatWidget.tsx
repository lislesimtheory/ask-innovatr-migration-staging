import { useState, useRef, useEffect, useCallback } from "react";
import { Sparkles, Send, X, Brain } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";

const VDK    = "#1E1B3A";
const N200   = "#EBEBEB";
const N500   = "#8A7260";
const VIO_LT = "#E8ECFF";

type Source = "trends" | "research" | "combined";

interface SSETokenEvent { type: "token"; text: string }
interface SSEDoneEvent  { type: "done" }
interface SSEErrorEvent { type: "error"; message: string }
type SSEEvent = SSETokenEvent | SSEDoneEvent | SSEErrorEvent;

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
  summary?: string;
  streaming?: boolean;
  error?: string;
}

function StreamingCursor({ color }: { color: string }) {
  return (
    <span
      className="inline-block w-0.5 h-3 ml-0.5 align-middle animate-pulse rounded-sm"
      style={{ background: color }}
    />
  );
}

interface AIChatWidgetProps {
  title?: string;
  subtitle?: string;
  prompts?: string[];
  placeholder?: string;
  accentColor?: string;
  /** @deprecated No longer used — responses now come from the real AI backend */
  responses?: string[];
  testIdPrefix?: string;
  defaultSource?: Source;
}

export function AIChatWidget({
  title = "AI Assistant",
  subtitle = "Ask me anything",
  prompts = [],
  placeholder = "Ask a question…",
  accentColor = "#5566EE",
  testIdPrefix = "ai-widget",
  defaultSource = "trends",
}: AIChatWidgetProps) {
  const isMobile = useIsMobile();
  const fabBottom   = isMobile ? 72 : 28;
  const panelBottom = isMobile ? 136 : 92;

  const [open, setOpen]         = useState(false);
  const [input, setInput]       = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isPending, setIsPending] = useState(false);

  const panelRef       = useRef<HTMLDivElement>(null);
  const fabRef         = useRef<HTMLButtonElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef       = useRef<AbortController | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        panelRef.current && !panelRef.current.contains(e.target as Node) &&
        fabRef.current && !fabRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const handleSend = useCallback(async (text?: string) => {
    const q = (text ?? input).trim();
    if (!q || isPending) return;
    setInput("");

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setMessages(prev => [...prev, { role: "user", text: q }]);
    setMessages(prev => [...prev, { role: "ai", streaming: true }]);
    setIsPending(true);

    try {
      const res = await fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ query: q, sources: defaultSource }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errJson: unknown = await res.json().catch(() => ({}));
        const errMsg =
          typeof errJson === "object" && errJson !== null && "message" in errJson
            ? String((errJson as { message: unknown }).message)
            : `Request failed (${res.status}). Please try again.`;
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
          const event = parseSSEEvent(line.slice("data: ".length));
          if (!event) continue;

          if (event.type === "token") {
            const tokenText = event.text;
            setMessages(prev => {
              const next = [...prev];
              const idx  = next.length - 1;
              next[idx]  = { ...next[idx], summary: (next[idx].summary ?? "") + tokenText };
              return next;
            });
          } else if (event.type === "error") {
            const errorMsg = event.message;
            setMessages(prev => {
              const next = [...prev];
              const idx  = next.length - 1;
              next[idx]  = { role: "ai", error: errorMsg };
              return next;
            });
          } else if (event.type === "done") {
            setMessages(prev => {
              const next = [...prev];
              const idx  = next.length - 1;
              next[idx]  = { ...next[idx], streaming: false };
              return next;
            });
          }
        }
      }

      setMessages(prev => {
        const next = [...prev];
        const idx  = next.length - 1;
        if (next[idx]?.streaming) next[idx] = { ...next[idx], streaming: false };
        return next;
      });
    } catch (e: unknown) {
      if (e instanceof Error && e.name === "AbortError") return;
      const msg = e instanceof Error ? e.message : "Something went wrong. Please try again.";
      setMessages(prev => {
        const next = [...prev];
        const idx  = next.length - 1;
        next[idx]  = { role: "ai", error: msg };
        return next;
      });
    } finally {
      setIsPending(false);
    }
  }, [input, isPending, defaultSource]);

  return (
    <>
      {/* FAB button — fixed bottom-right */}
      <button
        ref={fabRef}
        onClick={() => setOpen(o => !o)}
        data-testid={`button-${testIdPrefix}-open`}
        className="fixed z-[9998] flex items-center justify-center transition-transform active:scale-95"
        style={{
          bottom: fabBottom,
          right: 28,
          width: 52,
          height: 52,
          borderRadius: "50%",
          background: accentColor,
          boxShadow: "0 4px 20px rgba(0,0,0,0.22), 0 1px 6px rgba(0,0,0,0.12)",
          border: "none",
          cursor: "pointer",
        }}
        aria-label={`Open ${title}`}
      >
        {open
          ? <X className="w-5 h-5 text-white" />
          : <Brain className="w-5 h-5 text-white" />
        }
      </button>

      {/* Chat panel — fixed above FAB */}
      {open && (
        <div
          ref={panelRef}
          style={{
            position: "fixed",
            bottom: panelBottom,
            right: 28,
            width: isMobile ? "calc(100vw - 32px)" : 360,
            maxHeight: `min(520px, calc(100vh - ${panelBottom + 20}px))`,
            background: "#fff",
            border: `1px solid ${N200}`,
            borderRadius: 16,
            boxShadow: "0 8px 32px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.08)",
            overflow: "hidden",
            zIndex: 9999,
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* Header */}
          <div
            className="flex items-center gap-2 px-4 py-3 flex-shrink-0"
            style={{ background: VDK, borderBottom: `1px solid rgba(255,255,255,0.08)` }}
          >
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{ background: accentColor }}
            >
              <Brain className="w-4 h-4 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white leading-tight">{title}</div>
              <div className="text-[10px] opacity-60 text-white">{subtitle}</div>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="w-6 h-6 flex items-center justify-center rounded-full text-white opacity-50 hover:opacity-100"
              style={{ background: "rgba(255,255,255,0.12)" }}
              data-testid={`button-${testIdPrefix}-close`}
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          {/* Messages */}
          <div
            className="overflow-y-auto px-3 py-3 space-y-3 flex-1"
            style={{ background: "#FAFAFA" }}
          >
            {messages.length === 0 && (
              <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
                <div
                  className="w-11 h-11 rounded-2xl flex items-center justify-center"
                  style={{ background: `linear-gradient(135deg, ${accentColor}, ${accentColor}99)` }}
                >
                  <Brain className="w-5 h-5 text-white" />
                </div>
                <p className="text-xs font-semibold" style={{ color: VDK }}>{title}</p>
                <p className="text-[11px]" style={{ color: N500 }}>{subtitle}</p>
              </div>
            )}

            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                {m.role === "user" ? (
                  <div
                    className="max-w-[85%] px-3 py-2 rounded-xl text-xs text-white"
                    style={{ background: accentColor }}
                    data-testid={`${testIdPrefix}-user-msg-${i}`}
                  >
                    {m.text}
                  </div>
                ) : m.error ? (
                  <div
                    className="max-w-[90%] px-3 py-2.5 rounded-xl text-xs leading-relaxed"
                    style={{ background: "#FDECEA", color: "#E8503A", border: "1px solid #FBBEBE" }}
                    data-testid={`${testIdPrefix}-ai-error-${i}`}
                  >
                    {m.error}
                  </div>
                ) : m.streaming && !m.summary ? (
                  <div
                    className="flex items-center gap-2 px-3 py-2 rounded-xl"
                    style={{ background: "#fff", border: `1px solid ${N200}`, color: N500 }}
                    data-testid={`${testIdPrefix}-ai-loading-${i}`}
                  >
                    <Sparkles className="w-3 h-3 animate-pulse" style={{ color: accentColor }} />
                    <span className="text-xs">
                      {defaultSource === "research" ? "Analysing your research…" : defaultSource === "combined" ? "Analysing sources…" : "Analysing trends…"}
                    </span>
                  </div>
                ) : (
                  <div
                    className="max-w-[90%] px-3 py-2.5 rounded-xl text-xs leading-relaxed"
                    style={{ background: "#fff", border: `1px solid ${N200}`, color: VDK }}
                    data-testid={`${testIdPrefix}-ai-msg-${i}`}
                  >
                    {m.summary || <span style={{ color: N500 }}>Analysing sources…</span>}
                    {m.streaming && <StreamingCursor color={accentColor} />}
                  </div>
                )}
              </div>
            ))}

            <div ref={messagesEndRef} />
          </div>

          {/* Suggested prompts (only when no messages) */}
          {messages.length === 0 && prompts.length > 0 && (
            <div className="px-3 pb-2 flex flex-col gap-1.5" style={{ background: "#FAFAFA" }}>
              {prompts.map(p => (
                <button
                  key={p}
                  onClick={() => handleSend(p)}
                  className="w-full text-left text-xs px-3 py-2 rounded-lg"
                  style={{ background: "#F0EDF8", border: `1px solid ${VIO_LT}`, color: accentColor }}
                  data-testid={`${testIdPrefix}-prompt-${p.substring(0, 10)}`}
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <div
            className="px-3 py-3 flex gap-2 flex-shrink-0"
            style={{ borderTop: `1px solid ${N200}`, background: "#fff" }}
          >
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && !isPending && handleSend()}
              className="flex-1 rounded-lg px-3 py-2 text-xs focus:outline-none"
              style={{ background: "#F5F5F5", border: `1.5px solid ${N200}`, color: VDK }}
              placeholder={placeholder}
              disabled={isPending}
              data-testid={`input-${testIdPrefix}`}
            />
            <button
              onClick={() => handleSend()}
              disabled={!input.trim() || isPending}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white flex-shrink-0 transition-opacity disabled:opacity-40"
              style={{ background: accentColor }}
              data-testid={`button-${testIdPrefix}-send`}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
