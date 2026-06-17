import { useState, useRef, useCallback, useEffect } from "react";
import { Sparkles, Send, Info, X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const VDK   = "#1E1B3A";
const VIO   = "#5566EE";
const CORAL = "#E8503A";
const N200  = "#EBEBEB";
const N400  = "#A89078";
const N500  = "#8A7260";

const MAX_TOKENS = 500;
const MAX_CHARS  = MAX_TOKENS * 4;

type Source = "trends" | "research" | "combined";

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
  helperText = "Ask Innovatr about this phase",
  infoText = "Ask Innovatr uses your Trends Library and research data to answer questions directly in this tab.",
  accentColor = VIO,
  defaultSource = "trends",
  testIdPrefix = "ask-innovatr",
}: Props) {
  const [input, setInput]       = useState("");
  const [expanded, setExpanded] = useState(false);
  const [response, setResponse] = useState<{ text: string; streaming: boolean; error?: string } | null>(null);
  const [isPending, setIsPending] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef    = useRef<AbortController | null>(null);

  const tokensUsed = Math.ceil(input.length / 4);
  const tokensLeft = MAX_TOKENS - tokensUsed;
  const tokenColor = tokensLeft < 50 ? CORAL : tokensLeft < 100 ? "#B8911A" : N400;

  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  const autoResize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, []);

  const handleSend = useCallback(async (text?: string) => {
    const q = (text ?? input).trim();
    if (!q || isPending) return;
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
    setExpanded(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setResponse({ text: "", streaming: true });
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
            setResponse(prev => prev ? { ...prev, text: prev.text + t } : null);
          } else if (event.type === "error") {
            const m = event.message;
            setResponse({ text: "", streaming: false, error: m });
          } else if (event.type === "done") {
            setResponse(prev => prev ? { ...prev, streaming: false } : null);
          }
        }
      }

      setResponse(prev => prev ? { ...prev, streaming: false } : null);
    } catch (e: unknown) {
      if (e instanceof Error && e.name === "AbortError") return;
      const msg = e instanceof Error ? e.message : "Something went wrong.";
      setResponse({ text: "", streaming: false, error: msg });
    } finally {
      setIsPending(false);
    }
  }, [input, isPending, defaultSource]);

  const handleClear = () => {
    abortRef.current?.abort();
    setResponse(null);
    setExpanded(false);
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div
        className="rounded-xl mb-5 transition-shadow"
        style={{
          border: `1.5px solid ${expanded || response ? accentColor + "40" : N200}`,
          background: "#fff",
          boxShadow: expanded || response ? `0 2px 12px ${accentColor}12` : "none",
        }}
        data-testid={`${testIdPrefix}-bar`}
      >
        {/* Bar header */}
        <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: expanded || response ? `1px solid ${N200}` : "none" }}>
          <div
            className="w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0"
            style={{ background: accentColor }}
          >
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </div>
          <span className="text-xs font-bold" style={{ color: VDK }}>Ask Innovatr</span>
          <span className="text-[10px]" style={{ color: N500 }}>{helperText}</span>
          <div className="flex items-center gap-1.5 ml-auto">
            {response && (
              <button
                onClick={handleClear}
                className="w-5 h-5 flex items-center justify-center rounded-full opacity-50 hover:opacity-100 transition-opacity"
                style={{ background: N200 }}
                data-testid={`${testIdPrefix}-clear`}
                title="Clear response"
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
                {infoText}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Input area */}
        <div className="px-4 py-3">
          <div className="flex gap-2 items-end">
            <textarea
              ref={textareaRef}
              value={input}
              placeholder={placeholder}
              rows={1}
              maxLength={MAX_CHARS}
              disabled={isPending}
              data-testid={`input-${testIdPrefix}`}
              onFocus={() => setExpanded(true)}
              onChange={e => { setInput(e.target.value); autoResize(); }}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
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
              onClick={() => handleSend()}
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

          {/* Tokens left */}
          {(expanded || input.length > 0) && (
            <div className="flex justify-end mt-1">
              <span className="text-[10px]" style={{ color: tokenColor }}>
                ~{Math.max(0, tokensLeft)} tokens left
              </span>
            </div>
          )}
        </div>

        {/* Response area */}
        {response && (
          <div
            className="px-4 pb-4"
            style={{ borderTop: `1px solid ${N200}` }}
            data-testid={`${testIdPrefix}-response`}
          >
            {response.error ? (
              <div className="mt-3 text-xs px-3 py-2.5 rounded-lg" style={{ background: "#FDECEA", color: CORAL, border: "1px solid #FBBEBE" }}>
                {response.error}
              </div>
            ) : (
              <div className="mt-3">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <Sparkles className="w-3 h-3" style={{ color: accentColor }} />
                  <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: accentColor }}>
                    {response.streaming ? "Thinking…" : "Ask Innovatr"}
                  </span>
                </div>
                <p className="text-sm leading-relaxed" style={{ color: VDK, whiteSpace: "pre-wrap" }}>
                  {response.text || (response.streaming ? <span style={{ color: N500 }}>Analysing…</span> : null)}
                  {response.streaming && <StreamingCursor color={accentColor} />}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
