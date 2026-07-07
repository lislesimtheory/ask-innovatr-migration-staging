import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Brain, Edit2, RotateCcw, ChevronDown, ChevronUp, Check, X, Bell, ArrowLeft, MessageSquare, DollarSign, Trash2, Archive, ArchiveRestore, ShieldOff, Sparkles, Loader2, BarChart2, Users, Zap, TrendingUp, User, Search, Microscope, FileSearch, Clock, AlertTriangle } from "lucide-react";
import { INDUSTRY_TAGS } from "@shared/tagConfig";
import { Skeleton } from "@/components/ui/skeleton";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  ReferenceLine,
} from "recharts";

const VDK   = "#1E1B3A";
const VIO   = "#5566EE";
const VIO_LT= "#E8ECFF";
const CORAL = "#E8503A";
const N200  = "#EBEBEB";
const N400  = "#A89078";
const N500  = "#8A7260";
const SUCCESS = "#2A9E5C";
const SUC_LT  = "#D1FAE5";
const AMBER_DK = "#B8911A";
const AMBER_LT = "#FEF6D6";

const CREDIT_MODES = [
  { value: "queries", label: "Queries (count per month)" },
  { value: "tokens",  label: "Tokens (OpenAI token budget)" },
] as const;
type CreditMode = typeof CREDIT_MODES[number]["value"];

const TIER_QUERY_DEFAULTS: Record<string, number> = {
  FREE: 25, STARTER: 100, GROWTH: 300, SCALE: 800, CUSTOM: 800, ADMIN: 99999,
};

interface RaSettings {
  id?: string;
  companyId?: string | null;
  isEnabled: boolean;
  monthlyTokenBudget: number;
  tokensUsed: number;
  budgetResetAt?: string | null;
  systemPromptOverride?: string | null;
  raTier?: string | null;
  aiProvider?: string | null;
  aiModel?: string | null;
  hasApiKey?: boolean;
  aiBaseUrl?: string | null;
  maxTokens?: number | null;
  creditMode?: CreditMode | null;
  monthlyQueryBudget?: number | null;
  queriesUsed?: number | null;
  enableMyDocs?: boolean | null;
  showSpend?: boolean | null;
  showTokensLeft?: boolean | null;
  showQueriesLeft?: boolean | null;
  nonMemberQueryLimit?: number | null;
  memberQueryLimit?: number | null;
  queryBudgetOverridden?: boolean | null;
  maxAggregateChars?: number | null;
  maxClientReportsInContext?: number | null;
  maxStudiesInContext?: number | null;
  maxTrendResultsInContext?: number | null;
  maxExtractedTextPerDoc?: number | null;
  maxCitationsPerSource?: number | null;
  maxTotalCitations?: number | null;
  maxChatHistoryExchanges?: number | null;
  updatedAt?: string;
}

interface RaNotificationLog {
  id: string;
  companyId?: string | null;
  companyName?: string | null;
  pctUsed: number;
  tokensUsed: number;
  monthlyTokenBudget: number;
  raTier?: string | null;
  sentAt: string;
}

interface RaErrorEntry {
  id: string;
  timestamp: string;
  source: "ask_innovatr" | "research_assistant";
  companyId: string | null;
  userId: string | null;
  query: string;
  statusCode: number;
  rawMessage: string;
  provider: string | null;
  model: string | null;
}

const RA_TIERS = ["STARTER", "GROWTH", "SCALE", "ENTERPRISE"] as const;

interface Company {
  id: string;
  name: string;
  industry?: string | null;
}

interface PromptTemplate {
  key: string;
  body: string;
}

const PROMPT_KEYS = [
  { key: "default",    label: "Default identity",            desc: "Defines who the RA is — applied on every response as a base persona." },
  { key: "no_reports",  label: "No reports (0 studies)",     desc: "Used when a company has no study data yet." },
  { key: "few_reports", label: "Few reports (1–3 studies)",   desc: "Used when a company has 1–3 studies." },
  { key: "good_data",   label: "Good data (4+ studies)",      desc: "Used when a company has 4 or more studies." },
];

function usageColor(pct: number) {
  if (pct >= 100) return CORAL;
  if (pct >= 80)  return AMBER_DK;
  return SUCCESS;
}

function usageBg(pct: number) {
  if (pct >= 100) return "#FDECEA";
  if (pct >= 80)  return AMBER_LT;
  return SUC_LT;
}

/* ── Per-company message stats cell ─────────────────────────── */
interface RaMsgStats {
  count: number;
  lastAt: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedSpendUsd: number;
  declinedCount: number;
}

