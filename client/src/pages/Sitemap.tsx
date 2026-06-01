import { Lock, ShieldCheck, Globe, CreditCard, ArrowRight, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Link } from "wouter";

type AccessLevel = "public" | "auth" | "admin";

interface RouteNode {
  path: string;
  label: string;
  description?: string;
  children?: RouteNode[];
}

interface Section {
  title: string;
  access: AccessLevel;
  color: string;
  bgColor: string;
  borderColor: string;
  icon: React.ReactNode;
  routes: RouteNode[];
}

const sections: Section[] = [
  {
    title: "Public Website",
    access: "public",
    color: "text-emerald-700 dark:text-emerald-400",
    bgColor: "bg-emerald-50 dark:bg-emerald-950/30",
    borderColor: "border-emerald-200 dark:border-emerald-800",
    icon: <Globe className="w-4 h-4" />,
    routes: [
      { path: "/", label: "Home", description: "Landing page with hero, services, membership & newsletter" },
      {
        path: "/consult", label: "Consult", description: "What we do & service pillars",
        children: [
          { path: "/consult/:pillarId", label: "Pillar Detail", description: "Individual service pillar page" },
        ],
      },
      { path: "/research", label: "Research / Pricing", description: "Pricing tiers and research service details" },
      { path: "/tools", label: "Tools", description: "Research tools overview" },
      {
        path: "/case-studies", label: "Case Studies", description: "All case studies listing",
        children: [
          { path: "/case-study/:id", label: "Case Study Detail", description: "Individual case study page" },
        ],
      },
      { path: "/contact", label: "Contact", description: "Get in touch form" },
      { path: "/test24-basic", label: "Test24 Basic", description: "Basic 24-hour research service detail" },
      { path: "/test24-pro", label: "Test24 Pro", description: "Pro 24-hour research service detail" },
      { path: "/claim-coupon", label: "Claim Coupon", description: "Unique coupon claim signup" },
      { path: "/reset-password", label: "Reset Password", description: "Password reset flow" },
    ],
  },
  {
    title: "Legal & Misc",
    access: "public",
    color: "text-slate-600 dark:text-slate-400",
    bgColor: "bg-slate-50 dark:bg-slate-900/40",
    borderColor: "border-slate-200 dark:border-slate-700",
    icon: <Globe className="w-4 h-4" />,
    routes: [
      { path: "/privacy-policy", label: "Privacy Policy" },
      { path: "/terms-of-use", label: "Terms of Use" },
      { path: "/cookie-policy", label: "Cookie Policy" },
      { path: "/careers/client-service-specialist", label: "Careers — Client Service Specialist" },
    ],
  },
  {
    title: "Checkout & Payments",
    access: "public",
    color: "text-amber-700 dark:text-amber-400",
    bgColor: "bg-amber-50 dark:bg-amber-950/30",
    borderColor: "border-amber-200 dark:border-amber-800",
    icon: <CreditCard className="w-4 h-4" />,
    routes: [
      { path: "/checkout", label: "Checkout Hub", description: "Central checkout entry" },
      { path: "/checkout/basic-payg", label: "Basic PAYG Checkout", description: "Pay-as-you-go basic research" },
      { path: "/checkout/pro-payg", label: "Pro PAYG Checkout", description: "Pay-as-you-go pro research" },
      { path: "/checkout/basic-members", label: "Basic Members Checkout", description: "Discounted basic for members" },
      { path: "/checkout/pro-members", label: "Pro Members Checkout", description: "Discounted pro for members" },
      { path: "/checkout/membership-entry", label: "Membership — Entry", description: "Entry plan purchase" },
      { path: "/checkout/membership-gold", label: "Membership — Gold / Growth", description: "Gold or Growth plan purchase" },
      { path: "/checkout/membership-platinum", label: "Membership — Platinum / Scale", description: "Platinum or Scale plan purchase" },
      { path: "/payment/return", label: "Payment Return", description: "Post-payment confirmation or cancellation" },
    ],
  },
  {
    title: "Members Portal",
    access: "auth",
    color: "text-violet-700 dark:text-violet-400",
    bgColor: "bg-violet-50 dark:bg-violet-950/30",
    borderColor: "border-violet-200 dark:border-violet-800",
    icon: <Lock className="w-4 h-4" />,
    routes: [
      { path: "/portal/dashboard", label: "Dashboard", description: "Credits, journey phase cards, stats & studies portfolio" },
      {
        path: "/portal/explore", label: "Explore Phase", description: "Phase 1 — discover market signals",
        children: [
          { path: "/portal/explore/trends", label: "Trends & Insights Library", description: "Full trends library with view toggle" },
          { path: "/portal/explore/insights/:slug", label: "Insight Detail", description: "Individual report/insight page" },
        ],
      },
      {
        path: "/portal/test", label: "Test Phase", description: "Phase 2 — launch and manage research briefs",
        children: [
          { path: "/portal/launch", label: "Launch a Brief", description: "Brief wizard: Pay Online / Invoice / Credits" },
        ],
      },
      { path: "/portal/act", label: "Act Phase", description: "Phase 3 — gaps, next steps & planning" },
      { path: "/portal/health", label: "Health", description: "Platform / service health status" },
      { path: "/portal/deals", label: "Member Deals", description: "Exclusive deals for members" },
      { path: "/portal/reports/:id", label: "Report Detail", description: "Gated full report view" },
      { path: "/portal/settings", label: "Settings", description: "Account and profile settings" },
    ],
  },
  {
    title: "Admin Portal",
    access: "admin",
    color: "text-rose-700 dark:text-rose-400",
    bgColor: "bg-rose-50 dark:bg-rose-950/30",
    borderColor: "border-rose-200 dark:border-rose-800",
    icon: <ShieldCheck className="w-4 h-4" />,
    routes: [
      { path: "/portal/admin", label: "Admin Portal", description: "Overview, Companies, Users, Orders, Briefs, Reports, Deals tabs" },
      { path: "/portal/admin/companies/:companyId", label: "Company Detail", description: "Per-company activity log & view-as-company mode" },
      { path: "/portal/credits", label: "Credits & Billing (Admin)", description: "Credit ledger and billing management" },
    ],
  },
];

