import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { MessageSquare, ArrowUpRight, Trash2, Microscope } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import PortalLayout from "./PortalLayout";
import { PortalBreadcrumbs } from "@/components/portal/PortalBreadcrumbs";
import { useAuth } from "@/contexts/AuthContext";
import { getAreaLabel, getAreaColors, getAreaPath, type AskThread } from "@/components/portal/AskInnovatrBar";
import { useToast } from "@/hooks/use-toast";

const VDK   = "#1E1B3A";
const N200  = "#EBEBEB";
const N400  = "#A89078";
const N500  = "#8A7260";
const CORAL = "#E8552A";

function formatRelative(dateStr: string): string {
  const now  = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = Math.floor((now - then) / 1000);
  if (diff < 60)        return "just now";
  if (diff < 3600)      return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400)     return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(dateStr).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" });
}

export default function ConversationsPage() {
  const [, navigate]   = useLocation();
  const { user, activeCompany } = useAuth();
  const effectiveCompanyId = activeCompany?.id ?? user?.companyId;
  const isAdmin = user?.isAdmin ?? false;
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [confirmId, setConfirmId] = useState<string | null>(null);

  const { data: threads = [], isLoading } = useQuery<AskThread[]>({
    queryKey: ["/api/member/ask/threads/all", effectiveCompanyId],
    queryFn: async () => {
      const r = await fetch("/api/member/ask/threads/all", { credentials: "include" });
      if (!r.ok) return [];
      return r.json() as Promise<AskThread[]>;
    },
    staleTime: 30_000,
  });

  const deleteMutation = useMutation({
    mutationFn: async (threadId: string) => {
      const r = await fetch(`/api/member/ask/threads/${threadId}/archive`, {
        method: "PATCH",
        credentials: "include",
      });
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new Error((body as any).error ?? "Failed to archive");
      }
      return threadId;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/member/ask/threads/all"] });
      toast({ title: "Conversation removed" });
    },
    onError: (err: Error) => {
      toast({ title: "Could not remove conversation", description: err.message, variant: "destructive" });
    },
  });

  function canDelete(thread: AskThread): boolean {
    return isAdmin || thread.userId === user?.id;
  }

  const confirmThread = threads.find(t => t.id === confirmId);

  return (
    <PortalLayout>
      <div className="portal-workspace">
        {/* Header */}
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

        {/* List */}
        <div className="px-4 sm:px-8 py-6">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <div
                className="w-8 h-8 rounded-full border-2 animate-spin"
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
                const deletable  = canDelete(thread);
                const isDeleting = deleteMutation.isPending && confirmId === thread.id;
                return (
                  <div
                    key={thread.id}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl"
                    style={{ background: "#fff", border: `1px solid ${N200}` }}
                    data-testid={`conversation-row-${thread.id}`}
                  >
                    {/* Meta + title */}
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide flex-shrink-0"
                          style={{ background: areaColors.bg, color: areaColors.text }}
                        >
                          {areaLabel}
                        </span>
                        {thread.hasDeepResearch && (
                          <span
                            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-medium flex-shrink-0"
                            style={{ background: "rgba(85,102,238,0.07)", color: "#5566EE", border: "1px solid rgba(85,102,238,0.16)" }}
                            data-testid={`conversation-deep-research-${thread.id}`}
                          >
                            <Microscope className="w-2.5 h-2.5" />
                            Deep Research
                          </span>
                        )}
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
                      {thread.preview && (
                        <p className="text-[12px] leading-snug line-clamp-2" style={{ color: N500 }}>
                          {thread.preview}
                        </p>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {deletable && (
                        <button
                          onClick={() => setConfirmId(thread.id)}
                          disabled={isDeleting}
                          className="flex items-center justify-center w-7 h-7 rounded-lg transition-opacity hover:opacity-70 disabled:opacity-40"
                          style={{ background: CORAL + "12", color: CORAL }}
                          data-testid={`conversation-delete-${thread.id}`}
                          aria-label="Delete conversation"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => navigate(`${areaPath}?thread=${thread.id}`)}
                        className="flex items-center gap-1 text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-opacity hover:opacity-70"
                        style={{ background: areaColors.bg, color: areaColors.text }}
                        data-testid={`conversation-continue-${thread.id}`}
                      >
                        Continue
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Delete confirmation */}
      <AlertDialog open={confirmId !== null} onOpenChange={(open) => { if (!open) setConfirmId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmThread?.title
                ? <>"{confirmThread.title}" will be removed from your view. Admins can still access it if needed.</>
                : "This conversation will be removed from your view. Admins can still access it if needed."
              }
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="conversation-delete-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmId) {
                  deleteMutation.mutate(confirmId);
                  setConfirmId(null);
                }
              }}
              style={{ background: CORAL }}
              data-testid="conversation-delete-confirm"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PortalLayout>
  );
}
