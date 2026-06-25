import { useEffect } from "react";
import { Link } from "wouter";
import { Download } from "lucide-react";
import PublicNavbar from "@/components/PublicNavbar";
import { InnovatrFooter } from "@/components/InnovatrFooter";
import { useSEO } from "@/hooks/use-seo";

const PRINT_STYLES = `
@media print {
  /* hide chrome */
  .ai-policy-navbar,
  .ai-policy-footer,
  .ai-policy-download-btn { display: none !important; }

  /* hero: swap dark bg for white, restyle text */
  .ai-policy-hero {
    background: #fff !important;
    padding-top: 32px !important;
    padding-bottom: 24px !important;
    border-bottom: 2px solid #0D0B1F;
  }
  .ai-policy-hero h1 { color: #0D0B1F !important; font-size: 26pt !important; }
  .ai-policy-hero p  { color: #374151 !important; }
  .ai-policy-hero-badge { color: #E8503A !important; }
  .ai-policy-hero-meta p { color: #374151 !important; }
  .ai-policy-hero-meta .ai-policy-meta-label { color: #6b7280 !important; }
  .ai-policy-hero-icon { display: none !important; }

  /* ToC: keep readable, but skip the coloured background */
  .ai-policy-toc {
    background: #f9f9f9 !important;
    border: 1px solid #ccc !important;
    page-break-inside: avoid;
  }

  /* section page breaks */
  .ai-policy-section { page-break-before: always; }
  .ai-policy-section:first-of-type { page-break-before: avoid; }

  /* avoid splitting list items and callout boxes */
  li, .ai-policy-callout { page-break-inside: avoid; }

  /* strip tinted callout backgrounds to save ink */
  .ai-policy-callout {
    background: #f9f9f9 !important;
    border: 1px solid #ccc !important;
  }

  /* footer note */
  .ai-policy-footer-note {
    background: #f9f9f9 !important;
    border: 1px solid #ccc !important;
    page-break-inside: avoid;
  }

  /* reset link colours */
  a { color: #0D0B1F !important; text-decoration: underline !important; }

  /* ensure full-width rendering */
  body, html { width: 100%; margin: 0; }
}
`;

const BRAND = {
  violet: "#3A2FBF",
  coral:  "#E8503A",
  dark:   "#0D0B1F",
  offWhite: "#F8F7F4",
};

const EFFECTIVE_DATE = "24 June 2025";
const REVIEW_DATE    = "24 June 2026";
const CONTACT_EMAIL  = "support@innovatr.co.za";

/* ─── small style helpers ─── */
const prose: React.CSSProperties = {
  fontSize: 15,
  lineHeight: 1.75,
  color: "#374151",
};
const h3: React.CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: BRAND.dark,
  marginTop: 24,
  marginBottom: 8,
};
const ul: React.CSSProperties = {
  paddingLeft: 0,
  listStyle: "none",
  display: "flex",
  flexDirection: "column",
  gap: 10,
  marginTop: 12,
};
function Dot() {
  return (
    <span
      style={{
        marginTop: 8,
        flexShrink: 0,
        width: 7,
        height: 7,
        borderRadius: "50%",
        background: BRAND.coral,
        display: "inline-block",
      }}
    />
  );
}
function Li({ children }: { children: React.ReactNode }) {
  return (
    <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <Dot />
      <span>{children}</span>
    </li>
  );
}
function CheckLi({ children }: { children: React.ReactNode }) {
  return (
    <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <span style={{ marginTop: 4, flexShrink: 0, color: "#16a34a", fontWeight: 700, fontSize: 14 }}>✓</span>
      <span>{children}</span>
    </li>
  );
}
function CrossLi({ children }: { children: React.ReactNode }) {
  return (
    <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <span style={{ marginTop: 4, flexShrink: 0, color: BRAND.coral, fontWeight: 700, fontSize: 14 }}>✗</span>
      <span>{children}</span>
    </li>
  );
}

