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
  Clock, Plus, History, FlaskConical, Download, Users, Layers, Search,
  ShieldCheck, AlertTriangle, ListChecks, ChevronDown, Zap, ArrowRight,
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
  source?: "data_manager" | "data_file" | "client_report" | "report" | "study" | "member";
  accessLevel?: string | null;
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
  source: _source,
  companies,
  onClose,
  onUpdated,
  autoOpenLinking,
}: {
  docId: string;
  source?: "dm" | "study" | "member";
  companies: Company[];
  onClose: () => void;
  onUpdated: () => void;
  autoOpenLinking?: boolean;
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

  interface LinkedDocInfo { id: string; originalName: string; friendlyName: string | null; fileType: string; docType: string; extractionStatus: string; }
  const { data: linkedDocs = [], refetch: refetchLinks } = useQuery<LinkedDocInfo[]>({
    queryKey: ["/api/admin/data-manager", docId, "links"],
    queryFn: () => fetch(`/api/admin/data-manager/${docId}/links`).then(r => r.json()),
  });

  const { data: allDocs = [] } = useQuery<DataManagerDoc[]>({
    queryKey: ["/api/admin/data-manager"],
    queryFn: () => fetch("/api/admin/data-manager").then(r => r.json()),
    staleTime: 30_000,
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
  const [showLinking, setShowLinking] = useState(false);
  const [linkTargetId, setLinkTargetId] = useState<string>("");
  const [linking, setLinking] = useState(false);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const prevStatusRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (autoOpenLinking) setShowLinking(true);
  }, [autoOpenLinking]);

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
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Re-extraction failed");
      await refetch();
      onUpdated();
      if (data.extractionStatus === "extracted") {
        toast({ title: "Text extracted", description: "Text was successfully extracted and is ready for AI analysis." });
      } else if (data.extractionStatus === "failed") {
        toast({ title: "Extraction failed", description: data.error ?? "Could not extract text — the file may be missing or unreadable.", variant: "destructive" });
      } else {
        toast({ title: "Re-extraction queued", description: "Text extraction is running in the background." });
      }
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

  const handleAddLink = async () => {
    if (!linkTargetId) return;
    setLinking(true);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ targetId: linkTargetId }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Link failed");
      setLinkTargetId("");
      await refetchLinks();
      toast({ title: "Documents linked", description: "Both documents will now be included together in AI queries." });
    } catch (err: any) {
      toast({ title: "Link failed", description: err.message, variant: "destructive" });
    } finally {
      setLinking(false);
    }
  };

  const handleRemoveLink = async (linkedId: string) => {
    setUnlinkingId(linkedId);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/links/${linkedId}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Unlink failed");
      await refetchLinks();
      toast({ title: "Link removed" });
    } catch (err: any) {
      toast({ title: "Unlink failed", description: err.message, variant: "destructive" });
    } finally {
      setUnlinkingId(null);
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
  const isLibraryReport = doc.source === "report" || doc.source === "study" || doc.source === "member";
  const isReadOnly = doc.source === "member";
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
              <button
                className="inline-flex items-center gap-1 text-[11px] text-violet-600 hover:text-violet-800 hover:underline mt-0.5 cursor-pointer"
                data-testid="link-download-original"
                onClick={async () => {
                  try {
                    const res = await fetch(doc.fileUrl!);
                    if (!res.ok) throw new Error(`File not found (${res.status})`);
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = doc.originalName || "download";
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  } catch (err: any) {
                    toast({ title: "Download failed", description: "The original file is not available on this server. It may need to be re-uploaded.", variant: "destructive" });
                  }
                }}
              >
                <Download className="w-3 h-3" /> Download original
              </button>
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

      {/* ── Linked Documents ───────────────────────────────────────────── */}
      {doc.source === "data_manager" && (
        <div className="border rounded-md overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLinking(v => !v)}
            className="w-full flex items-center justify-between px-3 py-2 text-left bg-violet-50 hover-elevate"
            data-testid="button-toggle-linking"
          >
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-violet-600" />
              <span className="text-xs font-semibold text-violet-800">
                Linked Documents
              </span>
              {linkedDocs.length > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-violet-600 text-white">
                  {linkedDocs.length}
                </span>
              )}
            </div>
            {showLinking
              ? <ChevronRight className="w-3.5 h-3.5 text-violet-600 rotate-90 transition-transform" />
              : <ChevronRight className="w-3.5 h-3.5 text-violet-600 transition-transform" />
            }
          </button>
          {showLinking && (
            <div className="p-3 space-y-3 bg-white">
              <p className="text-[11px] text-muted-foreground">
                Linked documents are automatically included in AI queries when this document is selected. Links are symmetric — linking A to B also links B to A.
              </p>
              {linkedDocs.length > 0 ? (
                <div className="space-y-1.5">
                  {linkedDocs.map(linked => (
                    <div key={linked.id} className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-gray-50 border border-gray-200">
                      <FileText className="w-3 h-3 text-violet-500 shrink-0" />
                      <span className="flex-1 text-xs truncate text-gray-700">
                        {linked.friendlyName || linked.originalName}
                      </span>
                      <span className="text-[9px] uppercase font-semibold px-1 py-0.5 rounded bg-gray-100 text-gray-500">
                        {linked.docType}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveLink(linked.id)}
                        disabled={unlinkingId === linked.id}
                        className="flex-shrink-0 text-gray-400 hover:text-red-600 transition-colors"
                        data-testid={`button-unlink-${linked.id}`}
                        title="Remove link"
                      >
                        {unlinkingId === linked.id
                          ? <Loader2 className="w-3 h-3 animate-spin" />
                          : <X className="w-3 h-3" />
                        }
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground italic">No linked documents yet.</p>
              )}
              {(() => {
                const linkedIds = new Set(linkedDocs.map(d => d.id));
                const available = allDocs.filter(d =>
                  d.id !== docId &&
                  !linkedIds.has(d.id) &&
                  d.source === "data_manager" &&
                  d.docType === doc.docType
                );
                if (available.length === 0) return null;
                return (
                  <div className="flex gap-2">
                    <Select value={linkTargetId} onValueChange={setLinkTargetId}>
                      <SelectTrigger className="flex-1 h-8 text-xs" data-testid="select-link-target">
                        <SelectValue placeholder="Link to a document…" />
                      </SelectTrigger>
                      <SelectContent>
                        {available.map(d => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.friendlyName || d.originalName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button size="sm" onClick={handleAddLink} disabled={!linkTargetId || linking} data-testid="button-add-link">
                      {linking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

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
  const [openLinkingDocId, setOpenLinkingDocId] = useState<string | null>(null);
  const [inlineLinkTargets, setInlineLinkTargets] = useState<Record<string, string>>({});
  const [inlineLinkingId, setInlineLinkingId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<"docs" | "chat">("docs");
  const [docTab, setDocTab] = useState<"all_docs" | "uploaded" | "trends" | "library" | "member_docs">("all_docs");
  const [allDocsCompanyFilter, setAllDocsCompanyFilter] = useState<string>("__all__");
  const [allDocsSourceFilter, setAllDocsSourceFilter] = useState<string>("__all__");
  const [allDocsAiFilter, setAllDocsAiFilter] = useState<string>("__all__");
  const [selectedDocSource, setSelectedDocSource] = useState<"dm" | "study" | "member">("dm");
  const [trendsSearch, setTrendsSearch] = useState("");
  const [librarySearch, setLibrarySearch] = useState("");
  const [allDocsSearch, setAllDocsSearch] = useState("");
  const [uploadedSearch, setUploadedSearch] = useState("");
  const [analysingId, setAnalysingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [analysingReportId, setAnalysingReportId] = useState<string | null>(null);
  const [analysingStudyId, setAnalysingStudyId] = useState<string | null>(null);
  const [togglingReportId, setTogglingReportId] = useState<string | null>(null);
  const [togglingStudyId, setTogglingStudyId] = useState<string | null>(null);
  const pdfUploadInputRef = useRef<HTMLInputElement>(null);
  const [pendingTrendUploadId, setPendingTrendUploadId] = useState<string | null>(null);
  const [uploadingTrendPdfId, setUploadingTrendPdfId] = useState<string | null>(null);
  const [backfillingBody, setBackfillingBody] = useState(false);
  const [trendsCategoryFilter, setTrendsCategoryFilter] = useState<string>("ALL");
  const [bulkProcessing, setBulkProcessing] = useState<Record<string, boolean>>({});
  const [bulkQueuedCounts, setBulkQueuedCounts] = useState<Record<string, number>>({});
  const [allDocsStatusFilter, setAllDocsStatusFilter] = useState<string>("__all__");
  const [showReadiness, setShowReadiness] = useState(false);
  const [reExtractingRowId, setReExtractingRowId] = useState<string | null>(null);

  const { data: docs = [], isLoading, refetch } = useQuery<DataManagerDoc[]>({
    queryKey: ["/api/admin/data-manager"],
    refetchInterval: 5000,
  });

  const { data: adminDocLinksMap = {}, refetch: refetchLinksMap } = useQuery<Record<string, string[]>>({
    queryKey: ["/api/admin/data-manager/links"],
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

  const { data: readiness, refetch: refetchReadiness } = useQuery<any>({
    queryKey: ["/api/admin/data-manager/readiness"],
    staleTime: 30_000,
    refetchOnWindowFocus: false,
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
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/reports"] });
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
      await queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/studies"] });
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

  const handleInlineReExtract = useCallback(async (docId: string) => {
    setReExtractingRowId(docId);
    try {
      const res = await fetch(`/api/admin/data-manager/${docId}/re-extract`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Re-extraction failed");
      await refetch();
      refetchReadiness();
      if (data.extractionStatus === "extracted") {
        toast({ title: "Text extracted", description: "Document is now extracted and queued for AI analysis." });
      } else {
        toast({ title: "Re-extraction queued", description: "Processing in background." });
      }
    } catch (err: any) {
      toast({ title: "Re-extraction failed", description: err.message, variant: "destructive" });
    } finally {
      setReExtractingRowId(null);
    }
  }, [refetch, refetchReadiness, toast]);

  const handleBulkProcess = useCallback(async (category: string, action: "extract" | "analyse", docType?: string) => {
    const key = `${category}:${action}:${docType ?? ""}`;
    setBulkProcessing(prev => ({ ...prev, [key]: true }));
    try {
      const res = await fetch("/api/admin/data-manager/bulk-process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, action, docType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Bulk process failed");
      const queued = data.queued ?? 0;
      setBulkQueuedCounts(prev => ({ ...prev, [key]: queued }));
      toast({
        title: `${queued} document${queued !== 1 ? "s" : ""} queued`,
        description: `Processing ${queued} item${queued !== 1 ? "s" : ""} sequentially in the background.`,
      });

      if (queued > 0) {
        // Poll every 3 s using the readiness matrix — covers all sources (DM docs,
        // library reports, client_reports, studies) exactly as the UI matrix does.
        const TREND_CATS = ["IRL", "INSIGHTS", "LAUNCH", "INSIDE"] as const;
        const poll = setInterval(async () => {
          try {
            const pollRes = await fetch("/api/admin/data-manager/readiness");
            if (!pollRes.ok) return;
            const rd = await pollRes.json();
            const matrix = rd?.matrix ?? {};
            let remaining = 0;
            if (action === "extract") {
              // Count "uploaded" across applicable matrix rows
              const cats = !docType || docType === "trend"
                ? (category && category !== "ALL" ? [category] : [...TREND_CATS])
                : docType === "client" ? ["Client Reports"]
                : docType === "study" ? ["Studies"]
                : [...TREND_CATS, "Client Reports", "Studies"];
              remaining = cats.reduce((s: number, c: string) => s + ((matrix[c] ?? {})["uploaded"] ?? 0), 0);
            } else {
              // Count "extracted" + "analysed" across applicable matrix rows
              const cats = !docType || docType === "trend"
                ? (category && category !== "ALL" ? [category] : [...TREND_CATS])
                : docType === "client" ? ["Client Reports"]
                : docType === "study" ? ["Studies"]
                : [...TREND_CATS, "Client Reports", "Studies"];
              remaining = cats.reduce((s: number, c: string) =>
                s + ((matrix[c] ?? {})["extracted"] ?? 0) + ((matrix[c] ?? {})["analysed"] ?? 0), 0);
            }
            setBulkQueuedCounts(prev => ({ ...prev, [key]: remaining }));
            if (remaining === 0) {
              clearInterval(poll);
              refetch();
              refetchReadiness();
            }
          } catch { /* ignore transient poll errors */ }
        }, 3000);
        // Safety cap: stop after 10 minutes regardless
        setTimeout(() => {
          clearInterval(poll);
          setBulkQueuedCounts(prev => ({ ...prev, [key]: 0 }));
          refetch();
          refetchReadiness();
        }, 600000);
      }
    } catch (err: any) {
      toast({ title: "Bulk process failed", description: err.message, variant: "destructive" });
    } finally {
      setBulkProcessing(prev => ({ ...prev, [key]: false }));
    }
  }, [refetch, refetchReadiness, toast]);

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
        <div className={`grid gap-4 items-start ${selectedDocId ? "grid-cols-1 lg:grid-cols-[1fr_420px]" : "grid-cols-1"}`}>
          <div className="flex flex-col gap-4">

            {/* ── Migration Readiness Panel ──────────────────────────────────── */}
            {(() => {
              const overall = readiness?.overall ?? { total: 0, aiReady: 0 };
              const pct = overall.total > 0 ? Math.round((overall.aiReady / overall.total) * 100) : 0;
              const color = pct >= 80 ? "text-green-700" : pct >= 50 ? "text-amber-700" : "text-red-700";
              const bgColor = pct >= 80 ? "bg-green-50 border-green-200" : pct >= 50 ? "bg-amber-50 border-amber-200" : "bg-red-50 border-red-200";
              const checklist = readiness?.checklist;
              const fractions: Array<{ companyId: string; total: number; aiReady: number; pct: number }> = readiness?.companyFractions ?? [];
              const warnedFractions = fractions.filter(f => f.pct < 50 && f.total > 0);
              const matrix: Record<string, Record<string, number>> = readiness?.matrix ?? {};

              const checkItems = checklist ? [
                {
                  key: "noFailed",
                  ok: checklist.noFailed?.ok,
                  label: "No documents in failed state",
                  detail: checklist.noFailed?.ok ? null : `${checklist.noFailed?.count} document${checklist.noFailed?.count !== 1 ? "s" : ""} failed — re-extract or delete them`,
                  fixLabel: "View failed docs",
                  fixAction: checklist.noFailed?.ok ? undefined : () => { setDocTab("all_docs"); setAllDocsStatusFilter("failed"); },
                },
                {
                  key: "noStuck",
                  ok: checklist.noStuckAnalysing?.ok,
                  label: "No documents stuck analysing (>10 min)",
                  detail: checklist.noStuckAnalysing?.ok ? null : `${checklist.noStuckAnalysing?.count} stuck — view analysing docs and re-extract`,
                  fixLabel: "View stuck docs",
                  fixAction: checklist.noStuckAnalysing?.ok ? undefined : () => { setDocTab("all_docs"); setAllDocsStatusFilter("analysing"); },
                },
                {
                  key: "pushed",
                  ok: checklist.pushedHaveReportId?.ok,
                  label: "All pushed documents have a valid report ID",
                  detail: checklist.pushedHaveReportId?.ok ? null : `${checklist.pushedHaveReportId?.count} pushed doc${checklist.pushedHaveReportId?.count !== 1 ? "s" : ""} missing report ID — re-push these docs`,
                  fixLabel: "View all DM docs",
                  fixAction: checklist.pushedHaveReportId?.ok ? undefined : () => { setDocTab("uploaded"); },
                },
                {
                  key: "company",
                  ok: checklist.atLeastOneAiReadyPerCompany?.ok,
                  label: "At least 1 AI-ready document per active company",
                  detail: checklist.atLeastOneAiReadyPerCompany?.ok ? null :
                    `${checklist.atLeastOneAiReadyPerCompany?.companiesWithNoReady?.length} company/companies with no AI-ready docs — upload and process client documents for each`,
                  fixLabel: "View client docs",
                  fixAction: checklist.atLeastOneAiReadyPerCompany?.ok ? undefined : () => { setDocTab("all_docs"); setAllDocsSourceFilter("data_manager"); },
                },
              ] : [];
              const allGreen = checkItems.length > 0 && checkItems.every(c => c.ok);

              const MATRIX_ROWS = ["IRL", "INSIGHTS", "LAUNCH", "INSIDE", "Client Reports", "Studies", "Member Uploads"];
              const MATRIX_COLS = ["uploaded", "extracted", "analysing", "analysed", "ai_ready", "failed", "scanned_pdf"] as const;

              return (
                <Card className={`border order-last ${showReadiness ? "" : bgColor}`} data-testid="panel-migration-readiness">
                  <button
                    type="button"
                    onClick={() => setShowReadiness(v => !v)}
                    className="w-full flex items-center justify-between px-4 py-3 text-left hover-elevate rounded-lg"
                    data-testid="button-toggle-readiness"
                  >
                    <div className="flex items-center gap-2">
                      <ShieldCheck className={`w-4 h-4 ${color}`} />
                      <span className="text-sm font-semibold text-foreground">Migration Readiness</span>
                      <span className={`text-sm font-bold ml-1 ${color}`}>
                        {overall.aiReady} / {overall.total} AI-ready
                      </span>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${pct >= 80 ? "bg-green-100 text-green-700" : pct >= 50 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}>
                        {pct}%
                      </span>
                      {allGreen && <Badge className="bg-green-100 text-green-700 text-[10px] px-1.5 py-0"><Check className="w-2.5 h-2.5 mr-0.5" />Ready</Badge>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button size="icon" variant="ghost" className="h-6 w-6" onClick={e => { e.stopPropagation(); refetchReadiness(); }} data-testid="button-refresh-readiness">
                        <RefreshCw className="w-3 h-3" />
                      </Button>
                      <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${showReadiness ? "rotate-180" : ""}`} />
                    </div>
                  </button>

                  {showReadiness && (
                    <CardContent className="pt-0 pb-4 space-y-4">

                      {/* Per-company fraction warnings */}
                      {warnedFractions.length > 0 && (
                        <div className="space-y-1.5">
                          {warnedFractions.map(f => {
                            const company = companies.find(c => c.id === f.companyId);
                            const name = company?.name ?? f.companyId;
                            return (
                              <div key={f.companyId} className="flex items-start gap-2 px-3 py-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800" data-testid={`fraction-warning-${f.companyId}`}>
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>
                                  <strong>{name}:</strong> only {f.aiReady} of {f.total} document{f.total !== 1 ? "s" : ""} are AI-ready ({f.pct}%). The Research Assistant may give incomplete answers for this company.
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Status matrix */}
                      {Object.keys(matrix).length > 0 && (
                        <div>
                          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Status Matrix</p>
                          <div className="overflow-x-auto rounded-md border">
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="bg-gray-50 border-b">
                                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Category</th>
                                  {MATRIX_COLS.map(col => (
                                    <th key={col} className="px-2 py-2 text-center font-medium text-muted-foreground whitespace-nowrap">
                                      {STATUS_CONFIG[col as keyof typeof STATUS_CONFIG]?.label ?? col}
                                    </th>
                                  ))}
                                  <th className="px-2 py-2 text-center font-medium text-muted-foreground">Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y">
                                {MATRIX_ROWS.filter(row => (matrix[row]?.total ?? 0) > 0).map(row => {
                                  const rowData = matrix[row] ?? {};
                                  const rowTotal = rowData.total ?? 0;
                                  const rowAiReady = rowData.ai_ready ?? 0;
                                  const rowPct = rowTotal > 0 ? Math.round((rowAiReady / rowTotal) * 100) : 0;
                                  const rowColor = rowPct >= 80 ? "bg-green-50" : rowPct >= 50 ? "bg-amber-50/30" : rowPct > 0 ? "bg-red-50/20" : "";
                                  return (
                                    <tr key={row} className={rowColor}>
                                      <td className="px-3 py-2 font-medium text-gray-700 whitespace-nowrap">{row}</td>
                                      {MATRIX_COLS.map(col => {
                                        const val = rowData[col] ?? 0;
                                        if (val === 0) return <td key={col} className="px-2 py-2 text-center text-gray-300">—</td>;
                                        const cellColor = col === "ai_ready" ? "text-green-700 font-semibold" : col === "failed" || col === "scanned_pdf" ? "text-red-600 font-semibold" : col === "uploaded" || col === "extracted" ? "text-blue-600" : "text-amber-600";
                                        return <td key={col} className={`px-2 py-2 text-center ${cellColor}`}>{val}</td>;
                                      })}
                                      <td className="px-2 py-2 text-center font-semibold text-gray-700">{rowTotal}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Per-category fraction warnings */}
                      {(["IRL","INSIGHTS","LAUNCH","INSIDE","Client Reports","Studies"] as const)
                        .filter(cat => { const d = matrix[cat] ?? {}; return (d.total ?? 0) > 0 && Math.round(((d.ai_ready ?? 0) / (d.total ?? 1)) * 100) < 50; })
                        .map(cat => {
                          const d = matrix[cat] ?? {};
                          const pct = Math.round(((d.ai_ready ?? 0) / (d.total ?? 1)) * 100);
                          return (
                            <div key={cat} className="flex items-start gap-2 px-3 py-2 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800" data-testid={`fraction-warning-cat-${cat}`}>
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span><strong>{cat}:</strong> {d.ai_ready ?? 0}/{d.total ?? 0} AI-ready ({pct}%). More processing required before migration.</span>
                            </div>
                          );
                        })
                      }

                      {/* Pre-migration checklist */}
                      {checkItems.length > 0 && (
                        <div>
                          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
                            <ListChecks className="w-3.5 h-3.5" /> Pre-Migration Checklist
                          </p>
                          <div className="space-y-1.5">
                            {checkItems.map(item => (
                              <div key={item.key} className={`flex items-start gap-2 px-3 py-2 rounded-md text-xs border ${item.ok ? "bg-green-50 border-green-200 text-green-800" : "bg-red-50 border-red-200 text-red-800"}`} data-testid={`check-${item.key}`}>
                                {item.ok
                                  ? <Check className="w-3.5 h-3.5 shrink-0 mt-0.5 text-green-600" />
                                  : <X className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-600" />
                                }
                                <div className="flex-1">
                                  <span className="font-medium">{item.label}</span>
                                  {item.detail && <p className="opacity-75 mt-0.5">{item.detail}</p>}
                                  {!item.ok && item.fixAction && (
                                    <button type="button" onClick={item.fixAction}
                                      className="mt-1 inline-flex items-center gap-1 underline underline-offset-2 opacity-90 hover:opacity-100 text-[11px] font-medium"
                                      data-testid={`link-fix-${item.key}`}>
                                      <ArrowRight className="w-3 h-3" /> {item.fixLabel}
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Quick Fix All actions */}
                      <div>
                        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-2 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5" /> Bulk Actions
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {(["IRL","INSIGHTS","LAUNCH","INSIDE"] as const).map(cat => {
                            const catData = matrix[cat] ?? {};
                            const uploadedCount = catData.uploaded ?? 0;
                            const extractedCount = catData.extracted ?? 0;
                            if (uploadedCount === 0 && extractedCount === 0) return null;
                            return (
                              <div key={cat} className="flex gap-1">
                                {uploadedCount > 0 && (
                                  <div className="flex items-center gap-1">
                                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]"
                                      disabled={!!bulkProcessing[`${cat}:extract:trend`]}
                                      onClick={() => handleBulkProcess(cat, "extract", "trend")}
                                      data-testid={`button-bulk-extract-${cat}`}>
                                      {bulkProcessing[`${cat}:extract:trend`] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Zap className="w-3 h-3 mr-1" />}
                                      Extract {uploadedCount} {cat}
                                    </Button>
                                    {(bulkQueuedCounts[`${cat}:extract:trend`] ?? 0) > 0 && (
                                      <span className="text-[10px] text-amber-600 whitespace-nowrap">{bulkQueuedCounts[`${cat}:extract:trend`]} processing…</span>
                                    )}
                                  </div>
                                )}
                                {extractedCount > 0 && (
                                  <div className="flex items-center gap-1">
                                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]"
                                      disabled={!!bulkProcessing[`${cat}:analyse:trend`]}
                                      onClick={() => handleBulkProcess(cat, "analyse", "trend")}
                                      data-testid={`button-bulk-analyse-${cat}`}>
                                      {bulkProcessing[`${cat}:analyse:trend`] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Sparkles className="w-3 h-3 mr-1" />}
                                      Analyse {extractedCount} {cat}
                                    </Button>
                                    {(bulkQueuedCounts[`${cat}:analyse:trend`] ?? 0) > 0 && (
                                      <span className="text-[10px] text-amber-600 whitespace-nowrap">{bulkQueuedCounts[`${cat}:analyse:trend`]} processing…</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {(() => {
                            const allExtracted = docs.filter(d => d.extractionStatus === "extracted").length;
                            if (allExtracted === 0) return null;
                            return (
                              <div className="flex items-center gap-1">
                                <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] border-violet-300 text-violet-700"
                                  disabled={!!bulkProcessing["ALL:analyse:"]}
                                  onClick={() => handleBulkProcess("ALL", "analyse")}
                                  data-testid="button-bulk-analyse-all">
                                  {bulkProcessing["ALL:analyse:"] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Sparkles className="w-3 h-3 mr-1" />}
                                  Analyse all extracted ({allExtracted})
                                </Button>
                                {(bulkQueuedCounts["ALL:analyse:"] ?? 0) > 0 && (
                                  <span className="text-[10px] text-amber-600 whitespace-nowrap">{bulkQueuedCounts["ALL:analyse:"]} remaining…</span>
                                )}
                              </div>
                            );
                          })()}

                          {/* Client Reports bulk actions */}
                          {(() => {
                            const cr = matrix["Client Reports"] ?? {};
                            const crUploaded = cr.uploaded ?? 0;
                            const crExtracted = cr.extracted ?? 0;
                            if (crUploaded === 0 && crExtracted === 0) return null;
                            return (
                              <div className="flex gap-1 flex-wrap">
                                {crUploaded > 0 && (
                                  <div className="flex items-center gap-1">
                                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] border-blue-300 text-blue-700"
                                      disabled={!!bulkProcessing["ALL:extract:client"]}
                                      onClick={() => handleBulkProcess("ALL", "extract", "client")}
                                      data-testid="button-bulk-extract-client">
                                      {bulkProcessing["ALL:extract:client"] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Zap className="w-3 h-3 mr-1" />}
                                      Extract {crUploaded} Client Reports
                                    </Button>
                                    {(bulkQueuedCounts["ALL:extract:client"] ?? 0) > 0 && (
                                      <span className="text-[10px] text-amber-600 whitespace-nowrap">{bulkQueuedCounts["ALL:extract:client"]} processing…</span>
                                    )}
                                  </div>
                                )}
                                {crExtracted > 0 && (
                                  <div className="flex items-center gap-1">
                                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] border-blue-300 text-blue-700"
                                      disabled={!!bulkProcessing["ALL:analyse:client"]}
                                      onClick={() => handleBulkProcess("ALL", "analyse", "client")}
                                      data-testid="button-bulk-analyse-client">
                                      {bulkProcessing["ALL:analyse:client"] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Sparkles className="w-3 h-3 mr-1" />}
                                      Analyse {crExtracted} Client Reports
                                    </Button>
                                    {(bulkQueuedCounts["ALL:analyse:client"] ?? 0) > 0 && (
                                      <span className="text-[10px] text-amber-600 whitespace-nowrap">{bulkQueuedCounts["ALL:analyse:client"]} processing…</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* Studies bulk actions */}
                          {(() => {
                            const st = matrix["Studies"] ?? {};
                            const stUploaded = st.uploaded ?? 0;
                            const stExtracted = st.extracted ?? 0;
                            if (stUploaded === 0 && stExtracted === 0) return null;
                            return (
                              <div className="flex gap-1 flex-wrap">
                                {stUploaded > 0 && (
                                  <div className="flex items-center gap-1">
                                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] border-teal-300 text-teal-700"
                                      disabled={!!bulkProcessing["ALL:extract:study"]}
                                      onClick={() => handleBulkProcess("ALL", "extract", "study")}
                                      data-testid="button-bulk-extract-study">
                                      {bulkProcessing["ALL:extract:study"] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Zap className="w-3 h-3 mr-1" />}
                                      Extract {stUploaded} Studies
                                    </Button>
                                    {(bulkQueuedCounts["ALL:extract:study"] ?? 0) > 0 && (
                                      <span className="text-[10px] text-amber-600 whitespace-nowrap">{bulkQueuedCounts["ALL:extract:study"]} processing…</span>
                                    )}
                                  </div>
                                )}
                                {stExtracted > 0 && (
                                  <div className="flex items-center gap-1">
                                    <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] border-teal-300 text-teal-700"
                                      disabled={!!bulkProcessing["ALL:analyse:study"]}
                                      onClick={() => handleBulkProcess("ALL", "analyse", "study")}
                                      data-testid="button-bulk-analyse-study">
                                      {bulkProcessing["ALL:analyse:study"] ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Sparkles className="w-3 h-3 mr-1" />}
                                      Analyse {stExtracted} Studies
                                    </Button>
                                    {(bulkQueuedCounts["ALL:analyse:study"] ?? 0) > 0 && (
                                      <span className="text-[10px] text-amber-600 whitespace-nowrap">{bulkQueuedCounts["ALL:analyse:study"]} processing…</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                    </CardContent>
                  )}
                </Card>
              );
            })()}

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
                  { key: "trends"    as const, label: "Trend Library",               count: docs.filter(d => d.source === "report" && d.accessLevel !== "companyOnly").length, icon: TrendingUp },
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
                    if (allDocsStatusFilter !== "__all__" && (d as any).aiStatus !== allDocsStatusFilter) return false;
                    if (allDocsSearch && !d.name.toLowerCase().includes(allDocsSearch.toLowerCase())) return false;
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
                        <Select value={allDocsStatusFilter} onValueChange={setAllDocsStatusFilter}>
                          <SelectTrigger className="h-7 text-xs w-40" data-testid="select-status-filter">
                            <SelectValue placeholder="Extract Status" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__all__">All Extract States</SelectItem>
                            <SelectItem value="uploaded">Uploaded</SelectItem>
                            <SelectItem value="extracted">Extracted</SelectItem>
                            <SelectItem value="analysing">Analysing</SelectItem>
                            <SelectItem value="analysed">Analysed</SelectItem>
                            <SelectItem value="ai_ready">AI Ready</SelectItem>
                            <SelectItem value="failed">Failed</SelectItem>
                            <SelectItem value="scanned_pdf">Scanned PDF</SelectItem>
                          </SelectContent>
                        </Select>
                        <div className="flex items-center gap-1.5 ml-auto">
                          <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          <input
                            className="text-xs bg-transparent outline-none placeholder:text-muted-foreground w-32"
                            placeholder="Search…"
                            value={allDocsSearch}
                            onChange={e => setAllDocsSearch(e.target.value)}
                            data-testid="input-all-docs-search"
                          />
                          {allDocsSearch && (
                            <button onClick={() => setAllDocsSearch("")} className="text-muted-foreground hover:text-gray-600">
                              <X className="w-3 h-3" />
                            </button>
                          )}
                          <span className="text-xs text-muted-foreground whitespace-nowrap border-l pl-2">
                            {filtered.length} doc{filtered.length !== 1 ? "s" : ""}
                          </span>
                        </div>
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

                            const isSelected = selectedDocId === doc.id;
                            const nextStep = !doc.isAiReady ? (
                              doc.aiStatus === "scanned_pdf" ? "Re-upload as text PDF" :
                              doc.aiStatus === "failed" ? "Re-extract text" :
                              doc.aiStatus === "extracted" ? "Run AI analysis" : "Process document"
                            ) : null;
                            return (
                              <div
                                key={doc.id}
                                data-testid={`row-unified-doc-${doc.id}`}
                                className={`flex items-start gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isSelected ? (isDataManager ? "bg-violet-50" : "bg-blue-50") : ""}`}
                                onClick={() => {
                                  const src: "dm" | "study" | "member" = isDataManager ? "dm" : "member";
                                  setSelectedDocSource(src);
                                  setSelectedDocId(isSelected ? null : doc.id);
                                }}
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
                                    {nextStep && (
                                      <span className="text-[11px] text-blue-600">→ {nextStep}</span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-muted-foreground mt-1 font-mono truncate" title={doc.storageLocation}>
                                    {doc.storageLocation}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 ml-1" onClick={e => e.stopPropagation()}>
                                  {isDataManager && (doc.aiStatus === "failed" || doc.aiStatus === "uploaded") && (
                                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] border-orange-300 text-orange-700"
                                      onClick={() => handleInlineReExtract(doc.id)}
                                      disabled={reExtractingRowId === doc.id}
                                      data-testid={`button-re-extract-unified-${doc.id}`}
                                      title="Re-attempt text extraction from stored file">
                                      {reExtractingRowId === doc.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                                    </Button>
                                  )}
                                  <span className="text-[10px] text-muted-foreground whitespace-nowrap">{dateStr}</span>
                                  <ChevronRight className={`w-4 h-4 shrink-0 transition-colors ${isSelected ? (isDataManager ? "text-violet-500" : "text-blue-500") : "text-muted-foreground"}`} />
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
                    <>
                      <div className="flex items-center gap-2 px-4 py-2 border-b bg-gray-50/50">
                        <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <input
                          className="flex-1 text-xs bg-transparent outline-none placeholder:text-muted-foreground"
                          placeholder="Search uploaded documents…"
                          value={uploadedSearch}
                          onChange={e => setUploadedSearch(e.target.value)}
                          data-testid="input-uploaded-search"
                        />
                        {uploadedSearch && (
                          <button onClick={() => setUploadedSearch("")} className="text-muted-foreground hover:text-gray-600">
                            <X className="w-3 h-3" />
                          </button>
                        )}
                        <span className="text-xs text-muted-foreground whitespace-nowrap border-l pl-2">
                          {unpushedDocs.filter(d => !uploadedSearch || (d.friendlyName || d.originalName).toLowerCase().includes(uploadedSearch.toLowerCase())).length} docs
                        </span>
                      </div>
                    <div className="divide-y">
                      {unpushedDocs.filter(d => !uploadedSearch || (d.friendlyName || d.originalName).toLowerCase().includes(uploadedSearch.toLowerCase())).map(doc => {
                        const FileIcon = FILE_ICONS[doc.fileType] ?? File;
                        const cfg = STATUS_CONFIG[doc.extractionStatus];
                        const isSelected = selectedDocId === doc.id;
                        const isDocAnalysing = doc.extractionStatus === "analysing" || analysingId === doc.id;
                        const canAnalyse = doc.extractionStatus === "extracted" && analysingId !== doc.id;
                        const company = companies.find(c => c.id === doc.companyId);

                        const canReExtract = !!(doc as any).storageKey && (doc.extractionStatus === "uploaded" || doc.extractionStatus === "failed");
                        const isReExtracting = reExtractingRowId === doc.id;

                        return (
                          <div
                            key={doc.id}
                            data-testid={`row-doc-${doc.id}`}
                            className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isSelected ? "bg-violet-50" : ""}`}
                            onClick={() => { setSelectedDocSource("dm"); setSelectedDocId(isSelected ? null : doc.id); }}
                          >
                            <FileIcon className="w-5 h-5 text-gray-400 shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate">{doc.friendlyName || doc.originalName}</p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                {doc.extractionStatus === "scanned_pdf" && (
                                  <Badge className="bg-orange-100 text-orange-700 text-[10px] px-1.5 py-0 flex items-center gap-1"
                                    title="This PDF appears to be an image scan with no extractable text. Re-upload as a text-based PDF to enable AI analysis.">
                                    <AlertTriangle className="w-2.5 h-2.5" /> Scanned PDF
                                  </Badge>
                                )}
                                {isDocAnalysing ? (
                                  <Badge className="bg-amber-100 text-amber-700 text-[10px] px-1.5 py-0 flex items-center gap-1">
                                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                    Analysing…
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
                                    className="h-5 px-2 text-[11px] border-violet-300 text-violet-700"
                                    onClick={e => { e.stopPropagation(); handleAnalyse(doc.id); }}
                                    data-testid={`button-analyse-${doc.id}`}
                                  >
                                    <Sparkles className="w-3 h-3 mr-1" />
                                    Run with AI
                                  </Button>
                                )}
                                {canReExtract && !isDocAnalysing && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-5 px-2 text-[11px] border-blue-300 text-blue-700"
                                    disabled={isReExtracting}
                                    onClick={e => { e.stopPropagation(); handleInlineReExtract(doc.id); }}
                                    data-testid={`button-re-extract-${doc.id}`}
                                  >
                                    {isReExtracting ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RotateCcw className="w-3 h-3 mr-1" />}
                                    Re-extract
                                  </Button>
                                )}
                              </div>
                              {doc.extractionStatus === "ai_ready" && (adminDocLinksMap[doc.id]?.length ?? 0) > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1.5" onClick={e => e.stopPropagation()}>
                                  {(adminDocLinksMap[doc.id] ?? []).map(linkedId => {
                                    const linkedDoc = docs.find(d => d.id === linkedId);
                                    if (!linkedDoc) return null;
                                    return (
                                      <span
                                        key={linkedId}
                                        className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-violet-700 max-w-[220px] truncate"
                                        title={linkedDoc.friendlyName || linkedDoc.originalName}
                                      >
                                        <Layers className="w-2.5 h-2.5 shrink-0" />
                                        <span className="truncate">{linkedDoc.friendlyName || linkedDoc.originalName}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                              {doc.extractionStatus === "ai_ready" && (
                                <div className="flex items-center gap-1 mt-1.5" onClick={e => e.stopPropagation()}>
                                  <Select
                                    value={inlineLinkTargets[doc.id] ?? ""}
                                    onValueChange={v => setInlineLinkTargets(prev => ({ ...prev, [doc.id]: v }))}
                                  >
                                    <SelectTrigger className="h-7 text-[11px] min-w-0 flex-1 border-violet-200" data-testid={`select-inline-link-${doc.id}`}>
                                      <SelectValue placeholder="Link to related document…" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {(() => {
                                        const alreadyLinked = new Set(adminDocLinksMap[doc.id] ?? []);
                                        return docs.filter(d =>
                                          d.id !== doc.id &&
                                          d.docType === doc.docType &&
                                          d.source === "data_manager" &&
                                          d.extractionStatus === "ai_ready" &&
                                          !alreadyLinked.has(d.id)
                                        ).map(d => (
                                          <SelectItem key={d.id} value={d.id}>{d.friendlyName || d.originalName}</SelectItem>
                                        ));
                                      })()}
                                    </SelectContent>
                                  </Select>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-[11px] shrink-0 border-violet-300 text-violet-700"
                                    disabled={!inlineLinkTargets[doc.id] || inlineLinkingId === doc.id}
                                    onClick={async () => {
                                      const targetId = inlineLinkTargets[doc.id];
                                      if (!targetId) return;
                                      setInlineLinkingId(doc.id);
                                      try {
                                        const res = await fetch(`/api/admin/data-manager/${doc.id}/links`, {
                                          method: "POST",
                                          headers: { "Content-Type": "application/json" },
                                          credentials: "include",
                                          body: JSON.stringify({ targetId }),
                                        });
                                        const data = await res.json();
                                        if (!res.ok) throw new Error(data.error ?? "Failed to link");
                                        setInlineLinkTargets(prev => { const n = { ...prev }; delete n[doc.id]; return n; });
                                        refetchLinksMap();
                                        queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager", doc.id, "links"] });
                                        queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager", targetId, "links"] });
                                        toast({ title: "Documents linked", description: "These documents will now be included together in AI queries." });
                                      } catch (err: any) {
                                        toast({ title: "Link failed", description: err.message, variant: "destructive" });
                                      } finally {
                                        setInlineLinkingId(null);
                                      }
                                    }}
                                    data-testid={`button-inline-link-${doc.id}`}
                                    title="Link these documents"
                                  >
                                    {inlineLinkingId === doc.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Layers className="w-3 h-3" />}
                                  </Button>
                                </div>
                              )}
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
                    </>
                  )
                )}

                {/* Trend Library — driven by unified docs (source==="report", non-companyOnly) */}
                {docTab === "trends" && (() => {
                  const TREND_CATS = ["ALL", "IRL", "INSIGHTS", "LAUNCH", "INSIDE"] as const;
                  const allTrendDocs = docs.filter(d => d.source === "report" && d.accessLevel !== "companyOnly");
                  // Docs with missing category fold into INSIGHTS (consistent with server-side default)
                  const normaliseCategory = (cat: string | null | undefined) =>
                    (cat && ["IRL", "INSIGHTS", "LAUNCH", "INSIDE"].includes(cat)) ? cat : "INSIGHTS";
                  const catFiltered = trendsCategoryFilter === "ALL" ? allTrendDocs
                    : allTrendDocs.filter(d => normaliseCategory(d.reportCategory) === trendsCategoryFilter);
                  const trendDocs = catFiltered.filter(d => !trendsSearch || d.originalName.toLowerCase().includes(trendsSearch.toLowerCase()));
                  const needsAttention = allTrendDocs.filter(d => !d.characterCount).length;
                  const missingCategoryCount = allTrendDocs.filter(d => !d.reportCategory).length;
                  return (
                    <>
                      {/* Category pill filters */}
                      <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b bg-gray-50/40">
                        {TREND_CATS.map(cat => {
                          const isActive = trendsCategoryFilter === cat;
                          const count = cat === "ALL" ? allTrendDocs.length
                            : allTrendDocs.filter(d => normaliseCategory(d.reportCategory) === cat).length;
                          if (cat !== "ALL" && count === 0) return null;
                          return (
                            <button
                              key={cat}
                              onClick={() => setTrendsCategoryFilter(cat)}
                              data-testid={`pill-cat-${cat.toLowerCase()}`}
                              className={`text-[11px] font-medium px-2.5 py-1 rounded-full transition-colors border ${
                                isActive
                                  ? "bg-violet-100 border-violet-400 text-violet-800"
                                  : "bg-white border-gray-200 text-muted-foreground hover:border-gray-300"
                              }`}
                            >
                              {cat}
                              <span className={`ml-1.5 px-1 rounded text-[10px] ${isActive ? "bg-violet-200 text-violet-700" : "bg-gray-100 text-gray-500"}`}>
                                {count}
                              </span>
                            </button>
                          );
                        })}
                        {missingCategoryCount > 0 && (
                          <span className="text-[10px] text-amber-600 ml-1" title={`${missingCategoryCount} trend(s) without a category — grouped under INSIGHTS`}>
                            ({missingCategoryCount} uncategorised → INSIGHTS)
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b bg-gray-50/60">
                        <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <input
                          className="flex-1 min-w-[120px] text-xs bg-transparent outline-none placeholder:text-muted-foreground"
                          placeholder="Search trend library…"
                          value={trendsSearch}
                          onChange={e => setTrendsSearch(e.target.value)}
                          data-testid="input-trends-search"
                        />
                        {trendsSearch && (
                          <button onClick={() => setTrendsSearch("")} className="text-muted-foreground hover:text-gray-600">
                            <X className="w-3 h-3" />
                          </button>
                        )}
                        <span className="text-xs text-muted-foreground whitespace-nowrap">
                          {trendDocs.length}{trendsCategoryFilter !== "ALL" ? ` of ${allTrendDocs.length}` : ""} reports
                          {needsAttention > 0 && <span className="ml-1 text-amber-600">· {needsAttention} missing text</span>}
                        </span>
                        <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] shrink-0"
                          disabled={backfillingBody} onClick={handleBackfillBody} data-testid="button-backfill-body">
                          {backfillingBody && <Loader2 className="w-3 h-3 animate-spin mr-1" />}
                          Backfill body text
                        </Button>
                      </div>
                      {trendDocs.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-8">{trendsSearch || trendsCategoryFilter !== "ALL" ? "No results found." : "No trend library reports found."}</p>
                      ) : (
                        <div className="divide-y">
                          {trendDocs.map(doc => {
                            const cfg = STATUS_CONFIG[doc.extractionStatus] ?? STATUS_CONFIG.uploaded;
                            const isSelected = selectedDocId === doc.id;
                            const isDocAnalysing = doc.extractionStatus === "analysing" || analysingId === doc.id;
                            const isUploading = uploadingTrendPdfId === doc.id;
                            const isReExtracting = reExtractingRowId === doc.id;
                            const canUploadPdf = !doc.characterCount;
                            const hasFile = !!(doc.fileUrl || doc.storageKey);
                            const canReExtract = hasFile && (doc.extractionStatus === "uploaded" || doc.extractionStatus === "failed");
                            const nextStep = doc.extractionStatus !== "ai_ready" ? (
                              doc.extractionStatus === "scanned_pdf" ? null : // warning badge only — no actionable next step
                              doc.extractionStatus === "failed" ? (hasFile ? "Re-extract text" : "Upload a PDF") :
                              doc.extractionStatus === "extracted" || doc.extractionStatus === "analysed" ? "Run AI analysis" :
                              hasFile ? "Extract text" : "Add a PDF"
                            ) : null;
                            return (
                              <div key={doc.id} data-testid={`row-trend-report-${doc.id}`}
                                className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isSelected ? "bg-violet-50" : ""}`}
                                onClick={() => { setSelectedDocSource("dm"); setSelectedDocId(isSelected ? null : doc.id); }}>
                                <Library className="w-5 h-5 text-violet-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate">{doc.originalName}</p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    {doc.extractionStatus === "scanned_pdf" && (
                                      <Badge className="bg-orange-100 text-orange-700 text-[10px] px-1.5 py-0 flex items-center gap-1"
                                        title="This PDF appears to be an image scan with no extractable text. Re-upload as a text-based PDF to enable AI analysis.">
                                        <AlertTriangle className="w-2.5 h-2.5" /> Scanned PDF
                                      </Badge>
                                    )}
                                    {isDocAnalysing ? (
                                      <Badge className="bg-amber-100 text-amber-700 text-[10px] px-1.5 py-0 flex items-center gap-1">
                                        <Loader2 className="w-2.5 h-2.5 animate-spin" /> Analysing…
                                      </Badge>
                                    ) : (
                                      <Badge className={`${cfg.color} text-[10px] px-1.5 py-0`}>{cfg.label}</Badge>
                                    )}
                                    {doc.reportCategory ? (
                                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-violet-300 text-violet-700">{doc.reportCategory}</Badge>
                                    ) : (
                                      <Badge className="bg-yellow-100 text-yellow-700 text-[10px] px-1.5 py-0 border border-yellow-300">Category missing</Badge>
                                    )}
                                    {doc.detectedIndustry && (
                                      <span className="text-[11px] text-muted-foreground">{doc.detectedIndustry}</span>
                                    )}
                                    {doc.characterCount ? (
                                      <span className="text-[11px] text-green-600">{Math.round(doc.characterCount / 1000)}k chars</span>
                                    ) : (
                                      <span className="text-[11px] text-amber-600">No text</span>
                                    )}
                                    {nextStep && (
                                      <span className={`text-[11px] ${doc.extractionStatus === "failed" ? "text-red-600" : "text-blue-600"}`}>→ {nextStep}</span>
                                    )}
                                  </div>
                                  {(doc.storageKey || doc.fileUrl) && (
                                    <p className="text-[10px] font-mono text-muted-foreground mt-1 truncate"
                                      title={`${doc.storageLocation === "object-storage" ? "obj" : "disk"}: ${doc.storageKey || doc.fileUrl}`}>
                                      <span className="text-gray-400">{doc.storageLocation === "object-storage" ? "obj" : "disk"}:</span>{" "}
                                      {doc.storageKey || doc.fileUrl}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
                                  {canReExtract && (
                                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] border-blue-300 text-blue-700"
                                      disabled={isReExtracting} onClick={() => handleInlineReExtract(doc.id)}
                                      data-testid={`button-re-extract-${doc.id}`} title="Re-extract text from file">
                                      {isReExtracting ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RotateCcw className="w-3 h-3 mr-1" />}
                                      Re-extract
                                    </Button>
                                  )}
                                  <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] border-amber-300 text-amber-700"
                                    disabled={isUploading} onClick={() => handleUploadTrendPdf(doc.id)}
                                    data-testid={`button-upload-pdf-${doc.id}`}>
                                    {isUploading ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Upload className="w-3 h-3 mr-1" />}
                                    {hasFile ? "Replace PDF" : "Upload PDF"}
                                  </Button>
                                  {doc.extractionStatus === "ai_ready" && (
                                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] border-violet-300 text-violet-700"
                                      onClick={() => {
                                        setSelectedDocSource("dm");
                                        setSelectedDocId(doc.id);
                                        setOpenLinkingDocId(doc.id);
                                      }}
                                      data-testid={`button-link-doc-${doc.id}`}
                                      title="Link to related documents">
                                      <Layers className="w-3 h-3 mr-1" />
                                      Link docs
                                    </Button>
                                  )}
                                </div>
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
                  <>
                    <div className="flex items-center gap-2 px-4 py-2 border-b bg-gray-50/50">
                      <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <input
                        className="flex-1 text-xs bg-transparent outline-none placeholder:text-muted-foreground"
                        placeholder="Search client reports and studies…"
                        value={librarySearch}
                        onChange={e => setLibrarySearch(e.target.value)}
                        data-testid="input-library-search"
                      />
                      {librarySearch && (
                        <button onClick={() => setLibrarySearch("")} className="text-muted-foreground hover:text-gray-600">
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {(() => {
                      const filteredReports = clientLibraryReports.filter(r => !librarySearch || r.title.toLowerCase().includes(librarySearch.toLowerCase()));
                      const filteredStudies = libraryStudies.filter(s => !librarySearch || s.title.toLowerCase().includes(librarySearch.toLowerCase()));
                      if (filteredReports.length === 0 && filteredStudies.length === 0) {
                        return <p className="text-sm text-muted-foreground text-center py-8">{librarySearch ? "No results found." : "No client reports or studies found."}</p>;
                      }
                      return (
                        <div className="divide-y">
                          {filteredReports.map(r => {
                            const isSelected = selectedDocId === r.id;
                            const isAnalysing = analysingReportId === r.id;
                            const isToggling = togglingReportId === r.id;
                            const isReExtracting = reExtractingRowId === r.id;
                            const hasAnalysis = !!r.dmAnalysedAt;
                            const canExtractPdf = !r.hasBody && !!r.pdfUrl;
                            const nextStep = !hasAnalysis ? (r.hasBody ? "Run AI analysis" : (r.pdfUrl ? "Extract PDF" : "Add body text")) : null;
                            return (
                              <div
                                key={r.id}
                                data-testid={`row-report-${r.id}`}
                                className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isSelected ? "bg-violet-50" : ""}`}
                                onClick={() => { setSelectedDocSource("dm"); setSelectedDocId(isSelected ? null : r.id); }}
                              >
                                <Library className="w-4 h-4 text-violet-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate">{r.title}</p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-violet-300 text-violet-700">{r.category}</Badge>
                                    {r.industry && <Badge variant="outline" className="text-[10px] px-1.5 py-0">{r.industry}</Badge>}
                                    <Badge className={`text-[10px] px-1.5 py-0 ${r.accessLevel === "free" ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>{r.accessLevel}</Badge>
                                    {r.hasBody ? (
                                      <span className="text-[11px] text-green-600">{Math.round(r.bodyLength / 1000)}k chars</span>
                                    ) : (
                                      <span className="text-[11px] text-amber-600">No body text</span>
                                    )}
                                    {r.dmAiIndustry && (
                                      <Badge className="text-[10px] px-1.5 py-0 bg-violet-100 text-violet-700">{r.dmAiIndustry}</Badge>
                                    )}
                                    <Badge className={`text-[10px] px-1.5 py-0 ${r.dmAvailable ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                                      {r.dmAvailable ? "Available" : "Unavailable"}
                                    </Badge>
                                    {nextStep && <span className="text-[11px] text-blue-600">→ {nextStep}</span>}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0 ml-1" onClick={e => e.stopPropagation()}>
                                  {canExtractPdf && (
                                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] border-orange-300 text-orange-700"
                                      onClick={async () => {
                                        setReExtractingRowId(r.id);
                                        try {
                                          const res = await fetch(`/api/admin/reports/${r.id}/extract-pdf`, { method: "POST" });
                                          if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error ?? `Server error ${res.status}`); }
                                          toast({ title: "PDF extraction queued", description: "Body text will be updated shortly." });
                                          setTimeout(() => queryClient.invalidateQueries({ queryKey: ["/api/admin/data-manager/reports"] }), 4000);
                                        } catch { toast({ title: "Extraction failed", variant: "destructive" }); }
                                        finally { setReExtractingRowId(null); }
                                      }}
                                      disabled={isReExtracting}
                                      data-testid={`button-extract-pdf-report-${r.id}`} title="Extract text from PDF">
                                      {isReExtracting ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                                      <span className="ml-1 hidden sm:inline">{isReExtracting ? "Extracting…" : "Extract PDF"}</span>
                                    </Button>
                                  )}
                                  {r.hasBody && (
                                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] border-violet-300 text-violet-700"
                                      onClick={() => handleAnalyseReport(r.id)} disabled={isAnalysing}
                                      data-testid={`button-analyse-report-${r.id}`} title="Run AI analysis">
                                      {isAnalysing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                      <span className="ml-1 hidden sm:inline">{isAnalysing ? "Running…" : hasAnalysis ? "Re-run" : "Analyse"}</span>
                                    </Button>
                                  )}
                                  <Button size="sm" variant="outline"
                                    className={`h-6 px-2 text-[11px] ${r.dmAvailable ? "border-green-300 text-green-700" : "border-gray-300 text-gray-500"}`}
                                    onClick={() => handleToggleReportAvailable(r)} disabled={isToggling}
                                    data-testid={`button-toggle-report-${r.id}`} title={r.dmAvailable ? "Disable for AI context" : "Enable for AI context"}>
                                    {isToggling ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                                    <span className="ml-1 hidden sm:inline">{r.dmAvailable ? "On" : "Off"}</span>
                                  </Button>
                                </div>
                                <ChevronRight className={`w-4 h-4 shrink-0 transition-colors ${isSelected ? "text-violet-500" : "text-muted-foreground"}`} />
                              </div>
                            );
                          })}
                          {filteredStudies.map(s => {
                            const isSelected = selectedDocId === s.id;
                            const isAnalysing = analysingStudyId === s.id;
                            const isToggling = togglingStudyId === s.id;
                            const hasAnalysis = !!s.dmAnalysedAt;
                            const hasText = !!(s.description && s.description.length > 0);
                            const nextStep = !hasAnalysis ? (hasText ? "Run AI analysis" : "No description yet") : null;
                            return (
                              <div
                                key={s.id}
                                data-testid={`row-study-${s.id}`}
                                className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover-elevate ${isSelected ? "bg-blue-50" : ""}`}
                                onClick={() => { setSelectedDocSource("study"); setSelectedDocId(isSelected ? null : s.id); }}
                              >
                                <FlaskConical className="w-4 h-4 text-blue-400 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate">{s.title}</p>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-blue-300 text-blue-700">{s.companyName}</Badge>
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0">{s.studyType}</Badge>
                                    <Badge className="text-[10px] px-1.5 py-0 bg-gray-100 text-gray-700">{s.status}</Badge>
                                    {s.dmAiIndustry && (
                                      <Badge className="text-[10px] px-1.5 py-0 bg-blue-100 text-blue-700">{s.dmAiIndustry}</Badge>
                                    )}
                                    <Badge className={`text-[10px] px-1.5 py-0 ${s.dmAvailable ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                                      {s.dmAvailable ? "Available" : "Unavailable"}
                                    </Badge>
                                    {nextStep && <span className={`text-[11px] ${hasText ? "text-blue-600" : "text-muted-foreground"}`}>→ {nextStep}</span>}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0 ml-1" onClick={e => e.stopPropagation()}>
                                  {hasText && (
                                    <Button size="sm" variant="outline" className="h-6 px-2 text-[11px] border-blue-300 text-blue-700"
                                      onClick={() => handleAnalyseStudy(s.id)} disabled={isAnalysing}
                                      data-testid={`button-analyse-study-${s.id}`} title="Run AI analysis">
                                      {isAnalysing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                      <span className="ml-1 hidden sm:inline">{isAnalysing ? "Running…" : hasAnalysis ? "Re-run" : "Analyse"}</span>
                                    </Button>
                                  )}
                                  <Button size="sm" variant="outline"
                                    className={`h-6 px-2 text-[11px] ${s.dmAvailable ? "border-green-300 text-green-700" : "border-gray-300 text-gray-500"}`}
                                    onClick={() => handleToggleStudyAvailable(s)} disabled={isToggling}
                                    data-testid={`button-toggle-study-${s.id}`} title={s.dmAvailable ? "Disable for AI context" : "Enable for AI context"}>
                                    {isToggling ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                                    <span className="ml-1 hidden sm:inline">{s.dmAvailable ? "On" : "Off"}</span>
                                  </Button>
                                </div>
                                <ChevronRight className={`w-4 h-4 shrink-0 transition-colors ${isSelected ? "text-blue-500" : "text-muted-foreground"}`} />
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {selectedDocId && (
            <div className="lg:sticky lg:top-4 lg:self-start">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Document Details</CardTitle>
                </CardHeader>
                <CardContent>
                  <DocDetailPanel
                    key={`${selectedDocId}-${selectedDocSource}`}
                    docId={selectedDocId}
                    source={selectedDocSource}
                    companies={companies}
                    onClose={() => { setSelectedDocId(null); setSelectedDocSource("dm"); setOpenLinkingDocId(null); }}
                    onUpdated={() => {
                      refetch();
                      queryClient.invalidateQueries({ queryKey: ["/api/member/studies"] });
                      queryClient.invalidateQueries({ queryKey: ["/api/admin/reports"] });
                    }}
                    autoOpenLinking={openLinkingDocId === selectedDocId}
                  />
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
