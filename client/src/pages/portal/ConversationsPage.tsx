import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { MessageSquare, ChevronRight, ArrowUpRight } from "lucide-react";
import PortalLayout from "./PortalLayout";
import { PortalBreadcrumbs } from "@/components/portal/PortalBreadcrumbs";
import { useAuth } from "@/contexts/AuthContext";
import { getAreaLabel, getAreaColors, getAreaPath, type AskThread } from "@/components/portal/AskInnovatrBar";

const VDK  = "#1E1B3A";
const N200 = "#EBEBEB";
const N400 = "#A89078";
const N500 = "#8A7260";
const CREAM = "#FAF8F5";

function formatRelative(dateStr: string): string {
  const now  = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.floor((now - then) / 1000);
  if (diff < 60)   return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(dateStr).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

export default function ConversationsPage() {
  const [, navigate] = useLocation();
  const { user, activeCompany } = useAuth();
  const effectiveCompanyId = activeCompany?.id ?? user?.companyId;

  const { data: threads = [], isLoading } = useQuery<AskThread[]>({
    queryKey: ["/api/member/ask/threads/all", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/ask/threads/all", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<AskThread[]>;
    },
    staleTime: 30_000,
  });

  return (
    <PortalLayout>
      <div className="portal-workspace">
        <div
          className="flex flex-col gap-3 px-4 sm:px-8 py-5 sm:py-7"
          style={{ background: "linear-gradient(135deg, #2840B8 0%, #3B52CA 50%, #5566EE 100%)" }}
        >
          <PortalBreadcrumbs
            items={[
              { label: "Portal", href: "/portal/dashboard" },
              { label: "Conversations" },
            ]}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3 mb-1">
              <span
                className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold flex-shrink-0"
                style={{ background: "rgba(255,255,255,0.18)", color: "#fff", border: "1px solid rgba(255,255,255,0.4)" }}
              >
                <MessageSquare className="w-3 h-3" />
              </span>
              <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.55)" }}>
                Ask Innovatr
              </span>
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl leading-tight text-white">Conversations</h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.62)" }}>
              All Ask Innovatr threads for your company — across every phase and team member.
            </p>
          </div>
        </div>

        <div className="px-4 sm:px-8 py-6">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <div
                className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
                style={{ borderColor: "#5566EE", borderTopColor: "transparent" }}
              />
            </div>
          ) : threads.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <MessageSquare className="w-8 h-8 opacity-30" style={{ color: N400 }} />
              <p className="text-sm" style={{ color: N500 }}>No conversations yet. Start by asking a question in any phase.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {threads.map((thread) => {
                const areaColors = getAreaColors(thread.sources);
                const areaLabel  = getAreaLabel(thread.sources);
                const areaPath   = getAreaPath(thread.sources);
                return (
                  <div
                    key={thread.id}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl"
                    style={{ background: "#fff", border: `1px solid ${N200}` }}
                    data-testid={`conversation-row-${thread.id}`}
                  >
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide flex-shrink-0"
                          style={{ background: areaColors.bg, color: areaColors.text }}
                        >
                          {areaLabel}
                        </span>
                        {thread.userName && (
                          <span className="text-[11px]" style={{ color: N500 }}>{thread.userName}</span>
                        )}
                        <span className="text-[10px] ml-auto flex-shrink-0" style={{ color: N400 }}>
                          {formatRelative(thread.updatedAt)}
                        </span>
                      </div>
                      <p className="text-[13px] font-medium leading-snug line-clamp-1" style={{ color: VDK }}>
                        {thread.title ?? "Conversation"}
                      </p>
                    </div>
                    <button
                      onClick={() => navigate(`${areaPath}?thread=${thread.id}`)}
                      className="flex-shrink-0 flex items-center gap-1 text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-opacity hover:opacity-70"
                      style={{ background: areaColors.bg, color: areaColors.text }}
                      data-testid={`conversation-continue-${thread.id}`}
                    >
                      Continue
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </PortalLayout>
  );
}
