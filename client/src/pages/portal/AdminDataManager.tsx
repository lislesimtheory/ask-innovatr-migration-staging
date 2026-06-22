import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Upload, FileText, File, FileSpreadsheet, Presentation, Trash2,
  ChevronRight, ChevronLeft, Sparkles, MessageSquare, Send,
  RotateCcw, Library, Loader2, Check, X, AlertCircle,
  Building2, TrendingUp, Eye, RefreshCw, BarChart3,
  Clock, Plus, History, FlaskConical,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";

interface DataManagerDoc {
  id: string;
  originalName: string;
  friendlyName: string | null;
  fileType: string;
  mimeType: string;
  fileSizeBytes: number | null;
  extractedText: string | null;
  pageCount: number | null;
  characterCount: number | null;
  aiSummary: string | null;
  detectedIndustry: string | null;
  metaTags: string[] | null;
  extractionStatus: "uploaded" | "extracted" | "analysed" | "ai_ready" | "failed";
  errorMessage: string | null;
  docType: "trend" | "client" | "study";
  reportCategory: string | null;
  companyId: string | null;
  pushedToLibrary: boolean;
  pushedReportId: string | null;
  uploadedAt: string;
  extractedAt: string | null;
  analysedAt: string | null;
}

interface Company { id: string; name: string; }

const STATUS_CONFIG = {
  uploaded:  { label: "Uploaded",  color: "bg-gray-100 text-gray-700",   step: 1 },
  extracted: { label: "Extracted", color: "bg-blue-100 text-blue-700",   step: 2 },
  analysed:  { label: "Analysed",  color: "bg-violet-100 text-violet-700", step: 3 },
  ai_ready:  { label: "AI Ready",  color: "bg-green-100 text-green-700", step: 4 },
  failed:    { label: "Failed",    color: "bg-red-100 text-red-700",     step: 0 },
};

const FILE_ICONS: Record<string, typeof FileText> = {
  pdf:  FileText,
  pptx: Presentation,
  ppt:  Presentation,
  docx: File,
  doc:  File,
  csv:  FileSpreadsheet,
};

