import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import {
  Upload, FileText, File, FileSpreadsheet, Presentation, Trash2,
  ChevronRight, ChevronLeft, Sparkles, MessageSquare, Send,
  RotateCcw, Library, Loader2, Check, X, AlertCircle,
  Building2, TrendingUp, Eye, RefreshCw, BarChart3,
  Clock, Plus, History, FlaskConical, Download, Users, Layers,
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
  extractionStatus: "uploaded" | "extracted" | "analysing" | "analysed" | "ai_ready" | "failed" | "scanned_pdf";
  storageLocation?: "object-storage" | "disk";
  errorMessage: string | null;
  fileUrl: string | null;
  storageKey: string | null;
  docType: "trend" | "client" | "study";
  reportCategory: string | null;
  companyId: string | null;
  pushedToLibrary: boolean;
  pushedReportId: string | null;
  uploadedAt: string;
  extractedAt: string | null;
  analysedAt: string | null;
  source?: "data_manager" | "data_file" | "client_report" | "report";
}

interface Company { id: string; name: string; }

interface LibraryReport {
  id: string;
  title: string;
  category: string;
  industry: string | null;
  accessLevel: string;
  status: string;
  date: string;
  teaser: string | null;
  hasBody: boolean;
  bodyLength: number;
  topics: string[];
  dmAvailable: boolean;
  dmAnalysedAt: string | null;
  dmAiSummary: string | null;
  dmAiIndustry: string | null;
  dmMetaTags: string[];
  pdfUrl: string | null;
}

interface LibraryStudy {
  id: string;
  title: string;
  companyId: string | null;
  companyName: string;
  studyType: string;
  status: string;
  description: string | null;
  tags: string[];
  createdAt: string;
  dmAvailable: boolean;
  dmAnalysedAt: string | null;
  dmAiSummary: string | null;
  dmAiIndustry: string | null;
  dmMetaTags: string[];
}

interface UnifiedDoc {
  id: string;
  name: string;
  sourceType: "data_manager" | "member_upload";
  docType: string;
  companyId: string | null;
  companyName: string;
  storageLocation: string;
  aiStatus: string;
  isAiReady: boolean;
  uploadedAt: string;
  filename?: string;
  memberStatus?: string;
}

