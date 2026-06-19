import { lazy, Suspense } from "react";
import { MessageSquare } from "lucide-react";
import PortalLayout from "./PortalLayout";
import { PortalBreadcrumbs } from "@/components/portal/PortalBreadcrumbs";

const ResearchAssistant = lazy(() => import("@/components/portal/ResearchAssistant"));

const VIO = "#5566EE";

export default function AskPage() {
  return (
    <PortalLayout>
      <div className="portal-workspace">
        {/* Gradient header (mirrors Explore style) */}
        <div
          className="flex flex-col gap-3 px-4 sm:px-8 py-5 sm:py-7"
          style={{ background: "linear-gradient(135deg, #2840B8 0%, #3B52CA 50%, #5566EE 100%)" }}
        >
          <PortalBreadcrumbs
            items={[
              { label: "Portal", href: "/portal/dashboard" },
              { label: "Ask Innovatr" },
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
                AI Research Assistant
              </span>
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl leading-tight text-white">Ask Innovatr</h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.62)" }}>
              Ask questions across your studies, client reports, and the Innovatr trends library. Threaded conversations saved to your account.
            </p>
          </div>
        </div>

        {/* ResearchAssistant full-page */}
        <div className="px-4 sm:px-8 py-6">
          <Suspense fallback={
            <div className="flex items-center justify-center py-24">
              <div className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: VIO, borderTopColor: "transparent" }} />
                <span className="text-sm" style={{ color: "#8A7260" }}>Loading Ask Innovatr…</span>
              </div>
            </div>
          }>
            <ResearchAssistant defaultSource="combined" />
          </Suspense>
        </div>
      </div>
    </PortalLayout>
  );
}
