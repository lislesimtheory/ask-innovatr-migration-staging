import { useState, useMemo } from "react";
import { useLocation } from "wouter";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import {
  ArrowRight, Lock, RefreshCw, Sparkles,
  FlaskConical, Lightbulb, CheckCircle2, Gift, Brain, Palette, Layers,
  AlertTriangle, TrendingUp, Target,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { AskInnovatrBar } from "@/components/portal/AskInnovatrBar";
import { PortalTabs } from "@/components/portal/PortalTabs";
import { PortalBreadcrumbs } from "@/components/portal/PortalBreadcrumbs";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Study } from "@shared/schema";
import { usePortalFeed } from "@/lib/portal-feed";
import PhaseInsightsPanel from "@/components/portal/PhaseInsightsPanel";
import PortalLayout from "./PortalLayout";

/* ── Design System tokens ─────────────────────────────── */
const VDK      = "#1E1B3A";
const VIO      = "#5566EE";
const VIO_LT   = "#E8ECFF";
const CORAL    = "#E8503A";
const CORAL_LT = "#FDECEA";
const N200     = "#EBEBEB";
const N400     = "#A89078";
const N500     = "#8A7260";
const SUCCESS  = "#2A9E5C";
const SUC_LT   = "#D1FAE5";
const AMBER_DK = "#B8911A";
const AMBER_LT = "#FEF6D6";
const ACT_COLOR = CORAL;

const LIVE_STUDY_STATUSES = new Set(["NEW", "AUDIENCE_LIVE", "ANALYSING_DATA"]);

function formatStudyStatus(status: string) {
  return LIVE_STUDY_STATUSES.has(status) ? "Active" : "Complete";
}

function offerMeta(serviceType: string) {
  switch (serviceType) {
    case "strategy":  return { Icon: Brain,   label: "Strategy" };
    case "creative":  return { Icon: Palette, label: "Creative" };
    case "pricing":   return { Icon: Layers,  label: "Pricing" };
    default:          return { Icon: Lightbulb, label: "Consult" };
  }
}

function priorityStyle(priority: string, severity: string) {
  const p = (priority ?? severity ?? "").toUpperCase();
  if (p === "HIGH" || severity === "high")
    return { bg: CORAL_LT, color: CORAL, border: CORAL };
  if (p === "MEDIUM" || severity === "medium")
    return { bg: AMBER_LT, color: AMBER_DK, border: AMBER_DK };
  return { bg: SUC_LT, color: SUCCESS, border: SUCCESS };
}

function priorityIcon(priority: string, severity: string) {
  const p = (priority ?? severity ?? "").toUpperCase();
  if (p === "HIGH" || severity === "high") return AlertTriangle;
  if (p === "MEDIUM" || severity === "medium") return TrendingUp;
  return Target;
}

