import { useState } from "react";
import { Link } from "wouter";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Database,
  Map,
  ArrowRight,
  User,
  Building2,
  ShoppingCart,
  BarChart3,
  Mail,
  Activity,
  Globe,
  Lock,
  ShieldCheck,
  ChevronRight,
  Layers,
  CreditCard,
  FileText,
  Zap,
  BookOpen,
  FlaskConical,
  TrendingUp,
  CheckCircle2,
  Circle,
  ArrowDown,
} from "lucide-react";

// ─── DB SCHEMA ────────────────────────────────────────────────────────────────

interface Column {
  name: string;
  type: string;
  note?: string;
}

interface TableDef {
  name: string;
  columns: Column[];
  relations?: string[];
}

interface TableGroup {
  label: string;
  color: string;
  bgColor: string;
  borderColor: string;
  icon: React.ReactNode;
  tables: TableDef[];
}

const tableGroups: TableGroup[] = [
  {
    label: "Auth & Users",
    color: "text-violet-700 dark:text-violet-400",
    bgColor: "bg-violet-50 dark:bg-violet-950/30",
    borderColor: "border-violet-200 dark:border-violet-800",
    icon: <User className="w-3.5 h-3.5" />,
    tables: [
      {
        name: "users",
        relations: ["companies (companyId)", "company_memberships", "sessions", "orders", "activity_events"],
        columns: [
          { name: "id", type: "PK" },
          { name: "email / username", type: "text", note: "unique identifiers" },
          { name: "passwordHash", type: "text" },
          { name: "name / surname", type: "text" },
          { name: "companyId", type: "FK → companies" },
          { name: "role", type: "enum", note: "ADMIN | MEMBER" },
          { name: "membershipTier", type: "enum", note: "STARTER | GROWTH | SCALE" },
          { name: "creditsBasic / creditsPro", type: "int" },
          { name: "pulseSubscribed", type: "bool" },
          { name: "lastLoginAt / lastActivityDate", type: "timestamp" },
        ],
      },
      {
        name: "sessions",
        relations: ["users (userId)", "companies (companyId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId", type: "FK → users" },
          { name: "tokenHash", type: "text", note: "HTTP-only cookie" },
          { name: "ipAddress / userAgent", type: "text" },
          { name: "expiresAt", type: "timestamp" },
        ],
      },
      {
        name: "password_resets",
        relations: ["users (userId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId", type: "FK → users" },
          { name: "tokenHash", type: "text" },
          { name: "expiresAt", type: "timestamp", note: "7 days TTL" },
          { name: "usedAt", type: "timestamp" },
        ],
      },
    ],
  },
  {
    label: "Companies & Membership",
    color: "text-blue-700 dark:text-blue-400",
    bgColor: "bg-blue-50 dark:bg-blue-950/30",
    borderColor: "border-blue-200 dark:border-blue-800",
    icon: <Building2 className="w-3.5 h-3.5" />,
    tables: [
      {
        name: "companies",
        relations: ["users", "company_memberships", "studies", "client_reports", "credit_ledger"],
        columns: [
          { name: "id", type: "PK" },
          { name: "name / domain", type: "text" },
          { name: "tier", type: "enum" },
          { name: "basicCreditsTotal/Used", type: "int", note: "pooled credits" },
          { name: "proCreditsTotal/Used", type: "int" },
          { name: "contractStart / End", type: "date" },
          { name: "monthlyFee", type: "decimal" },
        ],
      },
      {
        name: "company_memberships",
        relations: ["users (userId)", "companies (companyId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId", type: "FK → users" },
          { name: "companyId", type: "FK → companies" },
          { name: "role", type: "enum" },
          { name: "status", type: "enum" },
        ],
      },
      {
        name: "company_invites",
        relations: ["companies (companyId)", "users (invitedByUserId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "companyId", type: "FK → companies" },
          { name: "email", type: "text" },
          { name: "tokenHash", type: "text" },
          { name: "expiresAt / acceptedAt", type: "timestamp" },
        ],
      },
    ],
  },
  {
    label: "Research & Reports",
    color: "text-emerald-700 dark:text-emerald-400",
    bgColor: "bg-emerald-50 dark:bg-emerald-950/30",
    borderColor: "border-emerald-200 dark:border-emerald-800",
    icon: <FileText className="w-3.5 h-3.5" />,
    tables: [
      {
        name: "reports",
        relations: ["report_events", "report_last_viewed"],
        columns: [
          { name: "id / slug", type: "PK / unique" },
          { name: "category", type: "enum", note: "Insights|Launch|IRL|Inside" },
          { name: "accessLevel", type: "enum", note: "public | member | paid" },
          { name: "allowedTiers", type: "text[]" },
          { name: "creditType / creditCost", type: "enum / int" },
          { name: "pdfUrl / coverImageUrl", type: "text" },
          { name: "isFeatured / isArchived", type: "bool" },
          { name: "publishAt / unpublishAt", type: "timestamp" },
        ],
      },
      {
        name: "client_reports",
        relations: ["companies (companyId)", "client_report_data_files", "studies"],
        columns: [
          { name: "id", type: "PK" },
          { name: "companyId", type: "FK → companies" },
          { name: "studyType / status", type: "enum" },
          { name: "pdfUrl / dashboardUrl", type: "text" },
          { name: "topIdeaLabel / IdeaScore", type: "text / decimal" },
          { name: "deliveredAt", type: "timestamp" },
        ],
      },
      {
        name: "brief_submissions",
        relations: ["companies (companyId)", "orders (paymentIntentId)", "studies"],
        columns: [
          { name: "id", type: "PK" },
          { name: "companyId", type: "FK → companies" },
          { name: "studyType / numIdeas", type: "enum / int" },
          { name: "numConsumers", type: "int" },
          { name: "paymentMethod", type: "enum", note: "online|invoice|credits" },
          { name: "basicCreditsUsed / proCreditsUsed", type: "int" },
          { name: "status", type: "enum" },
        ],
      },
      {
        name: "studies",
        relations: ["companies", "brief_submissions (briefId)", "client_reports (clientReportId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "companyId", type: "FK → companies" },
          { name: "briefId", type: "FK → brief_submissions" },
          { name: "clientReportId", type: "FK → client_reports" },
          { name: "status", type: "enum", note: "unified view" },
          { name: "isTest24", type: "bool" },
        ],
      },
      {
        name: "sandbox_runs",
        relations: ["companies (companyId)", "users (userId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId / companyId", type: "FK" },
          { name: "concept", type: "text" },
          { name: "interestScore / commitmentScore / ideaScore", type: "decimal" },
        ],
      },
    ],
  },
  {
    label: "Orders & Billing",
    color: "text-amber-700 dark:text-amber-400",
    bgColor: "bg-amber-50 dark:bg-amber-950/30",
    borderColor: "border-amber-200 dark:border-amber-800",
    icon: <CreditCard className="w-3.5 h-3.5" />,
    tables: [
      {
        name: "orders",
        relations: ["users (userId)", "order_items", "payment_intents"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId", type: "FK → users" },
          { name: "amount / currency", type: "decimal / text" },
          { name: "purchaseType", type: "enum" },
          { name: "status", type: "enum" },
          { name: "invoiceRequested", type: "bool" },
          { name: "vatNumber / businessRegNumber", type: "text" },
        ],
      },
      {
        name: "order_items",
        relations: ["orders (orderId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "orderId", type: "FK → orders" },
          { name: "type / referenceId", type: "enum / int" },
          { name: "quantity / unitAmount", type: "int / decimal" },
        ],
      },
      {
        name: "payment_intents",
        relations: ["orders (orderId)", "payment_events"],
        columns: [
          { name: "id", type: "PK" },
          { name: "orderId", type: "FK → orders" },
          { name: "providerKey", type: "enum", note: "payfast|stripe|zapper" },
          { name: "providerIntentId", type: "text" },
          { name: "status", type: "enum" },
        ],
      },
      {
        name: "payment_events",
        relations: ["payment_intents (intentId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "intentId", type: "FK → payment_intents" },
          { name: "eventType", type: "text" },
          { name: "verifiedSignature", type: "bool" },
          { name: "payload", type: "json" },
        ],
      },
      {
        name: "credit_ledger",
        relations: ["companies", "users", "orders", "brief_submissions"],
        columns: [
          { name: "id", type: "PK" },
          { name: "companyId / userId", type: "FK" },
          { name: "creditType", type: "enum", note: "basic | pro" },
          { name: "transactionType", type: "enum", note: "debit | credit" },
          { name: "amount / balanceAfter", type: "int" },
          { name: "orderId / briefId", type: "FK" },
        ],
      },
      {
        name: "subscriptions",
        relations: ["users (userId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId", type: "FK → users" },
          { name: "planType / amount", type: "enum / decimal" },
          { name: "payfastToken", type: "text" },
          { name: "status / nextBillingDate", type: "enum / date" },
        ],
      },
    ],
  },
  {
    label: "Marketing & Engagement",
    color: "text-rose-700 dark:text-rose-400",
    bgColor: "bg-rose-50 dark:bg-rose-950/30",
    borderColor: "border-rose-200 dark:border-rose-800",
    icon: <Mail className="w-3.5 h-3.5" />,
    tables: [
      {
        name: "mailer_subscriptions",
        columns: [
          { name: "id", type: "PK" },
          { name: "name / email / company", type: "text" },
          { name: "industry", type: "text" },
          { name: "subscribedAt", type: "timestamp" },
        ],
      },
      {
        name: "insight_mailers",
        columns: [
          { name: "id", type: "PK" },
          { name: "mailerNumber / month", type: "int / text" },
          { name: "topic / subjectLine", type: "text" },
          { name: "status / channel", type: "enum" },
          { name: "scheduledDate / sendTime", type: "date / time" },
        ],
      },
      {
        name: "coupon_claims",
        columns: [
          { name: "id", type: "PK" },
          { name: "name / email", type: "text" },
          { name: "couponCode", type: "text", note: "unique per claim" },
          { name: "claimedAt", type: "timestamp" },
        ],
      },
      {
        name: "inquiries",
        columns: [
          { name: "id", type: "PK" },
          { name: "customerName / Email / Company", type: "text" },
          { name: "purchaseType / amount", type: "enum / decimal" },
        ],
      },
      {
        name: "report_requests",
        relations: ["users (userId)", "companies (companyId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId / companyId", type: "FK" },
          { name: "topic / reason", type: "text" },
          { name: "status / adminNotes", type: "enum / text" },
        ],
      },
    ],
  },
  {
    label: "Analytics & Content",
    color: "text-slate-700 dark:text-slate-400",
    bgColor: "bg-slate-50 dark:bg-slate-900/40",
    borderColor: "border-slate-200 dark:border-slate-700",
    icon: <Activity className="w-3.5 h-3.5" />,
    tables: [
      {
        name: "activity_events",
        relations: ["users (userId)", "companies (companyId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId / companyId", type: "FK" },
          { name: "actionType / entityType", type: "enum" },
          { name: "entityId / entityName", type: "int / text" },
          { name: "metadata", type: "json" },
        ],
      },
      {
        name: "report_events",
        relations: ["reports (reportId)", "users (userId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "reportId / userId", type: "FK" },
          { name: "eventType", type: "enum", note: "view | download" },
          { name: "memberTier / actorType", type: "enum" },
        ],
      },
      {
        name: "report_last_viewed",
        relations: ["reports (reportId)", "users (userId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "reportId / userId", type: "FK" },
          { name: "viewCount", type: "int" },
          { name: "lastViewedAt / firstViewedAt", type: "timestamp" },
        ],
      },
      {
        name: "case_studies",
        columns: [
          { name: "id / slug", type: "PK / unique" },
          { name: "client / industry", type: "text" },
          { name: "headline / problem / process / results", type: "text" },
          { name: "isActive / sortOrder", type: "bool / int" },
        ],
      },
      {
        name: "admin_preferences",
        relations: ["users (userId)"],
        columns: [
          { name: "id", type: "PK" },
          { name: "userId", type: "FK → users" },
          { name: "dailyDigest / newOrderAlerts", type: "bool" },
          { name: "lowCreditAlerts / newUserAlerts", type: "bool" },
        ],
      },
    ],
  },
];