/* ─── section data ─── */
const sections = [
  {
    num: "01",
    title: "Introduction & Scope",
    content: (
      <div style={prose}>
        <p>
          Innovatr (Pty) Ltd (<strong>"Innovatr"</strong>) operates the Ask Innovatr AI Research
          Assistant and the Data Manager knowledge base within the Innovatr Members Portal. This
          document describes how Innovatr collects, processes, stores, and protects data that passes
          through those AI-powered features.
        </p>
        <p style={{ marginTop: 12 }}>
          This policy applies to all organisations (<strong>"Clients"</strong>) and their users who
          access the portal under a membership agreement. It supplements Innovatr's general{" "}
          <Link href="/privacy-policy" style={{ color: BRAND.coral, textDecoration: "underline" }}>
            Privacy Policy
          </Link>{" "}
          and does not replace it.
        </p>
        <p style={{ marginTop: 12 }}>
          Innovatr is committed to compliance with the{" "}
          <strong>Protection of Personal Information Act, 4 of 2013 (POPIA)</strong> and applies
          equivalent data integrity standards across all client engagements.
        </p>
      </div>
    ),
  },
  {
    num: "02",
    title: "What the AI Assistant Processes",
    content: (
      <div style={prose}>
        <p>
          Each time a user submits a query to the Ask Innovatr AI assistant, a context payload is
          assembled server-side and transmitted to a third-party AI model for inference. The payload
          may include the following categories of data:
        </p>
        <ul style={ul}>
          <Li>
            <strong>User query and conversation history</strong> — the text typed into the assistant
            and up to the 10 most recent messages in the active thread (5 exchanges), used to
            support multi-turn dialogue.
          </Li>
          <Li>
            <strong>Company identity</strong> — the Client's company name and primary industry, used
            to contextualise the AI's response within the relevant sector.
          </Li>
          <Li>
            <strong>Uploaded document content</strong> — text extracted from PDFs, presentations
            (PPTX), and spreadsheets (CSV/XLSX) uploaded to the Client's Data Manager. Capped at
            80,000 characters across all sources per request.
          </Li>
          <Li>
            <strong>Research and study data</strong> — summaries of the Client's active studies,
            IDEA scores, consumer interest percentages, and selected verbatims from client reports
            where the user has selected those sources.
          </Li>
          <Li>
            <strong>Trend library excerpts</strong> — relevant passages from Innovatr's shared
            Trends Library (non-Client-specific, accessible at member or above tier), matched
            semantically to the user's query.
          </Li>
          <Li>
            <strong>Portal phase context</strong> — the user's current research phase (Explore /
            Test / Act), used to prime the AI's focus area without transmitting any additional
            personal data.
          </Li>
        </ul>
        <p className="ai-policy-callout" style={{ marginTop: 16, padding: "12px 16px", background: "#fef9ec", borderRadius: 8, border: "1px solid #fde68a" }}>
          <strong>What is never transmitted:</strong> passwords, payment card details, session
          tokens, banking information, or any data belonging to a different Client organisation on
          the platform.
        </p>
      </div>
    ),
  },
  {
    num: "03",
    title: "Multi-Tenant Data Isolation",
    content: (
      <div style={prose}>
        <p>
          Client data isolation is enforced through multiple independent technical controls. No
          single point of failure can expose one Client's data to another.
        </p>
        <ul style={ul}>
          <CheckLi>
            <strong>Database-layer tenant scoping.</strong> Every query for studies, uploaded
            documents, conversation threads, and client reports is filtered by the authenticated
            Client's company ID at the database level. Row-level access controls mean that data is
            never fetched unless the company ID matches — there is no application-level trust
            override.
          </CheckLi>
          <CheckLi>
            <strong>System prompt isolation directive.</strong> An absolute instruction is injected
            into every AI request, identifying any data labelled{" "}
            <code style={{ background: "#f3f4f6", padding: "1px 5px", borderRadius: 4, fontSize: 13 }}>
              [COMPANY DATA]
            </code>{" "}
            as strictly confidential and proprietary to that specific Client. The model is
            instructed to treat it as such and not to reference, compare, or disclose it in any
            context outside the active session.
          </CheckLi>
          <CheckLi>
            <strong>Cross-company query guardrail.</strong> If a query references an organisation
            not present in the provided context window, the AI returns a standard refusal rather
            than speculating or drawing on its training data. Responses are grounded exclusively in
            the injected context.
          </CheckLi>
          <CheckLi>
            <strong>View-As scope switching.</strong> When Innovatr administrators use the
            privileged "View-As" feature to support a Client account, the AI context window and
            conversation thread storage automatically switch to that Client's scope. Admin data
            is never co-mingled with Client data.
          </CheckLi>
          <CheckLi>
            <strong>Token budget isolation.</strong> Each Client has an independent monthly token
            budget, tracked server-side per company. One Client exhausting their budget has no
            effect on another Client's access.
          </CheckLi>
        </ul>
      </div>
    ),
  },
  {
    num: "04",
    title: "Conversation & Document Storage",
    content: (
      <div style={prose}>
        <p>The following data is persisted in Innovatr's managed PostgreSQL database:</p>
        <ul style={ul}>
          <Li>
            <strong>Conversation threads</strong> — stored against the user's ID and the Client's
            company ID. Each thread retains a title preview for navigation. Threads are visible to
            company-level administrators for quality assurance purposes (see Section 07).
          </Li>
          <Li>
            <strong>Messages</strong> — every user turn and AI response is stored, including token
            counts for budget tracking. Message content is never used for model training.
          </Li>
          <Li>
            <strong>Uploaded documents</strong> — files and their extracted text are stored on
            Innovatr's servers, associated exclusively with the uploading Client's company ID.
          </Li>
        </ul>
        <p style={{ marginTop: 16 }}>
          <strong>Retention.</strong> Conversation history and uploaded documents are retained for
          the duration of the active membership. On membership termination, Client data is retained
          for a maximum of 30 days before deletion, unless a longer retention period is required by
          applicable law.
        </p>
        <p style={{ marginTop: 12 }}>
          <strong>Deletion requests.</strong> Clients may request deletion of conversation history
          or uploaded documents at any time by contacting{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: BRAND.coral, textDecoration: "underline" }}>
            {CONTACT_EMAIL}
          </a>
          . Requests will be processed within 5 business days.
        </p>
      </div>
    ),
  },
  {
    num: "05",
    title: "Third-Party AI Providers",
    content: (
      <div style={prose}>
        <p>
          Query context is transmitted to an external AI model to generate responses. Innovatr's
          default provider is <strong>OpenAI</strong>.
        </p>
        <ul style={{ ...ul, marginTop: 16 }}>
          <CheckLi>
            Innovatr operates under OpenAI's API Terms of Service. Under these terms, OpenAI does
            not use data submitted via the API to train or improve its models by default.
          </CheckLi>
          <CheckLi>
            All data transmitted to OpenAI is sent over TLS-encrypted connections.
          </CheckLi>
          <CheckLi>
            No personally identifiable information beyond company name and industry is included in
            prompts unless the Client has explicitly uploaded documents containing such information.
          </CheckLi>
        </ul>
        <p style={{ marginTop: 16 }}>
          Enterprise Clients may request private AI infrastructure using their own API keys pointed
          at alternative providers or dedicated model deployments. This option supports Anthropic's
          Claude and locally-hosted model endpoints. Contact your account manager to discuss private
          deployment options.
        </p>
        <p style={{ marginTop: 12 }}>
          For further information on OpenAI's data handling practices, see{" "}
          <a
            href="https://openai.com/enterprise-privacy"
            target="_blank"
            rel="noreferrer"
            style={{ color: BRAND.coral, textDecoration: "underline" }}
          >
            openai.com/enterprise-privacy
          </a>
          .
        </p>
      </div>
    ),
  },
  {
    num: "06",
    title: "Security Controls",
    content: (
      <div style={prose}>
        <p>Innovatr applies the following technical security measures to AI features:</p>
        <ul style={{ ...ul, marginTop: 12 }}>
          <CheckLi>
            <strong>Server-side API keys only.</strong> AI provider credentials are stored
            exclusively on the server. They are never included in client-side JavaScript bundles,
            API responses, or browser-accessible storage.
          </CheckLi>
          <CheckLi>
            <strong>Authenticated endpoints.</strong> All AI query endpoints require a valid
            server-side session. Unauthenticated or expired requests are rejected before any context
            assembly occurs.
          </CheckLi>
          <CheckLi>
            <strong>HTTPS in transit.</strong> All data between the user's browser and Innovatr's
            servers, and between Innovatr's servers and AI providers, is encrypted using TLS 1.2 or
            higher.
          </CheckLi>
          <CheckLi>
            <strong>HTTP-only session cookies.</strong> User sessions are stored in HTTP-only
            cookies, making them inaccessible to JavaScript and resistant to cross-site scripting
            (XSS) attacks.
          </CheckLi>
          <CheckLi>
            <strong>Rate limiting and token budgets.</strong> Per-Client token budgets prevent
            unbounded data exposure or cost amplification in the event of misuse. Budgets reset
            monthly and are enforced server-side.
          </CheckLi>
          <CheckLi>
            <strong>No training data contamination.</strong> Extracted document text and
            conversation content are used only for inference within the active session context and
            are never submitted for model fine-tuning.
          </CheckLi>
        </ul>
      </div>
    ),
  },
  {
    num: "07",
    title: "Visibility & Access Controls",
    content: (
      <div style={prose}>
        <p>Access to AI-generated content and conversation data is governed as follows:</p>
        <ul style={{ ...ul, marginTop: 12 }}>
          <CheckLi>
            <strong>Individual users</strong> can view and delete their own conversation threads
            within the portal at any time.
          </CheckLi>
          <CheckLi>
            <strong>Company administrators</strong> (users with admin roles within the Client's
            organisation) can view thread titles and full conversation history for all users in
            their organisation via the Research Assistant admin dashboard. This supports quality
            assurance and internal usage reviews.
          </CheckLi>
          <CheckLi>
            <strong>Innovatr administrators</strong> may access platform-wide threads and uploaded
            documents for support, billing, and platform integrity purposes. Innovatr staff operate
            under contractual confidentiality obligations and do not share Client data across
            organisations.
          </CheckLi>
        </ul>
        <p className="ai-policy-callout" style={{ marginTop: 16, padding: "12px 16px", background: "#f0fdf4", borderRadius: 8, border: "1px solid #bbf7d0" }}>
          <strong>Other Client organisations cannot access your data — ever.</strong> There is no
          configuration or permission level that would allow a different Client on the platform to
          view your conversation threads, uploaded documents, study data, or injected AI context.
        </p>
      </div>
    ),
  },
  {
    num: "08",
    title: "Client Rights & Controls",
    content: (
      <div style={prose}>
        <p>
          In accordance with POPIA and Innovatr's membership agreement, Clients and their users
          have the following rights with respect to AI-processed data:
        </p>
        <ul style={{ ...ul, marginTop: 12 }}>
          <CheckLi>
            <strong>Right to access.</strong> Users may view their own conversation history within
            the portal. Clients may request a full export of conversation data or uploaded documents
            by contacting{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: BRAND.coral, textDecoration: "underline" }}>
              {CONTACT_EMAIL}
            </a>
            .
          </CheckLi>
          <CheckLi>
            <strong>Right to delete.</strong> Individual conversation threads can be deleted
            directly in the Research Assistant interface. Requests for bulk deletion of conversation
            history or uploaded documents can be submitted to Innovatr support and will be
            completed within 5 business days.
          </CheckLi>
          <CheckLi>
            <strong>Right to correct.</strong> If AI-generated metadata (industry tags, summaries)
            attached to uploaded documents is inaccurate, it can be edited directly in the Data
            Manager by any user with portal access.
          </CheckLi>
          <CheckLi>
            <strong>Right to restrict processing.</strong> Clients may request that specific
            uploaded documents be excluded from AI context by toggling "Available" off in the Data
            Manager. Changes take effect immediately.
          </CheckLi>
          <CheckLi>
            <strong>Right to opt out.</strong> Enterprise Clients may request complete disablement
            of the AI assistant for their organisation. Contact your account manager.
          </CheckLi>
        </ul>
        <p style={{ marginTop: 16 }}>
          <strong>How to exercise your rights:</strong> Email{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: BRAND.coral, textDecoration: "underline" }}>
            {CONTACT_EMAIL}
          </a>{" "}
          with the subject line <em>"AI Data Request — [Your Company Name]"</em>. Innovatr will
          acknowledge requests within 2 business days and complete them within 5.
        </p>
      </div>
    ),
  },
  {
    num: "09",
    title: "What Innovatr Does Not Do",
    content: (
      <div style={prose}>
        <p>For clarity, the following activities are explicitly prohibited under this policy and Innovatr's operating procedures:</p>
        <ul style={{ ...ul, marginTop: 12 }}>
          <CrossLi>Use Client data to train, fine-tune, or benchmark any AI model.</CrossLi>
          <CrossLi>Share Client conversation history, uploaded documents, or research data with any other Client or third party not named in this document.</CrossLi>
          <CrossLi>Sell or licence Client data to data brokers, marketing companies, or AI model providers.</CrossLi>
          <CrossLi>Use Client data for Innovatr's own market research or product development without explicit written consent.</CrossLi>
          <CrossLi>Store AI provider API keys in client-accessible code, environment variables visible to the browser, or API responses.</CrossLi>
          <CrossLi>Use conversation context from one session to influence the responses of a different Client's session.</CrossLi>
        </ul>
      </div>
    ),
  },
  {
    num: "10",
    title: "Amendments & Contact",
    content: (
      <div style={prose}>
        <p>
          Innovatr may update this policy to reflect changes in technology, legal requirements, or
          platform functionality. Material changes will be communicated to Clients via email and
          will be noted with a revised effective date at the top of this document.
        </p>
        <p style={{ marginTop: 12 }}>
          Questions, requests, or concerns regarding this policy should be directed to:
        </p>
        <div
          style={{
            marginTop: 16,
            padding: "16px 20px",
            background: BRAND.offWhite,
            borderRadius: 8,
            border: "1px solid #e5e7eb",
          }}
        >
          <p style={{ fontWeight: 700, color: BRAND.dark }}>Innovatr (Pty) Ltd</p>
          <p style={{ marginTop: 4 }}>
            Email:{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: BRAND.coral, textDecoration: "underline" }}>
              {CONTACT_EMAIL}
            </a>
          </p>
          <p style={{ marginTop: 4 }}>Website: www.innovatr.co.za</p>
        </div>
      </div>
    ),
  },
];

