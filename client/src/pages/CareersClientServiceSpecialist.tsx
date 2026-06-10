import PublicNavbar from "@/components/PublicNavbar";
import { InnovatrFooter } from "@/components/InnovatrFooter";
import { useSEO } from "@/hooks/use-seo";

const BRAND = {
  violet: "#3B2E8A",
  violetDark: "#241b5e",
  violetLight: "#ede9fa",
  coral: "#E84B3A",
  coralLight: "#fef0ee",
  amber: "#F0A500",
  cream: "#FAF7F2",
  ink: "#1A1714",
  muted: "#7A7570",
  border: "rgba(59,46,138,0.12)",
};

export default function CareersClientServiceSpecialist() {
  useSEO({
    title: "Client Service Specialist — Careers at Innovatr",
    description:
      "Join Innovatr as a Client Service Specialist. 1–3 years experience, AI tools background, hybrid role based in Hyde Park, Johannesburg. 20% above market rate with a 6-month package review.",
    canonicalUrl: "https://www.innovatr.co.za/careers/client-service-specialist",
  });

  return (
    <div style={{ background: BRAND.cream, minHeight: "100vh" }}>
      <PublicNavbar />

      {/* Page wrapper with top padding for fixed navbar */}
      <div style={{ paddingTop: 72 }}>
        <div style={{ maxWidth: 860, margin: "0 auto", paddingBottom: 80 }}>

          {/* ── HEADER ── */}
          <div
            className="careers-header"
            style={{
              background: BRAND.violetDark,
              padding: "52px 56px 44px",
              position: "relative",
              overflow: "hidden",
            }}
          >
            {/* Decorative circles */}
            <div style={{
              position: "absolute",
              top: -60,
              right: -60,
              width: 280,
              height: 280,
              borderRadius: "50%",
              background: "rgba(232,75,58,0.15)",
              pointerEvents: "none",
            }} />
            <div style={{
              position: "absolute",
              bottom: -80,
              left: "40%",
              width: 200,
              height: 200,
              borderRadius: "50%",
              background: "rgba(240,165,0,0.08)",
              pointerEvents: "none",
            }} />

            <span style={{
              fontFamily: '"DM Sans", sans-serif',
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: "0.18em",
              textTransform: "uppercase",
              color: BRAND.amber,
              marginBottom: 20,
              display: "block",
              position: "relative",
              zIndex: 1,
            }}>
              Open Role · Johannesburg, South Africa
            </span>

            <h1 style={{
              fontFamily: '"DM Serif Display", serif',
              fontSize: "clamp(36px, 5.5vw, 52px)",
              lineHeight: 1.1,
              color: "#ffffff",
              marginBottom: 10,
              position: "relative",
              zIndex: 1,
            }}>
              Client Service<br />
              <em style={{ color: BRAND.coral, fontStyle: "italic" }}>Specialist</em>
            </h1>

            <p style={{
              fontSize: 15,
              color: "rgba(255,255,255,0.55)",
              fontWeight: 300,
              marginTop: 16,
              position: "relative",
              zIndex: 1,
              letterSpacing: "0.01em",
            }}>
              innovatr.co.za &nbsp;·&nbsp; AI-Powered Market Research &amp; Insights
            </p>

            <div style={{
              display: "flex",
              gap: 12,
              marginTop: 32,
              position: "relative",
              zIndex: 1,
              flexWrap: "wrap",
            }}>
              {[
                "1–3 Years Experience",
                "20% Above Market Rate",
                "6-Month Package Review",
                "Hybrid · Hyde Park, JHB · 3 Days In-Office",
              ].map((label) => (
                <div key={label} style={{
                  background: "rgba(255,255,255,0.08)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  borderRadius: 40,
                  padding: "7px 16px",
                  fontSize: 13,
                  color: "rgba(255,255,255,0.85)",
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                }}>
                  <span style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: BRAND.amber,
                    flexShrink: 0,
                    display: "inline-block",
                  }} />
                  {label}
                </div>
              ))}
            </div>
          </div>

          {/* ── INTRO STATS BAND ── */}
          <div style={{
            display: "grid",
            gridTemplateColumns: "1fr 1px 1fr",
            background: "#fff",
            borderBottom: `1px solid ${BRAND.border}`,
          }} className="careers-intro-band">
            <div style={{ padding: "36px 48px" }} className="careers-intro-cell careers-intro-cell-first">
              <div style={{
                fontSize: 10,
                fontWeight: 600,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: BRAND.muted,
                marginBottom: 10,
              }}>Role split</div>
              <div style={{
                fontFamily: '"DM Serif Display", serif',
                fontSize: 44,
                color: BRAND.violet,
                lineHeight: 1,
                marginBottom: 4,
              }}>
                70<span style={{ fontSize: 22 }}>%</span>
              </div>
              <div style={{ fontSize: 13, color: BRAND.muted, lineHeight: 1.6, marginTop: 6 }}>
                Client service — owning relationships, managing briefs, delivering insights with confidence.
              </div>
            </div>

            <div style={{ background: BRAND.border }} className="careers-intro-divider" />

            <div style={{ padding: "36px 48px" }} className="careers-intro-cell">
              <div style={{
                fontSize: 10,
                fontWeight: 600,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: BRAND.muted,
                marginBottom: 10,
              }}>Growth opportunity</div>
              <div style={{
                fontFamily: '"DM Serif Display", serif',
                fontSize: 44,
                color: BRAND.violet,
                lineHeight: 1,
                marginBottom: 4,
              }}>
                30<span style={{ fontSize: 22 }}>%</span>
              </div>
              <div style={{ fontSize: 13, color: BRAND.muted, lineHeight: 1.6, marginTop: 6 }}>
                Live innovation project management — this is where you grow beyond traditional CS into something bigger.
              </div>
            </div>
          </div>

          {/* ── BODY ── */}
          <div style={{ padding: "0 48px" }} className="careers-body">

            {/* WHO WE'RE LOOKING FOR */}
            <div style={{ paddingTop: 44, marginTop: 0 }}>
              <div style={{
                fontSize: 10,
                fontWeight: 600,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: BRAND.coral,
                marginBottom: 18,
              }}>Who we want</div>
              <h2 style={{
                fontFamily: '"DM Serif Display", serif',
                fontSize: 26,
                color: BRAND.violetDark,
                lineHeight: 1.25,
                marginBottom: 20,
              }}>Sharp. Curious. <br />A little impatient with the status quo.</h2>
              <p style={{ fontSize: 15, lineHeight: 1.75, color: "#3a3632" }}>
                Innovatr is not a traditional research agency — we're building an autonomous intelligence platform that replaces the old model entirely. We need someone who gets that, and who's hungry enough to grow with it. This is a tight brief. Read it carefully.
              </p>
            </div>

            {/* CRITERIA SPLIT */}
            <div style={{
              display: "grid",
              gridTemplateColumns: "5fr 4fr",
              gap: 40,
              alignItems: "start",
              marginTop: 32,
            }} className="careers-split-section">

              {/* Left: Non-negotiables */}
              <div>
                <div style={{
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  color: BRAND.coral,
                  marginBottom: 14,
                }}>The non-negotiables</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {[
                    {
                      title: "1–3 years, and not a day more",
                      body: "Agency-side or client brand team. You've worked on real consumer-facing brands — Tier 1 or Tier 2. You're still hungry, not comfortable. We specifically don't want someone who has been around long enough to think they've seen it all.",
                      variant: "accent",
                    },
                    {
                      title: "You've used AI tools that aren't ChatGPT",
                      body: "We mean it. Real AI marketing, sales, or CRM tooling — automation workflows, AI-driven insight platforms, prompt-to-output production pipelines. If your only AI experience is \"I've been using ChatGPT since 2023,\" we appreciate the honesty, but this isn't the role for you yet.",
                      variant: "default",
                    },
                    {
                      title: "Client service is your foundation",
                      body: "You know how to hold a client relationship, manage up, write a tight brief, and turn complexity into clarity. You've done it on real accounts for real brands under real pressure.",
                      variant: "default",
                    },
                    {
                      title: "Ambition is not optional",
                      body: "We're looking for someone who sees this role as a launchpad, not a landing spot. Entrepreneurial thinking. Comfort with ambiguity. A genuine interest in building something that doesn't exist yet.",
                      variant: "accent-coral",
                    },
                  ].map((card) => (
                    <div key={card.title} style={{
                      background: card.variant === "accent"
                        ? BRAND.violetLight
                        : card.variant === "accent-coral"
                        ? BRAND.coralLight
                        : "#fff",
                      border: `1px solid ${
                        card.variant === "accent"
                          ? "rgba(59,46,138,0.2)"
                          : card.variant === "accent-coral"
                          ? "rgba(232,75,58,0.15)"
                          : BRAND.border
                      }`,
                      borderRadius: 12,
                      padding: "22px 24px",
                    }}>
                      <div style={{
                        fontWeight: 600,
                        fontSize: 13,
                        color: BRAND.violetDark,
                        marginBottom: 6,
                        letterSpacing: "0.01em",
                      }}>{card.title}</div>
                      <div style={{ fontSize: 13.5, color: "#5a554f", lineHeight: 1.65 }}>{card.body}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: Role breakdown + nice-to-haves */}
              <div>
                <div style={{
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  color: BRAND.coral,
                  marginBottom: 14,
                }}>Role breakdown</div>

                <div style={{
                  background: BRAND.violetDark,
                  borderRadius: 16,
                  padding: "32px 28px",
                  color: "#fff",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 20 }}>
                    <div style={{
                      fontFamily: '"DM Serif Display", serif',
                      fontSize: 38,
                      lineHeight: 1,
                      minWidth: 72,
                      color: BRAND.coral,
                    }}>70%</div>
                    <div style={{ fontSize: 13, color: "rgba(255,255,255,0.7)", lineHeight: 1.55 }}>
                      Client Service<br />Managing accounts, briefs, timelines, and deliverables across Innovatr's growing client base.
                    </div>
                  </div>
                  <div style={{ height: 1, background: "rgba(255,255,255,0.1)", margin: "16px 0" }} />
                  <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                    <div style={{
                      fontFamily: '"DM Serif Display", serif',
                      fontSize: 38,
                      lineHeight: 1,
                      minWidth: 72,
                      color: BRAND.amber,
                    }}>30%</div>
                    <div style={{ fontSize: 13, color: "rgba(255,255,255,0.7)", lineHeight: 1.55 }}>
                      Innovation PM<br />Learning end-to-end project management on live innovation research projects — real stakes, real learning.
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 20 }}>
                  <div style={{
                    fontSize: 10,
                    fontWeight: 600,
                    letterSpacing: "0.2em",
                    textTransform: "uppercase",
                    color: BRAND.coral,
                    marginBottom: 12,
                  }}>We'd love if you also have</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
                    {[
                      { label: "Research or insights background", coral: false },
                      { label: "Strong written communication", coral: false },
                      { label: "Consumer brand obsession", coral: true },
                      { label: "Ability to learn job related tools fast", coral: false },
                      { label: "Able to incorporate AI agentically", coral: true },
                      { label: "Well presented", coral: false },
                      { label: "Lovely personality", coral: true },
                      { label: "Startup mindset", coral: false },
                      { label: "Data literacy", coral: false },
                    ].map((pill) => (
                      <span key={pill.label} style={{
                        background: pill.coral ? BRAND.coralLight : BRAND.violetLight,
                        color: pill.coral ? "#9c2516" : BRAND.violetDark,
                        fontSize: 12.5,
                        fontWeight: 500,
                        padding: "5px 13px",
                        borderRadius: 40,
                        border: `1px solid ${pill.coral ? "rgba(232,75,58,0.2)" : "rgba(59,46,138,0.15)"}`,
                      }}>{pill.label}</span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* ABOUT INNOVATR */}
            <div style={{
              paddingTop: 44,
              borderTop: `1px solid ${BRAND.border}`,
              marginTop: 44,
            }}>
              <div style={{
                fontSize: 10,
                fontWeight: 600,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: BRAND.coral,
                marginBottom: 18,
              }}>What you're joining</div>
              <h2 style={{
                fontFamily: '"DM Serif Display", serif',
                fontSize: 26,
                color: BRAND.violetDark,
                lineHeight: 1.25,
                marginBottom: 20,
              }}>We're building what's missing.</h2>
              <p style={{ fontSize: 15, lineHeight: 1.75, color: "#3a3632" }}>
                Innovatr is a South African AI-powered market research and insights platform in active transition — from traditional agency to autonomous intelligence business. We work with consumer-facing brands to surface smarter insight, faster, using tooling most research firms aren't even close to deploying. This team is small, serious, and building something that matters. You'd be joining at the moment that counts.
              </p>
              <div style={{
                marginTop: 20,
                background: "#fff",
                border: `1px solid ${BRAND.border}`,
                borderRadius: 12,
                padding: "18px 22px",
                display: "flex",
                alignItems: "center",
                gap: 16,
              }}>
                <div style={{
                  width: 40,
                  height: 40,
                  background: BRAND.violetLight,
                  borderRadius: 10,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#3B2E8A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: BRAND.violetDark, marginBottom: 2 }}>
                    Hybrid working · Hyde Park, Johannesburg
                  </div>
                  <div style={{ fontSize: 13, color: BRAND.muted, lineHeight: 1.55 }}>
                    3 days in the office, 2 days remote. You'll be based at our Hyde Park office — a proper workspace, not a hotdesk situation.
                  </div>
                </div>
              </div>
            </div>

            {/* SALARY CALLOUT */}
            <div style={{
              background: BRAND.ink,
              borderRadius: 16,
              padding: "32px 36px",
              marginTop: 40,
              display: "grid",
              gridTemplateColumns: "1fr auto",
              gap: 24,
              alignItems: "center",
            }} className="careers-salary-block">
              <div>
                <div style={{
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: "0.18em",
                  textTransform: "uppercase",
                  color: BRAND.amber,
                  marginBottom: 8,
                }}>Compensation</div>
                <div style={{
                  fontFamily: '"DM Serif Display", serif',
                  fontSize: 28,
                  color: "#fff",
                  lineHeight: 1.2,
                  marginBottom: 8,
                }}>20% above market rate<br />for entry-level CS</div>
                <div style={{ fontSize: 13, color: "rgba(255,255,255,0.5)", lineHeight: 1.6 }}>
                  Full salary &amp; package review at 6 months — not a year. We believe in rewarding performance fast, not managing it slowly.
                </div>
              </div>
              <div>
                <div style={{
                  background: BRAND.coral,
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "6px 14px",
                  borderRadius: 40,
                  whiteSpace: "nowrap",
                }}>6-Month Review</div>
              </div>
            </div>

            {/* DEAL BREAKER */}
            <div style={{
              background: BRAND.coral,
              borderRadius: 16,
              padding: "36px 40px",
              marginTop: 44,
              position: "relative",
              overflow: "hidden",
            }} className="careers-dealbreaker">
              <div style={{
                position: "absolute",
                right: 36,
                top: "50%",
                transform: "translateY(-50%)",
                fontSize: 120,
                color: "rgba(255,255,255,0.08)",
                fontWeight: 700,
                lineHeight: 1,
                pointerEvents: "none",
                userSelect: "none",
              }}>✗</div>
              <div style={{
                fontSize: 10,
                fontWeight: 600,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: "rgba(255,255,255,0.7)",
                marginBottom: 10,
              }}>Important — please read</div>
              <h3 style={{
                fontFamily: '"DM Serif Display", serif',
                fontSize: 24,
                color: "#fff",
                marginBottom: 12,
                lineHeight: 1.3,
                maxWidth: 520,
                position: "relative",
                zIndex: 1,
              }}>If you don't fit this brief precisely, please don't apply.</h3>
              <p style={{
                fontSize: 14,
                color: "rgba(255,255,255,0.8)",
                lineHeight: 1.7,
                maxWidth: 520,
                position: "relative",
                zIndex: 1,
              }}>
                We've been specific for a reason. If you have 5+ years experience, no AI tooling background, or you're looking for a large corporate environment — this isn't your role right now, and that's completely fine. We'd rather be honest upfront than waste your time or ours.
              </p>
            </div>

            {/* HOW TO APPLY */}
            <div style={{
              marginTop: 44,
              borderTop: `1px solid ${BRAND.border}`,
              paddingTop: 44,
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 24,
            }} className="careers-apply-block">
              {[
                {
                  num: "1",
                  title: "Send your CV",
                  body: <>Keep it clean, visual, current, and honest. No fluff. Show and tell if you can. Email to <a href="mailto:richard@innovatr.co.za" style={{ color: BRAND.coral, textDecoration: "none", fontWeight: 500 }}>richard@innovatr.co.za</a></>,
                },
                {
                  num: "2",
                  title: "Record a 30-second Loom",
                  body: "Tell us who you are, what AI tools you actually use, how and why this opportunity to work with Innovatr appeals to you. Max 30 seconds. Send the link with your CV.",
                },
              ].map((step) => (
                <div key={step.num} style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                  <div style={{
                    width: 36,
                    height: 36,
                    borderRadius: "50%",
                    background: BRAND.violetLight,
                    color: BRAND.violet,
                    fontWeight: 600,
                    fontSize: 15,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    fontFamily: '"DM Serif Display", serif',
                  }}>{step.num}</div>
                  <div>
                    <h4 style={{
                      fontSize: 14,
                      fontWeight: 600,
                      color: BRAND.violetDark,
                      marginBottom: 4,
                    }}>{step.title}</h4>
                    <p style={{ fontSize: 13, color: BRAND.muted, lineHeight: 1.6 }}>{step.body}</p>
                  </div>
                </div>
              ))}
            </div>

          </div>
        </div>
      </div>

      <InnovatrFooter />

      <style>{`
        @media (max-width: 640px) {
          .careers-header { padding: 36px 28px 32px !important; }
          .careers-intro-band { grid-template-columns: 1fr !important; }
          .careers-intro-divider { display: none !important; }
          .careers-intro-cell { padding: 24px 28px !important; border-bottom: 1px solid rgba(59,46,138,0.12); }
          .careers-split-section { grid-template-columns: 1fr !important; }
          .careers-salary-block { grid-template-columns: 1fr !important; }
          .careers-apply-block { grid-template-columns: 1fr !important; }
          .careers-dealbreaker { padding: 28px 24px !important; }
          .careers-body { padding: 0 24px !important; }
        }
        @media (max-width: 768px) {
          .careers-body { padding: 0 28px !important; }
        }
      `}</style>
    </div>
  );
}