function TableCard({ table }: { table: TableDef }) {
  return (
    <div className="bg-background rounded-md border border-border">
      <div className="px-3 py-2 border-b border-border">
        <span className="text-xs font-mono font-semibold text-foreground">{table.name}</span>
      </div>
      {table.relations && table.relations.length > 0 && (
        <div className="px-3 py-1.5 border-b border-border/50 flex flex-wrap gap-1">
          {table.relations.map((r) => (
            <span key={r} className="text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground font-mono">
              → {r}
            </span>
          ))}
        </div>
      )}
      <div className="divide-y divide-border/40">
        {table.columns.map((col) => (
          <div key={col.name} className="flex items-center justify-between px-3 py-1.5 gap-2">
            <span className="text-xs font-mono text-foreground">{col.name}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {col.note && (
                <span className="text-[10px] text-muted-foreground italic">{col.note}</span>
              )}
              <Badge variant="outline" className="text-[10px] px-1 py-0 leading-4 h-auto font-mono">
                {col.type}
              </Badge>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── JOURNEYS ─────────────────────────────────────────────────────────────────

type StepType = "action" | "decision" | "system" | "end";

interface JourneyStep {
  label: string;
  description?: string;
  type: StepType;
  route?: string;
  branches?: { label: string; steps: JourneyStep[] }[];
}

interface Journey {
  id: string;
  title: string;
  actor: string;
  actorIcon: React.ReactNode;
  color: string;
  bgColor: string;
  borderColor: string;
  badgeColor: string;
  description: string;
  steps: JourneyStep[];
}

const journeys: Journey[] = [
  {
    id: "visitor",
    title: "Visitor → Member",
    actor: "Anonymous Visitor",
    actorIcon: <Globe className="w-4 h-4" />,
    color: "text-emerald-700 dark:text-emerald-400",
    bgColor: "bg-emerald-50 dark:bg-emerald-950/20",
    borderColor: "border-emerald-200 dark:border-emerald-800",
    badgeColor: "text-emerald-700 border-emerald-300 dark:text-emerald-400 dark:border-emerald-700",
    description: "How a cold visitor discovers Innovatr and converts to a paying member.",
    steps: [
      { label: "Lands on Home Page", route: "/", type: "action", description: "Hero section, services overview, trends carousel, membership section" },
      { label: "Browses Services", type: "action", description: "Visits /consult, /research, /tools, or /case-studies to understand offerings" },
      { label: "Ready to buy?", type: "decision", branches: [
        { label: "Needs a one-off study", steps: [
          { label: "Views Test24 Detail", route: "/test24-basic or /test24-pro", type: "action" },
          { label: "Goes to Checkout", route: "/checkout/basic-payg or /checkout/pro-payg", type: "action" },
          { label: "Completes Payment", type: "system", description: "PayFast / Stripe / Zapper webhook fires → order confirmed" },
          { label: "Study Delivered", type: "end", description: "Order record created; email notification sent via Resend" },
        ]},
        { label: "Wants membership", steps: [
          { label: "Selects Membership Plan", route: "/checkout/membership-entry|gold|platinum", type: "action" },
          { label: "Completes Payment", type: "system", description: "Subscription created; user role upgraded to MEMBER" },
          { label: "Redirected to Portal", route: "/portal/dashboard", type: "end" },
        ]},
        { label: "Wants more info", steps: [
          { label: "Contacts Sales", route: "/contact", type: "action" },
          { label: "Inquiry stored in DB", type: "system", description: "Admin notified by email; inquiry record saved" },
          { label: "Sales follow-up", type: "end" },
        ]},
      ]},
    ],
  },
  {
    id: "member-research",
    title: "Member Research Journey",
    actor: "Authenticated Member",
    actorIcon: <Lock className="w-4 h-4" />,
    color: "text-violet-700 dark:text-violet-400",
    bgColor: "bg-violet-50 dark:bg-violet-950/20",
    borderColor: "border-violet-200 dark:border-violet-800",
    badgeColor: "text-violet-700 border-violet-300 dark:text-violet-400 dark:border-violet-700",
    description: "The core 3-phase research journey that members progress through in the portal.",
    steps: [
      { label: "Log In", type: "action", description: "Session created with HTTP-only cookie" },
      { label: "Dashboard", route: "/portal/dashboard", type: "action", description: "Sees credits balance, phase cards, active studies, and stats" },
      {
        label: "Phase 1 — Explore", route: "/portal/explore", type: "action",
        description: "Discover market signals before committing to research",
      },
      { label: "Explore Activities", type: "decision", branches: [
        { label: "Browse trends", steps: [
          { label: "Trends Library", route: "/portal/explore/trends", type: "action", description: "Filter by Insights / Launch / IRL / Inside" },
          { label: "Read Insight Detail", route: "/portal/explore/insights/:slug", type: "end" },
        ]},
        { label: "Run Sandbox", steps: [
          { label: "AI Concept Sandbox", route: "/portal/explore", type: "action", description: "Enter concept → get scored interest/commitment/idea" },
          { label: "Result persisted to sandbox_runs", type: "end", description: "Score stored for later reference" },
        ]},
      ]},
      {
        label: "Phase 2 — Test", route: "/portal/test", type: "action",
        description: "Launch structured research to validate ideas at scale",
      },
      { label: "Launch a Brief", route: "/portal/launch", type: "action", description: "Brief wizard: objectives, audience, concepts, files" },
      { label: "Choose Payment Method", type: "decision", branches: [
        { label: "Pay Online", steps: [
          { label: "Redirected to Checkout", route: "/checkout/basic-members or /checkout/pro-members", type: "action" },
          { label: "Payment processed", type: "system", description: "PayFast webhook → order confirmed, brief_submission updated" },
        ]},
        { label: "Invoice Me", steps: [
          { label: "Invoice request stored", type: "system", description: "Admin notified; manual invoice issued" },
        ]},
        { label: "Use Credits", steps: [
          { label: "Credits deducted", type: "system", description: "credit_ledger debit entry created; brief status → submitted" },
        ]},
      ]},
      { label: "Brief in Pipeline", type: "system", description: "Admin drags brief through kanban: Submitted → In Progress → Delivered" },
      {
        label: "Phase 3 — Act", route: "/portal/act", type: "action",
        description: "Review findings and plan next steps",
      },
      { label: "Review Study Results", type: "action", description: "Access client_reports: top idea scores, verbatims, CSV data" },
      { label: "Identify Gaps & Next Steps", route: "/portal/act", type: "end", description: "Planning assistant guides actions based on results" },
    ],
  },
  {
    id: "admin",
    title: "Admin Operations",
    actor: "Admin User",
    actorIcon: <ShieldCheck className="w-4 h-4" />,
    color: "text-rose-700 dark:text-rose-400",
    bgColor: "bg-rose-50 dark:bg-rose-950/20",
    borderColor: "border-rose-200 dark:border-rose-800",
    badgeColor: "text-rose-700 border-rose-300 dark:text-rose-400 dark:border-rose-700",
    description: "Key operational flows available only to admin users.",
    steps: [
      { label: "Log In as Admin", type: "action", description: "role = ADMIN unlocked; AdminOnly wrapper grants access" },
      { label: "Admin Portal", route: "/portal/admin", type: "action", description: "6 tabs: Overview, Companies, Users, Orders, Briefs, Reports" },
      { label: "Which operation?", type: "decision", branches: [
        { label: "Manage Briefs", steps: [
          { label: "Briefs Kanban", type: "action", description: "Drag across: Submitted → In Review → In Progress → QA → Delivered" },
          { label: "Brief status updated in DB", type: "end", description: "brief_submissions.status persisted; member notified" },
        ]},
        { label: "Manage Companies", steps: [
          { label: "Create / Edit Company", type: "action", description: "Set pooled credits, contract dates, tier" },
          { label: "Company Detail Page", route: "/portal/admin/companies/:id", type: "action", description: "View activity log, impersonate via view-as-company mode" },
          { label: "Welcome email sent", type: "end", description: "Resend welcome email fired on company creation" },
        ]},
        { label: "Manage Reports", steps: [
          { label: "Upload / Edit Report", type: "action", description: "Set category, access level, cover image, PDF, allowed tiers" },
          { label: "Report published", type: "end", description: "Appears in member Trends Library filtered by their tier" },
        ]},
        { label: "View Analytics", steps: [
          { label: "Overview Tab", type: "action", description: "Test24 tracker, free reports count, research snapshot" },
          { label: "Activity events queried", type: "end", description: "activity_events table aggregated for engagement metrics" },
        ]},
      ]},
    ],
  },
  {
    id: "payment",
    title: "Payment Flow",
    actor: "Any User",
    actorIcon: <CreditCard className="w-4 h-4" />,
    color: "text-amber-700 dark:text-amber-400",
    bgColor: "bg-amber-50 dark:bg-amber-950/20",
    borderColor: "border-amber-200 dark:border-amber-800",
    badgeColor: "text-amber-700 border-amber-300 dark:text-amber-400 dark:border-amber-700",
    description: "End-to-end payment processing from checkout to order confirmation.",
    steps: [
      { label: "User selects a product", type: "action", description: "Research study, membership plan, or credit pack" },
      { label: "Order Created", type: "system", description: "POST /api/orders → order record + order_items written to DB" },
      { label: "Payment Intent Generated", type: "system", description: "POST /api/payment/intent → provider key selected (PayFast / Stripe / Zapper)" },
      { label: "User redirected to provider", type: "action", description: "PayFast hosted page or Stripe checkout opens" },
      { label: "Payment outcome?", type: "decision", branches: [
        { label: "Success", steps: [
          { label: "Webhook received", type: "system", description: "POST /api/payment/webhook → signature verified (IP whitelist + HMAC)" },
          { label: "payment_events record created", type: "system" },
          { label: "Order status → completed", type: "system", description: "User credits topped up or membership tier upgraded" },
          { label: "Admin email notification", type: "system", description: "Resend fires new-order alert to admin" },
          { label: "User lands on /payment/return", route: "/payment/return", type: "end", description: "Success state shown" },
        ]},
        { label: "Cancelled / Failed", steps: [
          { label: "User lands on /payment/cancel", route: "/payment/cancel", type: "end", description: "Order status → cancelled; user prompted to retry" },
        ]},
      ]},
    ],
  },
  {
    id: "email",
    title: "Email Flows",
    actor: "System (Resend)",
    actorIcon: <Mail className="w-4 h-4" />,
    color: "text-sky-700 dark:text-sky-400",
    bgColor: "bg-sky-50 dark:bg-sky-950/20",
    borderColor: "border-sky-200 dark:border-sky-800",
    badgeColor: "text-sky-700 border-sky-300 dark:text-sky-400 dark:border-sky-700",
    description: "All automated email triggers in the system.",
    steps: [
      { label: "Email Trigger?", type: "decision", branches: [
        { label: "New Order", steps: [
          { label: "Order webhook → completed", type: "system" },
          { label: "Admin new-order alert email", type: "end", description: "Sent via Resend to admin address" },
        ]},
        { label: "New Company", steps: [
          { label: "Admin creates company", type: "system" },
          { label: "Welcome email to company admin", type: "end" },
        ]},
        { label: "Password Reset", steps: [
          { label: "User requests reset", route: "/reset-password", type: "action" },
          { label: "Token stored in password_resets (7-day TTL)", type: "system" },
          { label: "Reset link email sent via Resend", type: "end" },
        ]},
        { label: "Daily Admin Digest", steps: [
          { label: "Cron triggers at scheduled time", type: "system" },
          { label: "Aggregates activity_events stats", type: "system" },
          { label: "Digest email sent to admins", type: "end" },
        ]},
        { label: "Pulse Newsletter", steps: [
          { label: "User subscribes on homepage", type: "action", description: "Stored in mailer_subscriptions" },
          { label: "insight_mailers scheduled by admin", type: "system" },
          { label: "Newsletter sent on scheduled date", type: "end" },
        ]},
      ]},
    ],
  },
];

const stepTypeStyles: Record<StepType, string> = {
  action: "bg-background border-border text-foreground",
  decision: "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300",
  system: "bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400",
  end: "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300",
};

const stepTypeLabel: Record<StepType, string> = {
  action: "User",
  decision: "Branch",
  system: "System",
  end: "End",
};

function StepNode({ step, depth = 0 }: { step: JourneyStep; depth?: number }) {
  const isBranch = step.type === "decision" && step.branches;
  return (
    <div className={depth > 0 ? "" : ""}>
      <div className="flex flex-col items-center">
        <div className={`w-full rounded-md border px-3 py-2 ${stepTypeStyles[step.type]}`}>
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <span className="text-xs font-medium">{step.label}</span>
            <Badge variant="outline" className={`text-[10px] h-auto py-0 px-1 leading-4 shrink-0 ${
              step.type === "decision" ? "border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-400" :
              step.type === "system" ? "border-slate-300 text-slate-500 dark:border-slate-600" :
              step.type === "end" ? "border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-400" :
              "border-border text-muted-foreground"
            }`}>
              {stepTypeLabel[step.type]}
            </Badge>
          </div>
          {step.description && (
            <p className="text-[11px] text-muted-foreground mt-1">{step.description}</p>
          )}
          {step.route && (
            <code className="text-[10px] font-mono text-muted-foreground/70 mt-0.5 block">{step.route}</code>
          )}
        </div>

        {!isBranch && (
          <div className="w-px h-4 bg-border" />
        )}
      </div>

      {isBranch && step.branches && (
        <div className="mt-1">
          <div className="w-px h-3 bg-border mx-auto" />
          <div className="flex gap-3 overflow-x-auto pb-1">
            {step.branches.map((branch) => (
              <div key={branch.label} className="flex-1 min-w-[160px]">
                <div className="text-[10px] font-semibold text-center text-muted-foreground mb-2 px-1 truncate" title={branch.label}>
                  {branch.label}
                </div>
                <div className="flex flex-col items-center gap-0">
                  {branch.steps.map((s, i) => (
                    <StepNode key={i} step={s} depth={depth + 1} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function JourneyCard({ journey }: { journey: Journey }) {
  return (
    <div className={`rounded-md border ${journey.borderColor} ${journey.bgColor} p-5`}>
      <div className="flex items-start justify-between gap-3 mb-1 flex-wrap">
        <div className={`flex items-center gap-2 font-semibold text-sm ${journey.color}`}>
          {journey.actorIcon}
          {journey.title}
        </div>
        <Badge variant="outline" className={`text-xs ${journey.badgeColor}`}>
          {journey.actor}
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground mb-5">{journey.description}</p>
      <div className="flex flex-col items-center gap-0">
        {journey.steps.map((step, i) => (
          <StepNode key={i} step={step} />
        ))}
      </div>
    </div>
  );
}

// ─── PAGE ─────────────────────────────────────────────────────────────────────

export default function SchemaAndJourneys() {
  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-6 py-12">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-3 flex-wrap">
            <Link href="/" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
              Innovatr
            </Link>
            <span className="text-muted-foreground">/</span>
            <Link href="/sitemap" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
              Sitemap
            </Link>
            <span className="text-muted-foreground">/</span>
            <span className="text-sm text-foreground">Schema & Journeys</span>
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-2">Schema & Journeys</h1>
          <p className="text-muted-foreground">Database schema grouped by domain, and user journey maps through the platform.</p>
        </div>

        <Tabs defaultValue="schema">
          <TabsList className="mb-6">
            <TabsTrigger value="schema" className="gap-2">
              <Database className="w-3.5 h-3.5" />
              Database Schema
            </TabsTrigger>
            <TabsTrigger value="journeys" className="gap-2">
              <Map className="w-3.5 h-3.5" />
              Mapped Journeys
            </TabsTrigger>
          </TabsList>

          {/* SCHEMA TAB */}
          <TabsContent value="schema">
            <div className="mb-4 flex flex-wrap gap-3">
              {tableGroups.map((g) => (
                <div key={g.label} className={`flex items-center gap-1.5 text-xs font-medium ${g.color}`}>
                  {g.icon}
                  {g.label}
                </div>
              ))}
            </div>

            <div className="space-y-8">
              {tableGroups.map((group) => (
                <div key={group.label}>
                  <div className={`flex items-center gap-2 text-sm font-semibold mb-3 ${group.color}`}>
                    {group.icon}
                    {group.label}
                    <span className="text-xs font-normal text-muted-foreground">({group.tables.length} tables)</span>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {group.tables.map((table) => (
                      <TableCard key={table.name} table={table} />
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 rounded-md border border-border bg-muted/30 p-4">
              <h3 className="text-sm font-semibold mb-3">Key Relationships</h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs text-muted-foreground">
                {[
                  "users → companies (companyId) many-to-one",
                  "users ↔ companies via company_memberships (many-to-many)",
                  "companies → client_reports (one-to-many)",
                  "orders → order_items (one-to-many)",
                  "orders → payment_intents (one-to-many)",
                  "payment_intents → payment_events (one-to-many)",
                  "brief_submissions + client_reports → studies (unified view)",
                  "reports → report_events → report_last_viewed",
                  "users → activity_events (audit log)",
                ].map((rel) => (
                  <div key={rel} className="flex items-start gap-1.5">
                    <ChevronRight className="w-3 h-3 shrink-0 mt-0.5 text-muted-foreground/50" />
                    <code className="font-mono text-[11px]">{rel}</code>
                  </div>
                ))}
              </div>
            </div>
          </TabsContent>

          {/* JOURNEYS TAB */}
          <TabsContent value="journeys">
            <div className="mb-5 flex flex-wrap gap-3 text-xs">
              {[
                { type: "action" as StepType, label: "User action" },
                { type: "decision" as StepType, label: "Branch / decision" },
                { type: "system" as StepType, label: "System / automated" },
                { type: "end" as StepType, label: "Journey end" },
              ].map(({ type, label }) => (
                <div key={type} className={`flex items-center gap-1.5 px-2 py-1 rounded border ${stepTypeStyles[type]}`}>
                  <Circle className="w-2 h-2 fill-current" />
                  <span>{label}</span>
                </div>
              ))}
            </div>

            <div className="grid gap-8 lg:grid-cols-2">
              {journeys.map((journey) => (
                <JourneyCard key={journey.id} journey={journey} />
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