function StatusStepper({ status }: { status: DataManagerDoc["extractionStatus"] }) {
  const steps = [
    { key: "uploaded",  label: "Uploaded" },
    { key: "extracted", label: "Extracted" },
    { key: "analysed",  label: "Analysed" },
    { key: "ai_ready",  label: "AI Ready" },
  ];
  const currentStep = STATUS_CONFIG[status]?.step ?? 0;
  const isFailed = status === "failed";

  return (
    <div className="flex items-center gap-1">
      {steps.map((step, i) => {
        const done = !isFailed && currentStep > i;
        const active = !isFailed && currentStep === i + 1;
        return (
          <div key={step.key} className="flex items-center gap-1">
            <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
              done ? "bg-green-100 border-green-300 text-green-700" :
              active ? "bg-violet-100 border-violet-300 text-violet-700" :
              "bg-gray-50 border-gray-200 text-gray-400"
            }`}>
              {done ? <Check className="w-3 h-3" /> : null}
              {step.label}
            </div>
            {i < steps.length - 1 && (
              <div className={`w-4 h-px ${done ? "bg-green-300" : "bg-gray-200"}`} />
            )}
          </div>
        );
      })}
      {isFailed && <Badge className="bg-red-100 text-red-700 border-red-200 text-[11px]">Failed</Badge>}
    </div>
  );
}

type DmSource = { id: string; name: string; status?: string };
type ChatMessage = { role: "user" | "ai"; content: string; dmSources?: DmSource[] };

type DmChatSession = {
  id: string;
  createdAt: string;
  preview: string;
  docIds: string[];
  messages: ChatMessage[];
};

const DM_SESSIONS_KEY = "dm_test_chat_sessions";
const MAX_SESSIONS = 20;

function loadSessions(): DmChatSession[] {
  try { return JSON.parse(localStorage.getItem(DM_SESSIONS_KEY) ?? "[]"); }
  catch { return []; }
}

function persistSessions(sessions: DmChatSession[]) {
  localStorage.setItem(DM_SESSIONS_KEY, JSON.stringify(sessions.slice(-MAX_SESSIONS)));
}

function upsertSession(session: DmChatSession) {
  const all = loadSessions();
  const idx = all.findIndex(s => s.id === session.id);
  if (idx >= 0) { all[idx] = session; } else { all.push(session); }
  persistSessions(all);
}

function newSessionId() {
  return `dms_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function ChatPanel({ docs, onOpenDoc }: { docs: DataManagerDoc[]; onOpenDoc?: (id: string) => void }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<"full_ai" | "raw">("full_ai");
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [rawText, setRawText] = useState<string | null>(null);
  const [sessions, setSessions] = useState<DmChatSession[]>(() => loadSessions().reverse());
  const [showHistory, setShowHistory] = useState(false);
  const sessionIdRef = useRef<string>(newSessionId());
  const bottomRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  const readyDocs = docs.filter(d => d.extractionStatus === "ai_ready");

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const saveCurrentSession = useCallback((msgs: ChatMessage[], docIds: string[]) => {
    if (msgs.length === 0) return;
    const firstUser = msgs.find(m => m.role === "user");
    if (!firstUser) return;
    const session: DmChatSession = {
      id: sessionIdRef.current,
      createdAt: new Date().toISOString(),
      preview: firstUser.content.slice(0, 80),
      docIds,
      messages: msgs,
    };
    upsertSession(session);
    setSessions(loadSessions().reverse());
  }, []);

  const startNewChat = useCallback(() => {
    saveCurrentSession(messages, selectedIds);
    setMessages([]);
    setQuery("");
    setSelectedIds([]);
    setRawText(null);
    sessionIdRef.current = newSessionId();
  }, [messages, selectedIds, saveCurrentSession]);

  const loadSession = useCallback((session: DmChatSession) => {
    saveCurrentSession(messages, selectedIds);
    sessionIdRef.current = session.id;
    setMessages(session.messages);
    setSelectedIds(session.docIds);
    setShowHistory(false);
    setQuery("");
  }, [messages, selectedIds, saveCurrentSession]);

  const deleteSession = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const all = loadSessions().filter(s => s.id !== id);
    persistSessions(all);
    setSessions(all.reverse());
    if (sessionIdRef.current === id) {
      setMessages([]);
      setSelectedIds([]);
      sessionIdRef.current = newSessionId();
    }
  }, []);

  const toggleDoc = (id: string) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleRawMode = async () => {
    if (selectedIds.length === 0) {
      toast({ title: "Select documents", description: "Choose at least one document to view raw text." });
      return;
    }
    try {
      const texts: string[] = [];
      for (const id of selectedIds) {
        const res = await fetch(`/api/admin/data-manager/${id}`);
        if (!res.ok) continue;
        const doc: DataManagerDoc = await res.json();
        if (doc.extractedText) texts.push(`=== ${doc.originalName} ===\n${doc.extractedText}`);
      }
      setRawText(texts.join("\n\n"));
    } catch {
      toast({ title: "Error", description: "Could not load document text.", variant: "destructive" });
    }
  };

  const handleSend = async () => {
    if (!query.trim()) return;
    if (streaming) return;

    if (mode === "raw") {
      await handleRawMode();
      return;
    }

    const userMsg = query.trim();
    setQuery("");
    setMessages(prev => [...prev, { role: "user", content: userMsg }]);
    setStreaming(true);

    let aiText = "";
    let pendingDmSources: DmSource[] = [];
    setMessages(prev => [...prev, { role: "ai", content: "" }]);

    try {
      const body: Record<string, any> = {
        query: userMsg,
        sources: "combined",
        history: messages.slice(-6).map(m => ({ role: m.role, content: m.content })),
      };
      // dataManagerDocIds: send selected doc IDs so the AI query uses only those as context
      if (selectedIds.length > 0) {
        body.dataManagerDocIds = selectedIds;
      }

      const res = await fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok || !res.body) {
        throw new Error("Query failed");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        for (const line of chunk.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.type === "token" && evt.text) {
              aiText += evt.text;
              setMessages(prev => {
                const updated = [...prev];
                updated[updated.length - 1] = { role: "ai", content: aiText };
                return updated;
              });
            } else if (evt.type === "dm_sources" && Array.isArray(evt.sources)) {
              pendingDmSources = evt.sources;
            }
          } catch { /* skip */ }
        }
      }
      // Attach dm_sources and auto-save the session
      setMessages(prev => {
        const updated = [...prev];
        if (pendingDmSources.length > 0) {
          updated[updated.length - 1] = { ...updated[updated.length - 1], dmSources: pendingDmSources };
        }
        // Save completed session to localStorage
        saveCurrentSession(updated, selectedIds);
        return updated;
      });
    } catch (err: any) {
      setMessages(prev => {
        const updated = [...prev];
        updated[updated.length - 1] = { role: "ai", content: "Sorry, something went wrong. Please try again." };
        saveCurrentSession(updated, selectedIds);
        return updated;
      });
    } finally {
      setStreaming(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={mode === "full_ai" ? "default" : "outline"}
            onClick={() => { setMode("full_ai"); setRawText(null); }}
            data-testid="button-mode-full-ai"
          >
            <Sparkles className="w-3.5 h-3.5 mr-1" /> Full AI Mode
          </Button>
          <Button
            size="sm"
            variant={mode === "raw" ? "default" : "outline"}
            onClick={() => { setMode("raw"); setRawText(null); }}
            data-testid="button-mode-raw"
          >
            <Eye className="w-3.5 h-3.5 mr-1" /> Raw Extraction
          </Button>
          <span className="text-xs text-muted-foreground ml-1">
            {mode === "full_ai" ? "Uses Ask Innovatr logic with selected docs as context" : "View extracted text directly"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowHistory(h => !h)}
            data-testid="button-toggle-history"
          >
            <History className="w-3.5 h-3.5 mr-1" />
            History {sessions.length > 0 && <span className="ml-1 text-[10px] bg-violet-100 text-violet-700 rounded-full px-1.5 py-0.5 font-semibold">{sessions.length}</span>}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={startNewChat}
            data-testid="button-new-chat"
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> New Chat
          </Button>
        </div>
      </div>

      {showHistory && (
        <div className="border rounded-md bg-white" data-testid="panel-chat-history">
          <div className="flex items-center gap-2 px-3 py-2 border-b bg-muted/30">
            <Clock className="w-3.5 h-3.5 text-muted-foreground" />
            <span className="text-xs font-medium text-muted-foreground">Past chat sessions (stored locally)</span>
          </div>
          {sessions.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">No saved sessions yet. Sessions are saved automatically after each AI response.</p>
          ) : (
            <div className="max-h-52 overflow-y-auto divide-y">
              {sessions.map(s => {
                const isCurrent = s.id === sessionIdRef.current;
                const date = new Date(s.createdAt);
                const dateStr = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
                const timeStr = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
                return (
                  <button
                    key={s.id}
                    onClick={() => loadSession(s)}
                    data-testid={`button-load-session-${s.id}`}
                    className={`w-full flex items-start justify-between gap-3 px-3 py-2.5 text-left hover:bg-violet-50 transition-colors ${isCurrent ? "bg-violet-50/60" : ""}`}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-800 truncate">{s.preview || "(empty)"}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {dateStr} · {timeStr} · {s.messages.filter(m => m.role === "user").length} message{s.messages.filter(m => m.role === "user").length !== 1 ? "s" : ""}
                        {s.docIds.length > 0 && ` · ${s.docIds.length} doc${s.docIds.length !== 1 ? "s" : ""}`}
                      </p>
                    </div>
                    {isCurrent && <span className="text-[10px] bg-violet-100 text-violet-700 rounded-full px-1.5 py-0.5 font-semibold flex-shrink-0 self-center">Current</span>}
                    <button
                      onClick={e => deleteSession(s.id, e)}
                      data-testid={`button-delete-session-${s.id}`}
                      className="flex-shrink-0 self-center p-1 rounded hover:bg-red-50 text-muted-foreground hover:text-red-500 transition-colors"
                      title="Delete session"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {readyDocs.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2">Select documents to include as context:</p>
          <div className="flex flex-wrap gap-2">
            {readyDocs.map(doc => {
              const FileIcon = FILE_ICONS[doc.fileType] ?? File;
              const selected = selectedIds.includes(doc.id);
              return (
                <button
                  key={doc.id}
                  onClick={() => toggleDoc(doc.id)}
                  data-testid={`button-select-doc-${doc.id}`}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors ${
                    selected
                      ? "bg-violet-50 border-violet-400 text-violet-800"
                      : "bg-white border-gray-200 text-gray-600 hover-elevate"
                  }`}
                >
                  <FileIcon className="w-3.5 h-3.5" />
                  <span className="max-w-[140px] truncate">{doc.originalName}</span>
                  {selected && <Check className="w-3 h-3 text-violet-600" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {mode === "raw" ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Button size="sm" onClick={handleRawMode} data-testid="button-load-raw-text">
              <Eye className="w-3.5 h-3.5 mr-1" /> Load Selected Text
            </Button>
          </div>
          {rawText && (
            <Textarea
              value={rawText}
              readOnly
              className="font-mono text-xs h-96 resize-none"
              data-testid="textarea-raw-text"
            />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="border rounded-md bg-muted/20 min-h-[280px] max-h-[400px] overflow-y-auto p-3 space-y-3">
            {messages.length === 0 && (
              <p className="text-sm text-muted-foreground text-center mt-8">
                Ask a question about your selected documents. The AI will use them as context.
              </p>
            )}
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`flex flex-col gap-1 ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div className={`rounded-lg px-3 py-2 max-w-[85%] text-sm whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-violet-600 text-white"
                    : "bg-white border text-gray-800"
                }`}>
                  {msg.content || (streaming && msg.role === "ai" ? <Loader2 className="w-4 h-4 animate-spin" /> : "")}
                </div>
                {msg.role === "ai" && msg.dmSources && msg.dmSources.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-w-[85%]" data-testid={`dm-sources-${i}`}>
                    <span className="text-[10px] text-muted-foreground self-center">Sources:</span>
                    {msg.dmSources.map(src => {
                      const statusLabel =
                        src.status === "ai_ready" ? "AI Ready" :
                        src.status === "extracted" ? "Extracted" :
                        src.status === "extracting" ? "Extracting" :
                        src.status === "pending" ? "Pending" :
                        src.status === "failed" ? "Failed" :
                        src.status ?? "Ready";
                      const statusColor =
                        src.status === "ai_ready" ? "bg-green-100 text-green-700" :
                        src.status === "extracted" ? "bg-blue-100 text-blue-700" :
                        src.status === "failed" ? "bg-red-100 text-red-700" :
                        "bg-gray-100 text-gray-600";
                      return (
                        <button
                          key={src.id}
                          onClick={() => onOpenDoc?.(src.id)}
                          data-testid={`dm-source-chip-${src.id}`}
                          className="flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-full border border-violet-200 bg-violet-50 text-violet-700 text-[11px] font-medium hover:bg-violet-100 transition-colors"
                          title={src.name}
                        >
                          <FileText className="w-3 h-3 flex-shrink-0" />
                          <span className="max-w-[120px] truncate">{src.name}</span>
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${statusColor}`} data-testid={`dm-source-status-${src.id}`}>
                            {statusLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
          <div className="flex gap-2">
            <Input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Ask about the selected documents..."
              onKeyDown={e => e.key === "Enter" && !e.shiftKey && handleSend()}
              disabled={streaming}
              data-testid="input-chat-query"
            />
            <Button size="icon" onClick={handleSend} disabled={streaming || !query.trim()} data-testid="button-send-chat">
              {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </Button>
          </div>
          {messages.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setMessages([])} className="self-start">
              <RotateCcw className="w-3.5 h-3.5 mr-1" /> Clear chat
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function DocDetailPanel({
  docId,
  companies,
  onClose,
  onUpdated,
}: {
  docId: string;
  companies: Company[];
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: doc, isLoading, refetch } = useQuery<DataManagerDoc>({
    queryKey: ["/api/admin/data-manager", docId],
    queryFn: () => fetch(`/api/admin/data-manager/${docId}`).then(r => r.json()),
  });

  const [localFriendlyName, setLocalFriendlyName] = useState<string>("");
  const [localTags, setLocalTags] = useState<string>("");
  const [localSummary, setLocalSummary] = useState<string>("");
  const [localIndustry, setLocalIndustry] = useState<string>("");
  const [localDocType, setLocalDocType] = useState<"trend" | "client" | "study">("trend");
  const [localReportCategory, setLocalReportCategory] = useState<string>("");
  const [localCompanyId, setLocalCompanyId] = useState<string>("");
  const [analysing, setAnalysing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [showFullText, setShowFullText] = useState(false);

  useEffect(() => {
    if (doc) {
      setLocalFriendlyName(doc.friendlyName ?? "");
      setLocalTags((doc.metaTags ?? []).join(", "));
      setLocalSummary(doc.aiSummary ?? "");
      setLocalIndustry(doc.detectedIndustry ?? "");
      setLocalDocType((doc.docType as "trend" | "client" | "study") ?? "trend");
      setLocalReportCategory(doc.reportCategory ?? "");
      setLocalCompanyId(doc.companyId ?? "");
    }
  }, [doc]);

  const handleAnalyse = async () => {
    setAnalysing(true);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/analyse`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Analysis failed");
      await refetch();
      onUpdated();
      toast({ title: "Analysis complete", description: "AI summary, industry, and tags have been generated." });
    } catch (err: any) {
      toast({ title: "Analysis failed", description: err.message, variant: "destructive" });
    } finally {
      setAnalysing(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const tags = localTags.split(",").map(t => t.trim()).filter(Boolean);
      const body: Record<string, any> = {
        friendlyName: localFriendlyName.trim() || null,
        metaTags: tags,
        aiSummary: localSummary || null,
        detectedIndustry: localIndustry || null,
        docType: localDocType,
        reportCategory: localDocType === "trend" ? (localReportCategory || null) : null,
      };
      if (localDocType === "client" || localDocType === "study") body.companyId = localCompanyId || null;
      else body.companyId = null;

      const res = await fetch(`/api/admin/data-manager/${docId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Save failed");
      await refetch();
      onUpdated();
      toast({ title: "Saved" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handlePushToLibrary = async () => {
    setPushing(true);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/push-to-library`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
      await refetch();
      onUpdated();
      toast({ title: "Pushed to Insights Library", description: "The document is now visible in the member library." });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setPushing(false);
    }
  };

  const handleRemoveFromLibrary = async () => {
    setRemoving(true);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/remove-from-library`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
      await refetch();
      onUpdated();
      toast({ title: "Removed from Library", description: "You can now update the fields and push again." });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setRemoving(false);
    }
  };

  if (isLoading || !doc) {
    return (
      <div className="flex items-center justify-center h-40">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const FileIcon = FILE_ICONS[doc.fileType] ?? File;
  const canAnalyse = doc.extractionStatus === "extracted" || doc.extractionStatus === "analysed" || doc.extractionStatus === "ai_ready";
  const canPush = doc.docType === "trend"
    && (doc.extractionStatus === "extracted" || doc.extractionStatus === "analysed" || doc.extractionStatus === "ai_ready")
    && !doc.pushedToLibrary;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileIcon className="w-5 h-5 text-violet-600 shrink-0" />
          <div className="min-w-0">
            <p className="font-medium text-sm truncate">{doc.friendlyName || doc.originalName}</p>
            {doc.friendlyName && (
              <p className="text-[11px] text-muted-foreground truncate">{doc.originalName}</p>
            )}
            <p className="text-xs text-muted-foreground">
              {doc.characterCount?.toLocaleString()} chars
              {doc.pageCount != null ? ` · ${doc.pageCount} ${doc.fileType === "csv" ? "rows" : "pages"}` : ""}
              {doc.fileSizeBytes ? ` · ${(doc.fileSizeBytes / 1024).toFixed(0)} KB` : ""}
            </p>
          </div>
        </div>
        <Button size="icon" variant="ghost" onClick={onClose} data-testid="button-close-detail">
          <X className="w-4 h-4" />
        </Button>
      </div>

      <StatusStepper status={doc.extractionStatus} />

      {doc.errorMessage && (
        <div className="flex items-start gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{doc.errorMessage}</span>
        </div>
      )}

      <div className="space-y-3">
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Friendly Name</label>
          <Input
            className="mt-1 text-sm"
            placeholder={doc.originalName.replace(/\.[^.]+$/, "")}
            value={localFriendlyName}
            onChange={e => setLocalFriendlyName(e.target.value)}
            data-testid="input-friendly-name"
          />
          <p className="text-[11px] text-muted-foreground mt-1">Display name shown in the UI and RA sources. Leave blank to use the filename.</p>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Document Type</label>
          <div className="flex gap-2 mt-1 flex-wrap">
            <button
              onClick={() => setLocalDocType("trend")}
              data-testid="button-type-trend"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm border transition-colors ${localDocType === "trend" ? "bg-violet-50 border-violet-400 text-violet-800" : "bg-white border-gray-200 text-gray-600 hover-elevate"}`}
            >
              <TrendingUp className="w-3.5 h-3.5" /> Trend (all companies)
            </button>
            <button
              onClick={() => setLocalDocType("client")}
              data-testid="button-type-client"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm border transition-colors ${localDocType === "client" ? "bg-violet-50 border-violet-400 text-violet-800" : "bg-white border-gray-200 text-gray-600 hover-elevate"}`}
            >
              <Building2 className="w-3.5 h-3.5" /> Client (specific company)
            </button>
            <button
              onClick={() => setLocalDocType("study")}
              data-testid="button-type-study"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm border transition-colors ${localDocType === "study" ? "bg-blue-50 border-blue-400 text-blue-800" : "bg-white border-gray-200 text-gray-600 hover-elevate"}`}
            >
              <FlaskConical className="w-3.5 h-3.5" /> My Studies (specific company)
            </button>
          </div>
        </div>

        {localDocType === "trend" && (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Report Category</label>
            <div className="flex flex-wrap gap-2 mt-1">
              {(["IRL", "INSIGHTS", "LAUNCH", "INSIDE"] as const).map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setLocalReportCategory(localReportCategory === cat ? "" : cat)}
                  data-testid={`button-category-${cat.toLowerCase()}`}
                  className={`px-3 py-1.5 rounded-md text-sm border transition-colors ${
                    localReportCategory === cat
                      ? "bg-violet-50 border-violet-400 text-violet-800"
                      : "bg-white border-gray-200 text-gray-600 hover-elevate"
                  }`}
                >
                  {cat}
                </button>
              ))}
              {localReportCategory && (
                <button
                  type="button"
                  onClick={() => setLocalReportCategory("")}
                  className="text-xs text-muted-foreground underline underline-offset-2"
                  data-testid="button-clear-category"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {(localDocType === "client" || localDocType === "study") && (
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Company</label>
            <Select value={localCompanyId} onValueChange={setLocalCompanyId}>
              <SelectTrigger className="mt-1" data-testid="select-company">
                <SelectValue placeholder="Select company..." />
              </SelectTrigger>
              <SelectContent>
                {companies.map(c => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">AI Summary</label>
          <Textarea
            value={localSummary}
            onChange={e => setLocalSummary(e.target.value)}
            placeholder="AI-generated summary will appear here after analysis..."
            className="mt-1 text-sm resize-none h-20"
            data-testid="textarea-ai-summary"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Detected Industry</label>
          <Input
            value={localIndustry}
            onChange={e => setLocalIndustry(e.target.value)}
            placeholder="e.g. FMCG, Retail, Finance..."
            className="mt-1"
            data-testid="input-industry"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Meta Tags (comma-separated)</label>
          <Input
            value={localTags}
            onChange={e => setLocalTags(e.target.value)}
            placeholder="e.g. consumer trends, South Africa, beauty, Gen Z..."
            className="mt-1"
            data-testid="input-meta-tags"
          />
          {doc.metaTags && doc.metaTags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {doc.metaTags.map(tag => (
                <Badge key={tag} variant="secondary" className="text-[11px]">{tag}</Badge>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-2 border-t">
        {canAnalyse && (
          <Button size="sm" variant="outline" onClick={handleAnalyse} disabled={analysing} data-testid="button-analyse-doc">
            {analysing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 mr-1" />}
            {analysing ? "Analysing..." : "Run AI Analysis"}
          </Button>
        )}
        {canPush && (
          <Button size="sm" variant="outline" onClick={handlePushToLibrary} disabled={pushing} data-testid="button-push-library">
            {pushing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Library className="w-3.5 h-3.5 mr-1" />}
            Add to Trend Library
          </Button>
        )}
        {doc.pushedToLibrary && (
          <Button size="sm" variant="outline" onClick={handleRemoveFromLibrary} disabled={removing} data-testid="button-remove-library"
            className="text-amber-700 border-amber-200 hover:bg-amber-50">
            {removing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <X className="w-3.5 h-3.5 mr-1" />}
            Remove from Trend Library
          </Button>
        )}
        <Button size="sm" onClick={handleSave} disabled={saving} data-testid="button-save-doc">
          {saving ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}
          Save
        </Button>
      </div>

      {doc.extractedText && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Extracted Text Preview</label>
            <Button size="sm" variant="ghost" onClick={() => setShowFullText(v => !v)} data-testid="button-toggle-text">
              {showFullText ? "Show less" : "Show full text"}
            </Button>
          </div>
          <Textarea
            value={showFullText ? doc.extractedText : doc.extractedText.slice(0, 1500) + (doc.extractedText.length > 1500 ? "\n\n[... truncated — click Show full text ...]" : "")}
            readOnly
            className="font-mono text-xs resize-none h-48"
            data-testid="textarea-extracted-text"
          />
        </div>
      )}
    </div>
  );
}

export default function AdminDataManager() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadDocType, setUploadDocType] = useState<"trend" | "client" | "study">("trend");
  const [uploadCompanyId, setUploadCompanyId] = useState<string>("");
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<"docs" | "chat">("docs");
  const [analysingId, setAnalysingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data: docs = [], isLoading, refetch } = useQuery<DataManagerDoc[]>({
    queryKey: ["/api/admin/data-manager"],
    refetchInterval: 5000,
  });

  const { data: companies = [] } = useQuery<Company[]>({
    queryKey: ["/api/admin/companies"],
    select: (data: any[]) => data.map(c => ({ id: c.id, name: c.name })),
  });

  const handleUpload = useCallback(async (file: File) => {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("docType", uploadDocType);
      if ((uploadDocType === "client" || uploadDocType === "study") && uploadCompanyId) {
        formData.append("companyId", uploadCompanyId);
      }

      const res = await fetch("/api/admin/data-manager/upload", {
        method: "POST",
        body: formData,
      });

      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Upload failed");

      await refetch();

      if (result.extractionStatus === "extracted") {
        toast({
          title: "Uploaded & extracted",
          description: `${file.name} — ${result.characterCount?.toLocaleString()} characters extracted. Ready to analyse.`,
        });
        setSelectedDocId(result.id);
      } else if (result.extractionStatus === "failed") {
        toast({
          title: "Upload succeeded, extraction failed",
          description: result.errorMessage ?? "Could not extract text from this file.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }, [uploadDocType, uploadCompanyId, refetch, toast]);

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleUpload(file);
  };

  const handleAnalyse = async (docId: string) => {
    setAnalysingId(docId);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/analyse`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Analysis failed");
      await refetch();
      toast({ title: "Analysis complete" });
    } catch (err: any) {
      toast({ title: "Analysis failed", description: err.message, variant: "destructive" });
    } finally {
      setAnalysingId(null);
    }
  };

  const handleDelete = async (docId: string) => {
    setDeletingId(docId);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      await refetch();
      if (selectedDocId === docId) setSelectedDocId(null);
      toast({ title: "Deleted" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setDeletingId(null);
    }
  };

  const stats = {
    total: docs.length,
    aiReady: docs.filter(d => d.extractionStatus === "ai_ready").length,
    trend: docs.filter(d => d.docType === "trend").length,
    client: docs.filter(d => d.docType === "client").length,
    study: docs.filter(d => d.docType === "study").length,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={activeView === "docs" ? "default" : "outline"}
            onClick={() => setActiveView("docs")}
            data-testid="button-view-docs"
          >
            <FileText className="w-3.5 h-3.5 mr-1" /> Documents
          </Button>
          <Button
            size="sm"
            variant={activeView === "chat" ? "default" : "outline"}
            onClick={() => setActiveView("chat")}
            data-testid="button-view-chat"
          >
            <MessageSquare className="w-3.5 h-3.5 mr-1" /> Test Chat
          </Button>
        </div>
        <div className="flex gap-4 text-sm text-muted-foreground">
          <span><strong className="text-foreground">{stats.total}</strong> total</span>
          <span><strong className="text-green-700">{stats.aiReady}</strong> AI ready</span>
          <span><strong className="text-violet-700">{stats.trend}</strong> trend</span>
          <span><strong className="text-blue-700">{stats.client}</strong> client</span>
          <span><strong className="text-blue-600">{stats.study}</strong> studies</span>
        </div>
      </div>

      {activeView === "chat" ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-violet-600" /> Test Chat
            </CardTitle>
            <p className="text-sm text-muted-foreground">Test how documents perform in the AI. Select AI-ready documents to include as context, then ask questions.</p>
          </CardHeader>
          <CardContent>
            <ChatPanel
              docs={docs}
              onOpenDoc={(id) => {
                setActiveView("docs");
                setSelectedDocId(id);
              }}
            />
          </CardContent>
        </Card>
      ) : (
        <div className={`grid gap-4 ${selectedDocId ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"}`}>
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Upload className="w-4 h-4 text-violet-600" /> Upload Document
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-2 flex-wrap">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground">Document type</label>
                    <Select value={uploadDocType} onValueChange={(v: "trend" | "client" | "study") => setUploadDocType(v)}>
                      <SelectTrigger className="mt-1 w-52" data-testid="select-upload-doc-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="trend">Trend (all companies)</SelectItem>
                        <SelectItem value="client">Client (specific company)</SelectItem>
                        <SelectItem value="study">My Studies (specific company)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {(uploadDocType === "client" || uploadDocType === "study") && (
                    <div>
                      <label className="text-xs font-medium text-muted-foreground">Company</label>
                      <Select value={uploadCompanyId} onValueChange={setUploadCompanyId}>
                        <SelectTrigger className="mt-1 w-52" data-testid="select-upload-company">
                          <SelectValue placeholder="Select company..." />
                        </SelectTrigger>
                        <SelectContent>
                          {companies.map(c => (
                            <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>

                <div
                  onDragOver={e => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => !uploading && fileInputRef.current?.click()}
                  data-testid="dropzone-upload"
                  className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors ${
                    dragging ? "border-violet-400 bg-violet-50" : "border-gray-200 bg-gray-50 hover:border-violet-300 hover:bg-violet-50/30"
                  }`}
                >
                  {uploading ? (
                    <div className="flex flex-col items-center gap-2">
                      <Loader2 className="w-8 h-8 animate-spin text-violet-600" />
                      <p className="text-sm text-muted-foreground">Uploading and extracting...</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <Upload className="w-8 h-8 text-gray-400" />
                      <div>
                        <p className="text-sm font-medium text-gray-700">Drop a file here or click to upload</p>
                        <p className="text-xs text-muted-foreground mt-1">PDF, PPTX, DOC, DOCX, CSV — up to 50MB</p>
                      </div>
                    </div>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.pptx,.ppt,.docx,.doc,.csv"
                  onChange={handleFileInput}
                  className="hidden"
                  data-testid="input-file-upload"
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-violet-600" /> Documents
                  {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
                </CardTitle>
                <Button size="icon" variant="ghost" onClick={() => refetch()} data-testid="button-refresh-docs">
                  <RefreshCw className="w-3.5 h-3.5" />
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                {docs.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">No documents uploaded yet.</p>
                ) : (
                  <div className="divide-y">
                    {docs.map(doc => {
                      const FileIcon = FILE_ICONS[doc.fileType] ?? File;
                      const cfg = STATUS_CONFIG[doc.extractionStatus];
                      const isSelected = selectedDocId === doc.id;
                      const canAnalyse = doc.extractionStatus === "extracted";
                      const company = companies.find(c => c.id === doc.companyId);

                      return (
                        <div
                          key={doc.id}
                          data-testid={`row-doc-${doc.id}`}
                          className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isSelected ? "bg-violet-50" : ""}`}
                          onClick={() => setSelectedDocId(isSelected ? null : doc.id)}
                        >
                          <FileIcon className="w-5 h-5 text-gray-400 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{doc.friendlyName || doc.originalName}</p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              <Badge className={`${cfg.color} text-[10px] px-1.5 py-0`}>{cfg.label}</Badge>
                              <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${doc.docType === "trend" ? "border-violet-300 text-violet-700" : doc.docType === "study" ? "border-blue-400 text-blue-700" : "border-blue-300 text-blue-700"}`}>
                                {doc.docType === "trend" ? "Trend" : doc.docType === "study" ? `Study${company ? `: ${company.name}` : ""}` : `Client${company ? `: ${company.name}` : ""}`}
                              </Badge>
                              {doc.detectedIndustry && (
                                <span className="text-[11px] text-muted-foreground">{doc.detectedIndustry}</span>
                              )}
                              {canAnalyse && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-5 px-2 text-[11px] border-violet-300 text-violet-700 hover:bg-violet-50"
                                  onClick={e => { e.stopPropagation(); handleAnalyse(doc.id); }}
                                  disabled={analysingId === doc.id}
                                  data-testid={`button-analyse-${doc.id}`}
                                >
                                  {analysingId === doc.id
                                    ? <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                                    : <Sparkles className="w-3 h-3 mr-1" />}
                                  {analysingId === doc.id ? "Running…" : "Run with AI"}
                                </Button>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {/* Run with AI moved to badge row above */}
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={e => { e.stopPropagation(); handleDelete(doc.id); }}
                              disabled={deletingId === doc.id}
                              title="Delete document"
                              data-testid={`button-delete-${doc.id}`}
                            >
                              {deletingId === doc.id
                                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                : <Trash2 className="w-3.5 h-3.5 text-red-400" />}
                            </Button>
                            <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${isSelected ? "rotate-90" : ""}`} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {selectedDocId && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Document Details</CardTitle>
              </CardHeader>
              <CardContent>
                <DocDetailPanel
                  key={selectedDocId}
                  docId={selectedDocId}
                  companies={companies}
                  onClose={() => setSelectedDocId(null)}
                  onUpdated={() => refetch()}
                />
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
