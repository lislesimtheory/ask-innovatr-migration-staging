import { useState, useRef, useEffect } from "react";
import { Sparkles, Send } from "lucide-react";

const VDK  = "#1E1B3A";
const N200 = "#EBEBEB";
const N500 = "#8A7260";
const VIO_LT = "#ECEAFF";

interface AIChatWidgetProps {
  title?: string;
  subtitle?: string;
  prompts?: string[];
  placeholder?: string;
  accentColor?: string;
  responses: string[];
  testIdPrefix?: string;
}

export function AIChatWidget({
  title = "AI Assistant",
  subtitle = "Ask me anything",
  prompts = [],
  placeholder = "Ask a question…",
  accentColor = "#3F34C6",
  responses,
  testIdPrefix = "ai-widget",
}: AIChatWidgetProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<{ role: "user" | "ai"; text: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [panelPos, setPanelPos] = useState({ top: 0, right: 0 });
  const stubIdx = useRef(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        panelRef.current && !panelRef.current.contains(e.target as Node) &&
        buttonRef.current && !buttonRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const handleOpen = () => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setPanelPos({
        top: rect.bottom + 8,
        right: window.innerWidth - rect.right,
      });
    }
    setOpen(o => !o);
  };

  const handleSend = () => {
    const q = input.trim();
    if (!q || loading) return;
    setInput("");
    setMessages(prev => [...prev, { role: "user", text: q }]);
    setLoading(true);
    setTimeout(() => {
      const reply = responses[stubIdx.current % responses.length];
      stubIdx.current++;
      setMessages(prev => [...prev, { role: "ai", text: reply }]);
      setLoading(false);
    }, 900);
  };

  return (
    <div className="flex-shrink-0">
      <button
        ref={buttonRef}
        onClick={handleOpen}
        data-testid={`button-${testIdPrefix}-open`}
        className="portal-glass text-xs font-semibold px-4 py-2.5 text-white flex items-center gap-2 transition-opacity hover:opacity-90"
      >
        <Sparkles className="w-3.5 h-3.5" />
        Ask AI
      </button>

      {open && (
        <div
          ref={panelRef}
          style={{
            position: "fixed",
            top: panelPos.top,
            right: panelPos.right,
            width: 340,
            background: "#fff",
            border: `1px solid ${N200}`,
            borderRadius: 16,
            boxShadow: "0 8px 32px rgba(0,0,0,0.16), 0 2px 8px rgba(0,0,0,0.08)",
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
              className="w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0"
              style={{ background: accentColor }}
            >
              <Sparkles className="w-3.5 h-3.5 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-white leading-tight">{title}</div>
              <div className="text-[10px] opacity-60 text-white">{subtitle}</div>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="w-6 h-6 flex items-center justify-center rounded-full text-white opacity-50 hover:opacity-100 text-xs"
              style={{ background: "rgba(255,255,255,0.12)" }}
              data-testid={`button-${testIdPrefix}-close`}
            >
              ✕
            </button>
          </div>

          {/* Messages */}
          <div
            className="overflow-y-auto px-3 py-3 space-y-3"
            style={{ maxHeight: 280, background: "#FAFAFA" }}
          >
            {messages.length === 0 && (
              <div className="flex flex-col items-center justify-center py-6 text-center gap-2">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center"
                  style={{ background: `linear-gradient(135deg, ${accentColor}, ${accentColor}99)` }}
                >
                  <Sparkles className="w-5 h-5 text-white" />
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
                ) : (
                  <div
                    className="max-w-[90%] px-3 py-2.5 rounded-xl text-xs leading-relaxed"
                    style={{ background: "#fff", border: `1px solid ${N200}`, color: VDK }}
                    data-testid={`${testIdPrefix}-ai-msg-${i}`}
                  >
                    {m.text}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div
                  className="px-3 py-2 rounded-xl text-xs"
                  style={{ background: "#fff", border: `1px solid ${N200}`, color: N500 }}
                >
                  <span className="animate-pulse">Thinking…</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Suggested prompts (only when no messages) */}
          {messages.length === 0 && prompts.length > 0 && (
            <div className="px-3 pb-2 flex flex-col gap-1.5" style={{ background: "#FAFAFA" }}>
              {prompts.map(p => (
                <button
                  key={p}
                  onClick={() => setInput(p)}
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
              onKeyDown={e => e.key === "Enter" && handleSend()}
              className="flex-1 rounded-lg px-3 py-2 text-xs focus:outline-none"
              style={{ background: "#F5F5F5", border: `1.5px solid ${N200}`, color: VDK }}
              placeholder={placeholder}
              data-testid={`input-${testIdPrefix}`}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || loading}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white flex-shrink-0 transition-opacity"
              style={{ background: accentColor, opacity: !input.trim() || loading ? 0.5 : 1 }}
              data-testid={`button-${testIdPrefix}-send`}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