const redirects = [
  { from: "/innovatr-consult", to: "/consult" },
  { from: "/innovatr-intelligence", to: "/#membership" },
  { from: "/portal/trends", to: "/portal/explore/trends" },
  { from: "/portal/research", to: "/portal/test" },
];

const accessBadge: Record<AccessLevel, React.ReactNode> = {
  public: <Badge variant="outline" className="text-emerald-700 border-emerald-300 dark:text-emerald-400 dark:border-emerald-700 text-xs">Public</Badge>,
  auth: <Badge variant="outline" className="text-violet-700 border-violet-300 dark:text-violet-400 dark:border-violet-700 text-xs">Auth Required</Badge>,
  admin: <Badge variant="outline" className="text-rose-700 border-rose-300 dark:text-rose-400 dark:border-rose-700 text-xs">Admin Only</Badge>,
};

function RouteCard({ route, depth = 0 }: { route: RouteNode; depth?: number }) {
  return (
    <div className={depth > 0 ? "ml-4 border-l border-dashed border-muted-foreground/20 pl-4" : ""}>
      <div className="py-2">
        <div className="flex items-start gap-2">
          <code className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground shrink-0 mt-0.5">
            {route.path}
          </code>
          <div>
            <span className="text-sm font-medium text-foreground">{route.label}</span>
            {route.description && (
              <p className="text-xs text-muted-foreground mt-0.5">{route.description}</p>
            )}
          </div>
        </div>
      </div>
      {route.children?.map((child) => (
        <RouteCard key={child.path} route={child} depth={depth + 1} />
      ))}
    </div>
  );
}

export default function Sitemap() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-6xl mx-auto px-6 py-12">
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-3">
            <Link href="/" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
              Innovatr
            </Link>
            <span className="text-muted-foreground">/</span>
            <span className="text-sm text-foreground">Sitemap</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-2">Route Architecture</h1>
          <p className="text-muted-foreground">
            All pages and routes mapped by section and access level.
          </p>

          <div className="flex flex-wrap items-center gap-3 mt-4">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Globe className="w-3.5 h-3.5 text-emerald-600" />
              <span>Public — no login needed</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="w-3.5 h-3.5 text-violet-600" />
              <span>Auth Required — logged-in members</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="w-3.5 h-3.5 text-rose-600" />
              <span>Admin Only — restricted to admins</span>
            </div>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {sections.map((section) => (
            <div
              key={section.title}
              className={`rounded-md border ${section.borderColor} ${section.bgColor} p-5`}
            >
              <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                <div className={`flex items-center gap-2 font-semibold text-sm ${section.color}`}>
                  {section.icon}
                  {section.title}
                </div>
                {accessBadge[section.access]}
              </div>
              <div className="divide-y divide-border/50">
                {section.routes.map((route) => (
                  <RouteCard key={route.path} route={route} />
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-8 rounded-md border border-border bg-muted/30 p-5">
          <h2 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2">
            <ArrowRight className="w-4 h-4 text-muted-foreground" />
            Redirects
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {redirects.map((r) => (
              <div key={r.from} className="flex items-center gap-2 text-xs">
                <code className="font-mono bg-background px-1.5 py-0.5 rounded border border-border text-muted-foreground">
                  {r.from}
                </code>
                <ArrowRight className="w-3 h-3 text-muted-foreground shrink-0" />
                <code className="font-mono bg-background px-1.5 py-0.5 rounded border border-border text-foreground">
                  {r.to}
                </code>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-8 rounded-md border border-border bg-muted/30 p-5">
          <h2 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2">
            <ExternalLink className="w-4 h-4 text-muted-foreground" />
            Backend API Routes (proxied under <code className="font-mono text-xs">/api</code>)
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { group: "Auth", routes: ["POST /api/auth/login", "POST /api/auth/logout", "POST /api/auth/register", "GET /api/auth/me", "POST /api/auth/reset-password"] },
              { group: "Reports", routes: ["GET /api/reports", "GET /api/reports/:id", "POST /api/reports", "PATCH /api/reports/:id", "DELETE /api/reports/:id"] },
              { group: "Orders & Payments", routes: ["POST /api/orders", "GET /api/orders", "GET /api/orders/:id", "POST /api/payment/intent", "POST /api/payment/webhook"] },
              { group: "Briefs", routes: ["GET /api/briefs", "POST /api/briefs", "PATCH /api/briefs/:id"] },
              { group: "Members", routes: ["GET /api/member/credits", "POST /api/member/credits/deduct", "GET /api/member/deals"] },
              { group: "Dig ETL Proxy", routes: ["GET /api/member/dig/trends", "GET /api/member/dig/insights", "POST /api/member/dig/search", "+ 6 more routes"] },
              { group: "Admin", routes: ["GET /api/admin/users", "GET /api/admin/companies", "GET /api/admin/overview", "GET /api/admin/activity"] },
              { group: "Mailers", routes: ["GET /api/mailers", "POST /api/mailers", "PATCH /api/mailers/:id"] },
            ].map((g) => (
              <div key={g.group}>
                <p className="text-xs font-semibold text-foreground mb-1">{g.group}</p>
                <ul className="space-y-0.5">
                  {g.routes.map((r) => (
                    <li key={r}>
                      <code className="text-xs font-mono text-muted-foreground">{r}</code>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
