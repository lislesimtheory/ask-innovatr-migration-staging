import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Brain, Edit2, RotateCcw, ChevronDown, ChevronUp, Check, X, Bell } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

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

interface RaSettings {
  id?: string;
  companyId?: string | null;
  isEnabled: boolean;
  monthlyTokenBudget: number;
  tokensUsed: number;
  budgetResetAt?: string | null;
  systemPromptOverride?: string | null;
  raTier?: string | null;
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

const RA_TIERS = ["STARTER", "GROWTH", "SCALE", "ENTERPRISE"] as const;

interface Company {
  id: string;
  name: string;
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
}

function MsgStatsCell({ companyId, field }: { companyId: string; field: "messages" | "lastActive" }) {
  const { data, isLoading } = useQuery<RaMsgStats>({
    queryKey: ["/api/admin/ra/stats", companyId],
    queryFn: async () => {
      const res = await fetch(`/api/admin/ra/stats/${companyId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    staleTime: 60_000,
  });

  if (isLoading) return <span className="text-xs" style={{ color: N400 }}>…</span>;

  if (field === "messages") {
    const count = data?.count ?? 0;
    return <span className="text-xs font-medium" style={{ color: count > 0 ? VDK : N400 }}>{count.toLocaleString()}</span>;
  }

  const raw = data?.lastAt ?? null;
  if (!raw) return <span className="text-xs" style={{ color: N400 }}>—</span>;
  const d = new Date(raw);
  const diffDays = Math.floor((Date.now() - d.getTime()) / 86400000);
  const label = diffDays === 0 ? "Today" : diffDays === 1 ? "Yesterday" : `${diffDays}d ago`;
  return <span className="text-xs" style={{ color: N500 }}>{label}</span>;
}

/* ── Edit drawer for a single company's RA settings ─────────── */
function EditDrawer({
  companyId,
  companyName,
  onClose,
}: {
  companyId: string;
  companyName: string;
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

  const [isEnabled, setIsEnabled] = useState<boolean | null>(null);
  const [budget, setBudget] = useState<string>("");
  const [promptOverride, setPromptOverride] = useState<string>("");
  const [tierVal, setTierVal] = useState<string>("");

  const effectiveEnabled = isEnabled ?? settings?.isEnabled ?? true;
  const effectiveBudget  = budget !== "" ? budget : String(settings?.monthlyTokenBudget ?? 100000);
  const effectivePrompt  = promptOverride !== "" ? promptOverride : (settings?.systemPromptOverride ?? "");
  const effectiveTier    = tierVal !== "" ? tierVal : (settings?.raTier ?? "");

  const saveMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("PUT", `/api/admin/ra/settings/${companyId}`, {
        isEnabled: effectiveEnabled,
        monthlyTokenBudget: parseInt(effectiveBudget, 10),
        systemPromptOverride: effectivePrompt || null,
        raTier: effectiveTier || null,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/ra/settings"] });
      toast({ title: "Saved", description: `Settings updated for ${companyName}.` });
      onClose();
    },
    onError: () => toast({ title: "Error", description: "Failed to save settings.", variant: "destructive" }),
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
          <div className="p-6 space-y-5">
            {/* Enable toggle */}
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold" style={{ color: VDK }}>Research Assistant enabled</div>
                <div className="text-xs" style={{ color: N500 }}>Toggle off to show "unavailable" to this company's members.</div>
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

/* ── Main AdminRA component ─────────────────────────────────── */
export default function AdminRA() {
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);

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

  const editingCompanyName = editingCompanyId === "_global"
    ? "Global Defaults"
    : editingCompanyId
      ? (companyMap.get(editingCompanyId) ?? "Company")
      : "";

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
          <div className="text-lg font-semibold" style={{ color: VDK }}>Research Assistant</div>
          <div className="text-xs" style={{ color: N500 }}>Manage per-company settings, token budgets, and system prompt templates.</div>
        </div>
      </div>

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
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Status</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Messages</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Last Active</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Usage</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Budget</th>
                <th className="px-4 py-3 text-left text-[10px] font-bold tracking-widest uppercase" style={{ color: N400 }}>Reset</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, i) => {
                const s = row.settings;
                const pct = s && s.monthlyTokenBudget > 0 ? Math.round((s.tokensUsed / s.monthlyTokenBudget) * 100) : 0;
                const resetDate = s?.budgetResetAt
                  ? new Date(s.budgetResetAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })
                  : "—";
                const isGlobalRow = row.isGlobal;
                return (
                  <tr
                    key={row.key}
                    style={{
                      borderBottom: i < tableRows.length - 1 ? `1px solid ${N200}` : undefined,
                      background: isGlobalRow ? "#FAFBFF" : undefined,
                    }}
                    data-testid={`ra-row-${row.key}`}
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="text-sm font-medium" style={{ color: VDK }}>{row.label}</div>
                        {isGlobalRow && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ background: VIO_LT, color: VIO }}>GLOBAL</span>
                        )}
                      </div>
                      {s?.systemPromptOverride && (
                        <div className="text-[10px] mt-0.5" style={{ color: N400 }}>Custom prompt active</div>
                      )}
                      {!s && !isGlobalRow && (
                        <div className="text-[10px] mt-0.5" style={{ color: N400 }}>Using global defaults</div>
                      )}
                    </td>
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
                    <td className="px-4 py-4">
                      {isGlobalRow ? (
                        <span className="text-xs" style={{ color: N400 }}>—</span>
                      ) : (
                        <MsgStatsCell companyId={row.key} field="messages" />
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {isGlobalRow ? (
                        <span className="text-xs" style={{ color: N400 }}>—</span>
                      ) : (
                        <MsgStatsCell companyId={row.key} field="lastActive" />
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {s ? (
                        <>
                          <div className="flex items-center gap-2">
                            <div className="w-20 h-2 rounded-full overflow-hidden" style={{ background: N200 }}>
                              <div
                                className="h-full rounded-full transition-all"
                                style={{ width: `${Math.min(pct, 100)}%`, background: usageColor(pct) }}
                              />
                            </div>
                            <span className="text-xs font-semibold" style={{ color: usageColor(pct) }}>{pct}%</span>
                          </div>
                          <div className="text-[10px] mt-0.5" style={{ color: N400 }}>
                            {s.tokensUsed.toLocaleString()} / {s.monthlyTokenBudget.toLocaleString()}
                          </div>
                        </>
                      ) : (
                        <span className="text-xs" style={{ color: N400 }}>—</span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span className="text-xs" style={{ color: VDK }}>
                        {s ? s.monthlyTokenBudget.toLocaleString() : "—"}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <span className="text-xs" style={{ color: N500 }}>{s ? resetDate : "—"}</span>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <button
                        onClick={() => setEditingCompanyId(row.key)}
                        className="flex items-center gap-1.5 ml-auto px-3 py-1.5 rounded-lg text-xs font-semibold"
                        style={{ background: VIO_LT, color: VIO, border: `1px solid rgba(85,102,238,0.15)` }}
                        data-testid={`ra-edit-${row.key}`}
                      >
                        <Edit2 className="w-3 h-3" /> Edit
                      </button>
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

      {/* Notification log */}
      <NotificationLog />

      {/* Edit drawer */}
      {editingCompanyId && (
        <EditDrawer
          companyId={editingCompanyId}
          companyName={editingCompanyName}
          onClose={() => setEditingCompanyId(null)}
        />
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