export default function AiDataProtection() {
  useSEO({
    title: "Innovatr — AI & Data Protection Policy",
    description:
      "Innovatr's data protection and privacy policy for the Ask Innovatr AI research assistant. Covers data isolation, storage, third-party providers, and Client rights.",
  });

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div style={{ background: "#fff", minHeight: "100vh" }}>
      {/* inject print stylesheet */}
      <style>{PRINT_STYLES}</style>

      <div className="ai-policy-navbar"><PublicNavbar /></div>

      {/* Hero */}
      <div className="ai-policy-hero" style={{ background: BRAND.dark, paddingTop: 100, paddingBottom: 64 }}>
        <div style={{ maxWidth: 800, margin: "0 auto", padding: "0 24px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
            <div
              className="ai-policy-hero-icon"
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: "rgba(255,255,255,0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 20,
              }}
            >
              🛡️
            </div>
            <span className="ai-policy-hero-badge" style={{ color: BRAND.coral, fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase" }}>
              Innovatr Members Portal
            </span>
          </div>
          <h1 style={{ color: "#fff", fontSize: "clamp(28px, 5vw, 40px)", fontWeight: 700, lineHeight: 1.2, margin: 0 }}>
            AI &amp; Data Protection Policy
          </h1>
          <p style={{ color: "rgba(255,255,255,0.65)", marginTop: 16, fontSize: 16, lineHeight: 1.7 }}>
            How Innovatr collects, processes, stores, and protects data in the Ask Innovatr AI
            Research Assistant and Data Manager knowledge base.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 24, marginTop: 28 }}>
            <div className="ai-policy-hero-meta" style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
              {[
                ["Effective date", EFFECTIVE_DATE],
                ["Next review", REVIEW_DATE],
                ["Applies to", "All member portal users"],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="ai-policy-meta-label" style={{ color: "rgba(255,255,255,0.45)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 2 }}>
                    {label}
                  </p>
                  <p style={{ color: "#fff", fontSize: 14, fontWeight: 500 }}>{value}</p>
                </div>
              ))}
            </div>
            <button
              className="ai-policy-download-btn"
              onClick={() => window.print()}
              data-testid="button-download-pdf"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "8px 16px",
                borderRadius: 7,
                border: "1.5px solid rgba(255,255,255,0.35)",
                background: "rgba(255,255,255,0.08)",
                color: "#fff",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                letterSpacing: "0.01em",
                backdropFilter: "blur(4px)",
                transition: "background 0.15s, border-color 0.15s",
                flexShrink: 0,
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLButtonElement).style.background = "rgba(255,255,255,0.15)";
                (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.6)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLButtonElement).style.background = "rgba(255,255,255,0.08)";
                (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.35)";
              }}
            >
              <Download size={14} />
              Download PDF
            </button>
          </div>
        </div>
      </div>

      {/* Table of contents + body */}
      <div style={{ maxWidth: 800, margin: "0 auto", padding: "56px 24px 80px" }}>

        {/* ToC */}
        <div
          className="ai-policy-toc"
          style={{
            background: BRAND.offWhite,
            borderRadius: 12,
            padding: "28px 32px",
            marginBottom: 56,
            border: "1px solid #e5e7eb",
          }}
        >
          <p style={{ fontWeight: 700, fontSize: 13, textTransform: "uppercase", letterSpacing: "0.08em", color: "#6b7280", marginBottom: 16 }}>
            Contents
          </p>
          <ol style={{ paddingLeft: 0, listStyle: "none", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "8px 24px" }}>
            {sections.map((s) => (
              <li key={s.num}>
                <a
                  href={`#section-${s.num}`}
                  style={{ color: BRAND.violet, textDecoration: "none", fontSize: 14, display: "flex", gap: 8 }}
                >
                  <span style={{ color: BRAND.coral, fontWeight: 600, flexShrink: 0 }}>{s.num}</span>
                  <span>{s.title}</span>
                </a>
              </li>
            ))}
          </ol>
        </div>

        {/* Sections */}
        {sections.map((s, i) => (
          <div
            key={s.num}
            id={`section-${s.num}`}
            className="ai-policy-section"
            style={{
              paddingTop: i > 0 ? 56 : 0,
              borderTop: i > 0 ? "1px solid #f3f4f6" : "none",
              marginTop: i > 0 ? 0 : 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "baseline", gap: 16, marginBottom: 20 }}>
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: BRAND.coral,
                  letterSpacing: "0.06em",
                  flexShrink: 0,
                }}
              >
                {s.num}
              </span>
              <h2
                style={{
                  fontSize: "clamp(18px, 3vw, 22px)",
                  fontWeight: 700,
                  color: BRAND.dark,
                  margin: 0,
                }}
              >
                {s.title}
              </h2>
            </div>
            {s.content}
          </div>
        ))}

        {/* Footer note */}
        <div
          className="ai-policy-footer-note"
          style={{
            marginTop: 64,
            padding: "24px 28px",
            background: "#f8f7ff",
            borderRadius: 10,
            border: "1px solid #e0ddff",
            display: "flex",
            gap: 16,
            alignItems: "flex-start",
          }}
        >
          <span style={{ fontSize: 22, flexShrink: 0 }}>ℹ️</span>
          <div>
            <p style={{ fontWeight: 700, color: BRAND.violet, marginBottom: 6, fontSize: 14 }}>
              This document is specific to AI features
            </p>
            <p style={{ color: "#6b7280", fontSize: 13, lineHeight: 1.7 }}>
              It covers only the Ask Innovatr AI assistant and Data Manager. For Innovatr's
              broader privacy practices — including website analytics, contact forms, and
              membership data — see the{" "}
              <Link href="/privacy-policy" style={{ color: BRAND.coral, textDecoration: "underline" }}>
                Privacy Policy
              </Link>
              . For platform usage rules, see the{" "}
              <Link href="/terms-of-use" style={{ color: BRAND.coral, textDecoration: "underline" }}>
                Terms of Use
              </Link>
              .
            </p>
          </div>
        </div>
      </div>

      <div className="ai-policy-footer"><InnovatrFooter /></div>
    </div>
  );
}