const STATUS_CONFIG = {
  uploaded:    { label: "Uploaded",     color: "bg-gray-100 text-gray-700",     step: 1 },
  extracted:   { label: "Extracted",    color: "bg-blue-100 text-blue-700",     step: 2 },
  analysing:   { label: "Analysing…",   color: "bg-amber-100 text-amber-700",   step: 3 },
  analysed:    { label: "Analysed",     color: "bg-violet-100 text-violet-700", step: 3 },
  ai_ready:    { label: "AI Ready",     color: "bg-green-100 text-green-700",   step: 4 },
  failed:      { label: "Failed",       color: "bg-red-100 text-red-700",       step: 0 },
  scanned_pdf: { label: "Scanned PDF",  color: "bg-amber-100 text-amber-700",   step: 0 },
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
  const isFailed = status === "failed" || status === "scanned_pdf";
  const isAnalysing = status === "analysing";

  return (
    <div className="flex items-center gap-1">
      {steps.map((step, i) => {
        const done = !isFailed && currentStep > i + 1;
        const active = !isFailed && currentStep === i + 1 && !isAnalysing;
        const inProgress = isAnalysing && step.key === "analysed";
        const prevDone = !isFailed && (isAnalysing ? i < 2 : currentStep > i);
        return (
          <div key={step.key} className="flex items-center gap-1">
            <div className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
              (done || prevDone) && !inProgress ? "bg-green-100 border-green-300 text-green-700" :
              inProgress ? "bg-amber-100 border-amber-300 text-amber-700" :
              active ? "bg-violet-100 border-violet-300 text-violet-700" :
              "bg-gray-50 border-gray-200 text-gray-400"
            }`}>
              {inProgress ? <Loader2 className="w-3 h-3 animate-spin" /> : (done || prevDone) && !inProgress ? <Check className="w-3 h-3" /> : null}
              {inProgress ? "Analysing…" : step.label}
            </div>
            {i < steps.length - 1 && (
              <div className={`w-4 h-px ${(done || prevDone) && !inProgress ? "bg-green-300" : "bg-gray-200"}`} />
            )}
          </div>
        );
      })}
      {status === "failed" && <Badge className="bg-red-100 text-red-700 border-red-200 text-[11px]">Failed</Badge>}
      {status === "scanned_pdf" && <Badge className="bg-amber-100 text-amber-700 border-amber-200 text-[11px]">Scanned PDF</Badge>}
    </div>
  );
}

type DmSource = { id: string; name: string; status?: string; excerpt?: string };
type ChatMessage = { role: "user" | "ai"; content: string; dmSources?: DmSource[] };

type DmChatSession = {
  id: string;
  createdAt: string;
  preview: string;
  docIds: string[];
  reportIds: string[];
  studyIds: string[];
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

function ChatPanel({
  docs,
  reports,
  studies,
  onOpenDoc,
}: {
  docs: DataManagerDoc[];
  reports: LibraryReport[];
  studies: LibraryStudy[];
  onOpenDoc?: (id: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [selectedStudyIds, setSelectedStudyIds] = useState<string[]>([]);
  const [contextTab, setContextTab] = useState<"uploaded" | "trends" | "library">("uploaded");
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
  const trendReports  = reports.filter(r => r.accessLevel !== "companyOnly");
  const clientReports = reports.filter(r => r.accessLevel === "companyOnly");
  const totalSelected = selectedIds.length + selectedReportIds.length + selectedStudyIds.length;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const saveCurrentSession = useCallback((msgs: ChatMessage[], docIds: string[], reportIds: string[], studyIds: string[]) => {
    if (msgs.length === 0) return;
    const firstUser = msgs.find(m => m.role === "user");
    if (!firstUser) return;
    const session: DmChatSession = {
      id: sessionIdRef.current,
      createdAt: new Date().toISOString(),
      preview: firstUser.content.slice(0, 80),
      docIds,
      reportIds,
      studyIds,
      messages: msgs,
    };
    upsertSession(session);
    setSessions(loadSessions().reverse());
  }, []);

  const startNewChat = useCallback(() => {
    saveCurrentSession(messages, selectedIds, selectedReportIds, selectedStudyIds);
    setMessages([]);
    setQuery("");
    setSelectedIds([]);
    setSelectedReportIds([]);
    setSelectedStudyIds([]);
    setRawText(null);
    sessionIdRef.current = newSessionId();
  }, [messages, selectedIds, selectedReportIds, selectedStudyIds, saveCurrentSession]);

  const loadSession = useCallback((session: DmChatSession) => {
    saveCurrentSession(messages, selectedIds, selectedReportIds, selectedStudyIds);
    sessionIdRef.current = session.id;
    setMessages(session.messages);
    setSelectedIds(session.docIds ?? []);
    setSelectedReportIds(session.reportIds ?? []);
    setSelectedStudyIds(session.studyIds ?? []);
    setShowHistory(false);
    setQuery("");
  }, [messages, selectedIds, selectedReportIds, selectedStudyIds, saveCurrentSession]);

  const deleteSession = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const all = loadSessions().filter(s => s.id !== id);
    persistSessions(all);
    setSessions(all.reverse());
    if (sessionIdRef.current === id) {
      setMessages([]);
      setSelectedIds([]);
      setSelectedReportIds([]);
      setSelectedStudyIds([]);
      sessionIdRef.current = newSessionId();
    }
  }, []);

  const toggleDoc = (id: string) => setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleReport = (id: string) => setSelectedReportIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleStudy = (id: string) => setSelectedStudyIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const handleRawMode = async () => {
    if (selectedIds.length === 0) {
      toast({ title: "Select uploaded documents", description: "Raw extraction is only available for uploaded docs." });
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
      if (selectedIds.length > 0) body.dataManagerDocIds = selectedIds;
      if (selectedReportIds.length > 0) body.libraryReportIds = selectedReportIds;
      if (selectedStudyIds.length > 0) body.libraryStudyIds = selectedStudyIds;

      const res = await fetch("/api/ai/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok || !res.body) throw new Error("Query failed");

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
      setMessages(prev => {
        const updated = [...prev];
        if (pendingDmSources.length > 0) {
          updated[updated.length - 1] = { ...updated[updated.length - 1], dmSources: pendingDmSources };
        }
        saveCurrentSession(updated, selectedIds, selectedReportIds, selectedStudyIds);
        return updated;
      });
    } catch {
      setMessages(prev => {
        const updated = [...prev];
        updated[updated.length - 1] = { role: "ai", content: "Sorry, something went wrong. Please try again." };
        saveCurrentSession(updated, selectedIds, selectedReportIds, selectedStudyIds);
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
                const allIds = [...(s.docIds ?? []), ...(s.reportIds ?? []), ...(s.studyIds ?? [])];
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
                        {allIds.length > 0 && ` · ${allIds.length} item${allIds.length !== 1 ? "s" : ""}`}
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

      {/* Context selector — tabs: Uploaded / Trend Library / Client Reports & Studies */}
      <div className="border rounded-md bg-white">
        <div className="flex items-center gap-0 border-b px-1 pt-1">
          {([
            { key: "uploaded" as const, label: "Uploaded Docs",            total: readyDocs.length,                   selCount: selectedIds.length },
            { key: "trends"   as const, label: "Trend Library",            total: trendReports.length,                selCount: selectedReportIds.filter(id => trendReports.some(r => r.id === id)).length },
            { key: "library"  as const, label: "Client Reports & Studies", total: clientReports.length + studies.length, selCount: selectedReportIds.filter(id => clientReports.some(r => r.id === id)).length + selectedStudyIds.length },
          ]).map(({ key, label, total, selCount }) => (
            <button
              key={key}
              onClick={() => setContextTab(key)}
              data-testid={`button-context-tab-${key}`}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-md border-b-2 transition-colors ${
                contextTab === key
                  ? "border-violet-500 text-violet-700 bg-violet-50/50"
                  : "border-transparent text-muted-foreground hover:text-gray-700"
              }`}
            >
              {label}
              <span className="text-[10px] bg-gray-100 text-gray-600 rounded-full px-1.5 py-0.5">{total}</span>
              {selCount > 0 && <span className="text-[10px] bg-violet-100 text-violet-700 rounded-full px-1.5 py-0.5 font-semibold">{selCount}</span>}
            </button>
          ))}
          {totalSelected > 0 && (
            <span className="ml-auto mr-2 text-[10px] text-muted-foreground self-center">
              {totalSelected} item{totalSelected !== 1 ? "s" : ""} selected
            </span>
          )}
        </div>

        <div className="p-2 max-h-48 overflow-y-auto">
          {contextTab === "uploaded" && (
            readyDocs.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-3">No AI-ready uploaded documents yet. Upload and analyse docs in the Documents tab.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {readyDocs.map(doc => {
                  const FileIcon = FILE_ICONS[doc.fileType] ?? File;
                  const selected = selectedIds.includes(doc.id);
                  return (
                    <button
                      key={doc.id}
                      onClick={() => toggleDoc(doc.id)}
                      data-testid={`button-select-doc-${doc.id}`}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors ${
                        selected ? "bg-violet-50 border-violet-400 text-violet-800" : "bg-white border-gray-200 text-gray-600 hover-elevate"
                      }`}
                    >
                      <FileIcon className="w-3.5 h-3.5" />
                      <span className="max-w-[160px] truncate">{doc.friendlyName || doc.originalName}</span>
                      {selected && <Check className="w-3 h-3 text-violet-600" />}
                    </button>
                  );
                })}
              </div>
            )
          )}

          {contextTab === "trends" && (
            trendReports.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-3">No trend library reports found.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {trendReports.map(r => {
                  const selected = selectedReportIds.includes(r.id);
                  const unavailable = !r.dmAvailable;
                  return (
                    <button
                      key={r.id}
                      onClick={unavailable ? undefined : () => toggleReport(r.id)}
                      disabled={unavailable}
                      data-testid={`button-select-report-${r.id}`}
                      title={unavailable ? "Marked unavailable — excluded from AI context" : r.dmAiIndustry ?? r.title}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors ${
                        unavailable ? "bg-gray-50 border-gray-200 text-gray-400 opacity-50 cursor-not-allowed" :
                        selected ? "bg-violet-50 border-violet-400 text-violet-800" :
                        "bg-white border-gray-200 text-gray-600 hover-elevate"
                      }`}
                    >
                      <Library className="w-3.5 h-3.5" />
                      <span className="max-w-[200px] truncate">{r.title}</span>
                      {!r.hasBody && !unavailable && <span className="text-[9px] text-amber-600 font-semibold">no text</span>}
                      {unavailable && <span className="text-[9px] text-gray-400 font-semibold">off</span>}
                      {r.dmAiIndustry && !unavailable && <span className="text-[9px] text-violet-500 truncate max-w-[60px]">{r.dmAiIndustry}</span>}
                      {selected && !unavailable && <Check className="w-3 h-3 text-violet-600" />}
                    </button>
                  );
                })}
              </div>
            )
          )}

          {contextTab === "library" && (
            clientReports.length === 0 && studies.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-3">No client reports or studies found.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {clientReports.map(r => {
                  const selected = selectedReportIds.includes(r.id);
                  const unavailable = !r.dmAvailable;
                  return (
                    <button
                      key={r.id}
                      onClick={unavailable ? undefined : () => toggleReport(r.id)}
                      disabled={unavailable}
                      data-testid={`button-select-report-${r.id}`}
                      title={unavailable ? "Marked unavailable — excluded from AI context" : r.dmAiIndustry ?? r.title}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors ${
                        unavailable ? "bg-gray-50 border-gray-200 text-gray-400 opacity-50 cursor-not-allowed" :
                        selected ? "bg-violet-50 border-violet-400 text-violet-800" :
                        "bg-white border-gray-200 text-gray-600 hover-elevate"
                      }`}
                    >
                      <Library className="w-3.5 h-3.5" />
                      <span className="max-w-[200px] truncate">{r.title}</span>
                      {!r.hasBody && !unavailable && <span className="text-[9px] text-amber-600 font-semibold">no text</span>}
                      {unavailable && <span className="text-[9px] text-gray-400 font-semibold">off</span>}
                      {r.dmAiIndustry && !unavailable && <span className="text-[9px] text-violet-500 truncate max-w-[60px]">{r.dmAiIndustry}</span>}
                      {selected && !unavailable && <Check className="w-3 h-3 text-violet-600" />}
                    </button>
                  );
                })}
                {studies.map(s => {
                  const selected = selectedStudyIds.includes(s.id);
                  const unavailable = !s.dmAvailable;
                  return (
                    <button
                      key={s.id}
                      onClick={unavailable ? undefined : () => toggleStudy(s.id)}
                      disabled={unavailable}
                      data-testid={`button-select-study-${s.id}`}
                      title={unavailable ? "Marked unavailable — excluded from AI context" : s.dmAiIndustry ?? s.title}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border transition-colors ${
                        unavailable ? "bg-gray-50 border-gray-200 text-gray-400 opacity-50 cursor-not-allowed" :
                        selected ? "bg-blue-50 border-blue-400 text-blue-800" :
                        "bg-white border-gray-200 text-gray-600 hover-elevate"
                      }`}
                    >
                      <FlaskConical className="w-3.5 h-3.5" />
                      <span className="max-w-[200px] truncate">{s.title}</span>
                      <span className="text-[10px] text-muted-foreground">({s.companyName})</span>
                      {unavailable && <span className="text-[9px] text-gray-400 font-semibold">off</span>}
                      {s.dmAiIndustry && !unavailable && <span className="text-[9px] text-blue-500 truncate max-w-[60px]">{s.dmAiIndustry}</span>}
                      {selected && !unavailable && <Check className="w-3 h-3 text-blue-600" />}
                    </button>
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>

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
                    <TooltipProvider delayDuration={200}>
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
                        <Tooltip key={src.id}>
                          <TooltipTrigger asChild>
                            <button
                              onClick={() => onOpenDoc?.(src.id)}
                              data-testid={`dm-source-chip-${src.id}`}
                              className="flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-full border border-violet-200 bg-violet-50 text-violet-700 text-[11px] font-medium hover:bg-violet-100 transition-colors"
                            >
                              <FileText className="w-3 h-3 flex-shrink-0" />
                              <span className="max-w-[120px] truncate">{src.name}</span>
                              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${statusColor}`} data-testid={`dm-source-status-${src.id}`}>
                                {statusLabel}
                              </span>
                            </button>
                          </TooltipTrigger>
                          <TooltipContent
                            side="top"
                            className="max-w-[280px] text-left"
                            data-testid={`dm-source-excerpt-${src.id}`}
                          >
                            <p className="font-medium text-[11px] mb-1 truncate">{src.name}</p>
                            {src.excerpt
                              ? <p className="text-[11px] leading-relaxed opacity-90">{src.excerpt}</p>
                              : <p className="text-[11px] opacity-60 italic">No excerpt available</p>
                            }
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                    </TooltipProvider>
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
    refetchInterval: (query) => {
      const status = query.state.data?.extractionStatus;
      return status === "analysing" ? 2000 : false;
    },
  });

  const [localFriendlyName, setLocalFriendlyName] = useState<string>("");
  const [localTags, setLocalTags] = useState<string>("");
  const [localSummary, setLocalSummary] = useState<string>("");
  const [localIndustry, setLocalIndustry] = useState<string>("");
  const [localDocType, setLocalDocType] = useState<"trend" | "client" | "study">("trend");
  const [localReportCategory, setLocalReportCategory] = useState<string>("");
  const [localCompanyId, setLocalCompanyId] = useState<string>("");
  const [analysing, setAnalysing] = useState(false);
  const [reExtracting, setReExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [showFullText, setShowFullText] = useState(false);
  const prevStatusRef = useRef<string | undefined>(undefined);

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

  // Show a toast when analysis completes (transition: analysing → ai_ready)
  useEffect(() => {
    if (!doc) return;
    if (prevStatusRef.current === "analysing" && doc.extractionStatus === "ai_ready") {
      toast({
        title: "Analysis complete",
        description: `"${doc.friendlyName || doc.originalName}" is now AI-ready.`,
      });
    }
    prevStatusRef.current = doc.extractionStatus;
  }, [doc?.extractionStatus]);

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

  const handleReExtract = async () => {
    setReExtracting(true);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/re-extract`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Re-extraction failed");
      await refetch();
      onUpdated();
      toast({ title: "Re-extraction started", description: "Text extraction is running. AI analysis will follow automatically." });
    } catch (err: any) {
      toast({ title: "Re-extraction failed", description: err.message, variant: "destructive" });
    } finally {
      setReExtracting(false);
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
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/reports"] });
      onUpdated();
      toast({ title: "Added to Client Library", description: "The document is now visible in the Client Reports & Studies tab." });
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
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/reports"] });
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
  const isDocAnalysing = doc.extractionStatus === "analysing";
  const canAnalyse = !isDocAnalysing && (doc.extractionStatus === "extracted" || doc.extractionStatus === "analysed" || doc.extractionStatus === "ai_ready");
  const isLibraryReport = doc.source === "report";
  const hasReExtractableFile = doc.source === "data_file"
    ? doc.fileUrl != null
    : doc.source === "client_report"
    ? doc.fileUrl != null
    : doc.source === "report"
    ? (doc.fileUrl != null || doc.fileType === "body")
    : doc.storageKey != null;
  const canReExtract = !isDocAnalysing && !reExtracting && hasReExtractableFile && doc.extractionStatus !== "scanned_pdf";
  const canPush = !isLibraryReport
    && (doc.extractionStatus === "extracted" || doc.extractionStatus === "analysed" || doc.extractionStatus === "ai_ready")
    && !doc.pushedToLibrary;
  const pushLabel = doc.docType === "trend" ? "Add to Trend Library" : doc.docType === "study" ? "Add to Client Reports (Study)" : "Add to Client Reports";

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
            {doc.storageLocation && (
              <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded mt-0.5 ${
                doc.storageLocation === "object-storage"
                  ? "bg-violet-50 text-violet-600"
                  : "bg-gray-100 text-gray-500"
              }`}>
                {doc.storageLocation === "object-storage" ? "Cloud storage" : "Disk storage"}
              </span>
            )}
            {doc.fileUrl ? (
              <a
                href={doc.fileUrl}
                download={doc.originalName}
                className="inline-flex items-center gap-1 text-[11px] text-violet-600 hover:text-violet-800 hover:underline mt-0.5"
                data-testid="link-download-original"
              >
                <Download className="w-3 h-3" /> Download original
              </a>
            ) : (
              <span className="text-[11px] text-muted-foreground mt-0.5 block">No stored file</span>
            )}
          </div>
        </div>
        <Button size="icon" variant="ghost" onClick={onClose} data-testid="button-close-detail">
          <X className="w-4 h-4" />
        </Button>
      </div>

      <StatusStepper status={doc.extractionStatus} />

      {doc.extractionStatus === "scanned_pdf" && (
        <div className="flex items-start gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-sm text-amber-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Scanned or image-only document</p>
            <p className="text-xs mt-0.5 opacity-75">No text could be extracted. This file appears to contain only images or scans. Re-upload a text-based version or OCR-processed copy to enable AI analysis.</p>
          </div>
        </div>
      )}
      {doc.extractionStatus === "extracted" && doc.errorMessage && (
        <div className="flex items-start gap-2 p-3 rounded-md bg-yellow-50 border border-yellow-200 text-sm text-yellow-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">AI analysis failed — text was extracted successfully</p>
            <p className="text-xs mt-0.5 opacity-75">{doc.errorMessage} — click "Re-analyse" to try again.</p>
          </div>
        </div>
      )}
      {doc.extractionStatus === "failed" && doc.errorMessage && (
        <div className="flex items-start gap-2 p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Processing failed</p>
            <p className="text-xs mt-0.5 opacity-75">This document could not be processed. Try re-extracting, or re-upload if the issue persists.</p>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {!isLibraryReport && (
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
        )}
        {!isLibraryReport && (<>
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
        </>)}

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
        {isDocAnalysing && (
          <div className="flex items-center gap-1.5 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            AI analysis in progress…
          </div>
        )}
        {canReExtract && (
          <Button size="sm" variant="outline" onClick={handleReExtract} disabled={reExtracting} data-testid="button-re-extract-doc">
            {reExtracting ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5 mr-1" />}
            {reExtracting ? "Extracting..." : "Re-extract"}
          </Button>
        )}
        {canAnalyse && (
          <Button size="sm" variant="outline" onClick={handleAnalyse} disabled={analysing} data-testid="button-analyse-doc">
            {analysing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 mr-1" />}
            {analysing ? "Analysing..." : "Re-analyse"}
          </Button>
        )}
        {canPush && (
          <Button size="sm" variant="outline" onClick={handlePushToLibrary} disabled={pushing} data-testid="button-push-library">
            {pushing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Library className="w-3.5 h-3.5 mr-1" />}
            {pushing ? "Publishing…" : pushLabel}
          </Button>
        )}
        {doc.pushedToLibrary && !isLibraryReport && (
          <Button size="sm" variant="outline" onClick={handleRemoveFromLibrary} disabled={removing} data-testid="button-remove-library"
            className="text-amber-700 border-amber-200">
            {removing ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <X className="w-3.5 h-3.5 mr-1" />}
            Remove from Library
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
  const [docTab, setDocTab] = useState<"all_docs" | "uploaded" | "trends" | "library" | "member_docs">("all_docs");
  const [allDocsCompanyFilter, setAllDocsCompanyFilter] = useState<string>("__all__");
  const [allDocsSourceFilter, setAllDocsSourceFilter] = useState<string>("__all__");
  const [allDocsAiFilter, setAllDocsAiFilter] = useState<string>("__all__");
  const [analysingId, setAnalysingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [analysingReportId, setAnalysingReportId] = useState<string | null>(null);
  const [analysingStudyId, setAnalysingStudyId] = useState<string | null>(null);
  const [togglingReportId, setTogglingReportId] = useState<string | null>(null);
  const [togglingStudyId, setTogglingStudyId] = useState<string | null>(null);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [expandedStudyId, setExpandedStudyId] = useState<string | null>(null);
  const [editReportIndustry, setEditReportIndustry] = useState<string>("");
  const [editReportTags, setEditReportTags] = useState<string>("");
  const [editStudyIndustry, setEditStudyIndustry] = useState<string>("");
  const [editStudyTags, setEditStudyTags] = useState<string>("");
  const [savingReportMeta, setSavingReportMeta] = useState(false);
  const [savingStudyMeta, setSavingStudyMeta] = useState(false);
  const pdfUploadInputRef = useRef<HTMLInputElement>(null);
  const [pendingTrendUploadId, setPendingTrendUploadId] = useState<string | null>(null);
  const [uploadingTrendPdfId, setUploadingTrendPdfId] = useState<string | null>(null);
  const [backfillingBody, setBackfillingBody] = useState(false);

  const { data: docs = [], isLoading, refetch } = useQuery<DataManagerDoc[]>({
    queryKey: ["/api/admin/data-manager"],
    refetchInterval: 5000,
  });

  const { data: libraryReports = [] } = useQuery<LibraryReport[]>({
    queryKey: ["/api/admin/data-manager/reports"],
  });

  const { data: libraryStudies = [] } = useQuery<LibraryStudy[]>({
    queryKey: ["/api/admin/data-manager/studies"],
  });

  const trendLibraryReports  = libraryReports.filter(r => r.accessLevel !== "companyOnly");
  const clientLibraryReports = libraryReports.filter(r => r.accessLevel === "companyOnly");
  const unpushedDocs         = docs.filter(d => !d.pushedToLibrary);

  const { data: companies = [] } = useQuery<Company[]>({
    queryKey: ["/api/admin/companies"],
    select: (data: any[]) => data.map(c => ({ id: c.id, name: c.name })),
  });

  const { data: unifiedDocs = [], isLoading: unifiedLoading } = useQuery<UnifiedDoc[]>({
    queryKey: ["/api/admin/documents/all"],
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
          description: `${file.name} — ${result.characterCount?.toLocaleString()} characters extracted. AI analysis starting automatically…`,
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

  const handleUploadTrendPdf = (reportId: string) => {
    setPendingTrendUploadId(reportId);
    pdfUploadInputRef.current?.click();
  };

  const handleTrendPdfFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !pendingTrendUploadId) return;
    const reportId = pendingTrendUploadId;
    if (pdfUploadInputRef.current) pdfUploadInputRef.current.value = "";
    setPendingTrendUploadId(null);
    setUploadingTrendPdfId(reportId);
    try {
      const formData = new FormData();
      formData.append("pdf", file);
      const res = await fetch(`/api/admin/reports/${reportId}/upload-pdf`, { method: "POST", body: formData });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Upload failed");
      toast({ title: "PDF uploaded", description: "Extraction started in the background." });
      await refetch();
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploadingTrendPdfId(null);
    }
  };

  const handleBackfillBody = async () => {
    setBackfillingBody(true);
    try {
      const res = await fetch("/api/admin/reports/backfill-body", { method: "POST" });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Backfill failed");
      toast({ title: "Backfill queued", description: `${result.queued ?? 0} reports queued from body text.` });
      setTimeout(() => refetch(), 2500);
    } catch (err: any) {
      toast({ title: "Backfill failed", description: err.message, variant: "destructive" });
    } finally {
      setBackfillingBody(false);
    }
  };

  const handleAnalyseReport = async (id: string) => {
    setAnalysingReportId(id);
    try {
      const res = await fetch(`/api/admin/data-manager/reports/${id}/analyse`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? "Analysis failed");
      }
      const updated = await res.json() as { dmAiIndustry?: string | null; dmMetaTags?: string[] | null };
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/reports"] });
      setExpandedReportId(id);
      setEditReportIndustry(updated.dmAiIndustry ?? "");
      setEditReportTags((updated.dmMetaTags ?? []).join(", "));
      toast({ title: "Analysis complete", description: "AI summary, industry, and tags generated." });
    } catch (err: any) {
      toast({ title: "Analysis failed", description: err.message, variant: "destructive" });
    } finally {
      setAnalysingReportId(null);
    }
  };

  const handleAnalyseStudy = async (id: string) => {
    setAnalysingStudyId(id);
    try {
      const res = await fetch(`/api/admin/data-manager/studies/${id}/analyse`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? "Analysis failed");
      }
      const updated = await res.json() as { dmAiIndustry?: string | null; dmMetaTags?: string[] | null };
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/studies"] });
      setExpandedStudyId(id);
      setEditStudyIndustry(updated.dmAiIndustry ?? "");
      setEditStudyTags((updated.dmMetaTags ?? []).join(", "));
      toast({ title: "Analysis complete", description: "AI summary, industry, and tags generated." });
    } catch (err: any) {
      toast({ title: "Analysis failed", description: err.message, variant: "destructive" });
    } finally {
      setAnalysingStudyId(null);
    }
  };

  const handleToggleReportAvailable = async (r: LibraryReport) => {
    setTogglingReportId(r.id);
    try {
      const res = await fetch(`/api/admin/data-manager/reports/${r.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dmAvailable: !r.dmAvailable }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Toggle failed");
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/reports"] });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setTogglingReportId(null);
    }
  };

  const handleToggleStudyAvailable = async (s: LibraryStudy) => {
    setTogglingStudyId(s.id);
    try {
      const res = await fetch(`/api/admin/data-manager/studies/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dmAvailable: !s.dmAvailable }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Toggle failed");
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/studies"] });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setTogglingStudyId(null);
    }
  };

  const handleSaveReportMeta = async (id: string) => {
    setSavingReportMeta(true);
    try {
      const tags = editReportTags.split(",").map(t => t.trim()).filter(Boolean);
      const res = await fetch(`/api/admin/data-manager/reports/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dmAiIndustry: editReportIndustry || null, dmMetaTags: tags }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Save failed");
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/reports"] });
      toast({ title: "Saved" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSavingReportMeta(false);
    }
  };

  const handleSaveStudyMeta = async (id: string) => {
    setSavingStudyMeta(true);
    try {
      const tags = editStudyTags.split(",").map(t => t.trim()).filter(Boolean);
      const res = await fetch(`/api/admin/data-manager/studies/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dmAiIndustry: editStudyIndustry || null, dmMetaTags: tags }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Save failed");
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/studies"] });
      toast({ title: "Saved" });
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSavingStudyMeta(false);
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
              reports={libraryReports}
              studies={libraryStudies}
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
                <input
                  ref={pdfUploadInputRef}
                  type="file"
                  accept=".pdf"
                  onChange={handleTrendPdfFileChange}
                  className="hidden"
                  data-testid="input-trend-pdf-upload"
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-0 flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-violet-600" /> Knowledge Assets
                  {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
                </CardTitle>
                <Button size="icon" variant="ghost" onClick={() => refetch()} data-testid="button-refresh-docs">
                  <RefreshCw className="w-3.5 h-3.5" />
                </Button>
              </CardHeader>

              {/* Tab switcher */}
              <div className="flex items-center gap-0 px-3 pt-2 border-b overflow-x-auto">
                {([
                  { key: "all_docs"  as const, label: "All Docs",                    count: unifiedDocs.length,                                      icon: Layers },
                  { key: "uploaded"  as const, label: "Uploaded",                    count: docs.filter(d => !d.pushedToLibrary).length,              icon: Upload },
                  { key: "trends"    as const, label: "Trend Library",               count: docs.filter(d => d.source === "report").length,           icon: TrendingUp },
                  { key: "library"   as const, label: "Client Reports & Studies",    count: clientLibraryReports.length + libraryStudies.length,      icon: Library },
                  { key: "member_docs" as const, label: "Member Docs",               count: unifiedDocs.filter(d => d.sourceType === "member_upload").length, icon: Users },
                ]).map(({ key, label, count, icon: Icon }) => (
                  <button
                    key={key}
                    onClick={() => { setDocTab(key); setSelectedDocId(null); }}
                    data-testid={`button-doc-tab-${key}`}
                    className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                      docTab === key
                        ? "border-violet-500 text-violet-700"
                        : "border-transparent text-muted-foreground hover:text-gray-700"
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {label}
                    <span className="text-[10px] bg-gray-100 text-gray-600 rounded-full px-1.5 py-0.5">{count}</span>
                  </button>
                ))}
              </div>

              <CardContent className="p-0">
                {/* All Docs — unified view */}
                {(docTab === "all_docs" || docTab === "member_docs") && (() => {
                  const source = docTab === "member_docs" ? "member_upload" : allDocsSourceFilter;
                  const filtered = unifiedDocs.filter(d => {
                    if (docTab === "member_docs" || source !== "__all__") {
                      if (d.sourceType !== (docTab === "member_docs" ? "member_upload" : source)) return false;
                    }
                    if (allDocsCompanyFilter !== "__all__" && (d.companyId ?? "__null__") !== allDocsCompanyFilter) return false;
                    if (allDocsAiFilter === "ready" && !d.isAiReady) return false;
                    if (allDocsAiFilter === "not_ready" && d.isAiReady) return false;
                    return true;
                  });

                  const uniqueCompanies = Array.from(
                    new Map(unifiedDocs.map(d => [d.companyId ?? "__null__", d.companyName])).entries()
                  ).sort((a, b) => a[1].localeCompare(b[1]));

                  return (
                    <div>
                      {/* Filters */}
                      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b bg-gray-50/50">
                        {docTab === "all_docs" && (
                          <Select value={allDocsSourceFilter} onValueChange={setAllDocsSourceFilter}>
                            <SelectTrigger className="h-7 text-xs w-44" data-testid="select-source-filter">
                              <SelectValue placeholder="Source type" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__all__">All Sources</SelectItem>
                              <SelectItem value="data_manager">Data Manager</SelectItem>
                              <SelectItem value="member_upload">Member Uploads</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                        <Select value={allDocsCompanyFilter} onValueChange={setAllDocsCompanyFilter}>
                          <SelectTrigger className="h-7 text-xs w-44" data-testid="select-company-filter">
                            <SelectValue placeholder="Company" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__all__">All Companies</SelectItem>
                            {uniqueCompanies.map(([id, name]) => (
                              <SelectItem key={id} value={id === "__null__" ? "__null__" : id}>{name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Select value={allDocsAiFilter} onValueChange={setAllDocsAiFilter}>
                          <SelectTrigger className="h-7 text-xs w-36" data-testid="select-ai-filter">
                            <SelectValue placeholder="AI Status" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__all__">All Statuses</SelectItem>
                            <SelectItem value="ready">AI Ready</SelectItem>
                            <SelectItem value="not_ready">Not Ready</SelectItem>
                          </SelectContent>
                        </Select>
                        <span className="text-xs text-muted-foreground ml-auto">
                          {filtered.length} document{filtered.length !== 1 ? "s" : ""}
                        </span>
                      </div>

                      {unifiedLoading ? (
                        <div className="flex items-center justify-center py-10 gap-2 text-muted-foreground text-sm">
                          <Loader2 className="w-4 h-4 animate-spin" /> Loading…
                        </div>
                      ) : filtered.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">No documents found.</p>
                      ) : (
                        <div className="divide-y">
                          {filtered.map(doc => {
                            const isDataManager = doc.sourceType === "data_manager";
                            const statusCfg = STATUS_CONFIG[doc.aiStatus as keyof typeof STATUS_CONFIG];
                            const statusLabel = statusCfg?.label ?? doc.aiStatus;
                            const statusColor = statusCfg?.color ?? "bg-gray-100 text-gray-700";
                            const date = new Date(doc.uploadedAt);
                            const dateStr = date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" });

                            return (
                              <div
                                key={doc.id}
                                data-testid={`row-unified-doc-${doc.id}`}
                                className="flex items-start gap-3 px-4 py-3"
                              >
                                <div className="mt-0.5 shrink-0">
                                  {isDataManager
                                    ? <FileText className="w-4 h-4 text-violet-400" />
                                    : <Users className="w-4 h-4 text-blue-400" />
                                  }
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate">{doc.name}</p>
                                  {doc.filename && doc.filename !== doc.name && (
                                    <p className="text-[11px] text-muted-foreground truncate">{doc.filename}</p>
                                  )}
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    <Badge className={`text-[10px] px-1.5 py-0 ${statusColor}`}>{statusLabel}</Badge>
                                    <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${isDataManager ? "border-violet-300 text-violet-700" : "border-blue-300 text-blue-700"}`}>
                                      {isDataManager ? "Data Manager" : "Member Upload"}
                                    </Badge>
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-gray-300 text-gray-600">
                                      <Building2 className="w-2.5 h-2.5 mr-1 inline-block" />
                                      {doc.companyName}
                                    </Badge>
                                  </div>
                                  <p className="text-[10px] text-muted-foreground mt-1 font-mono truncate" title={doc.storageLocation}>
                                    {doc.storageLocation}
                                  </p>
                                </div>
                                <div className="shrink-0 text-right text-[10px] text-muted-foreground whitespace-nowrap mt-0.5">
                                  {dateStr}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Uploaded docs */}
                {docTab === "uploaded" && (
                  unpushedDocs.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">
                      {docs.length > 0 ? "All documents have been published to the library." : "No documents uploaded yet."}
                    </p>
                  ) : (
                    <div className="divide-y">
                      {unpushedDocs.map(doc => {
                        const FileIcon = FILE_ICONS[doc.fileType] ?? File;
                        const cfg = STATUS_CONFIG[doc.extractionStatus];
                        const isSelected = selectedDocId === doc.id;
                        const isDocAnalysing = doc.extractionStatus === "analysing" || analysingId === doc.id;
                        const canAnalyse = doc.extractionStatus === "extracted" && analysingId !== doc.id;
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
                                {isDocAnalysing ? (
                                  <Badge className="bg-amber-100 text-amber-700 text-[10px] px-1.5 py-0 flex items-center gap-1">
                                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                    Analysingu2026
                                  </Badge>
                                ) : (
                                  <Badge className={`${cfg.color} text-[10px] px-1.5 py-0`}>{cfg.label}</Badge>
                                )}
                                <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${doc.docType === "trend" ? "border-violet-300 text-violet-700" : doc.docType === "study" ? "border-blue-400 text-blue-700" : "border-blue-300 text-blue-700"}`}>
                                  {doc.docType === "trend" ? "Trend" : doc.docType === "study" ? `Study${company ? `: ${company.name}` : ""}` : `Client${company ? `: ${company.name}` : ""}`}
                                </Badge>
                                {doc.detectedIndustry && (
                                  <span className="text-[11px] text-muted-foreground">{doc.detectedIndustry}</span>
                                )}
                                {canAnalyse && !isDocAnalysing && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-5 px-2 text-[11px] border-violet-300 text-violet-700 hover:bg-violet-50"
                                    onClick={e => { e.stopPropagation(); handleAnalyse(doc.id); }}
                                    data-testid={`button-analyse-${doc.id}`}
                                  >
                                    <Sparkles className="w-3 h-3 mr-1" />
                                    Run with AI
                                  </Button>
                                )}
                              </div>
                              {(doc.storageKey || doc.fileUrl) && (
                                <p
                                  className="text-[10px] font-mono text-muted-foreground mt-1 truncate"
                                  title={`${doc.storageLocation === "object-storage" ? "obj" : "disk"}: ${doc.storageKey || doc.fileUrl}`}
                                >
                                  <span className="text-gray-400">{doc.storageLocation === "object-storage" ? "obj" : "disk"}:</span>{" "}
                                  {doc.storageKey || doc.fileUrl}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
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
                  )
                )}

                {/* Trend Library — driven by unified docs (source==="report") */}
                {docTab === "trends" && (() => {
                  const trendDocs = docs.filter(d => d.source === "report");
                  const needsAttention = trendDocs.filter(d => !d.characterCount).length;
                  return (
                    <>
                      <div className="flex items-center justify-between px-4 py-2 border-b bg-gray-50/60">
                        <p className="text-xs text-muted-foreground">
                          {trendDocs.length} reports
                          {needsAttention > 0 && <span className="ml-1 text-amber-600">· {needsAttention} missing text</span>}
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[11px]"
                          disabled={backfillingBody}
                          onClick={handleBackfillBody}
                          data-testid="button-backfill-body"
                        >
                          {backfillingBody && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
                          Backfill body text
                        </Button>
                      </div>
                      {trendDocs.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">No trend library reports found.</p>
                      ) : (
                        <div className="divide-y">
                          {trendDocs.map(doc => {
                            const cfg = STATUS_CONFIG[doc.extractionStatus] ?? STATUS_CONFIG.uploaded;
                            const isSelected = selectedDocId === doc.id;
                            const isDocAnalysing = doc.extractionStatus === "analysing" || analysingId === doc.id;
                            const isUploading = uploadingTrendPdfId === doc.id;
                            const canUploadPdf = !doc.characterCount;
                            return (
                              <div
                                key={doc.id}
                                data-testid={`row-trend-report-${doc.id}`}
                                className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isSelected ? "bg-violet-50" : ""}`}
                                onClick={() => setSelectedDocId(isSelected ? null : doc.id)}
                              >
                                <Library className="w-5 h-5 text-violet-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate">{doc.originalName}</p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    {isDocAnalysing ? (
                                      <Badge className="bg-amber-100 text-amber-700 text-[10px] px-1.5 py-0 flex items-center gap-1">
                                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                        Analysing…
                                      </Badge>
                                    ) : (
                                      <Badge className={`${cfg.color} text-[10px] px-1.5 py-0`}>{cfg.label}</Badge>
                                    )}
                                    {doc.reportCategory && (
                                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-violet-300 text-violet-700">{doc.reportCategory}</Badge>
                                    )}
                                    {doc.detectedIndustry && (
                                      <span className="text-[11px] text-muted-foreground">{doc.detectedIndustry}</span>
                                    )}
                                    {doc.characterCount ? (
                                      <span className="text-[11px] text-green-600">{Math.round(doc.characterCount / 1000)}k chars</span>
                                    ) : (
                                      <span className="text-[11px] text-amber-600">No text</span>
                                    )}
                                  </div>
                                  {(doc.storageKey || doc.fileUrl) && (
                                    <p
                                      className="text-[10px] font-mono text-muted-foreground mt-1 truncate"
                                      title={`${doc.storageLocation === "object-storage" ? "obj" : "disk"}: ${doc.storageKey || doc.fileUrl}`}
                                    >
                                      <span className="text-gray-400">{doc.storageLocation === "object-storage" ? "obj" : "disk"}:</span>{" "}
                                      {doc.storageKey || doc.fileUrl}
                                    </p>
                                  )}
                                </div>
                                {canUploadPdf && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[11px] border-amber-300 text-amber-700 shrink-0"
                                    disabled={isUploading}
                                    onClick={e => { e.stopPropagation(); handleUploadTrendPdf(doc.id); }}
                                    data-testid={`button-upload-pdf-${doc.id}`}
                                  >
                                    {isUploading
                                      ? <Loader2 className="w-3 h-3 animate-spin mr-1" />
                                      : <Upload className="w-3 h-3 mr-1" />
                                    }
                                    Upload PDF
                                  </Button>
                                )}
                                <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform shrink-0 ${isSelected ? "rotate-90" : ""}`} />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}


                {/* Client Reports & Studies */}
                {docTab === "library" && (
                  clientLibraryReports.length === 0 && libraryStudies.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-8">No client reports or studies found.</p>
                  ) : (
                    <div className="divide-y">
                      {clientLibraryReports.map(r => {
                        const isExpanded = expandedReportId === r.id;
                        const isAnalysing = analysingReportId === r.id;
                        const isToggling = togglingReportId === r.id;
                        const hasAnalysis = !!r.dmAnalysedAt;
                        return (
                          <div key={r.id} data-testid={`row-report-${r.id}`}>
                            <div
                              className={`flex items-start gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isExpanded ? "bg-violet-50/40" : ""}`}
                              onClick={() => {
                                if (isExpanded) {
                                  setExpandedReportId(null);
                                } else {
                                  setExpandedReportId(r.id);
                                  setEditReportIndustry(r.dmAiIndustry ?? "");
                                  setEditReportTags((r.dmMetaTags ?? []).join(", "));
                                }
                              }}
                            >
                              <Library className="w-4 h-4 text-violet-400 mt-0.5 shrink-0" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate">{r.title}</p>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-violet-300 text-violet-700">{r.category}</Badge>
                                  {r.industry && <Badge variant="outline" className="text-[10px] px-1.5 py-0">{r.industry}</Badge>}
                                  <Badge className={`text-[10px] px-1.5 py-0 ${r.accessLevel === "free" ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                                    {r.accessLevel}
                                  </Badge>
                                  {r.hasBody ? (
                                    <span className="text-[11px] text-green-600">{Math.round(r.bodyLength / 1000)}k chars</span>
                                  ) : (
                                    <span className="text-[11px] text-amber-600">No body text</span>
                                  )}
                                  {hasAnalysis && r.dmAiIndustry && (
                                    <Badge className="text-[10px] px-1.5 py-0 bg-violet-100 text-violet-700">{r.dmAiIndustry}</Badge>
                                  )}
                                  {hasAnalysis && (
                                    <Badge className={`text-[10px] px-1.5 py-0 ${r.dmAvailable ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                                      {r.dmAvailable ? "Available" : "Unavailable"}
                                    </Badge>
                                  )}
                                  {!hasAnalysis && r.hasBody && (
                                    <Badge className="text-[10px] px-1.5 py-0 bg-amber-100 text-amber-700">Not analysed</Badge>
                                  )}
                                </div>
                                {r.teaser && <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{r.teaser}</p>}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 ml-1" onClick={e => e.stopPropagation()}>
                                {r.hasBody && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[11px] border-violet-300 text-violet-700"
                                    onClick={() => handleAnalyseReport(r.id)}
                                    disabled={isAnalysing}
                                    data-testid={`button-analyse-report-${r.id}`}
                                    title="Run AI analysis"
                                  >
                                    {isAnalysing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                    <span className="ml-1">{isAnalysing ? "Running…" : hasAnalysis ? "Re-analyse" : "Analyse"}</span>
                                  </Button>
                                )}
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className={`h-6 px-2 text-[11px] ${r.dmAvailable ? "border-green-300 text-green-700" : "border-gray-300 text-gray-500"}`}
                                    onClick={() => handleToggleReportAvailable(r)}
                                    disabled={isToggling}
                                    data-testid={`button-toggle-report-${r.id}`}
                                    title={r.dmAvailable ? "Disable for AI context" : "Enable for AI context"}
                                  >
                                    {isToggling ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                                    <span className="ml-1">{r.dmAvailable ? "On" : "Off"}</span>
                                  </Button>
                                <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${isExpanded ? "rotate-90" : ""}`} />
                              </div>
                            </div>
                            {isExpanded && (
                              <div className="bg-violet-50/30 border-t px-4 py-3 space-y-3">
                                <div>
                                  <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-0.5">Storage Location</p>
                                  <p className="text-[11px] font-mono text-gray-600 truncate">
                                    {r.pdfUrl ? <><span className="text-gray-400">disk:</span> {r.pdfUrl}</> : <span className="text-gray-400">body text only (no file)</span>}
                                  </p>
                                </div>
                                {r.dmAiSummary && (
                                  <div>
                                    <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-1">AI Summary</p>
                                    <p className="text-xs text-gray-700">{r.dmAiSummary}</p>
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-3">
                                  <div className="flex-1 min-w-[140px]">
                                    <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">Industry</label>
                                    <Input
                                      className="mt-1 h-7 text-xs"
                                      placeholder="e.g. FMCG"
                                      value={editReportIndustry}
                                      onChange={e => setEditReportIndustry(e.target.value)}
                                      data-testid={`input-report-industry-${r.id}`}
                                    />
                                  </div>
                                  <div className="flex-[2] min-w-[200px]">
                                    <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">Meta Tags (comma-separated)</label>
                                    <Input
                                      className="mt-1 h-7 text-xs"
                                      placeholder="e.g. consumer, FMCG, South Africa"
                                      value={editReportTags}
                                      onChange={e => setEditReportTags(e.target.value)}
                                      data-testid={`input-report-tags-${r.id}`}
                                    />
                                  </div>
                                </div>
                                {(r.dmMetaTags ?? []).length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {r.dmMetaTags.map(tag => (
                                      <Badge key={tag} variant="outline" className="text-[10px] px-1.5 py-0 border-violet-200 text-violet-700">{tag}</Badge>
                                    ))}
                                  </div>
                                )}
                                <div className="flex gap-2 pt-1">
                                  <Button size="sm" onClick={() => handleSaveReportMeta(r.id)} disabled={savingReportMeta} data-testid={`button-save-report-meta-${r.id}`}>
                                    {savingReportMeta ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Check className="w-3 h-3 mr-1" />}
                                    Save
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {libraryStudies.map(s => {
                        const isExpanded = expandedStudyId === s.id;
                        const isAnalysing = analysingStudyId === s.id;
                        const isToggling = togglingStudyId === s.id;
                        const hasAnalysis = !!s.dmAnalysedAt;
                        const hasText = !!(s.description && s.description.length > 0);
                        return (
                          <div key={s.id} data-testid={`row-study-${s.id}`}>
                            <div
                              className={`flex items-start gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isExpanded ? "bg-blue-50/40" : ""}`}
                              onClick={() => {
                                if (isExpanded) {
                                  setExpandedStudyId(null);
                                } else {
                                  setExpandedStudyId(s.id);
                                  setEditStudyIndustry(s.dmAiIndustry ?? "");
                                  setEditStudyTags((s.dmMetaTags ?? []).join(", "));
                                }
                              }}
                            >
                              <FlaskConical className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate">{s.title}</p>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-blue-300 text-blue-700">{s.companyName}</Badge>
                                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">{s.studyType}</Badge>
                                  <Badge className="text-[10px] px-1.5 py-0 bg-gray-100 text-gray-700">{s.status}</Badge>
                                  {hasAnalysis && s.dmAiIndustry && (
                                    <Badge className="text-[10px] px-1.5 py-0 bg-blue-100 text-blue-700">{s.dmAiIndustry}</Badge>
                                  )}
                                  {hasAnalysis && (
                                    <Badge className={`text-[10px] px-1.5 py-0 ${s.dmAvailable ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                                      {s.dmAvailable ? "Available" : "Unavailable"}
                                    </Badge>
                                  )}
                                  {!hasAnalysis && hasText && (
                                    <Badge className="text-[10px] px-1.5 py-0 bg-amber-100 text-amber-700">Not analysed</Badge>
                                  )}
                                </div>
                                {s.description && <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{s.description}</p>}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 ml-1" onClick={e => e.stopPropagation()}>
                                {hasText && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[11px] border-blue-300 text-blue-700"
                                    onClick={() => handleAnalyseStudy(s.id)}
                                    disabled={isAnalysing}
                                    data-testid={`button-analyse-study-${s.id}`}
                                    title="Run AI analysis"
                                  >
                                    {isAnalysing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                    <span className="ml-1">{isAnalysing ? "Running…" : hasAnalysis ? "Re-analyse" : "Analyse"}</span>
                                  </Button>
                                )}
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className={`h-6 px-2 text-[11px] ${s.dmAvailable ? "border-green-300 text-green-700" : "border-gray-300 text-gray-500"}`}
                                    onClick={() => handleToggleStudyAvailable(s)}
                                    disabled={isToggling}
                                    data-testid={`button-toggle-study-${s.id}`}
                                    title={s.dmAvailable ? "Disable for AI context" : "Enable for AI context"}
                                  >
                                    {isToggling ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                                    <span className="ml-1">{s.dmAvailable ? "On" : "Off"}</span>
                                  </Button>
                                <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform ${isExpanded ? "rotate-90" : ""}`} />
                              </div>
                            </div>
                            {isExpanded && (
                              <div className="bg-blue-50/30 border-t px-4 py-3 space-y-3">
                                {s.dmAiSummary && (
                                  <div>
                                    <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-1">AI Summary</p>
                                    <p className="text-xs text-gray-700">{s.dmAiSummary}</p>
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-3">
                                  <div className="flex-1 min-w-[140px]">
                                    <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">Industry</label>
                                    <Input
                                      className="mt-1 h-7 text-xs"
                                      placeholder="e.g. FMCG"
                                      value={editStudyIndustry}
                                      onChange={e => setEditStudyIndustry(e.target.value)}
                                      data-testid={`input-study-industry-${s.id}`}
                                    />
                                  </div>
                                  <div className="flex-[2] min-w-[200px]">
                                    <label className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">Meta Tags (comma-separated)</label>
                                    <Input
                                      className="mt-1 h-7 text-xs"
                                      placeholder="e.g. consumer, FMCG, South Africa"
                                      value={editStudyTags}
                                      onChange={e => setEditStudyTags(e.target.value)}
                                      data-testid={`input-study-tags-${s.id}`}
                                    />
                                  </div>
                                </div>
                                {(s.dmMetaTags ?? []).length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {s.dmMetaTags.map(tag => (
                                      <Badge key={tag} variant="outline" className="text-[10px] px-1.5 py-0 border-blue-200 text-blue-700">{tag}</Badge>
                                    ))}
                                  </div>
                                )}
                                <div className="flex gap-2 pt-1">
                                  <Button size="sm" onClick={() => handleSaveStudyMeta(s.id)} disabled={savingStudyMeta} data-testid={`button-save-study-meta-${s.id}`}>
                                    {savingStudyMeta ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Check className="w-3 h-3 mr-1" />}
                                    Save
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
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