function useMsgStats(companyId: string) {
  return useQuery<RaMsgStats>({
    queryKey: ["/api/admin/ra/stats", companyId],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/stats/${companyId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    staleTime: 60_000,
  });
}

function MsgStatsCell({ companyId, field }: { companyId: string; field: "messages" | "lastActive" | "spend" | "declined" }) {
  const { data, isLoading } = useMsgStats(companyId);

  if (isLoading) return <span className="text-xs" style={{ color: N400 }}>…</span>;

  if (field === "messages") {
    const count = data?.count ?? 0;
    return <span className="text-xs font-medium" style={{ color: count > 0 ? VDK : N400 }}>{count.toLocaleString()}</span>;
  }

  if (field === "spend") {
    const spend = data?.estimatedSpendUsd ?? 0;
    if (spend === 0) return <span className="text-xs" style={{ color: N400 }}>—</span>;
    const color = spend > 5 ? CORAL : spend > 1 ? AMBER_DK : SUCCESS;
    return (
      <span className="text-xs font-semibold" style={{ color }}>
        ${spend.toFixed(2)}
      </span>
    );
  }

  if (field === "declined") {
    const n = data?.declinedCount ?? 0;
    if (n === 0) return <span className="text-xs" style={{ color: N400 }}>—</span>;
    return (
      <span
        className="text-[10px] font-bold px-2 py-0.5 rounded-full"
        style={{ background: "#FEE2E2", color: "#DC2626" }}
        title="Guardrail triggered: cross-company or out-of-scope queries declined"
      >
        {n}
      </span>
    );
  }

  const raw = data?.lastAt ?? null;
  if (!raw) return <span className="text-xs" style={{ color: N400 }}>—</span>;
  const d = new Date(raw);
  const diffDays = Math.floor((Date.now() - d.getTime()) / 86400000);
  const label = diffDays === 0 ? "Today" : diffDays === 1 ? "Yesterday" : `${diffDays}d ago`;
  return <span className="text-xs" style={{ color: N500 }}>{label}</span>;
}

/* ── Admin conversation viewer panel ─────────────────────────── */
interface AdminRaThread {
  id: string;
  title: string | null;
  sources: string;
  userId: string;
  userName?: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

const SPEND_RATE = 0.000000375; // blended GPT-4o-mini rate per token

interface AdminRaMessage {
  id: string;
  threadId: string;
  role: string;
  content: string;
  tokenCount: number | null;
  meta: string | null;
  createdAt: string;
}

const SOURCE_LABELS: Record<string, string> = {
  trends: "Trends",
  research: "Research",
  combined: "Combined",
};

interface DeclinedRaEvent {
  id: string;
  userId: string;
  userEmail: string | null;
  query: string;
  createdAt: string;
}

type ConvTab = "active" | "archived" | "declined";

function ConversationPanel({
  companyId,
  companyName,
  onClose,
}: {
  companyId: string;
  companyName: string;
  onClose: () => void;
}) {
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [tab, setTab] = useState<ConvTab>("active");
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: threads = [], isLoading: threadsLoading } = useQuery<AdminRaThread[]>({
    queryKey: ["/api/admin/ra/companies", companyId, "threads"],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/companies/${companyId}/threads`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    staleTime: 30_000,
  });

  const { data: archivedThreads = [], isLoading: archivedLoading } = useQuery<AdminRaThread[]>({
    queryKey: ["/api/admin/ra/companies", companyId, "threads", "archived"],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/companies/${companyId}/threads/archived`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: tab === "archived",
    staleTime: 30_000,
  });

  const { data: declinedEvents = [], isLoading: declinedLoading } = useQuery<DeclinedRaEvent[]>({
    queryKey: ["/api/admin/ra/companies", companyId, "declined"],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/companies/${companyId}/declined`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: tab === "declined",
    staleTime: 30_000,
  });

  const { data: messages = [], isLoading: messagesLoading } = useQuery<AdminRaMessage[]>({
    queryKey: ["/api/admin/ra/threads", selectedThreadId, "messages"],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/threads/${selectedThreadId}/messages`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!selectedThreadId,
    staleTime: 30_000,
  });

  const { data: convSettings } = useQuery<RaSettings>({
    queryKey: ["/api/admin/ra/settings", companyId],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/settings/${companyId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    staleTime: 60_000,
  });

  const archiveThread = useMutation({
    mutationFn: async (threadId: string) => {
      await apiRequest("PATCH", `/api/admin/ra/threads/${threadId}/archive`, {});
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/companies", companyId, "threads"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/companies", companyId, "threads", "archived"] });
      toast({ title: "Conversation archived", description: "The conversation has been soft-deleted and is retrievable." });
    },
    onError: () => toast({ title: "Error", description: "Failed to archive conversation.", variant: "destructive" }),
  });

  const clearAll = useMutation({
    mutationFn: async () => {
      await apiRequest("PATCH", `/api/admin/ra/companies/${companyId}/threads/archive-all`, {});
    },
    onSuccess: () => {
      setConfirmClearAll(false);
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/companies", companyId, "threads"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/companies", companyId, "threads", "archived"] });
      toast({ title: "All conversations cleared", description: "All active conversations have been archived." });
    },
    onError: () => {
      setConfirmClearAll(false);
      toast({ title: "Error", description: "Failed to clear conversations.", variant: "destructive" });
    },
  });

  const displayList = tab === "archived" ? archivedThreads : threads;
  const isListLoading = tab === "archived" ? archivedLoading : threadsLoading;
  const selectedThread = [...threads, ...archivedThreads].find(t => t.id === selectedThreadId) ?? null;

  const TAB_CONFIG: { key: ConvTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { key: "active", label: "Active", icon: <MessageSquare className="w-3 h-3" />, count: threads.length },
    { key: "archived", label: "Archived", icon: <Archive className="w-3 h-3" /> },
    { key: "declined", label: "Declined", icon: <ShieldOff className="w-3 h-3" />, count: declinedEvents.length || undefined },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ background: "rgba(0,0,0,0.35)" }}
    >
      <div
        className="ml-auto flex flex-col h-full w-full sm:max-w-[480px]"
        style={{ background: "#fff", boxShadow: "-4px 0 32px rgba(0,0,0,0.14)" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 flex-shrink-0" style={{ borderBottom: `1px solid ${N200}` }}>
          <div className="flex items-center gap-2 min-w-0">
            {selectedThreadId && (
              <button
                onClick={() => setSelectedThreadId(null)}
                className="flex-shrink-0 p-1 rounded-lg"
                style={{ color: N400 }}
                data-testid="ra-conv-back"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate" style={{ color: VDK }}>
                {selectedThreadId
                  ? (selectedThread?.title ?? "Untitled thread")
                  : `Conversations — ${companyName}`}
              </div>
              {selectedThreadId && selectedThread && (
                <div className="text-[10px] flex items-center gap-1.5 flex-wrap" style={{ color: N400 }}>
                  <span>{SOURCE_LABELS[selectedThread.sources] ?? selectedThread.sources}</span>
                  <span>·</span>
                  <span>{selectedThread.messageCount} msg{selectedThread.messageCount !== 1 ? "s" : ""}</span>
                  {selectedThread.userName && (
                    <>
                      <span>·</span>
                      <span style={{ color: VIO }}>{selectedThread.userName}</span>
                    </>
                  )}
                  <span>·</span>
                  <span>
                    {new Date(selectedThread.updatedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    {" "}
                    {new Date(selectedThread.updatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0 ml-2">
            {!selectedThreadId && tab === "active" && threads.length > 0 && (
              confirmClearAll ? (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => clearAll.mutate()}
                    disabled={clearAll.isPending}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold"
                    style={{ background: "#FDECEA", color: CORAL }}
                    data-testid="ra-conv-clear-confirm"
                  >
                    {clearAll.isPending ? "Clearing…" : "Confirm"}
                  </button>
                  <button
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2 py-1.5 rounded-lg text-[11px] font-semibold"
                    style={{ background: "#F5F5F5", color: N500 }}
                    data-testid="ra-conv-clear-cancel"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmClearAll(true)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold"
                  style={{ background: "#F5F5F5", color: N500 }}
                  data-testid="ra-conv-clear-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear all
                </button>
              )
            )}
            <button onClick={onClose} data-testid="ra-conv-close">
              <X className="w-5 h-5" style={{ color: N400 }} />
            </button>
          </div>
        </div>

        {/* Tab bar — only on list view */}
        {!selectedThreadId && (
          <div className="flex px-5 pt-3 pb-0 gap-1 flex-shrink-0" style={{ borderBottom: `1px solid ${N200}` }}>
            {TAB_CONFIG.map(t => (
              <button
                key={t.key}
                onClick={() => { setTab(t.key); setConfirmClearAll(false); }}
                className="flex items-center gap-1.5 px-3 py-2 text-[11px] font-semibold rounded-t-lg"
                style={{
                  background: tab === t.key ? "#fff" : "transparent",
                  color: tab === t.key ? (t.key === "declined" ? "#DC2626" : VIO) : N400,
                  borderBottom: tab === t.key ? `2px solid ${t.key === "declined" ? "#DC2626" : VIO}` : "2px solid transparent",
                  marginBottom: -1,
                }}
                data-testid={`ra-conv-tab-${t.key}`}
              >
                {t.icon}
                {t.label}
                {t.count != null && t.count > 0 && (
                  <span
                    className="text-[9px] font-bold px-1 py-0.5 rounded-full min-w-[16px] text-center"
                    style={{
                      background: t.key === "declined" ? "#FEE2E2" : VIO_LT,
                      color: t.key === "declined" ? "#DC2626" : VIO,
                    }}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* Archived banner */}
        {tab === "archived" && !selectedThreadId && (
          <div className="px-5 py-2.5 flex items-center gap-2 flex-shrink-0" style={{ background: `${VIO}08`, borderBottom: `1px solid ${N200}` }}>
            <ArchiveRestore className="w-3.5 h-3.5 flex-shrink-0" style={{ color: VIO }} />
            <span className="text-[11px]" style={{ color: VIO }}>
              Archived conversations are read-only and retrievable by admins.
            </span>
          </div>
        )}

        {/* Declined banner */}
        {tab === "declined" && !selectedThreadId && declinedEvents.length > 0 && (
          <div className="px-5 py-2.5 flex items-center gap-2 flex-shrink-0" style={{ background: "#FEF2F2", borderBottom: `1px solid #FECACA` }}>
            <ShieldOff className="w-3.5 h-3.5 flex-shrink-0" style={{ color: "#DC2626" }} />
            <span className="text-[11px]" style={{ color: "#DC2626" }}>
              Queries that triggered the cross-company guardrail. Review to tune sensitivity.
            </span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {tab === "declined" && !selectedThreadId ? (
            /* Declined events list */
            declinedLoading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : declinedEvents.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-16 gap-3">
                <ShieldOff className="w-8 h-8" style={{ color: N200 }} />
                <p className="text-sm text-center px-8" style={{ color: N400 }}>
                  No guardrail declines recorded yet for this company.
                </p>
              </div>
            ) : (
              <div>
                {declinedEvents.map((evt, i) => {
                  const dateStr = new Date(evt.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
                  const timeStr = new Date(evt.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
                  const userLabel = evt.userEmail ?? evt.userId.slice(0, 8) + "…";
                  return (
                    <div
                      key={evt.id}
                      className="px-5 py-4"
                      style={{ borderBottom: i < declinedEvents.length - 1 ? `1px solid ${N200}` : undefined }}
                      data-testid={`ra-declined-evt-${evt.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className="w-8 h-8 rounded-xl flex-shrink-0 flex items-center justify-center mt-0.5"
                          style={{ background: "#FEE2E2" }}
                        >
                          <ShieldOff className="w-4 h-4" style={{ color: "#DC2626" }} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p
                            className="text-xs leading-relaxed"
                            style={{ color: VDK }}
                          >
                            {evt.query || <span style={{ color: N400 }}>Query text not captured</span>}
                          </p>
                          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                            <span className="text-[10px] font-medium" style={{ color: N500 }}>{userLabel}</span>
                            <span className="text-[10px]" style={{ color: N400 }}>·</span>
                            <span className="text-[10px]" style={{ color: N400 }}>{dateStr} {timeStr}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : !selectedThreadId ? (
            /* Thread list (active or archived) */
            isListLoading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-14 w-full" />)}
              </div>
            ) : displayList.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-16 gap-3">
                <MessageSquare className="w-8 h-8" style={{ color: N200 }} />
                <p className="text-sm" style={{ color: N400 }}>
                  {tab === "archived" ? "No archived conversations for this company." : "No conversations yet for this company."}
                </p>
              </div>
            ) : (
              <div>
                {displayList.map((thread, i) => {
                  const dateStr = new Date(thread.updatedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
                  const timeStr = new Date(thread.updatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
                  return (
                    <div
                      key={thread.id}
                      className="flex items-start gap-3 px-5 py-4"
                      style={{ borderBottom: i < displayList.length - 1 ? `1px solid ${N200}` : undefined }}
                    >
                      <button
                        className="flex-1 min-w-0 flex items-start gap-3 text-left hover-elevate rounded-lg"
                        onClick={() => setSelectedThreadId(thread.id)}
                        data-testid={`ra-thread-${thread.id}`}
                      >
                        <div className="w-8 h-8 rounded-xl flex-shrink-0 flex items-center justify-center mt-0.5"
                          style={{ background: tab === "archived" ? "#F5F5F5" : `${VIO}12` }}>
                          <MessageSquare className="w-4 h-4" style={{ color: tab === "archived" ? N400 : VIO }} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate" style={{ color: VDK }}>
                            {thread.title ?? "Untitled thread"}
                          </div>
                          {thread.userName && (
                            <div className="text-[10px] font-medium truncate mt-0.5" style={{ color: VIO }}>
                              {thread.userName}
                            </div>
                          )}
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded"
                              style={{ background: tab === "archived" ? "#F5F5F5" : VIO_LT, color: tab === "archived" ? N400 : VIO }}>
                              {SOURCE_LABELS[thread.sources] ?? thread.sources}
                            </span>
                            <span className="text-[10px]" style={{ color: N400 }}>
                              {thread.messageCount} msg{thread.messageCount !== 1 ? "s" : ""}
                            </span>
                            <span className="text-[10px]" style={{ color: N400 }}>{dateStr} {timeStr}</span>
                          </div>
                        </div>
                      </button>
                      {tab === "active" && (
                        <button
                          onClick={e => { e.stopPropagation(); archiveThread.mutate(thread.id); }}
                          disabled={archiveThread.isPending}
                          className="flex-shrink-0 p-1.5 rounded-lg mt-0.5"
                          style={{ color: N400 }}
                          title="Archive conversation"
                          data-testid={`ra-archive-thread-${thread.id}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Message view */
            messagesLoading ? (
              <div className="p-5 space-y-3">
                {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : messages.length === 0 ? (
              <div className="flex items-center justify-center h-full">
                <p className="text-sm" style={{ color: N400 }}>No messages in this thread.</p>
              </div>
            ) : (() => {
              const queryCount    = messages.filter(m => m.role === "user").length;
              const totalTokens   = messages.reduce((s, m) => s + (m.tokenCount ?? 0), 0);
              const totalSpend    = totalTokens * SPEND_RATE;
              const creditMode    = convSettings?.creditMode ?? "tokens";
              const tokenBudget   = convSettings?.monthlyTokenBudget ?? 0;
              const tokensUsed    = convSettings?.tokensUsed ?? 0;
              const tokensLeft    = Math.max(0, tokenBudget - tokensUsed);
              const tokenPct      = tokenBudget > 0 ? Math.round((tokensUsed / tokenBudget) * 100) : 0;
              const queryBudget   = convSettings?.monthlyQueryBudget ?? 0;
              const queriesUsed   = convSettings?.queriesUsed ?? 0;
              const queriesLeft   = Math.max(0, queryBudget - queriesUsed);
              const deepCount     = messages.filter(m => {
                try { return m.meta ? (JSON.parse(m.meta) as any).deepResearch === true : false; } catch { return false; }
              }).length;

              return (
                <>
                  {/* Per-conversation stats bar */}
                  <div
                    className="flex flex-col gap-0 flex-shrink-0"
                    style={{ borderBottom: `1px solid ${N200}`, background: `${VIO}06` }}
                  >
                    {/* Row 1: thread-level usage */}
                    <div className="flex items-center gap-3 px-5 py-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold" style={{ color: N500 }}>Queries this thread</span>
                        <span className="text-[10px] font-bold" style={{ color: VDK }}>{queryCount}</span>
                      </div>
                      <div className="w-px h-3" style={{ background: N200 }} />
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold" style={{ color: N500 }}>Tokens</span>
                        <span className="text-[10px] font-bold" style={{ color: VDK }}>{totalTokens.toLocaleString()}</span>
                      </div>
                      <div className="w-px h-3" style={{ background: N200 }} />
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold" style={{ color: N500 }}>Est. spend</span>
                        <span className="text-[10px] font-bold" style={{ color: totalSpend > 0.01 ? CORAL : SUCCESS }}>
                          ${totalSpend.toFixed(4)}
                        </span>
                      </div>
                      {deepCount > 0 && (
                        <>
                          <div className="w-px h-3" style={{ background: N200 }} />
                          <div className="flex items-center gap-1">
                            <Microscope className="w-2.5 h-2.5" style={{ color: "#5566EE" }} />
                            <span className="text-[10px] font-semibold" style={{ color: "#5566EE" }}>
                              {deepCount} deep research
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                    {/* Row 2: company-level budget */}
                    {convSettings && (
                      <div
                        className="flex items-center gap-3 px-5 py-1.5 flex-wrap"
                        style={{ borderTop: `1px solid ${N200}30`, background: `${VIO}04` }}
                      >
                        <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: N400 }}>Company budget</span>
                        {creditMode === "queries" ? (
                          <>
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-semibold" style={{ color: N500 }}>Used</span>
                              <span className="text-[10px] font-bold" style={{ color: VDK }}>{queriesUsed.toLocaleString()}</span>
                              <span className="text-[10px]" style={{ color: N400 }}>/ {queryBudget.toLocaleString()}</span>
                            </div>
                            <div className="w-px h-3" style={{ background: N200 }} />
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-semibold" style={{ color: N500 }}>Remaining</span>
                              <span className="text-[10px] font-bold" style={{ color: usageColor(100 - Math.round((queriesLeft / Math.max(queryBudget, 1)) * 100)) }}>
                                {queriesLeft.toLocaleString()} queries
                              </span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-semibold" style={{ color: N500 }}>Used</span>
                              <span className="text-[10px] font-bold" style={{ color: VDK }}>{tokensUsed.toLocaleString()}</span>
                              <span className="text-[10px]" style={{ color: N400 }}>/ {tokenBudget.toLocaleString()}</span>
                              <span className="text-[10px] font-semibold ml-0.5" style={{ color: usageColor(tokenPct) }}>({tokenPct}%)</span>
                            </div>
                            <div className="w-px h-3" style={{ background: N200 }} />
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-semibold" style={{ color: N500 }}>Remaining</span>
                              <span className="text-[10px] font-bold" style={{ color: usageColor(tokenPct) }}>
                                {tokensLeft.toLocaleString()} tokens
                              </span>
                            </div>
                            <div className="w-px h-3" style={{ background: N200 }} />
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-semibold" style={{ color: N500 }}>Est. total spend</span>
                              <span className="text-[10px] font-bold" style={{ color: tokensUsed * SPEND_RATE > 0.5 ? CORAL : N500 }}>
                                ${(tokensUsed * SPEND_RATE).toFixed(4)}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Messages */}
                  <div className="px-4 py-4 space-y-3">
                    {messages.map(msg => {
                      const msgSpend = (msg.tokenCount ?? 0) * SPEND_RATE;
                      let parsedMeta: { deepResearch?: boolean; reportsAnalysed?: number } | null = null;
                      try { parsedMeta = msg.meta ? JSON.parse(msg.meta) : null; } catch { /* skip */ }
                      const msgTime = new Date(msg.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
                      const msgDate = new Date(msg.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

                      return (
                        <div
                          key={msg.id}
                          className={`flex ${msg.role === "user" ? "justify-end" : "items-start gap-2"}`}
                        >
                          {msg.role !== "user" && (
                            <div className="w-7 h-7 rounded-xl flex-shrink-0 flex items-center justify-center mt-0.5" style={{ background: CORAL }}>
                              <Brain className="w-3.5 h-3.5 text-white" />
                            </div>
                          )}
                          <div className="max-w-[85%] flex flex-col gap-1">
                            {/* Timestamp above message */}
                            <div className={`flex items-center gap-1 text-[9px] ${msg.role === "user" ? "justify-end" : ""}`} style={{ color: N400 }}>
                              <Clock className="w-2.5 h-2.5" />
                              <span>{msgDate} {msgTime}</span>
                            </div>
                            <div
                              className="px-3 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap"
                              style={
                                msg.role === "user"
                                  ? { background: VIO, color: "#fff" }
                                  : { background: "#F5F5F5", border: `1px solid ${N200}`, color: VDK }
                              }
                            >
                              {msg.content}
                            </div>
                            {/* Per-message usage (assistant only) */}
                            {msg.role !== "user" && (msg.tokenCount != null && msg.tokenCount > 0 || parsedMeta) && (
                              <div className="flex items-center gap-2 flex-wrap px-0.5">
                                {msg.tokenCount != null && msg.tokenCount > 0 && (
                                  <>
                                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded" style={{ background: `${VIO}10`, color: VIO }}>
                                      {msg.tokenCount.toLocaleString()} tokens
                                    </span>
                                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded" style={{ background: `${CORAL}10`, color: CORAL }}>
                                      ${msgSpend.toFixed(5)}
                                    </span>
                                  </>
                                )}
                                {parsedMeta?.reportsAnalysed != null && parsedMeta.reportsAnalysed > 0 && (
                                  <span className="flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded" style={{ background: "#F5F5F5", color: N500, border: `1px solid ${N200}` }}>
                                    <FileSearch className="w-2.5 h-2.5" />
                                    {parsedMeta.reportsAnalysed} sources
                                  </span>
                                )}
                                {parsedMeta?.deepResearch && (
                                  <span className="flex items-center gap-0.5 text-[9px] font-semibold px-1.5 py-0.5 rounded" style={{ background: "rgba(85,102,238,0.07)", color: "#5566EE", border: "1px solid rgba(85,102,238,0.16)" }}>
                                    <Microscope className="w-2.5 h-2.5" />
                                    Deep Research
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Edit drawer for a single company's RA settings ─────────── */
function EditDrawer({
  companyId,
  companyName,
  companyIndustry,
  onClose,
}: {
  companyId: string;
  companyName: string;
  companyIndustry?: string | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();

  const { data: settings, isLoading } = useQuery<RaSettings>({
    queryKey: ["/api/admin/ra/settings", companyId],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/settings/${companyId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  // Fetch global defaults so we can show what a company would inherit
  const { data: globalDefaults } = useQuery<RaSettings>({
    queryKey: ["/api/admin/ra/settings", "_global"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ra/settings/_global", { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: companyId !== "_global",
    staleTime: 30_000,
  });

  const PROV_DISPLAY_LOCAL: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", ollama: "Ollama" };
  const gGlobalProv = globalDefaults?.aiProvider || "";
  // Only show dynamic values from the global row — no hardcoded fallbacks
  const globalInheritLabel = globalDefaults?.aiProvider
    ? `${PROV_DISPLAY_LOCAL[gGlobalProv] ?? gGlobalProv}${globalDefaults.aiModel ? ` · ${globalDefaults.aiModel}` : ""}`
    : "Not configured yet";

  const [isEnabled, setIsEnabled] = useState<boolean | null>(null);
  const [budget, setBudget] = useState<string>("");
  const [maxTokensVal, setMaxTokensVal] = useState<string>("");
  const [promptOverride, setPromptOverride] = useState<string>("");
  const [tierVal, setTierVal] = useState<string>("");
  // null = "user hasn't changed this yet" (falls back to saved value)
  // ""   = "user deliberately selected Inherit Global" (saves null to DB)
  const [aiProvider, setAiProvider] = useState<string | null>(null);
  const [aiModel, setAiModel] = useState<string | null>(null);
  const [newApiKey, setNewApiKey] = useState<string>("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [aiBaseUrl, setAiBaseUrl] = useState<string | null>(null);
  const [creditModeVal, setCreditModeVal] = useState<CreditMode | "">("");
  const [queryBudgetVal, setQueryBudgetVal] = useState<string>("");
  const [queryBudgetOverriddenVal, setQueryBudgetOverriddenVal] = useState<boolean | null>(null);
  const [nonMemberLimitVal, setNonMemberLimitVal] = useState<string>("");
  const [memberLimitVal, setMemberLimitVal] = useState<string>("");
  const [enableMyDocsVal, setEnableMyDocsVal] = useState<boolean | null>(null);
  const [showSpendVal, setShowSpendVal] = useState<boolean | null>(null);
  const [showTokensLeftVal, setShowTokensLeftVal] = useState<boolean | null>(null);
  const [showQueriesLeftVal, setShowQueriesLeftVal] = useState<boolean | null>(null);

  // Context & quality limits
  const [maxAggregateCharsVal, setMaxAggregateCharsVal] = useState<string>("");
  const [maxClientReportsVal, setMaxClientReportsVal] = useState<string>("");
  const [maxStudiesVal, setMaxStudiesVal] = useState<string>("");
  const [maxTrendResultsVal, setMaxTrendResultsVal] = useState<string>("");
  const [maxExtractedTextVal, setMaxExtractedTextVal] = useState<string>("");
  const [maxCitationsPerSourceVal, setMaxCitationsPerSourceVal] = useState<string>("");
  const [maxTotalCitationsVal, setMaxTotalCitationsVal] = useState<string>("");
  const [maxChatHistoryVal, setMaxChatHistoryVal] = useState<string>("");

  const effectiveCreditMode = (creditModeVal !== "" ? creditModeVal : (settings?.creditMode ?? "queries")) as CreditMode;
  const effectiveQueryBudget = queryBudgetVal !== "" ? queryBudgetVal : String(settings?.monthlyQueryBudget ?? 100);
  const effectiveQueryBudgetOverridden = queryBudgetOverriddenVal ?? (settings?.queryBudgetOverridden ?? false);
  const effectiveNonMemberLimit = nonMemberLimitVal !== "" ? nonMemberLimitVal : String(settings?.nonMemberQueryLimit ?? 25);
  const effectiveMemberLimit = memberLimitVal !== "" ? memberLimitVal : String(settings?.memberQueryLimit ?? 25);
  const effectiveEnableMyDocs   = enableMyDocsVal   ?? (settings?.enableMyDocs   ?? true);
  const effectiveShowSpend      = showSpendVal      ?? (settings?.showSpend      ?? true);
  const effectiveShowTokensLeft = showTokensLeftVal ?? (settings?.showTokensLeft ?? true);
  const effectiveShowQueriesLeft= showQueriesLeftVal?? (settings?.showQueriesLeft?? true);

  // Context limit effective values — fall back to saved settings, then code defaults
  const effMaxAggregateChars    = maxAggregateCharsVal    !== "" ? maxAggregateCharsVal    : String(settings?.maxAggregateChars    ?? 300000);
  const effMaxClientReports     = maxClientReportsVal     !== "" ? maxClientReportsVal     : String(settings?.maxClientReportsInContext ?? 6);
  const effMaxStudies           = maxStudiesVal           !== "" ? maxStudiesVal           : String(settings?.maxStudiesInContext      ?? 8);
  const effMaxTrendResults      = maxTrendResultsVal      !== "" ? maxTrendResultsVal      : String(settings?.maxTrendResultsInContext  ?? 8);
  const effMaxExtractedText     = maxExtractedTextVal     !== "" ? maxExtractedTextVal     : String(settings?.maxExtractedTextPerDoc    ?? 6000);
  const effMaxCitationsPerSource= maxCitationsPerSourceVal !== "" ? maxCitationsPerSourceVal : String(settings?.maxCitationsPerSource  ?? 2);
  const effMaxTotalCitations    = maxTotalCitationsVal    !== "" ? maxTotalCitationsVal    : String(settings?.maxTotalCitations         ?? 6);
  const effMaxChatHistory       = maxChatHistoryVal       !== "" ? maxChatHistoryVal       : String(settings?.maxChatHistoryExchanges   ?? 5);

  // Industry — stored on the company record, not ra_settings
  const [industryVal, setIndustryVal] = useState<string | null>(null);
  const [detectingIndustry, setDetectingIndustry] = useState(false);
  const effectiveIndustry = industryVal !== null ? industryVal : (companyIndustry ?? "");

  const effectiveEnabled = isEnabled ?? settings?.isEnabled ?? true;
  const effectiveBudget  = budget !== "" ? budget : String(settings?.monthlyTokenBudget ?? 100000);
  const effectiveMaxTokens = maxTokensVal !== "" ? maxTokensVal : String(settings?.maxTokens ?? 7500);
  const effectivePrompt  = promptOverride !== "" ? promptOverride : (settings?.systemPromptOverride ?? "");
  const effectiveTier    = tierVal !== "" ? tierVal : (settings?.raTier ?? "");
  const effectiveProvider = aiProvider !== null ? aiProvider : (settings?.aiProvider ?? "");
  const effectiveModel    = aiModel    !== null ? aiModel    : (settings?.aiModel    ?? "");
  const effectiveBaseUrl  = aiBaseUrl  !== null ? aiBaseUrl  : (settings?.aiBaseUrl  ?? "");
  // A stored key for provider A won't work for provider B — treat as unset when provider has changed
  const providerChanged = effectiveProvider !== "" && effectiveProvider !== (settings?.aiProvider ?? "");
  const keyIsSet        = (settings?.hasApiKey ?? false) && !providerChanged;
  // Company has a custom provider override (not inheriting global)
  const hasProviderOverride = companyId !== "_global" && !!(settings?.aiProvider);

  const { data: providerModels = {} } = useQuery<Record<string, { id: string; label: string }[]>>({
    queryKey: ["/api/ra/models"],
    staleTime: Infinity,
  });
  const modelOptions = providerModels[effectiveProvider] ?? [];

  const saveMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PUT", `/api/admin/ra/settings/${companyId}`, {
        isEnabled: effectiveEnabled,
        monthlyTokenBudget: parseInt(effectiveBudget, 10),
        maxTokens: parseInt(effectiveMaxTokens, 10) || 7500,
        systemPromptOverride: effectivePrompt || null,
        raTier: effectiveTier || null,
        aiProvider: effectiveProvider || null,
        aiModel: effectiveModel || null,
        // Only include aiApiKey when the admin has typed a new one — never send the old value back
        ...(newApiKey.trim() ? { aiApiKey: newApiKey.trim() } : {}),
        aiBaseUrl: effectiveBaseUrl || null,
        creditMode: effectiveCreditMode,
        monthlyQueryBudget: parseInt(effectiveQueryBudget, 10) || 25,
        queryBudgetOverridden: effectiveQueryBudgetOverridden,
        enableMyDocs: effectiveEnableMyDocs,
        showSpend: effectiveShowSpend,
        showTokensLeft: effectiveShowTokensLeft,
        showQueriesLeft: effectiveShowQueriesLeft,
        // Global-only fields: editable per-tier base limits
        ...(companyId === "_global" ? {
          nonMemberQueryLimit: parseInt(effectiveNonMemberLimit, 10) || 25,
          memberQueryLimit: parseInt(effectiveMemberLimit, 10) || 25,
        } : {}),
        // Context & quality limits
        maxAggregateChars:         parseInt(effMaxAggregateChars, 10)     || 300000,
        maxClientReportsInContext:  parseInt(effMaxClientReports, 10)      || 6,
        maxStudiesInContext:        parseInt(effMaxStudies, 10)            || 8,
        maxTrendResultsInContext:   parseInt(effMaxTrendResults, 10)       || 8,
        maxExtractedTextPerDoc:    parseInt(effMaxExtractedText, 10)       || 6000,
        maxCitationsPerSource:     parseInt(effMaxCitationsPerSource, 10)  || 2,
        maxTotalCitations:         parseInt(effMaxTotalCitations, 10)      || 6,
        maxChatHistoryExchanges:   parseInt(effMaxChatHistory, 10)         || 5,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/settings"] });
      setNewApiKey("");
      toast({ title: "Saved", description: `Settings updated for ${companyName}.` });
      onClose();
    },
    onError: () => toast({ title: "Error", description: "Failed to save settings.", variant: "destructive" }),
  });

  const removeKeyMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PUT", `/api/admin/ra/settings/${companyId}`, { removeApiKey: true });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/settings"] });
      toast({ title: "Key removed", description: "API key cleared — falling back to global default." });
    },
    onError: () => toast({ title: "Error", description: "Failed to remove API key.", variant: "destructive" }),
  });

  const resetToGlobalMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PUT", `/api/admin/ra/settings/${companyId}`, {
        aiProvider: null,
        aiModel: null,
        removeApiKey: true,
        aiBaseUrl: null,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/settings"] });
      setAiProvider(null);
      setAiModel(null);
      setAiBaseUrl(null);
      toast({ title: "Reset to global", description: `${companyName} will now inherit the global provider defaults.` });
      onClose();
    },
    onError: () => toast({ title: "Error", description: "Failed to reset to global.", variant: "destructive" }),
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/admin/ra/reset-tokens/${companyId}`, {});
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/settings"] });
      toast({ title: "Reset", description: `Token counter reset for ${companyName}.` });
      onClose();
    },
    onError: () => toast({ title: "Error", description: "Failed to reset tokens.", variant: "destructive" }),
  });

  const saveIndustryMutation = useMutation({
    mutationFn: async (industry: string | null) => {
      await apiRequest("PATCH", `/api/admin/companies/${companyId}`, { industry: industry || null });
    },
    onSuccess: (_d, industry) => {
      qc.invalidateQueries({ queryKey: ["/api/admin/companies"] });
      setIndustryVal(industry);
      toast({ title: "Industry saved", description: industry ? `Set to ${industry}` : "Cleared" });
    },
    onError: () => toast({ title: "Error", description: "Failed to save industry.", variant: "destructive" }),
  });

  const handleDetectIndustry = async () => {
    if (companyId === "_global") return;
    setDetectingIndustry(true);
    try {
      const res = await fetch(`/api/admin/companies/${companyId}/detect-industry`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Detection failed");
      const { industry } = await res.json() as { industry: string | null };
      if (industry) {
        saveIndustryMutation.mutate(industry);
      } else {
        toast({ title: "Could not detect industry", description: "Please select manually", variant: "destructive" });
      }
    } catch {
      toast({ title: "Detection failed", description: "Could not auto-detect industry", variant: "destructive" });
    } finally {
      setDetectingIndustry(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      style={{ background: "rgba(0,0,0,0.35)" }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl overflow-hidden"
        style={{ background: "#fff", boxShadow: "0 8px 40px rgba(0,0,0,0.18)" }}
        data-testid="ra-edit-drawer"
      >
        <div className="px-6 py-5 flex items-center justify-between" style={{ borderBottom: `1px solid ${N200}` }}>
          <div>
            <div className="text-sm font-semibold" style={{ color: VDK }}>Edit RA Settings</div>
            <div className="text-xs" style={{ color: N500 }}>{companyName}</div>
          </div>
          <button onClick={onClose} data-testid="ra-drawer-close">
            <X className="w-5 h-5" style={{ color: N400 }} />
          </button>
        </div>

        {isLoading ? (
          <div className="p-6 space-y-4">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : (
          <div className="p-6 space-y-5 overflow-y-auto" style={{ maxHeight: "calc(90vh - 80px)" }}>
            {/* Enable toggle */}
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold" style={{ color: VDK }}>Ask Innovatr enabled</div>
                <div className="text-xs" style={{ color: N500 }}>Toggle off to show "Ask Innovatr not included" to this company's members (applies to both AI Manager and Ask Bar).</div>
              </div>
              <button
                onClick={() => setIsEnabled(!effectiveEnabled)}
                className="relative w-11 h-6 rounded-full transition-colors"
                style={{ background: effectiveEnabled ? VIO : N200 }}
                data-testid="ra-toggle-enabled"
              >
                <span
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform"
                  style={{ transform: effectiveEnabled ? "translateX(20px)" : "translateX(0)" }}
                />
              </button>
            </div>

            {/* Budget */}
            <div>
              <label className="block text-sm font-semibold mb-1" style={{ color: VDK }}>
                Monthly token budget
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={effectiveBudget}
                  onChange={e => setBudget(e.target.value)}
                  className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                  style={{ border: `1.5px solid ${N200}`, color: VDK }}
                  min={1000}
                  step={10000}
                  data-testid="ra-input-budget"
                />
                <span className="text-xs" style={{ color: N500 }}>tokens / month</span>
              </div>
              <div className="text-xs mt-1" style={{ color: N400 }}>
                Current usage: {(settings?.tokensUsed ?? 0).toLocaleString()} tokens
              </div>
            </div>

            {/* ── Credit mode + query budget ── */}
            <div className="rounded-xl p-4 space-y-3" style={{ background: "#F9F8FF", border: `1px solid ${VIO}22` }}>
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2 h-2 rounded-full" style={{ background: VIO }} />
                <span className="text-xs font-bold uppercase tracking-widest" style={{ color: VIO }}>Credit Mode</span>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>
                  Billing mode
                </label>
                <select
                  value={effectiveCreditMode}
                  onChange={e => setCreditModeVal(e.target.value as CreditMode)}
                  className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                  style={{ border: `1.5px solid ${N200}`, color: VDK, background: "#fff" }}
                  data-testid="ra-input-credit-mode"
                >
                  {CREDIT_MODES.map(m => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
                <div className="text-xs mt-1" style={{ color: N400 }}>
                  "Queries" counts each AI message; "Tokens" counts OpenAI tokens consumed.
                </div>
              </div>

              {effectiveCreditMode === "queries" && (
                <div className="space-y-3">
                  {/* Global defaults: editable non-member + member base limits */}
                  {companyId === "_global" && (
                    <div className="space-y-3 pb-3" style={{ borderBottom: `1px solid ${N200}` }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: N500 }}>Base limits by membership type</div>
                      <div>
                        <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>
                          Non-member limit
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            value={effectiveNonMemberLimit}
                            onChange={e => setNonMemberLimitVal(e.target.value)}
                            className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                            style={{ border: `1.5px solid ${N200}`, color: VDK }}
                            min={1}
                            step={5}
                            data-testid="ra-input-non-member-limit"
                          />
                          <span className="text-xs" style={{ color: N500 }}>queries / month</span>
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: N400 }}>Applies to FREE-tier users who have no company/membership.</div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>
                          Member limit
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            value={effectiveMemberLimit}
                            onChange={e => setMemberLimitVal(e.target.value)}
                            className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                            style={{ border: `1.5px solid ${N200}`, color: VDK }}
                            min={1}
                            step={5}
                            data-testid="ra-input-member-limit"
                          />
                          <span className="text-xs" style={{ color: N500 }}>queries / month</span>
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: N400 }}>Applies to company users on the FREE/basic membership level.</div>
                      </div>
                      {/* Higher-tier reference */}
                      <div className="pt-1 space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: N500 }}>Higher tiers (fixed)</div>
                        {[["STARTER", 100], ["GROWTH", 300], ["SCALE", 800]].map(([tier, n]) => (
                          <div key={String(tier)} className="flex items-center justify-between text-xs">
                            <span style={{ color: N500 }}>{tier}</span>
                            <span className="font-semibold" style={{ color: VDK }}>{n} queries/mo</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Per-company: show override status + manual budget */}
                  {companyId !== "_global" && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-semibold" style={{ color: VDK }}>
                          Monthly query limit
                        </label>
                        {effectiveQueryBudgetOverridden ? (
                          <span
                            className="text-[10px] font-bold px-2 py-0.5 rounded-full cursor-pointer"
                            style={{ background: VIO_LT, color: VIO }}
                            onClick={() => {
                              setQueryBudgetOverriddenVal(false);
                              setQueryBudgetVal("");
                            }}
                            title="Click to reset to tier default"
                          >
                            Override — click to reset
                          </span>
                        ) : (
                          <span
                            className="text-[10px] px-2 py-0.5 rounded-full"
                            style={{ background: SUC_LT, color: SUCCESS }}
                          >
                            Inherited from tier
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={effectiveQueryBudget}
                          onChange={e => {
                            setQueryBudgetVal(e.target.value);
                            setQueryBudgetOverriddenVal(true);
                          }}
                          className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                          style={{ border: `1.5px solid ${effectiveQueryBudgetOverridden ? VIO : N200}`, color: VDK }}
                          min={1}
                          step={25}
                          data-testid="ra-input-query-budget"
                        />
                        <span className="text-xs" style={{ color: N500 }}>queries / month</span>
                      </div>
                      <div className="text-xs mt-1" style={{ color: N400 }}>
                        Current: {(settings?.queriesUsed ?? 0)} used this period.
                        {!effectiveQueryBudgetOverridden && " Limit is determined by company membership tier."}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ── Member UI visibility toggles ── */}
            <div className="rounded-xl p-4 space-y-3" style={{ background: "#F9F8FF", border: `1px solid ${VIO}22` }}>
              <div className="flex items-center gap-2 mb-1">
                <div className="w-2 h-2 rounded-full" style={{ background: VIO }} />
                <span className="text-xs font-bold uppercase tracking-widest" style={{ color: VIO }}>Member UI</span>
              </div>

              {/* Enable My Documents */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold" style={{ color: VDK }}>My Documents enabled</div>
                  <div className="text-xs" style={{ color: N500 }}>Show the member's uploaded documents as a searchable source in Ask Innovatr.</div>
                </div>
                <button
                  onClick={() => setEnableMyDocsVal(!effectiveEnableMyDocs)}
                  className="relative w-11 h-6 rounded-full transition-colors flex-shrink-0"
                  style={{ background: effectiveEnableMyDocs ? VIO : N200 }}
                  data-testid="ra-toggle-enable-my-docs"
                >
                  <span
                    className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform"
                    style={{ transform: effectiveEnableMyDocs ? "translateX(20px)" : "translateX(0)" }}
                  />
                </button>
              </div>

              {/* Show spend */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold" style={{ color: VDK }}>Show spend</div>
                  <div className="text-xs" style={{ color: N500 }}>Show estimated monthly spend to members in the Ask bar.</div>
                </div>
                <button
                  onClick={() => setShowSpendVal(!effectiveShowSpend)}
                  className="relative w-11 h-6 rounded-full transition-colors flex-shrink-0"
                  style={{ background: effectiveShowSpend ? VIO : N200 }}
                  data-testid="ra-toggle-show-spend"
                >
                  <span
                    className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform"
                    style={{ transform: effectiveShowSpend ? "translateX(20px)" : "translateX(0)" }}
                  />
                </button>
              </div>

              {/* Show tokens left */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold" style={{ color: VDK }}>Show tokens left</div>
                  <div className="text-xs" style={{ color: N500 }}>Show remaining token count to members (applies when billing mode is Tokens).</div>
                </div>
                <button
                  onClick={() => setShowTokensLeftVal(!effectiveShowTokensLeft)}
                  className="relative w-11 h-6 rounded-full transition-colors flex-shrink-0"
                  style={{ background: effectiveShowTokensLeft ? VIO : N200 }}
                  data-testid="ra-toggle-show-tokens-left"
                >
                  <span
                    className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform"
                    style={{ transform: effectiveShowTokensLeft ? "translateX(20px)" : "translateX(0)" }}
                  />
                </button>
              </div>

              {/* Show queries left */}
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold" style={{ color: VDK }}>Show queries left</div>
                  <div className="text-xs" style={{ color: N500 }}>Show remaining query count to members (applies when billing mode is Queries).</div>
                </div>
                <button
                  onClick={() => setShowQueriesLeftVal(!effectiveShowQueriesLeft)}
                  className="relative w-11 h-6 rounded-full transition-colors flex-shrink-0"
                  style={{ background: effectiveShowQueriesLeft ? VIO : N200 }}
                  data-testid="ra-toggle-show-queries-left"
                >
                  <span
                    className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform"
                    style={{ transform: effectiveShowQueriesLeft ? "translateX(20px)" : "translateX(0)" }}
                  />
                </button>
              </div>
            </div>

            {/* Max tokens per response */}
            <div>
              <label className="block text-sm font-semibold mb-1" style={{ color: VDK }}>
                Max tokens per response
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={effectiveMaxTokens}
                  onChange={e => setMaxTokensVal(e.target.value)}
                  className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                  style={{ border: `1.5px solid ${N200}`, color: VDK }}
                  min={500}
                  max={32000}
                  step={500}
                  data-testid="ra-input-max-tokens"
                />
                <span className="text-xs" style={{ color: N500 }}>tokens / reply</span>
              </div>
              <div className="text-xs mt-1" style={{ color: N400 }}>
                Applies to every response. Deep Research defaults to 7,500 when unset; standard defaults to 2,500.
              </div>
            </div>

            {/* ── Context & Quality Limits ── */}
            <div className="rounded-xl p-4 space-y-4" style={{ background: "#F5F8FF", border: `1px solid ${VIO}22` }}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ background: VIO }} />
                  <span className="text-xs font-bold uppercase tracking-widest" style={{ color: VIO }}>Context &amp; Quality Limits</span>
                </div>
                <button
                  type="button"
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                  className="flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors"
                  style={{ background: VIO, color: "#fff", opacity: saveMutation.isPending ? 0.6 : 1 }}
                  data-testid="ra-btn-save-context-limits"
                >
                  {saveMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                  Save limits
                </button>
              </div>
              <div className="text-xs mb-3" style={{ color: N500 }}>
                Control how much data is passed to the AI model and how many citations are surfaced. Higher limits improve response quality but use more tokens. Use "Reset" on any row to restore its default.
              </div>

              {/* Sub-group: Document context */}
              <div className="space-y-3">
                <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: N500 }}>Document context (LLM prompt)</div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Aggregate text cap</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxAggregateChars}
                      onChange={e => setMaxAggregateCharsVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={10000} step={10000}
                      data-testid="ra-input-max-aggregate-chars"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>chars total</span>
                    <button type="button" title="Reset to default (300000)" onClick={() => setMaxAggregateCharsVal("300000")} className="shrink-0" data-testid="ra-reset-max-aggregate-chars">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Total extracted text across all documents before proportional trimming. Default: 300,000.</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Max chars per document</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxExtractedText}
                      onChange={e => setMaxExtractedTextVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={1000} step={1000}
                      data-testid="ra-input-max-extracted-text"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>chars / doc</span>
                    <button type="button" title="Reset to default (6000)" onClick={() => setMaxExtractedTextVal("6000")} className="shrink-0" data-testid="ra-reset-max-extracted-text">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Character cap per library report or study in the prompt. Default: 6,000.</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Trend results in prompt</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxTrendResults}
                      onChange={e => setMaxTrendResultsVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={1} max={50} step={1}
                      data-testid="ra-input-max-trend-results"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>results</span>
                    <button type="button" title="Reset to default (8)" onClick={() => setMaxTrendResultsVal("8")} className="shrink-0" data-testid="ra-reset-max-trend-results">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Trend library excerpts included in the LLM prompt (bypassed for explicit selections). Default: 8.</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Client reports in prompt</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxClientReports}
                      onChange={e => setMaxClientReportsVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={1} max={50} step={1}
                      data-testid="ra-input-max-client-reports"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>reports</span>
                    <button type="button" title="Reset to default (6)" onClick={() => setMaxClientReportsVal("6")} className="shrink-0" data-testid="ra-reset-max-client-reports">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Max client PDF reports in the LLM context (bypassed for explicit selections). Default: 6.</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Studies in prompt</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxStudies}
                      onChange={e => setMaxStudiesVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={1} max={50} step={1}
                      data-testid="ra-input-max-studies"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>studies</span>
                    <button type="button" title="Reset to default (8)" onClick={() => setMaxStudiesVal("8")} className="shrink-0" data-testid="ra-reset-max-studies">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Research studies included in the LLM context (bypassed for explicit selections). Default: 8.</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Chat history depth</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxChatHistory}
                      onChange={e => setMaxChatHistoryVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={1} max={30} step={1}
                      data-testid="ra-input-max-chat-history"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>exchanges</span>
                    <button type="button" title="Reset to default (5)" onClick={() => setMaxChatHistoryVal("5")} className="shrink-0" data-testid="ra-reset-max-chat-history">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Prior conversation turns sent to the LLM (1 exchange = 1 user + 1 AI message). Default: 5.</div>
                </div>
              </div>

              {/* Sub-group: Response quality */}
              <div className="space-y-3 pt-2" style={{ borderTop: `1px solid ${N200}` }}>
                <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: N500 }}>Response quality (sidebar)</div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Citations per source type</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxCitationsPerSource}
                      onChange={e => setMaxCitationsPerSourceVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={1} max={20} step={1}
                      data-testid="ra-input-max-citations-per-source"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>per source</span>
                    <button type="button" title="Reset to default (2)" onClick={() => setMaxCitationsPerSourceVal("2")} className="shrink-0" data-testid="ra-reset-max-citations-per-source">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Citations shown per source category (Data Manager, Client Reports, Trends). Default: 2.</div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Total key findings</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={effMaxTotalCitations}
                      onChange={e => setMaxTotalCitationsVal(e.target.value)}
                      className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      min={1} max={30} step={1}
                      data-testid="ra-input-max-total-citations"
                    />
                    <span className="text-xs whitespace-nowrap" style={{ color: N500 }}>findings</span>
                    <button type="button" title="Reset to default (6)" onClick={() => setMaxTotalCitationsVal("6")} className="shrink-0" data-testid="ra-reset-max-total-citations">
                      <RotateCcw className="w-3.5 h-3.5" style={{ color: N400 }} />
                    </button>
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: N400 }}>Total key findings / insights shown in the response sidebar. Default: 6.</div>
                </div>
              </div>
            </div>

            {/* RA Tier */}
            <div>
              <label className="block text-sm font-semibold mb-1" style={{ color: VDK }}>
                RA Tier
                <span className="ml-1 text-[10px] font-normal" style={{ color: N400 }}>(optional — for reporting)</span>
              </label>
              <select
                value={effectiveTier}
                onChange={e => setTierVal(e.target.value)}
                className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                style={{ border: `1.5px solid ${N200}`, color: VDK, background: "#fff" }}
                data-testid="ra-input-tier"
              >
                <option value="">— None —</option>
                {RA_TIERS.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>

            {/* ── Industry (AI context) — only for company rows ── */}
            {companyId !== "_global" && (
              <div>
                <label className="block text-sm font-semibold mb-1" style={{ color: VDK }}>
                  Industry
                  <span className="ml-1 text-[10px] font-normal" style={{ color: N400 }}>
                    (personalises AI research context and report filtering)
                  </span>
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={effectiveIndustry || ""}
                    onChange={e => {
                      const v = e.target.value || null;
                      setIndustryVal(v);
                      saveIndustryMutation.mutate(v);
                    }}
                    className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none"
                    style={{ border: `1.5px solid ${N200}`, color: VDK, background: "#fff" }}
                    data-testid="ra-input-industry"
                  >
                    <option value="">— Not set —</option>
                    {INDUSTRY_TAGS.map(tag => (
                      <option key={tag} value={tag}>{tag}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleDetectIndustry}
                    disabled={detectingIndustry || saveIndustryMutation.isPending}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-opacity"
                    style={{
                      background: VIO_LT,
                      color: VIO,
                      border: `1px solid ${VIO}33`,
                      opacity: detectingIndustry ? 0.6 : 1,
                    }}
                    data-testid="ra-detect-industry"
                  >
                    {detectingIndustry
                      ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      : <Sparkles className="w-3.5 h-3.5" />
                    }
                    {detectingIndustry ? "Detecting…" : "Auto-detect"}
                  </button>
                </div>
              </div>
            )}

            {/* ── AI Model Provider ── */}
            <div className="rounded-xl p-4 space-y-3" style={{ background: "#F8F7FF", border: `1px solid ${VIO}22` }}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ background: VIO }} />
                  <span className="text-xs font-bold uppercase tracking-widest" style={{ color: VIO }}>AI Model Provider</span>
                </div>
                {/* Reset to global button — only shown for company rows that have a custom provider */}
                {companyId !== "_global" && hasProviderOverride && (
                  <button
                    type="button"
                    onClick={() => resetToGlobalMutation.mutate()}
                    disabled={resetToGlobalMutation.isPending}
                    className="text-[10px] font-semibold px-2 py-0.5 rounded"
                    style={{ background: VIO_LT, color: VIO, border: `1px solid ${VIO}33` }}
                    data-testid="ra-reset-to-global"
                  >
                    {resetToGlobalMutation.isPending ? "Resetting…" : "↩ Reset to global"}
                  </button>
                )}
              </div>

              {/* Global defaults info banner */}
              {companyId === "_global" && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg text-[11px]" style={{ background: `${VIO}0D`, border: `1px solid ${VIO}22`, color: N500 }}>
                  <span style={{ color: VIO, fontWeight: 600 }}>Global defaults.</span>
                  <span>These settings apply to every company that has not configured its own provider.</span>
                </div>
              )}

              {/* Inheriting status banner — for companies with no custom provider */}
              {companyId !== "_global" && !hasProviderOverride && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg text-[11px]" style={{ background: `${VIO}0D`, border: `1px solid ${VIO}22` }}>
                  <span style={{ color: N500 }}>Inheriting global:</span>
                  <span className="font-semibold" style={{ color: VIO }}>{globalInheritLabel}</span>
                  {globalDefaults?.hasApiKey && <span style={{ color: N400 }}>· custom key</span>}
                </div>
              )}

              {/* Provider */}
              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Provider</label>
                <select
                  value={effectiveProvider}
                  onChange={e => { setAiProvider(e.target.value); setAiModel(null); }}
                  className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                  style={{ border: `1.5px solid ${N200}`, color: effectiveProvider ? VDK : N400, background: "#fff" }}
                  data-testid="ra-input-ai-provider"
                >
                  {companyId !== "_global"
                    ? <option value="">— Inherit global ({globalInheritLabel}) —</option>
                    : <option value="">— Env default (OpenAI / env key) —</option>
                  }
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="ollama">Ollama (local / self-hosted)</option>
                </select>
              </div>

              {/* Model */}
              {effectiveProvider && (
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>Model</label>
                  {modelOptions.length > 0 ? (
                    <select
                      value={effectiveModel}
                      onChange={e => setAiModel(e.target.value)}
                      className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: effectiveModel ? VDK : N400, background: "#fff" }}
                      data-testid="ra-input-ai-model-select"
                    >
                      <option value="">— Provider default —</option>
                      {modelOptions.map(m => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={effectiveModel}
                      onChange={e => setAiModel(e.target.value)}
                      className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none"
                      style={{ border: `1.5px solid ${N200}`, color: VDK }}
                      placeholder="e.g. llama3.2, mistral, phi3"
                      data-testid="ra-input-ai-model"
                    />
                  )}
                </div>
              )}

              {/* API Key — hidden for Ollama; only shown when no key is stored */}
              {effectiveProvider && effectiveProvider !== "ollama" && (
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>
                    API Key
                  </label>
                  {keyIsSet ? (
                    <div className="flex items-center gap-2 rounded-lg px-3 py-2.5" style={{ background: "#F0FDF4", border: "1.5px solid #86EFAC" }}>
                      <span className="flex-1 text-xs font-medium" style={{ color: "#166534" }}>
                        Key configured ●●●●●●●●●●●●
                      </span>
                      <button
                        type="button"
                        onClick={() => removeKeyMutation.mutate()}
                        disabled={removeKeyMutation.isPending}
                        className="text-[11px] font-semibold px-2 py-0.5 rounded"
                        style={{ background: "#FDECEA", color: CORAL, border: "1px solid #FBBEBE" }}
                        data-testid="ra-remove-api-key"
                      >
                        {removeKeyMutation.isPending ? "Removing…" : "Remove"}
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div className="flex gap-1.5">
                        <input
                          type={showApiKey ? "text" : "password"}
                          value={newApiKey}
                          onChange={e => setNewApiKey(e.target.value)}
                          className="flex-1 rounded-lg px-3 py-2 text-sm focus:outline-none font-mono"
                          style={{ border: `1.5px solid ${N200}`, color: VDK }}
                          placeholder={effectiveProvider === "openai" ? "sk-…" : "sk-ant-…"}
                          data-testid="ra-input-ai-api-key"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey(s => !s)}
                          className="px-2.5 rounded-lg text-[11px] font-semibold"
                          style={{ background: N200, color: N500 }}
                        >
                          {showApiKey ? "Hide" : "Show"}
                        </button>
                      </div>
                      <p className="mt-1 text-[10px]" style={{ color: N400 }}>
                        Leave blank to use the server's default OpenAI key. Once saved, the key is stored securely and cannot be viewed again.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Base URL — for Ollama */}
              {effectiveProvider === "ollama" && (
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: VDK }}>
                    Ollama Base URL
                  </label>
                  <input
                    type="text"
                    value={effectiveBaseUrl}
                    onChange={e => setAiBaseUrl(e.target.value)}
                    className="w-full rounded-lg px-3 py-2 text-sm focus:outline-none font-mono"
                    style={{ border: `1.5px solid ${N200}`, color: VDK }}
                    placeholder="http://localhost:11434/v1"
                    data-testid="ra-input-ai-base-url"
                  />
                  <div className="text-[10px] mt-1" style={{ color: N400 }}>
                    Ollama must be running and accessible from this server. Each company can point to a different local model — the more reports uploaded, the more context the model has.
                  </div>
                </div>
              )}
            </div>

            {/* System prompt override */}
            <div>
              <label className="block text-sm font-semibold mb-1" style={{ color: VDK }}>
                System prompt override
                <span className="ml-1 text-[10px] font-normal" style={{ color: N400 }}>(optional — overrides tier templates)</span>
              </label>
              <textarea
                rows={3}
                value={effectivePrompt}
                onChange={e => setPromptOverride(e.target.value)}
                className="w-full rounded-lg px-3 py-2 text-xs focus:outline-none resize-none"
                style={{ border: `1.5px solid ${N200}`, color: VDK }}
                placeholder="Leave blank to use the adaptive tier templates…"
                data-testid="ra-input-prompt-override"
              />
            </div>

            {/* Actions */}
            <div className="flex items-center gap-3 pt-1">
              <button
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold text-white"
                style={{ background: VIO, opacity: saveMutation.isPending ? 0.6 : 1 }}
                data-testid="ra-save-settings"
              >
                {saveMutation.isPending ? "Saving…" : "Save settings"}
              </button>
              <button
                onClick={() => resetMutation.mutate()}
                disabled={resetMutation.isPending}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: "#F5F5F5", color: N500, border: `1px solid ${N200}` }}
                data-testid="ra-reset-tokens"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset tokens
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Single prompt template row (hooks safe — each key is its own component) ── */
function PromptTemplateRow({
  promptKey,
  label,
  desc,
  isLast,
  isOpen,
  onToggle,
}: {
  promptKey: string;
  label: string;
  desc: string;
  isLast: boolean;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [draft, setDraft] = useState<string | null>(null);

  const { data, isLoading } = useQuery<PromptTemplate>({
    queryKey: ["/api/admin/ra/prompts", promptKey],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/prompts/${promptKey}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  const effectiveDraft = draft ?? data?.body ?? "";
  const isDirty = draft !== null && draft !== data?.body;

  const saveMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PUT", `/api/admin/ra/prompts/${promptKey}`, { body: effectiveDraft });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/prompts", promptKey] });
      setDraft(null);
      toast({ title: "Saved", description: "Prompt template updated." });
    },
    onError: () => toast({ title: "Error", description: "Failed to save template.", variant: "destructive" }),
  });

  return (
    <div style={!isLast ? { borderBottom: `1px solid ${N200}` } : {}}>
      <button
        className="w-full px-6 py-4 flex items-center justify-between text-left"
        onClick={onToggle}
        data-testid={`ra-prompt-expand-${promptKey}`}
      >
        <div>
          <div className="text-sm font-semibold" style={{ color: VDK }}>{label}</div>
          <div className="text-xs" style={{ color: N500 }}>{desc}</div>
        </div>
        <div className="flex items-center gap-2">
          {isDirty && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: AMBER_LT, color: AMBER_DK }}>
              unsaved
            </span>
          )}
          {isOpen ? <ChevronUp className="w-4 h-4" style={{ color: N400 }} /> : <ChevronDown className="w-4 h-4" style={{ color: N400 }} />}
        </div>
      </button>
      {isOpen && (
        <div className="px-6 pb-5">
          {isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <>
              <textarea
                rows={4}
                value={effectiveDraft}
                onChange={e => setDraft(e.target.value)}
                className="w-full rounded-xl px-4 py-3 text-xs focus:outline-none resize-none"
                style={{ background: "#F5F5F5", border: `1.5px solid ${N200}`, color: VDK }}
                placeholder="Enter template text…"
                data-testid={`ra-prompt-body-${promptKey}`}
              />
              <div className="flex gap-2 mt-2">
                <button
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending || !isDirty}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold text-white"
                  style={{ background: VIO, opacity: !isDirty ? 0.4 : 1 }}
                  data-testid={`ra-prompt-save-${promptKey}`}
                >
                  <Check className="w-3 h-3" /> Save
                </button>
                {isDirty && (
                  <button
                    onClick={() => setDraft(null)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                    style={{ background: "#F5F5F5", color: N500, border: `1px solid ${N200}` }}
                  >
                    Discard
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Prompt template editor ──────────────────────────────────── */
function PromptTemplateEditor() {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div className="portal-card overflow-hidden">
      <div className="px-6 py-4" style={{ borderBottom: `1px solid ${N200}` }}>
        <div className="text-sm font-semibold" style={{ color: VDK }}>Adaptive Prompt Templates</div>
        <div className="text-xs mt-0.5" style={{ color: N500 }}>
          These templates provide the opening framing for RA responses based on a company's study count.
          A company's system prompt override takes priority over these.
        </div>
      </div>
      {PROMPT_KEYS.map(({ key, label, desc }, i) => (
        <PromptTemplateRow
          key={key}
          promptKey={key}
          label={label}
          desc={desc}
          isLast={i === PROMPT_KEYS.length - 1}
          isOpen={expanded === key}
          onToggle={() => setExpanded(expanded === key ? null : key)}
        />
      ))}
    </div>
  );
}

/* ── Usage bar chart ─────────────────────────────────────────── */
interface ChartRow {
  name: string;
  pct: number;
  tokensUsed: number;
  budget: number;
}

function barColor(pct: number) {
  if (pct >= 100) return CORAL;
  if (pct >= 80)  return AMBER_DK;
  return SUCCESS;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ value: number; payload: ChartRow }>;
}

function UsageTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const pct = d.pct;
  return (
    <div
      className="rounded-xl px-4 py-3 text-xs shadow-lg"
      style={{ background: "#fff", border: `1px solid ${N200}`, color: VDK, minWidth: 160 }}
    >
      <div className="font-semibold mb-1">{d.name}</div>
      <div style={{ color: barColor(pct) }} className="font-bold text-sm">{pct}% used</div>
      <div style={{ color: N500 }} className="mt-0.5">
        {d.tokensUsed.toLocaleString()} / {d.budget.toLocaleString()} tokens
      </div>
    </div>
  );
}

type TierFilter = "all" | "warning" | "critical";

function UsageBarChart({ rows }: { rows: ChartRow[] }) {
  const [open, setOpen] = useState(true);
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState<TierFilter>("all");

  if (rows.length === 0) return null;

  const filtered = rows.filter(r => {
    const nameMatch = r.name.toLowerCase().includes(search.toLowerCase());
    const tierMatch =
      tier === "all"      ? true :
      tier === "warning"  ? r.pct >= 80 && r.pct < 100 :
                            r.pct >= 100;
    return nameMatch && tierMatch;
  });

  const TIER_OPTS: { key: TierFilter; label: string; activeColor: string }[] = [
    { key: "all",      label: "All",               activeColor: VIO     },
    { key: "warning",  label: "At risk (≥80%)",    activeColor: AMBER_DK },
    { key: "critical", label: "Over budget (≥100%)", activeColor: CORAL  },
  ];

  return (
    <div className="portal-card overflow-hidden" data-testid="ra-usage-chart">
      {/* ── Collapsible header ── */}
      <button
        type="button"
        className="w-full text-left px-6 py-4 flex items-start gap-2 hover-elevate"
        style={{ borderBottom: open ? `1px solid ${N200}` : undefined }}
        onClick={() => setOpen(v => !v)}
        data-testid="button-toggle-budget-overview"
      >
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold" style={{ color: VDK }}>Token Budget Overview</div>
          {open && (
            <div className="text-xs mt-0.5 flex items-center gap-4 flex-wrap" style={{ color: N500 }}>
              <span>Usage as a percentage of monthly token budget per company.</span>
              <span className="flex items-center gap-3 ml-auto shrink-0">
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: SUCCESS }} />
                  &lt;80%
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: AMBER_DK }} />
                  80–99%
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: CORAL }} />
                  ≥100%
                </span>
              </span>
            </div>
          )}
        </div>
        {open
          ? <ChevronUp className="w-4 h-4 shrink-0 mt-0.5" style={{ color: N400 }} />
          : <ChevronDown className="w-4 h-4 shrink-0 mt-0.5" style={{ color: N400 }} />
        }
      </button>

      {open && (
        <>
          {/* ── Filter bar ── */}
          <div
            className="px-4 py-2.5 flex items-center gap-2 flex-wrap"
            style={{ borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}
            onClick={e => e.stopPropagation()}
          >
            <div className="relative" style={{ minWidth: 160, flex: "1 1 160px" }}>
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none" style={{ color: N400 }} />
              <input
                type="text"
                className="w-full h-7 pl-8 pr-3 text-xs rounded-md border outline-none focus:ring-1"
                style={{ borderColor: N200, color: VDK, background: "#fff" }}
                placeholder="Search companies…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                data-testid="input-budget-search"
              />
            </div>
            <div className="flex items-center gap-1 shrink-0 flex-wrap">
              {TIER_OPTS.map(({ key, label, activeColor }) => {
                const active = tier === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTier(key)}
                    className="px-2.5 py-1 text-[11px] rounded-md border transition-colors"
                    style={{
                      background:   active ? activeColor : "#fff",
                      color:        active ? "#fff" : N500,
                      borderColor:  active ? activeColor : N200,
                    }}
                    data-testid={`button-budget-tier-${key}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── Chart or empty state ── */}
          {filtered.length > 0 ? (
            <div className="px-4 py-5" style={{ height: Math.max(180, filtered.length * 44 + 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={filtered}
                  layout="vertical"
                  margin={{ top: 0, right: 24, bottom: 0, left: 8 }}
                  barCategoryGap="30%"
                >
                  <CartesianGrid horizontal={false} strokeDasharray="3 3" stroke={N200} />
                  <XAxis
                    type="number"
                    domain={[0, Math.max(100, ...filtered.map(r => r.pct))]}
                    tickFormatter={v => `${v}%`}
                    tick={{ fontSize: 10, fill: N400 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    tick={{ fontSize: 11, fill: VDK }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<UsageTooltip />} cursor={{ fill: `${N200}55` }} />
                  <ReferenceLine x={80} stroke={AMBER_DK} strokeDasharray="4 3" strokeWidth={1.5} />
                  <ReferenceLine x={100} stroke={CORAL} strokeDasharray="4 3" strokeWidth={1.5} />
                  <Bar dataKey="pct" radius={[0, 4, 4, 0]} maxBarSize={24}>
                    {filtered.map((entry, i) => (
                      <Cell key={`cell-${i}`} fill={barColor(entry.pct)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-10 text-center text-xs" style={{ color: N400 }}>
              No companies match the current filter.
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ── Main AdminRA component ─────────────────────────────────── */
export default function AdminRA() {
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [viewingCompanyId, setViewingCompanyId] = useState<string | null>(null);
  const [analyticsCompanyId, setAnalyticsCompanyId] = useState<string | null>(null);

  const { data: allSettings = [], isLoading: settingsLoading } = useQuery<RaSettings[]>({
    queryKey: ["/api/admin/ra/settings"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ra/settings", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  const { data: companies = [] } = useQuery<Company[]>({
    queryKey: ["/api/admin/companies"],
    queryFn: async () => {
      const res = await fetch("/api/admin/companies", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  const companyMap = new Map(companies.map(c => [c.id, c.name]));
  const settingsMap = new Map(allSettings.filter(s => s.companyId).map(s => [s.companyId!, s]));
  const globalSettings = allSettings.find(s => !s.companyId) ?? null;

  // Compute human-readable global provider/model for table + drawers — no hardcoded fallbacks
  const PROV_DISPLAY: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", ollama: "Ollama" };
  const globalProviderShort = globalSettings?.aiProvider
    ? (PROV_DISPLAY[globalSettings.aiProvider] ?? globalSettings.aiProvider)
    : "env default";

  const editingCompanyName = editingCompanyId === "_global"
    ? "Global Defaults"
    : editingCompanyId
      ? (companyMap.get(editingCompanyId) ?? "Company")
      : "";

  const viewingCompanyName   = viewingCompanyId   ? (companyMap.get(viewingCompanyId)   ?? "Company") : "";
  const analyticsCompanyName = analyticsCompanyId ? (companyMap.get(analyticsCompanyId) ?? "Company") : "";
  const analyticsSettings    = analyticsCompanyId ? (settingsMap.get(analyticsCompanyId) ?? null) : null;

  // Merged rows: global first, then one row per company
  type TableRow = { key: string; label: string; isGlobal: boolean; settings: RaSettings | null };
  const tableRows: TableRow[] = [
    { key: "_global", label: "Global Defaults", isGlobal: true, settings: globalSettings },
    ...companies.map(c => ({
      key: c.id,
      label: c.name,
      isGlobal: false,
      settings: settingsMap.get(c.id) ?? null,
    })),
  ];

  // Chart data: company rows that have settings (fall back to global budget if no per-company setting)
  const chartRows: ChartRow[] = companies.map(c => {
    const s = settingsMap.get(c.id) ?? globalSettings;
    const budget = s?.monthlyTokenBudget ?? 0;
    const used = s?.tokensUsed ?? 0;
    const pct = budget > 0 ? Math.round((used / budget) * 100) : 0;
    return { name: c.name, pct, tokensUsed: used, budget };
  }).filter(r => r.budget > 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
          style={{ background: `${CORAL}15` }}
        >
          <Brain className="w-5 h-5" style={{ color: CORAL }} />
        </div>
        <div>
          <div className="text-lg font-semibold" style={{ color: VDK }}>Ask Innovatr</div>
          <div className="text-xs" style={{ color: N500 }}>Manage per-company settings, token budgets, and system prompt templates.</div>
        </div>
      </div>

      {/* Usage bar chart */}
      {!settingsLoading && <UsageBarChart rows={chartRows} />}

      {/* Usage table */}
      <div className="portal-card overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${N200}` }}>
          <div className="text-sm font-semibold" style={{ color: VDK }}>Company Usage</div>
          <div className="text-xs" style={{ color: N400 }}>{companies.length} {companies.length === 1 ? "company" : "companies"}</div>
        </div>

        {settingsLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}>
                <th className="px-6 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Company</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Tier</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Status</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Messages</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Last Active</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Declined</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Est. Spend</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Queries</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Tokens</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Reset</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, i) => {
                const s = row.settings;
                const tokenPct = s && s.monthlyTokenBudget > 0 ? Math.round((s.tokensUsed / s.monthlyTokenBudget) * 100) : 0;
                const queryPct = s && s.monthlyQueryBudget > 0 ? Math.round(((s.queriesUsed ?? 0) / s.monthlyQueryBudget) * 100) : 0;
                const queriesRemaining = s && s.monthlyQueryBudget > 0 ? Math.max(0, s.monthlyQueryBudget - (s.queriesUsed ?? 0)) : null;
                const resetDate = s?.budgetResetAt
                  ? new Date(s.budgetResetAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
                  : "—";
                const isGlobalRow = row.isGlobal;
                return (
                  <tr
                    key={row.key}
                    onClick={() => { if (!isGlobalRow) setViewingCompanyId(row.key); }}
                    style={{
                      borderBottom: i < tableRows.length - 1 ? `1px solid ${N200}` : undefined,
                      background: isGlobalRow ? "#FAFBFF" : undefined,
                      cursor: isGlobalRow ? undefined : "pointer",
                    }}
                    className={isGlobalRow ? undefined : "hover-elevate"}
                    data-testid={`ra-row-${row.key}`}
                  >
                    {/* Company name + AI provider */}
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="text-sm font-medium" style={{ color: VDK }}>{row.label}</div>
                        {isGlobalRow && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ background: VIO_LT, color: VIO }}>GLOBAL</span>
                        )}
                      </div>
                      {isGlobalRow ? (
                        <div className="text-[10px] mt-0.5 font-medium" style={{ color: VIO }}>
                          {globalSettings?.aiProvider
                            ? `${PROV_DISPLAY[globalSettings.aiProvider] ?? globalSettings.aiProvider}${globalSettings.aiModel ? ` · ${globalSettings.aiModel}` : ""}`
                            : "Using env defaults — click Edit to set Claude / OpenAI"}
                          {globalSettings?.hasApiKey && <span style={{ color: N400 }}> · custom key</span>}
                        </div>
                      ) : s?.aiProvider ? (
                        <div className="text-[10px] mt-0.5 font-semibold" style={{ color: CORAL }}>
                          {PROV_DISPLAY[s.aiProvider] ?? s.aiProvider}{s.aiModel ? ` · ${s.aiModel}` : ""}
                          {s.hasApiKey && <span style={{ color: N400 }}> · custom key</span>}
                        </div>
                      ) : (
                        <div className="text-[10px] mt-0.5" style={{ color: N400 }}>
                          {s ? `Using global: ${globalProviderShort}` : `No config · global: ${globalProviderShort}`}
                        </div>
                      )}
                      {s?.systemPromptOverride && (
                        <div className="text-[10px] mt-0.5" style={{ color: N400 }}>Custom prompt active</div>
                      )}
                    </td>

                    {/* Tier badge */}
                    <td className="px-4 py-4">
                      {!isGlobalRow && s?.raTier ? (
                        <span
                          className="text-[9px] font-bold px-2 py-1 rounded-full whitespace-nowrap"
                          style={{ background: `${VIO}18`, color: VIO }}
                          data-testid={`ra-tier-${row.key}`}
                        >
                          {s.raTier}
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: N400 }}>—</span>
                      )}
                    </td>

                    {/* Status */}
                    <td className="px-4 py-4">
                      <span
                        className="text-[10px] font-bold px-2 py-1 rounded-full"
                        style={{
                          background: (s?.isEnabled ?? true) ? SUC_LT : "#F5F5F5",
                          color: (s?.isEnabled ?? true) ? SUCCESS : N400,
                        }}
                        data-testid={`ra-status-${row.key}`}
                      >
                        {(s?.isEnabled ?? true) ? "Enabled" : "Disabled"}
                      </span>
                    </td>

                    {/* Messages */}
                    <td className="px-4 py-4">
                      {isGlobalRow ? <span className="text-xs" style={{ color: N400 }}>—</span>
                        : <MsgStatsCell companyId={row.key} field="messages" />}
                    </td>

                    {/* Last Active */}
                    <td className="px-4 py-4">
                      {isGlobalRow ? <span className="text-xs" style={{ color: N400 }}>—</span>
                        : <MsgStatsCell companyId={row.key} field="lastActive" />}
                    </td>

                    {/* Declined */}
                    <td className="px-4 py-4">
                      {isGlobalRow ? <span className="text-xs" style={{ color: N400 }}>—</span>
                        : <MsgStatsCell companyId={row.key} field="declined" />}
                    </td>

                    {/* Est. Spend */}
                    <td className="px-4 py-4">
                      {isGlobalRow ? <span className="text-xs" style={{ color: N400 }}>—</span>
                        : <MsgStatsCell companyId={row.key} field="spend" />}
                    </td>

                    {/* Queries used / remaining */}
                    <td className="px-4 py-4">
                      {isGlobalRow || !s ? (
                        <span className="text-xs" style={{ color: N400 }}>—</span>
                      ) : s.monthlyQueryBudget > 0 ? (
                        <>
                          <div className="flex items-center gap-1.5">
                            <div className="w-14 h-1.5 rounded-full overflow-hidden" style={{ background: N200 }}>
                              <div className="h-full rounded-full" style={{ width: `${Math.min(queryPct, 100)}%`, background: usageColor(queryPct) }} />
                            </div>
                            <span className="text-[10px] font-semibold" style={{ color: usageColor(queryPct) }}>{queryPct}%</span>
                          </div>
                          <div className="text-[10px] mt-0.5" style={{ color: N400 }}>
                            {(s.queriesUsed ?? 0).toLocaleString()} used ·{" "}
                            <span style={{ color: queriesRemaining === 0 ? CORAL : N500, fontWeight: queriesRemaining === 0 ? 700 : 400 }}>
                              {queriesRemaining} left
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="text-xs" style={{ color: VDK }}>{(s.queriesUsed ?? 0).toLocaleString()} used</div>
                      )}
                    </td>

                    {/* Token usage */}
                    <td className="px-4 py-4">
                      {s ? (
                        <>
                          <div className="flex items-center gap-1.5">
                            <div className="w-14 h-1.5 rounded-full overflow-hidden" style={{ background: N200 }}>
                              <div className="h-full rounded-full" style={{ width: `${Math.min(tokenPct, 100)}%`, background: usageColor(tokenPct) }} />
                            </div>
                            <span className="text-[10px] font-semibold" style={{ color: usageColor(tokenPct) }}>{tokenPct}%</span>
                          </div>
                          <div className="text-[10px] mt-0.5" style={{ color: N400 }}>
                            {s.tokensUsed.toLocaleString()} / {s.monthlyTokenBudget.toLocaleString()}
                          </div>
                        </>
                      ) : (
                        <span className="text-xs" style={{ color: N400 }}>—</span>
                      )}
                    </td>

                    {/* Reset date */}
                    <td className="px-4 py-4">
                      <span className="text-xs" style={{ color: N500 }}>{s ? resetDate : "—"}</span>
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-4" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {!isGlobalRow && (
                          <>
                            <button
                              onClick={() => setAnalyticsCompanyId(row.key)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                              style={{ background: `${CORAL}12`, color: CORAL, border: `1px solid ${CORAL}25` }}
                              data-testid={`ra-analytics-${row.key}`}
                            >
                              <BarChart2 className="w-3 h-3" /> Analytics
                            </button>
                            <button
                              onClick={() => setViewingCompanyId(row.key)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                              style={{ background: "#EEF2FF", color: "#4F46E5", border: `1px solid #C7D2FE` }}
                              data-testid={`ra-view-conversations-${row.key}`}
                            >
                              <MessageSquare className="w-3 h-3" /> Chats
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => setEditingCompanyId(row.key)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                          style={{ background: VIO_LT, color: VIO, border: `1px solid rgba(85,102,238,0.15)` }}
                          data-testid={`ra-edit-${row.key}`}
                        >
                          <Edit2 className="w-3 h-3" /> Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Prompt template editor */}
      <PromptTemplateEditor />

      {/* Error log */}
      <ErrorLog />

      {/* Notification log */}
      <NotificationLog />

      {/* Edit drawer */}
      {editingCompanyId && (
        <EditDrawer
          companyId={editingCompanyId}
          companyName={editingCompanyName}
          companyIndustry={editingCompanyId !== "_global" ? (companies.find(c => c.id === editingCompanyId)?.industry ?? null) : null}
          onClose={() => setEditingCompanyId(null)}
        />
      )}

      {/* Conversation viewer */}
      {viewingCompanyId && (
        <ConversationPanel
          companyId={viewingCompanyId}
          companyName={viewingCompanyName}
          onClose={() => setViewingCompanyId(null)}
        />
      )}

      {/* Analytics panel */}
      {analyticsCompanyId && (
        <AnalyticsPanel
          companyId={analyticsCompanyId}
          companyName={analyticsCompanyName}
          settings={analyticsSettings}
          onClose={() => setAnalyticsCompanyId(null)}
        />
      )}
    </div>
  );
}

/* ── Analytics Panel interfaces ─────────────────────────────── */
interface RaAnalyticsUser {
  userId: string;
  email: string | null;
  displayName: string | null;
  threadCount: number;
  messageCount: number;
  inputTokens: number;
  outputTokens: number;
  estimatedSpendUsd: number;
  lastActiveAt: string | null;
}

interface RaAnalyticsThread {
  threadId: string;
  title: string | null;
  userId: string;
  userEmail: string | null;
  sources: string;
  messageCount: number;
  inputTokens: number;
  outputTokens: number;
  estimatedSpendUsd: number;
  createdAt: string;
  updatedAt: string;
}

interface RaAnalyticsData {
  users: RaAnalyticsUser[];
  threads: RaAnalyticsThread[];
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

function fmtSpend(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.001) return `$${usd.toFixed(5)}`;
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

function statColor(spend: number) {
  if (spend > 5) return CORAL;
  if (spend > 1) return AMBER_DK;
  return SUCCESS;
}

/* ── Analytics Panel ─────────────────────────────────────────── */
function AnalyticsPanel({
  companyId,
  companyName,
  settings,
  onClose,
}: {
  companyId: string;
  companyName: string;
  settings: RaSettings | null;
  onClose: () => void;
}) {
  const [view, setView] = useState<"users" | "threads">("users");

  const { data, isLoading } = useQuery<RaAnalyticsData>({
    queryKey: ["/api/admin/ra/analytics", companyId],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/analytics/${companyId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    staleTime: 60_000,
  });

  const totalInputTokens  = data?.threads.reduce((s, t) => s + t.inputTokens, 0) ?? 0;
  const totalOutputTokens = data?.threads.reduce((s, t) => s + t.outputTokens, 0) ?? 0;
  const totalSpend        = data?.threads.reduce((s, t) => s + t.estimatedSpendUsd, 0) ?? 0;
  const totalMsgs         = data?.threads.reduce((s, t) => s + t.messageCount, 0) ?? 0;

  const queriesUsed      = settings?.queriesUsed ?? 0;
  const queryBudget      = settings?.monthlyQueryBudget ?? 0;
  const queriesRemaining = queryBudget > 0 ? Math.max(0, queryBudget - queriesUsed) : null;
  const queryPct         = queryBudget > 0 ? Math.min(100, Math.round((queriesUsed / queryBudget) * 100)) : 0;
  const tokensUsed       = settings?.tokensUsed ?? 0;
  const tokenBudget      = settings?.monthlyTokenBudget ?? 0;
  const tokenPct         = tokenBudget > 0 ? Math.min(100, Math.round((tokensUsed / tokenBudget) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ background: "rgba(0,0,0,0.35)" }}
    >
      <div
        className="ml-auto flex flex-col h-full w-full sm:max-w-[640px] overflow-hidden"
        style={{ background: "#fff", boxShadow: "-4px 0 32px rgba(0,0,0,0.14)" }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 flex-shrink-0" style={{ borderBottom: `1px solid ${N200}` }}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: `${VIO}15` }}>
              <BarChart2 className="w-4 h-4" style={{ color: VIO }} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate" style={{ color: VDK }}>Usage Analytics — {companyName}</div>
              <div className="text-[10px]" style={{ color: N400 }}>Per-user · per-conversation · token costs</div>
            </div>
          </div>
          <button onClick={onClose} data-testid="ra-analytics-close">
            <X className="w-5 h-5" style={{ color: N400 }} />
          </button>
        </div>

        {/* Summary cards */}
        <div className="flex-shrink-0 px-4 pt-4 pb-3 grid grid-cols-2 gap-2.5" style={{ borderBottom: `1px solid ${N200}` }}>
          {/* Query budget */}
          <div className="rounded-xl p-3 space-y-1" style={{ background: "#F8F7FF", border: `1px solid ${VIO}22` }}>
            <div className="flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" style={{ color: VIO }} />
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: VIO }}>Queries This Month</span>
            </div>
            {queryBudget > 0 ? (
              <>
                <div className="text-xl font-bold" style={{ color: VDK }}>{queriesUsed.toLocaleString()}</div>
                <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: N200 }}>
                  <div className="h-full rounded-full" style={{ width: `${queryPct}%`, background: usageColor(queryPct) }} />
                </div>
                <div className="text-[10px]" style={{ color: N400 }}>
                  <span style={{ color: usageColor(queryPct), fontWeight: 600 }}>{queriesRemaining ?? "?"} remaining</span>
                  {" · "}of {queryBudget.toLocaleString()} budget
                </div>
              </>
            ) : (
              <div className="text-xl font-bold" style={{ color: VDK }}>{queriesUsed.toLocaleString()}</div>
            )}
          </div>

          {/* Token budget */}
          <div className="rounded-xl p-3 space-y-1" style={{ background: "#FFF8F6", border: `1px solid ${CORAL}22` }}>
            <div className="flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" style={{ color: CORAL }} />
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: CORAL }}>Tokens This Month</span>
            </div>
            <div className="text-xl font-bold" style={{ color: VDK }}>{fmtTokens(tokensUsed)}</div>
            {tokenBudget > 0 && (
              <>
                <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ background: N200 }}>
                  <div className="h-full rounded-full" style={{ width: `${tokenPct}%`, background: usageColor(tokenPct) }} />
                </div>
                <div className="text-[10px]" style={{ color: N400 }}>
                  {tokenPct}% of {fmtTokens(tokenBudget)} budget
                </div>
              </>
            )}
          </div>

          {/* Input / Output token split */}
          <div className="rounded-xl p-3 space-y-1" style={{ background: "#F5F5F5" }}>
            <div className="flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5" style={{ color: N400 }} />
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: N500 }}>Token Breakdown</span>
            </div>
            <div className="text-sm" style={{ color: VDK }}>
              <span className="font-bold">{fmtTokens(totalInputTokens)}</span>
              <span className="text-[10px] ml-1" style={{ color: N400 }}>in</span>
              <span className="mx-1.5" style={{ color: N200 }}>·</span>
              <span className="font-bold">{fmtTokens(totalOutputTokens)}</span>
              <span className="text-[10px] ml-1" style={{ color: N400 }}>out</span>
            </div>
            <div className="text-[10px]" style={{ color: N400 }}>{totalMsgs} total messages</div>
          </div>

          {/* Est. spend */}
          <div className="rounded-xl p-3 space-y-1" style={{ background: "#F5F5F5" }}>
            <div className="flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5" style={{ color: N400 }} />
              <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: N500 }}>Est. Spend (All Time)</span>
            </div>
            <div className="text-xl font-bold" style={{ color: statColor(totalSpend) }}>{fmtSpend(totalSpend)}</div>
            <div className="text-[10px]" style={{ color: N400 }}>{data?.threads.length ?? 0} conversations · {data?.users.length ?? 0} users</div>
          </div>
        </div>

        {/* Tab bar */}
        <div className="flex px-4 pt-3 pb-0 gap-1 flex-shrink-0" style={{ borderBottom: `1px solid ${N200}` }}>
          {[
            { key: "users" as const, label: "By User", icon: <Users className="w-3 h-3" />, count: data?.users.length },
            { key: "threads" as const, label: "By Conversation", icon: <MessageSquare className="w-3 h-3" />, count: data?.threads.length },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => setView(t.key)}
              className="flex items-center gap-1.5 px-3 py-2 text-[11px] font-semibold rounded-t-lg"
              style={{
                background: view === t.key ? "#fff" : "transparent",
                color: view === t.key ? VIO : N400,
                borderBottom: view === t.key ? `2px solid ${VIO}` : "2px solid transparent",
                marginBottom: -1,
              }}
              data-testid={`ra-analytics-tab-${t.key}`}
            >
              {t.icon}
              {t.label}
              {t.count != null && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: VIO_LT, color: VIO }}>
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : view === "users" ? (
            /* Per-user table */
            data?.users.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-16 gap-3">
                <Users className="w-8 h-8" style={{ color: N200 }} />
                <p className="text-sm" style={{ color: N400 }}>No user activity recorded yet.</p>
              </div>
            ) : (
              <div>
                {/* Column headers */}
                <div className="grid px-4 py-2" style={{ gridTemplateColumns: "1fr 60px 60px 72px 60px", borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}>
                  {["User", "Threads", "Msgs", "Tokens", "Spend"].map(h => (
                    <div key={h} className="text-[9px] font-bold uppercase tracking-widest" style={{ color: N400 }}>{h}</div>
                  ))}
                </div>
                {data!.users.map((u, i) => {
                  const label = u.displayName || (u.email ? u.email.split("@")[0] : u.userId.slice(0, 8) + "…");
                  const email = u.email ?? u.userId.slice(0, 16) + "…";
                  const daysSince = u.lastActiveAt
                    ? Math.floor((Date.now() - new Date(u.lastActiveAt).getTime()) / 86400000)
                    : null;
                  const lastStr = daysSince === null ? "—" : daysSince === 0 ? "Today" : daysSince === 1 ? "Yesterday" : `${daysSince}d ago`;
                  return (
                    <div
                      key={u.userId}
                      className="grid items-center px-4 py-3"
                      style={{
                        gridTemplateColumns: "1fr 60px 60px 72px 60px",
                        borderBottom: i < data!.users.length - 1 ? `1px solid ${N200}` : undefined,
                      }}
                      data-testid={`ra-analytics-user-${u.userId}`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1.5">
                          <div className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: `${VIO}15` }}>
                            <User className="w-3 h-3" style={{ color: VIO }} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate" style={{ color: VDK }}>{label}</div>
                            <div className="text-[10px] truncate" style={{ color: N400 }}>{email} · {lastStr}</div>
                          </div>
                        </div>
                      </div>
                      <div className="text-xs font-medium" style={{ color: VDK }}>{u.threadCount}</div>
                      <div className="text-xs" style={{ color: N500 }}>{u.messageCount}</div>
                      <div>
                        <div className="text-xs font-medium" style={{ color: VDK }}>{fmtTokens(u.inputTokens + u.outputTokens)}</div>
                        <div className="text-[9px]" style={{ color: N400 }}>
                          {fmtTokens(u.inputTokens)} in · {fmtTokens(u.outputTokens)} out
                        </div>
                      </div>
                      <div className="text-xs font-semibold" style={{ color: statColor(u.estimatedSpendUsd) }}>
                        {fmtSpend(u.estimatedSpendUsd)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Per-thread table */
            data?.threads.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-16 gap-3">
                <MessageSquare className="w-8 h-8" style={{ color: N200 }} />
                <p className="text-sm" style={{ color: N400 }}>No conversations recorded yet.</p>
              </div>
            ) : (
              <div>
                {/* Column headers */}
                <div className="grid px-4 py-2" style={{ gridTemplateColumns: "1fr 48px 72px 64px", borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}>
                  {["Conversation", "Msgs", "Tokens", "Spend"].map(h => (
                    <div key={h} className="text-[9px] font-bold uppercase tracking-widest" style={{ color: N400 }}>{h}</div>
                  ))}
                </div>
                {data!.threads.map((t, i) => {
                  const dateStr = new Date(t.updatedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
                  const userLabel = t.userEmail ? t.userEmail.split("@")[0] : t.userId.slice(0, 8) + "…";
                  const srcLabel = SOURCE_LABELS[t.sources] ?? t.sources;
                  return (
                    <div
                      key={t.threadId}
                      className="grid items-center px-4 py-3"
                      style={{
                        gridTemplateColumns: "1fr 48px 72px 64px",
                        borderBottom: i < data!.threads.length - 1 ? `1px solid ${N200}` : undefined,
                      }}
                      data-testid={`ra-analytics-thread-${t.threadId}`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-xs font-medium truncate" style={{ color: VDK }}>{t.title || "Untitled"}</div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ background: VIO_LT, color: VIO }}>{srcLabel}</span>
                          <span className="text-[10px]" style={{ color: N400 }}>{userLabel} · {dateStr}</span>
                        </div>
                      </div>
                      <div className="text-xs font-medium" style={{ color: VDK }}>{t.messageCount}</div>
                      <div>
                        <div className="text-xs font-medium" style={{ color: VDK }}>{fmtTokens(t.inputTokens + t.outputTokens)}</div>
                        <div className="text-[9px]" style={{ color: N400 }}>
                          {fmtTokens(t.inputTokens)} in · {fmtTokens(t.outputTokens)} out
                        </div>
                      </div>
                      <div className="text-xs font-semibold" style={{ color: statColor(t.estimatedSpendUsd) }}>
                        {fmtSpend(t.estimatedSpendUsd)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

/* ── ASK error log ───────────────────────────────────────────── */
function ErrorLog() {
  const { data: errors = [], isLoading, refetch, isFetching } = useQuery<RaErrorEntry[]>({
    queryKey: ["/api/admin/ra/errors"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ra/errors", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
    staleTime: 30_000,
  });

  const SOURCE_LABEL: Record<string, string> = {
    ask_innovatr: "Ask Innovatr",
    research_assistant: "Research Assistant",
  };

  function severityColor(statusCode: number) {
    if (statusCode === 404) return "#B45309"; // amber
    if (statusCode === 401 || statusCode === 403) return "#DC2626"; // red
    if (statusCode === 429) return AMBER_DK;
    if (statusCode >= 500) return CORAL;
    return N500;
  }

  return (
    <div className="portal-card overflow-hidden">
      <div className="px-6 py-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${N200}` }}>
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" style={{ color: CORAL }} />
          <div>
            <div className="text-sm font-semibold" style={{ color: VDK }}>Error Log</div>
            <div className="text-xs" style={{ color: N500 }}>Last 100 ASK errors (in-memory, cleared on server restart).</div>
          </div>
          {errors.length > 0 && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full ml-1" style={{ background: "#FEE2E2", color: "#DC2626" }}>
              {errors.length}
            </span>
          )}
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
          style={{ background: VIO_LT, color: VIO, border: `1px solid ${VIO}22` }}
          data-testid="ra-error-log-refresh"
        >
          <RotateCcw className={`w-3 h-3 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>
      {isLoading ? (
        <div className="p-6 space-y-3">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : errors.length === 0 ? (
        <div className="px-6 py-8 text-center">
          <div className="text-sm" style={{ color: N400 }}>No errors recorded yet.</div>
          <div className="text-xs mt-1" style={{ color: N400 }}>Errors appear here automatically when the AI fails to respond.</div>
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}>
              <th className="px-6 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>When</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Source</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Company</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Status</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Error</th>
            </tr>
          </thead>
          <tbody>
            {errors.map((entry, i) => (
              <tr
                key={entry.id}
                style={i < errors.length - 1 ? { borderBottom: `1px solid ${N200}` } : {}}
                data-testid={`ra-error-row-${i}`}
              >
                <td className="px-6 py-3 whitespace-nowrap">
                  <div className="text-xs" style={{ color: VDK }}>
                    {new Date(entry.timestamp).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
                  </div>
                  <div className="text-[10px]" style={{ color: N400 }}>
                    {new Date(entry.timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: VIO_LT, color: VIO }}>
                    {SOURCE_LABEL[entry.source] ?? entry.source}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className="text-xs" style={{ color: entry.companyId ? VDK : N400 }}>
                    {entry.companyId ?? "—"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {entry.statusCode > 0 ? (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ background: "#FEE2E2", color: severityColor(entry.statusCode) }}>
                      {entry.statusCode}
                    </span>
                  ) : (
                    <span className="text-xs" style={{ color: N400 }}>—</span>
                  )}
                </td>
                <td className="px-4 py-3 max-w-xs">
                  <span className="text-xs leading-relaxed" style={{ color: N500 }}>
                    {entry.rawMessage.length > 120 ? entry.rawMessage.slice(0, 117) + "…" : entry.rawMessage}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ── Budget alert notification log ──────────────────────────── */
function NotificationLog() {
  const { data: log = [], isLoading } = useQuery<RaNotificationLog[]>({
    queryKey: ["/api/admin/ra/notification-log"],
    queryFn: async () => {
      const res = await fetch("/api/admin/ra/notification-log", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  return (
    <div className="portal-card overflow-hidden">
      <div className="px-6 py-4 flex items-center gap-2" style={{ borderBottom: `1px solid ${N200}` }}>
        <Bell className="w-4 h-4" style={{ color: AMBER_DK }} />
        <div>
          <div className="text-sm font-semibold" style={{ color: VDK }}>Budget Alert Log</div>
          <div className="text-xs" style={{ color: N500 }}>Last 20 80%-threshold emails sent to admins.</div>
        </div>
      </div>
      {isLoading ? (
        <div className="p-6 space-y-3">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : log.length === 0 ? (
        <div className="px-6 py-8 text-center">
          <div className="text-sm" style={{ color: N400 }}>No budget alerts sent yet.</div>
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr style={{ borderBottom: `1px solid ${N200}`, background: "#FAFAFA" }}>
              <th className="px-6 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Company</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Tier</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Usage at alert</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Tokens</th>
              <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Sent</th>
            </tr>
          </thead>
          <tbody>
            {log.map((entry, i) => {
              const remaining = entry.monthlyTokenBudget - entry.tokensUsed;
              const remainingPct = entry.monthlyTokenBudget > 0
                ? Math.round((remaining / entry.monthlyTokenBudget) * 100)
                : 0;
              return (
                <tr
                  key={entry.id}
                  style={i < log.length - 1 ? { borderBottom: `1px solid ${N200}` } : {}}
                  data-testid={`ra-alert-row-${i}`}
                >
                  <td className="px-6 py-3">
                    <div className="text-sm font-medium" style={{ color: VDK }}>
                      {entry.companyName ?? entry.companyId ?? "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {entry.raTier ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: VIO_LT, color: VIO }}>
                        {entry.raTier}
                      </span>
                    ) : <span className="text-xs" style={{ color: N400 }}>—</span>}
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-xs font-semibold" style={{ color: usageColor(entry.pctUsed) }}>
                      {entry.pctUsed}%
                    </span>
                    <span className="text-[10px] ml-1" style={{ color: N400 }}>
                      ({remainingPct}% left)
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-xs" style={{ color: VDK }}>
                      {entry.tokensUsed.toLocaleString()} / {entry.monthlyTokenBudget.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-xs" style={{ color: N500 }}>
                      {new Date(entry.sentAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