/* ── Skeleton loader ── */
function GapSkeleton() {
  return (
    <div className="animate-pulse space-y-3">
      {[1, 2, 3].map(i => (
        <div key={i} className="rounded-xl p-4" style={{ background: "#fff", border: `1px solid ${N200}` }}>
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-full flex-shrink-0" style={{ background: N200 }} />
            <div className="flex-1 space-y-2">
              <div className="h-4 rounded" style={{ background: N200, width: "60%" }} />
              <div className="h-3 rounded" style={{ background: N200, width: "90%" }} />
              <div className="h-3 rounded" style={{ background: N200, width: "75%" }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function StepSkeleton() {
  return (
    <div className="animate-pulse space-y-3">
      {[1, 2, 3].map(i => (
        <div key={i} className="rounded-xl p-4" style={{ background: "#fff", border: `1px solid ${N200}` }}>
          <div className="flex items-start gap-4">
            <div className="w-7 h-7 rounded-full flex-shrink-0" style={{ background: N200 }} />
            <div className="flex-1 space-y-2">
              <div className="h-4 rounded" style={{ background: N200, width: "55%" }} />
              <div className="h-3 rounded" style={{ background: N200, width: "88%" }} />
              <div className="h-3 rounded" style={{ background: N200, width: "70%" }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

const ACT_TAB_VALUES = ["gaps", "nextsteps"] as const;
type Tab = typeof ACT_TAB_VALUES[number];
const ACT_TABS: { value: Tab; label: string; testId: string }[] = [
  { value: "gaps",      label: "Gaps",       testId: "tab-act-gaps" },
  { value: "nextsteps", label: "Next Steps",  testId: "tab-act-nextsteps" },
];

interface AiGap {
  id: string;
  title: string;
  desc: string;
  priority: string;
  severity: string;
  category: string;
}

interface AiNextStep {
  id: string;
  num: number;
  title: string;
  desc: string;
  rationale: string;
}

interface ActAiInsights {
  gaps: AiGap[];
  nextSteps: AiNextStep[];
  generatedAt: string;
}

export default function ActPage() {
  const [, setLocation]           = useLocation();
  const isMobile                  = useIsMobile();
  const { user }                  = useAuth();
  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsStringLiteral(ACT_TAB_VALUES).withDefault("gaps"),
  );
  const [bustKey, setBustKey]     = useState(0);
  const [offerState, setOfferState] = useState<Record<string, "idle" | "accepted" | "declined">>({});
  const { data: portalFeed }      = usePortalFeed(!!user);
  const coverageItems             = portalFeed?.coverage ?? [];
  const consultOffers             = portalFeed?.consultOffers ?? [];

  /* ── AI-generated gaps + next steps ── */
  const { data: aiInsights, isLoading: aiLoading, isFetching: aiRefetching } = useQuery<ActAiInsights>({
    queryKey: ["/api/member/act/ai-insights", bustKey],
    queryFn: async () => {
      const url = bustKey > 0
        ? "/api/member/act/ai-insights?bust=1"
        : "/api/member/act/ai-insights";
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load AI insights");
      return res.json();
    },
    enabled: !!user,
    staleTime: 25 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  /* ── Real study data ── */
  const { data: studies = [] } = useQuery<Study[]>({
    queryKey: ["/api/member/studies", user?.companyId],
    queryFn: async () => {
      const response = await fetch("/api/member/studies");
      if (!response.ok) throw new Error("Failed to fetch studies");
      return response.json();
    },
    enabled: !!user?.companyId,
    placeholderData: keepPreviousData,
  });

  const connectedStudies = useMemo(
    () => [...studies]
      .sort((a, b) => {
        const aIsLive = LIVE_STUDY_STATUSES.has(a.status);
        const bIsLive = LIVE_STUDY_STATUSES.has(b.status);
        if (aIsLive !== bIsLive) return aIsLive ? -1 : 1;
        const aDate = new Date(a.statusUpdatedAt ?? a.deliveryDate ?? a.createdAt).getTime();
        const bDate = new Date(b.statusUpdatedAt ?? b.deliveryDate ?? b.createdAt).getTime();
        return bDate - aDate;
      })
      .slice(0, 5)
      .map((study) => {
        const isLive = LIVE_STUDY_STATUSES.has(study.status);
        return {
          name: study.title,
          status: formatStudyStatus(study.status),
          statusColor: isLive ? AMBER_DK : SUCCESS,
          statusBg:    isLive ? AMBER_LT : SUC_LT,
        };
      }),
    [studies],
  );

  const activeStudyCount     = useMemo(() => studies.filter((s) => LIVE_STUDY_STATUSES.has(s.status)).length, [studies]);
  const connectedStudyCount  = studies.length;

  const handleRegenerate = () => setBustKey(k => k + 1);

  const handleCtaAction = (action: string | null, href?: string | null) => {
    if (href)     { setLocation(href); return; }
    if (!action)  return;
    if (action === "test")       setLocation("/portal/test");
    else if (action === "launch") setLocation("/portal/launch");
    else if (action === "explore") setLocation("/portal/explore");
    else if (action === "nextsteps") void setActiveTab("nextsteps");
  };

  /* ── Regenerate button ── */
  const RegenButton = () => (
    <button
      onClick={handleRegenerate}
      disabled={aiRefetching}
      className="flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-opacity"
      style={{ background: VIO_LT, color: VIO, opacity: aiRefetching ? 0.55 : 1 }}
      data-testid="button-regenerate-insights"
    >
      <RefreshCw className={`w-3 h-3 ${aiRefetching ? "animate-spin" : ""}`} />
      {aiRefetching ? "Generating…" : "Regenerate"}
    </button>
  );

  return (
    <PortalLayout>
      <div className="portal-workspace">
        {/* ── In-page header ── */}
        <div
          className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between px-4 sm:px-8 py-5 sm:py-7"
          style={{ background: "linear-gradient(135deg, #3A1208 0%, #7A1E10 50%, #E8503A 100%)" }}
        >
          <div className="min-w-0 flex-1">
            <PortalBreadcrumbs items={[{ label: "Dashboard", href: "/portal/dashboard" }, { label: "Act" }]} textColor="rgba(255,255,255,0.55)" />
            <div className="text-[11px] font-bold tracking-widest uppercase mb-2 mt-1" style={{ color: "#FF8C6B" }}>
              Phase 03 · Act
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl leading-tight text-white">What should we do next?</h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.62)" }}>
              AI-powered gap analysis and next-step sequencing based on your research portfolio.
            </p>
          </div>
          {aiInsights?.generatedAt && (
            <div className="text-[10px] font-semibold" style={{ color: "rgba(255,255,255,0.45)" }}>
              Analysis updated {new Date(aiInsights.generatedAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}
            </div>
          )}
        </div>

        <PhaseInsightsPanel phase="act" accentColor={CORAL} />

        {activeTab !== "assistant" && (
          <div className="px-4 sm:px-8 pt-4 pb-0" style={{ background: "#FAFAFA" }}>
            <AskInnovatrBar
              phase="act"
              placeholder="What should I do next based on my research?"
              accentColor={CORAL}
              testIdPrefix="act-ai"
            />
          </div>
        )}

        <PortalTabs value={activeTab} onValueChange={(tab) => void setActiveTab(tab)} tabs={ACT_TABS} accentColor={ACT_COLOR}>
          <div className="portal-body">
            <div className="portal-main-scroll">

              {/* ── GAPS TAB ── */}
              {activeTab === "gaps" && (
                <div className="flex flex-col lg:flex-row gap-5">
                  <div className="flex-1 min-w-0">

                    {/* Header row */}
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4" style={{ color: CORAL }} />
                        <span className="text-[11px] font-bold tracking-widest uppercase" style={{ color: CORAL }}>
                          Strategic Gaps
                        </span>
                        {!aiLoading && aiInsights && (
                          <span className="text-sm" style={{ color: N500 }}>{aiInsights.gaps.length} identified</span>
                        )}
                      </div>
                      <RegenButton />
                    </div>

                    {/* AI Gap cards */}
                    {aiLoading ? (
                      <GapSkeleton />
                    ) : (
                      <div className="space-y-3 mb-5">
                        {(aiInsights?.gaps ?? []).map((gap, i) => {
                          const ps = priorityStyle(gap.priority, gap.severity);
                          const Icon = priorityIcon(gap.priority, gap.severity);
                          return (
                            <div
                              key={gap.id ?? i}
                              className="rounded-xl px-5 py-4"
                              style={{ background: "#fff", border: `1px solid ${N200}`, borderTop: `3px solid ${ps.border}` }}
                              data-testid={`gap-item-${i}`}
                            >
                              <div className="flex items-start gap-3">
                                <div
                                  className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5"
                                  style={{ background: ps.bg }}
                                >
                                  <Icon className="w-4 h-4" style={{ color: ps.color }} />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                                    <span className="text-sm font-semibold" style={{ color: VDK }}>{gap.title}</span>
                                    <span
                                      className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                                      style={{ background: ps.bg, color: ps.color }}
                                    >
                                      {gap.priority ?? gap.severity}
                                    </span>
                                    {gap.category && (
                                      <span className="text-[10px] px-2 py-0.5 rounded-full" style={{ background: "#F5F5F5", color: N500 }}>
                                        {gap.category}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs leading-relaxed" style={{ color: N500 }}>{gap.desc}</p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Research Coverage */}
                    <div className="text-[11px] font-bold tracking-widest uppercase mb-3" style={{ color: CORAL }}>Research Coverage</div>
                    <div className="portal-card overflow-hidden">
                      {coverageItems.length === 0 ? (
                        <div className="px-5 py-6 text-center">
                          <p className="text-sm font-medium mb-1" style={{ color: N500 }}>No research coverage yet</p>
                          <p className="text-xs" style={{ color: N500 }}>Complete a study to see your portfolio coverage tracked here.</p>
                        </div>
                      ) : coverageItems.map((item, i) => (
                        <div key={item.id} className="flex items-center justify-between px-5 py-3" style={i < coverageItems.length - 1 ? { borderBottom: `1px solid ${N200}` } : {}}>
                          <span className="text-sm font-medium" style={{ color: VDK }}>{item.category}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: item.chip.bg, color: item.chip.color }}>
                            {item.chip.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ── NEXT STEPS TAB ── */}
              {activeTab === "nextsteps" && (
                <div className="flex flex-col lg:flex-row gap-5">

                  {/* Left: AI next step cards */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4" style={{ color: CORAL }} />
                        <span className="text-[11px] font-bold tracking-widest uppercase" style={{ color: CORAL }}>Next Moves</span>
                      </div>
                      <RegenButton />
                    </div>

                    {aiLoading ? (
                      <StepSkeleton />
                    ) : (
                      <div className="space-y-3">
                        {(aiInsights?.nextSteps ?? []).map((step, i) => (
                          <div
                            key={step.id ?? i}
                            className="rounded-xl px-5 py-4"
                            style={{
                              background: "#fff",
                              border: `1px solid ${N200}`,
                              borderTop: i === 0 ? `3px solid ${CORAL}` : `1px solid ${N200}`,
                            }}
                            data-testid={`next-step-${step.num ?? i + 1}`}
                          >
                            <div className="flex items-start gap-4">
                              <div
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 font-mono mt-0.5"
                                style={{ background: CORAL_LT, color: CORAL, border: `1.5px solid ${CORAL}` }}
                              >
                                {step.num ?? i + 1}
                              </div>
                              <div className="flex-1">
                                <div className="text-sm font-semibold mb-1" style={{ color: VDK }}>{step.title}</div>
                                <p className="text-xs leading-relaxed mb-2" style={{ color: N500 }}>{step.desc}</p>
                                {step.rationale && (
                                  <div className="flex items-center gap-1.5 text-[11px]" style={{ color: VIO }}>
                                    <Lightbulb className="w-3 h-3 flex-shrink-0" />
                                    {step.rationale}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right sidebar — hidden on mobile */}
                  {!isMobile && (
                    <div className="w-80 min-w-[300px] flex-shrink-0 space-y-4">

                      {/* Connected Studies */}
                      <div className="portal-card p-5">
                        <div className="flex items-center justify-between mb-3">
                          <div className="text-sm font-semibold" style={{ color: VDK }}>Connected Studies</div>
                          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: SUCCESS }}>
                            <span className="w-2 h-2 rounded-full" style={{ background: SUCCESS }} />
                            {activeStudyCount} active
                          </div>
                        </div>
                        {connectedStudies.length === 0 ? (
                          <div className="py-3 text-xs text-center" style={{ color: N500 }}>No studies connected yet — launch a brief to get started.</div>
                        ) : (
                          <div className="space-y-0">
                            {connectedStudies.map((s, i) => (
                              <div
                                key={i}
                                className="flex items-center justify-between py-2.5"
                                style={{ borderBottom: i < connectedStudies.length - 1 ? `1px solid ${N200}` : "none" }}
                                data-testid={`connected-study-${i}`}
                              >
                                <span className="text-xs font-medium" style={{ color: VDK }}>{s.name}</span>
                                <span className="text-xs font-bold px-2 py-0.5 rounded-full text-[10px]" style={{ color: s.statusColor, background: s.statusBg }}>{s.status}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="text-[10px] mt-3 pt-3" style={{ borderTop: `1px solid ${N200}`, color: N400 }}>
                          {connectedStudyCount} {connectedStudyCount === 1 ? "study" : "studies"} in portfolio
                        </div>
                      </div>

                      {/* Recommended Research */}
                      <div className="portal-card p-5">
                        <div className="flex items-center gap-2 mb-3">
                          <FlaskConical className="w-4 h-4" style={{ color: VIO }} />
                          <div className="text-sm font-semibold" style={{ color: VDK }}>Launch Next Study</div>
                        </div>
                        <p className="text-xs leading-relaxed mb-3" style={{ color: N500 }}>
                          Commission a Test24 Brief to gather fresh consumer feedback and feed your next-step analysis.
                        </p>
                        <button
                          onClick={() => setLocation("/portal/launch")}
                          className="w-full text-xs font-semibold py-2 rounded-lg flex items-center justify-center gap-1.5"
                          style={{ background: CORAL, color: "#fff" }}
                          data-testid="button-launch-brief-sidebar"
                        >
                          Launch a Brief <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Tailored Consult Offer */}
                      {consultOffers.length > 0 && (
                        <div className="rounded-2xl overflow-hidden" style={{ border: `1.5px solid #D4B896` }}>
                          <div className="px-5 py-3 flex items-center gap-2" style={{ background: "linear-gradient(135deg, #3355CC 0%, #5566EE 100%)" }}>
                            <Gift className="w-4 h-4 text-white opacity-80" />
                            <div className="flex-1">
                              <div className="text-xs font-bold text-white">Tailored Consult Offer</div>
                              <div className="text-[10px] opacity-70 text-white">Available for your portfolio</div>
                            </div>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full text-white" style={{ background: "rgba(232,80,58,0.8)" }}>
                              {consultOffers[0].badgeLabel}
                            </span>
                          </div>
                          <div className="bg-white p-4 space-y-3">
                            {consultOffers.slice(0, 2).map(offer => {
                              const state = offerState[offer.id];
                              const { Icon, label } = offerMeta(offer.serviceType);
                              return (
                                <div key={offer.id} className="rounded-xl p-4" style={{ background: "#F5F5F5", border: `1px solid ${N200}` }} data-testid={`consult-offer-${offer.id}`}>
                                  <div className="flex items-start gap-2.5 mb-2">
                                    <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: VIO }}>
                                      <Icon className="w-3.5 h-3.5 text-white" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-xs font-bold" style={{ color: VDK }}>{label}</span>
                                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded" style={{ background: CORAL_LT, color: CORAL }}>{offer.badgeLabel}</span>
                                      </div>
                                      <div className="text-xs font-semibold mt-0.5" style={{ color: VDK }}>{offer.title}</div>
                                    </div>
                                  </div>
                                  <p className="text-[11px] leading-relaxed mb-3" style={{ color: N500 }}>{offer.desc}</p>
                                  {state === "accepted" ? (
                                    <div className="flex items-center gap-2 rounded-lg px-3 py-2.5" style={{ background: SUC_LT }}>
                                      <CheckCircle2 className="w-4 h-4 flex-shrink-0" style={{ color: SUCCESS }} />
                                      <div>
                                        <div className="text-xs font-semibold" style={{ color: SUCCESS }}>Offer accepted!</div>
                                        <div className="text-[10px]" style={{ color: SUCCESS }}>We'll send your custom proposal shortly.</div>
                                      </div>
                                    </div>
                                  ) : state === "declined" ? (
                                    <div className="text-[11px] text-center py-1" style={{ color: N500 }}>Offer noted — revisit anytime.</div>
                                  ) : (
                                    <div className="flex gap-2">
                                      <button onClick={() => setOfferState(prev => ({ ...prev, [offer.id]: "accepted" }))} className="flex-1 text-xs font-semibold py-2 rounded-lg text-white" style={{ background: VIO }} data-testid={`accept-offer-${offer.id}`}>Accept</button>
                                      <button onClick={() => setOfferState(prev => ({ ...prev, [offer.id]: "declined" }))} className="flex-1 text-xs font-semibold py-2 rounded-lg" style={{ background: "#F5F5F5", color: N500, border: `1px solid ${N200}` }} data-testid={`decline-offer-${offer.id}`}>Not now</button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>
        </PortalTabs>
      </div>
    </PortalLayout>
  );
}
