import { useState, useMemo, useEffect } from "react";
import { useLocation } from "wouter";
import {
  ArrowRight, BookOpen, Lock, Rocket, TrendingUp, Zap,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { parseAsString, parseAsStringLiteral, useQueryState } from "nuqs";
import { PortalTabs } from "@/components/portal/PortalTabs";
import { PortalBreadcrumbs } from "@/components/portal/PortalBreadcrumbs";
import { AIChatWidget } from "@/components/portal/AIChatWidget";
import PortalLayout from "./PortalLayout";

/* ── Design System tokens ─────────────────────────────── */
const VDK      = "#1E1B3A";
const VIO      = "#5566EE";
const VIO_LT   = "#E8ECFF";
const CORAL    = "#E8503A";
const N200     = "#EBEBEB";
const N400     = "#A89078";
const N500     = "#8A7260";
const SUCCESS  = "#2A9E5C";
const SUC_LT   = "#D1FAE5";
const AMBER_DK = "#B8911A";
const AMBER_LT = "#FEF6D6";

const EXPLORE_TAB_VALUES = ["intelligence", "trends", "onecliq", "sandbox"] as const;
type Tab = typeof EXPLORE_TAB_VALUES[number];
const EXPLORE_TABS: { value: Tab; label: string; testId: string }[] = [
  { value: "intelligence", label: "Intelligence Library", testId: "tab-explore-intelligence" },
  { value: "trends",       label: "Trends",              testId: "tab-explore-trends" },
  { value: "onecliq",      label: "OneCliq",             testId: "tab-explore-onecliq" },
  { value: "sandbox",      label: "Sandbox",             testId: "tab-explore-sandbox" },
];

const AI_EXPLORE_RESPONSES = [
  "Based on the current trend library, the biggest signals in your category are around premiumisation, health-positioning, and township consumer growth. The nootropic and functional-ingredient angle shows strong intent scores in the 25–34 urban segment.",
  "Your top commercial signals this quarter relate to entry-SKU pricing pressure and value-perception gaps. Consider a packaging-variant sandbox before committing to a full TEST24 brief.",
  "The fastest-growing subcategory in the Explore library is plant-based protein snacks — interest at 74%, commitment at 61%. A sandbox run against your existing concepts would clarify whether the gap is category-wide or brand-specific.",
  "Looking at recent IRL and Insights reports, the commitment gap is the most common watch-signal across FMCG categories. Price anchoring and messaging clarity are the two biggest levers to test.",
];


const CATEGORY_FILTERS = [
  { value: "all",      label: "All" },
  { value: "Insights", label: "Insights" },
  { value: "IRL",      label: "IRL" },
  { value: "Launch",   label: "Launch" },
];

export default function ExplorePage() {
  const [, setLocation] = useLocation();
  const { user }        = useAuth();
  const [activeTab, setActiveTab] = useQueryState(
    "tab",
    parseAsStringLiteral(EXPLORE_TAB_VALUES).withDefault("intelligence"),
  );
  /* Raw tab param — unconstrained, so we can detect legacy values like "signals" */
  const [rawTab] = useQueryState("tab", parseAsString);

  /* Redirect legacy ?tab=signals URLs → ?tab=intelligence (reactive to URL changes) */
  useEffect(() => {
    if (rawTab === "signals") {
      void setActiveTab("intelligence");
    }
  }, [rawTab, setActiveTab]);

  const [categoryFilter, setCategoryFilter] = useState("all");

  const { data: reports } = useQuery<any[]>({
    queryKey: ["/api/member/reports", user?.companyId],
    queryFn: async () => {
      const response = await fetch("/api/member/reports");
      if (!response.ok) throw new Error("Failed to fetch reports");
      return response.json();
    },
    enabled: !!user,
  });

  const filteredReports = useMemo(() => {
    if (!reports) return [];
    if (categoryFilter === "all") return reports;
    return reports.filter(r =>
      (r.category || "").toLowerCase() === categoryFilter.toLowerCase()
    );
  }, [reports, categoryFilter]);

  const accessColor = (access: string) => {
    const a = (access || "").toLowerCase();
    if (a.includes("scale") || a.includes("platinum")) return { bg: VIO_LT,  color: VIO,      label: "SCALE" };
    if (a.includes("growth") || a.includes("gold"))    return { bg: AMBER_LT, color: AMBER_DK, label: "GROWTH" };
    if (a.includes("entry") || a.includes("starter"))  return { bg: SUC_LT,   color: SUCCESS,  label: "STARTER" };
    return { bg: "#F0EBE0", color: N500, label: "ALL" };
  };

  return (
    <PortalLayout>
      <div className="portal-workspace">
        <div
          className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between px-4 sm:px-8 py-5 sm:py-7"
          style={{ background: "linear-gradient(135deg, #2840B8 0%, #3B52CA 50%, #5566EE 100%)" }}
        >
          <div className="min-w-0 flex-1">
            <PortalBreadcrumbs items={[{ label: "Dashboard", href: "/portal/dashboard" }, { label: "Explore" }]} textColor="rgba(255,255,255,0.55)" />
            <div className="text-[11px] font-bold tracking-widest uppercase mb-2 mt-1" style={{ color: "rgba(255,255,255,0.65)" }}>
              Phase 01 · Explore
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl leading-tight text-white">What is happening in my market?</h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.62)" }}>
              Use Explore for category context, market signals, and lightweight sandbox checks before choosing what to test.
            </p>
          </div>
        </div>
        <AIChatWidget
          title="Explore AI"
          subtitle="Ask about market trends and signals"
          prompts={["What's the biggest trend in my category?", "Which signals have commercial potential?"]}
          placeholder="Ask about market trends…"
          accentColor={VIO}
          responses={AI_EXPLORE_RESPONSES}
          testIdPrefix="explore-ai"
        />

        <PortalTabs value={activeTab} onValueChange={(tab) => void setActiveTab(tab)} tabs={EXPLORE_TABS} accentColor={CORAL}>
        {/* Body */}
        <div className="portal-body">
          {/* Main content — full width, no rail */}
          <div className="portal-main-scroll">

            {/* ── TRENDS COMING SOON ── */}
            {activeTab === "trends" && (
              <div className="flex flex-col items-center justify-center py-16 px-4">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
                  style={{ background: "linear-gradient(135deg, #D1FAE5 0%, #a7f3d0 100%)", border: "1px solid #a7f3d0" }}
                >
                  <TrendingUp className="w-8 h-8" style={{ color: SUCCESS }} />
                </div>
                <div className="text-[11px] font-bold tracking-widest uppercase mb-3" style={{ color: CORAL }}>
                  Coming Soon
                </div>
                <h2 className="font-serif text-2xl text-center mb-3" style={{ color: VDK }}>
                  Trends is on its way
                </h2>
                <p className="text-sm text-center max-w-md leading-relaxed mb-6" style={{ color: N500 }}>
                  Get real-time trend signals curated for your category — from emerging consumer behaviours to category-level shifts spotted before they go mainstream.
                </p>
                <div
                  className="rounded-2xl px-6 py-4 text-center max-w-sm"
                  style={{ background: "#F0FAF5", border: "1px solid #a7f3d0" }}
                >
                  <div className="text-xs font-semibold mb-1" style={{ color: SUCCESS }}>What to expect</div>
                  <ul className="text-xs space-y-1.5 text-left" style={{ color: N500 }}>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: SUCCESS }} />
                      Weekly trend signals ranked by category relevance
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: SUCCESS }} />
                      Early-stage behaviour shifts with commercial context
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: SUCCESS }} />
                      Direct links to related Intelligence Library reports
                    </li>
                  </ul>
                </div>
                <button
                  onClick={() => void setActiveTab("intelligence")}
                  className="mt-6 text-sm font-semibold flex items-center gap-1.5"
                  style={{ color: VIO }}
                  data-testid="button-trends-to-library"
                >
                  Browse the Intelligence Library <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* ── ONECLIQ COMING SOON ── */}
            {activeTab === "onecliq" && (
              <div className="flex flex-col items-center justify-center py-16 px-4">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
                  style={{ background: "linear-gradient(135deg, #FEF6D6 0%, #fde68a 100%)", border: `1px solid ${AMBER_LT}` }}
                >
                  <Zap className="w-8 h-8" style={{ color: AMBER_DK }} />
                </div>
                <div className="text-[11px] font-bold tracking-widest uppercase mb-3" style={{ color: CORAL }}>
                  Coming Soon
                </div>
                <h2 className="font-serif text-2xl text-center mb-3" style={{ color: VDK }}>
                  OneCliq is on its way
                </h2>
                <p className="text-sm text-center max-w-md leading-relaxed mb-6" style={{ color: N500 }}>
                  OneCliq brings social listening and community-level signals into your research workflow — surfacing what real people are saying about your category right now.
                </p>
                <div
                  className="rounded-2xl px-6 py-4 text-center max-w-sm"
                  style={{ background: "#FFFBEB", border: `1px solid ${AMBER_LT}` }}
                >
                  <div className="text-xs font-semibold mb-1" style={{ color: AMBER_DK }}>What to expect</div>
                  <ul className="text-xs space-y-1.5 text-left" style={{ color: N500 }}>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: AMBER_DK }} />
                      Live social and community sentiment by category
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: AMBER_DK }} />
                      Emerging language and frames consumers are using
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: AMBER_DK }} />
                      Conversation triggers that feed directly into TEST24 briefs
                    </li>
                  </ul>
                </div>
                <button
                  onClick={() => void setActiveTab("intelligence")}
                  className="mt-6 text-sm font-semibold flex items-center gap-1.5"
                  style={{ color: VIO }}
                  data-testid="button-oncliq-to-library"
                >
                  Browse the Intelligence Library <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* ── SANDBOX COMING SOON ── */}
            {activeTab === "sandbox" && (
              <div className="flex flex-col items-center justify-center py-16 px-4">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center mb-5"
                  style={{ background: "linear-gradient(135deg, #E8ECFF 0%, #d0d8ff 100%)", border: `1px solid ${VIO_LT}` }}
                >
                  <Rocket className="w-8 h-8" style={{ color: VIO }} />
                </div>
                <div
                  className="text-[11px] font-bold tracking-widest uppercase mb-3"
                  style={{ color: CORAL }}
                >
                  Coming Soon
                </div>
                <h2 className="font-serif text-2xl text-center mb-3" style={{ color: VDK }}>
                  Sandbox is in the works
                </h2>
                <p className="text-sm text-center max-w-md leading-relaxed mb-6" style={{ color: N500 }}>
                  The Sandbox will let you run quick synthetic concept tests before committing to a full TEST24 brief — no credits consumed. We're putting the finishing touches on it now.
                </p>
                <div
                  className="rounded-2xl px-6 py-4 text-center max-w-sm"
                  style={{ background: "#F9F8FF", border: `1px solid ${VIO_LT}` }}
                >
                  <div className="text-xs font-semibold mb-1" style={{ color: VIO }}>What to expect</div>
                  <ul className="text-xs space-y-1.5 text-left" style={{ color: N500 }}>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: VIO }} />
                      Synthetic concept scoring with no real respondents
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: VIO }} />
                      Interest, commitment, and idea scores in under 3 minutes
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ background: VIO }} />
                      Validate before briefing, save your credits for real evidence
                    </li>
                  </ul>
                </div>
                <button
                  onClick={() => void setActiveTab("intelligence")}
                  className="mt-6 text-sm font-semibold flex items-center gap-1.5"
                  style={{ color: VIO }}
                  data-testid="button-sandbox-to-library"
                >
                  Browse the Intelligence Library <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* ── INTELLIGENCE LIBRARY ── */}
            {activeTab === "intelligence" && (
              <div>
                {/* Category filter chips */}
                {reports && reports.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-6">
                    {CATEGORY_FILTERS.map(f => {
                      const isActive = categoryFilter === f.value;
                      return (
                        <button
                          key={f.value}
                          onClick={() => setCategoryFilter(f.value)}
                          data-testid={`filter-category-${f.value}`}
                          className="text-xs font-semibold px-4 py-1.5 rounded-full transition-colors"
                          style={{
                            background: isActive ? VIO : "#F0EDF8",
                            color: isActive ? "#fff" : VIO,
                            border: `1.5px solid ${isActive ? VIO : VIO_LT}`,
                          }}
                        >
                          {f.label}
                          {f.value !== "all" && reports && (
                            <span className="ml-1.5 opacity-70">
                              {reports.filter(r => (r.category || "").toLowerCase() === f.value.toLowerCase()).length}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {!reports || reports.length === 0 ? (
                  <div className="portal-card p-10 text-center">
                    <BookOpen className="w-8 h-8 mx-auto mb-3" style={{ color: N400 }} />
                    <p className="text-sm font-semibold mb-1" style={{ color: VDK }}>No reports available yet</p>
                    <p className="text-xs" style={{ color: N500 }}>Trends reports will appear here as they are published.</p>
                  </div>
                ) : filteredReports.length === 0 ? (
                  <div className="portal-card p-10 text-center">
                    <BookOpen className="w-8 h-8 mx-auto mb-3" style={{ color: N400 }} />
                    <p className="text-sm font-semibold mb-1" style={{ color: VDK }}>No reports in this category</p>
                    <p className="text-xs" style={{ color: N500 }}>Try a different filter above.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    {filteredReports.map((r: any, i: number) => {
                      const badge = accessColor(r.access || r.accessLevel || "");
                      const teaser = r.teaser || r.summary || r.description || "";
                      const truncated = teaser.length > 120 ? teaser.slice(0, 120) + "…" : teaser;
                      const isLocked = (r.access || r.accessLevel || "").toLowerCase().includes("scale") || (r.access || r.accessLevel || "").toLowerCase().includes("platinum");
                      const seriesLabel = r.series || r.category || "";

                      return (
                        <div
                          key={r.id || i}
                          className="portal-card overflow-hidden cursor-pointer group"
                          style={{ transition: "box-shadow 0.18s, transform 0.18s" }}
                          onClick={() => r.slug ? setLocation(`/portal/explore/insights/${r.slug}`) : setLocation("/portal/explore/trends")}
                          data-testid={`report-card-${i}`}
                          onMouseEnter={e => {
                            (e.currentTarget as HTMLElement).style.boxShadow = "0 8px 28px rgba(0,0,0,0.13)";
                            (e.currentTarget as HTMLElement).style.transform = "translateY(-2px)";
                          }}
                          onMouseLeave={e => {
                            (e.currentTarget as HTMLElement).style.boxShadow = "";
                            (e.currentTarget as HTMLElement).style.transform = "";
                          }}
                        >
                          {/* Cover image — tall, full-width */}
                          <div className="relative overflow-hidden" style={{ height: 200 }}>
                            {r.coverImageUrl || r.thumbnailUrl ? (
                              <img
                                src={r.coverImageUrl || r.thumbnailUrl}
                                alt={r.title}
                                className="w-full h-full object-cover"
                                style={{ transition: "transform 0.3s" }}
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center" style={{ background: `linear-gradient(135deg, ${VIO_LT} 0%, #d8d4ff 100%)` }}>
                                <BookOpen className="w-10 h-10" style={{ color: VIO }} />
                              </div>
                            )}
                            {/* Series + lock badge overlay */}
                            <div className="absolute top-3 left-3 flex items-center gap-1.5 flex-wrap">
                              {seriesLabel && (
                                <span
                                  className="text-[10px] font-bold px-2 py-0.5 rounded-full backdrop-blur-sm"
                                  style={{ background: "rgba(30,27,58,0.72)", color: "#fff" }}
                                >
                                  {seriesLabel}
                                </span>
                              )}
                              {r.tags && Array.isArray(r.tags) && r.tags.slice(0, 1).map((tag: string) => (
                                <span
                                  key={tag}
                                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full backdrop-blur-sm"
                                  style={{ background: "rgba(232,80,58,0.82)", color: "#fff" }}
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                            {isLocked && (
                              <div
                                className="absolute top-3 right-3 w-6 h-6 rounded-full flex items-center justify-center"
                                style={{ background: "rgba(30,27,58,0.72)" }}
                              >
                                <Lock className="w-3 h-3 text-white" />
                              </div>
                            )}
                          </div>

                          {/* Card body */}
                          <div className="p-4">
                            <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                              <span
                                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                                style={{ background: badge.bg, color: badge.color }}
                              >
                                {badge.label}
                              </span>
                              {r.date && (
                                <span className="text-[10px]" style={{ color: N400 }}>
                                  {new Date(r.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                                </span>
                              )}
                              {r.readTime && (
                                <span className="text-[10px]" style={{ color: N400 }}>{r.readTime}</span>
                              )}
                            </div>
                            <div className="text-base font-semibold leading-snug mb-2" style={{ color: VDK }}>{r.title}</div>
                            {truncated && (
                              <p className="text-xs leading-relaxed mb-3" style={{ color: N500 }}>{truncated}</p>
                            )}
                            <div className="flex items-center gap-1 text-xs font-semibold" style={{ color: CORAL }}>
                              Read more <ArrowRight className="w-3.5 h-3.5" />
                            </div>
                          </div>
                        </div>
                      );
                    })}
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
