import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Sparkles, RefreshCw, ArrowRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

const VDK  = "#1E1B3A";
const N200 = "#EBEBEB";
const N500 = "#8A7260";

interface NextAction {
  action:  string;
  cta:     string;
  ctaType: "launch_brief" | "book_consult" | "view_report" | "contact";
}

interface PhaseInsight {
  headline:    string;
  insights:    string[];
  nextActions: NextAction[];
}

const CTA_ROUTES: Record<string, string> = {
  launch_brief: "/portal/test",
  book_consult: "/consult",
  view_report:  "/portal/explore",
  contact:      "/contact",
};

interface Props {
  phase:        "explore" | "test" | "act";
  accentColor?: string;
}

export default function PhaseInsightsPanel({ phase, accentColor = "#5566EE" }: Props) {
  const queryClient           = useQueryClient();
  const [, navigate]          = useLocation();
  const [refreshKey, setRefreshKey] = useState(0);
  const queryKey              = [`/api/member/phase-insights/${phase}`, refreshKey];

  const { data, isLoading } = useQuery<PhaseInsight>({
    queryKey,
    queryFn: async () => {
      const url = refreshKey > 0
        ? `/api/member/phase-insights/${phase}?bust=1`
        : `/api/member/phase-insights/${phase}`;
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch phase insights");
      return res.json();
    },
    staleTime: 30 * 60 * 1000,
    gcTime:    35 * 60 * 1000,
    retry: 1,
  });

  const handleRefresh = () => {
    setRefreshKey(k => k + 1);
  };

  return (
    <div
      className="mx-4 sm:mx-8 mt-4 mb-0"
      style={{
        background:   "#fff",
        border:       `1px solid ${N200}`,
        borderRadius: 14,
        overflow:     "hidden",
      }}
      data-testid={`phase-insights-panel-${phase}`}
    >
      {/* Header strip */}
      <div
        className="flex items-center justify-between px-4 py-2"
        style={{ background: accentColor + "0C", borderBottom: `1px solid ${accentColor}20` }}
      >
        <div className="flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5" style={{ color: accentColor }} />
          <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: accentColor }}>
            Today's Briefing
          </span>
        </div>
        <button
          onClick={handleRefresh}
          className="flex items-center gap-1 text-[10px] font-medium transition-opacity hover:opacity-70"
          style={{ color: N500 }}
          data-testid={`button-refresh-insights-${phase}`}
          title="Regenerate briefing"
        >
          <RefreshCw className="w-3 h-3" />
          Refresh
        </button>
      </div>

      {/* Body */}
      <div className="px-4 py-3">
        {isLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-3/4 rounded" />
            <Skeleton className="h-3 w-full rounded" />
            <Skeleton className="h-3 w-5/6 rounded" />
          </div>
        ) : data ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-6">
            {/* Left: headline + insight bullets */}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold leading-snug mb-2" style={{ color: VDK }}>
                {data.headline}
              </p>
              {data.insights && data.insights.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {data.insights.slice(0, 3).map((insight, i) => (
                    <li
                      key={i}
                      className="flex gap-2 items-start text-xs leading-snug"
                      style={{ color: N500 }}
                    >
                      <span
                        className="w-1 h-1 rounded-full flex-shrink-0 mt-[5px]"
                        style={{ background: accentColor }}
                      />
                      {insight}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Right: action buttons */}
            {data.nextActions && data.nextActions.length > 0 && (
              <div className="flex flex-wrap gap-2 sm:flex-col sm:flex-nowrap sm:items-end flex-shrink-0">
                {data.nextActions.slice(0, 3).map((action, i) => (
                  <button
                    key={i}
                    onClick={() => navigate(CTA_ROUTES[action.ctaType] ?? "/contact")}
                    className="flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-lg whitespace-nowrap transition-opacity hover:opacity-85"
                    style={
                      i === 0
                        ? { background: accentColor, color: "#fff" }
                        : { background: accentColor + "12", color: accentColor, border: `1px solid ${accentColor}30` }
                    }
                    title={action.action}
                    data-testid={`phase-insights-cta-${phase}-${i}`}
                  >
                    <ArrowRight className="w-3 h-3 flex-shrink-0" />
                    {action.cta}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
