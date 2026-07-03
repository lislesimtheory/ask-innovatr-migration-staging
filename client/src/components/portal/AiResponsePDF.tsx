import { Document, Page, View, Text, StyleSheet, Svg, Rect } from '@react-pdf/renderer';
import { BRAND } from '@/lib/pdf-brand';
import type { AiPdfProps } from '@/lib/downloadAiPdf';

// ── Markdown helpers for PDF ───────────────────────────────────────────────

/** Strip all inline markdown markers from a string (for plain-text PDF nodes) */
function stripMdInline(s: string): string {
  return s
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/`(.+?)`/g, '$1');
}

const mdStyles = StyleSheet.create({
  h1: { fontSize: 12, fontWeight: 'bold', color: BRAND.dark, marginTop: 8, marginBottom: 3 },
  h2: { fontSize: 10.5, fontWeight: 'bold', color: BRAND.dark, marginTop: 6, marginBottom: 2 },
  h3: { fontSize: 9.5, fontWeight: 'bold', color: BRAND.violet, marginTop: 4, marginBottom: 1 },
  para: { fontSize: 9.5, color: BRAND.bodyText, lineHeight: 1.6, marginBottom: 2 },
  bulletRow: { flexDirection: 'row', marginBottom: 2, paddingLeft: 4 },
  bulletDot: { fontSize: 9.5, color: BRAND.coral, width: 10, marginTop: 0 },
  bulletText: { fontSize: 9.5, color: BRAND.bodyText, lineHeight: 1.5, flex: 1 },
  numRow: { flexDirection: 'row', marginBottom: 2, paddingLeft: 4 },
  numLabel: { fontSize: 9.5, color: BRAND.coral, width: 14, fontWeight: 'bold' },
  numText: { fontSize: 9.5, color: BRAND.bodyText, lineHeight: 1.5, flex: 1 },
  spacer: { height: 4 },
});

/** Renders a block of markdown text as proper PDF elements */
function MdContent({ text }: { text: string }) {
  const lines = text.split('\n');
  const elements: JSX.Element[] = [];
  const bulletBuf: string[] = [];
  const numberedBuf: { n: string; body: string }[] = [];
  let key = 0;

  const flushBullets = () => {
    if (!bulletBuf.length) return;
    bulletBuf.forEach((b) => {
      elements.push(
        <View key={key++} style={mdStyles.bulletRow} wrap={false}>
          <Text style={mdStyles.bulletDot}>{'\u2022'}</Text>
          <Text style={mdStyles.bulletText}>{stripMdInline(b)}</Text>
        </View>
      );
    });
    bulletBuf.length = 0;
  };

  const flushNumbered = () => {
    if (!numberedBuf.length) return;
    numberedBuf.forEach(({ n, body }) => {
      elements.push(
        <View key={key++} style={mdStyles.numRow} wrap={false}>
          <Text style={mdStyles.numLabel}>{n}.</Text>
          <Text style={mdStyles.numText}>{stripMdInline(body)}</Text>
        </View>
      );
    });
    numberedBuf.length = 0;
  };

  const flushAll = () => { flushBullets(); flushNumbered(); };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^# /.test(line) && !/^## /.test(line)) {
      flushAll();
      elements.push(<Text key={key++} style={mdStyles.h1}>{stripMdInline(line.slice(2).trim())}</Text>);
    } else if (/^## /.test(line) && !/^### /.test(line)) {
      flushAll();
      elements.push(<Text key={key++} style={mdStyles.h2}>{stripMdInline(line.slice(3).trim())}</Text>);
    } else if (/^### /.test(line)) {
      flushAll();
      elements.push(<Text key={key++} style={mdStyles.h3}>{stripMdInline(line.slice(4).trim())}</Text>);
    } else if (/^[-*] /.test(line)) {
      flushNumbered();
      bulletBuf.push(line.slice(2).trim());
    } else if (/^\d+\. /.test(line)) {
      flushBullets();
      const m = line.match(/^(\d+)\. (.+)/);
      if (m) numberedBuf.push({ n: m[1], body: m[2].trim() });
    } else if (line.trim() === '') {
      flushAll();
      elements.push(<View key={key++} style={mdStyles.spacer} />);
    } else {
      flushAll();
      elements.push(<Text key={key++} style={mdStyles.para}>{stripMdInline(line)}</Text>);
    }
  }
  flushAll();

  return <View>{elements}</View>;
}

export type { AiPdfProps };

function extractNumericValue(text: string): { value: number; display: string } | null {
  // 1. Direct percentage: "72%", "72.5%"
  const pct = text.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) {
    const v = parseFloat(pct[1]);
    if (v > 0 && v <= 100) return { value: v, display: `${v}%` };
  }

  // 2. "scored N" / "score N": "scored 74", "IDEA score 68"
  const score = text.match(/(?:score|scored)[^0-9]*(\d+(?:\.\d+)?)/i);
  if (score) {
    const v = parseFloat(score[1]);
    if (v > 0 && v <= 100) return { value: v, display: String(v) };
  }

  // 3. "X in 10": "7 in 10 consumers" → 70%
  const inTen = text.match(/\b(\d+(?:\.\d+)?)\s+in\s+10\b/i);
  if (inTen) {
    const v = Math.round(parseFloat(inTen[1]) * 10);
    if (v > 0 && v <= 100) return { value: v, display: `${inTen[1]}/10` };
  }

  // 4. "X out of Y": "4 out of 5", "3 out of 10" → normalised %
  const outOf = text.match(/\b(\d+(?:\.\d+)?)\s+out\s+of\s+(\d+(?:\.\d+)?)\b/i);
  if (outOf) {
    const x = parseFloat(outOf[1]);
    const y = parseFloat(outOf[2]);
    if (y > 0) {
      const v = Math.round((x / y) * 100);
      if (v > 0 && v <= 100) return { value: v, display: `${outOf[1]}/${outOf[2]}` };
    }
  }

  // 5. Decimal score "N.N/5" or "N.N / 10": "4.2/5", "7.8 / 10" → normalised %
  const decScore = text.match(/\b(\d+\.\d+)\s*\/\s*(5|10)\b/);
  if (decScore) {
    const x = parseFloat(decScore[1]);
    const base = parseFloat(decScore[2]);
    const v = Math.round((x / base) * 100);
    if (v > 0 && v <= 100) return { value: v, display: `${decScore[1]}/${decScore[2]}` };
  }

  // 6. Multiplier: "2× more", "3x faster", "2 times more likely"
  //    Stored as v*100 so bars scale proportionally relative to each other via maxVal;
  //    values above 100 are intentional and NOT clamped here.
  const multX    = text.match(/\b(\d+(?:\.\d+)?)\s*×/);
  const multWord = text.match(/\b(\d+(?:\.\d+)?)\s+times?\b/i);
  const multLc   = text.match(/\b(\d+(?:\.\d+)?)x\b/i);
  const multMatch = multX ?? multWord ?? multLc;
  if (multMatch) {
    const v = parseFloat(multMatch[1]);
    // Restrict to sensible multiplier range (>1 to avoid false "1x" matches, ≤20 for chart clarity)
    if (v > 1 && v <= 20) return { value: Math.round(v * 100), display: `${multMatch[1]}\u00d7` };
  }

  return null;
}

type ChartItem = { label: string; value: number; displayValue: string };

const styles = StyleSheet.create({
  page: {
    fontFamily: 'DM Sans',
    fontSize: 10,
    paddingTop: 54,
    paddingBottom: 34,
    paddingLeft: 40,
    paddingRight: 40,
    backgroundColor: BRAND.cream,
  },
  pageHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 42,
    backgroundColor: BRAND.violet,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 40,
    paddingRight: 40,
  },
  headerBrand: {
    fontFamily: 'DM Serif Display',
    fontSize: 15,
    color: BRAND.white,
    letterSpacing: 2,
  },
  headerTagline: {
    fontSize: 7.5,
    color: BRAND.white,
    opacity: 0.65,
    letterSpacing: 1,
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 40,
    paddingRight: 40,
    borderTopWidth: 1,
    borderTopColor: BRAND.border,
    borderTopStyle: 'solid',
    backgroundColor: BRAND.white,
  },
  footerText: {
    fontSize: 7,
    color: BRAND.muted,
    letterSpacing: 0.5,
  },
  footerPage: {
    fontSize: 7,
    color: BRAND.muted,
  },
  coverSection: {
    marginBottom: 18,
    paddingBottom: 14,
    borderBottomWidth: 2,
    borderBottomColor: BRAND.coral,
    borderBottomStyle: 'solid',
  },
  overline: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: BRAND.coral,
    letterSpacing: 1.5,
    marginBottom: 6,
  },
  queryText: {
    fontFamily: 'DM Serif Display',
    fontSize: 20,
    color: BRAND.dark,
    lineHeight: 1.3,
    marginBottom: 10,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaChip: {
    fontSize: 7.5,
    color: BRAND.muted,
    backgroundColor: BRAND.border,
    paddingLeft: 7,
    paddingRight: 7,
    paddingTop: 2,
    paddingBottom: 2,
    borderRadius: 10,
    marginRight: 5,
  },
  // Summary — light violet tint
  summaryBox: {
    backgroundColor: BRAND.lightVio,
    borderRadius: 6,
    paddingTop: 12,
    paddingBottom: 12,
    paddingLeft: 14,
    paddingRight: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BRAND.vioLight,
    borderStyle: 'solid',
  },
  summaryLabel: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: BRAND.violet,
    letterSpacing: 1.5,
    marginBottom: 5,
  },
  summaryText: {
    fontSize: 9.5,
    color: BRAND.dark,
    lineHeight: 1.6,
  },
  section: {
    marginBottom: 14,
  },
  // Generic section label (muted)
  sectionLabel: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: BRAND.muted,
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  // Key Findings overline — coral
  findingsSectionLabel: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: BRAND.coral,
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  findingCard: {
    backgroundColor: BRAND.white,
    borderRadius: 5,
    paddingTop: 9,
    paddingBottom: 9,
    paddingLeft: 10,
    paddingRight: 10,
    marginBottom: 5,
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: BRAND.border,
    borderStyle: 'solid',
  },
  // Violet numbering circles for findings
  findingNumCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: BRAND.violet,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginRight: 8,
    marginTop: 1,
  },
  findingNumText: {
    fontSize: 8,
    fontWeight: 'bold',
    color: BRAND.white,
  },
  findingBody: {
    flex: 1,
  },
  findingText: {
    fontSize: 9.5,
    color: BRAND.bodyText,
    lineHeight: 1.5,
    marginBottom: 3,
  },
  findingSource: {
    fontSize: 7.5,
    color: BRAND.muted,
  },
  chartSection: {
    marginBottom: 14,
    backgroundColor: BRAND.white,
    borderRadius: 5,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 12,
    paddingRight: 12,
    borderWidth: 1,
    borderColor: BRAND.border,
    borderStyle: 'solid',
  },
  chartLabel: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: BRAND.violet,
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 5,
  },
  chartRowLabel: {
    width: 108,
    fontSize: 7.5,
    color: BRAND.bodyText,
    fontFamily: 'DM Sans',
    flexShrink: 0,
  },
  chartRowValue: {
    width: 32,
    fontSize: 7.5,
    color: BRAND.coral,
    fontWeight: 'bold',
    fontFamily: 'DM Sans',
  },
  // Next Steps — cyan left accent strip
  recCard: {
    backgroundColor: BRAND.white,
    borderRadius: 5,
    marginBottom: 5,
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: BRAND.border,
    borderStyle: 'solid',
  },
  recAccent: {
    width: 4,
    backgroundColor: BRAND.cyan,
    flexShrink: 0,
    borderTopLeftRadius: 4,
    borderBottomLeftRadius: 4,
  },
  recContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingTop: 9,
    paddingBottom: 9,
    paddingLeft: 10,
    paddingRight: 10,
  },
  recNumCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: BRAND.violet,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginRight: 8,
    marginTop: 1,
  },
  recNumText: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: BRAND.white,
  },
  recText: {
    flex: 1,
    fontSize: 9.5,
    color: BRAND.dark,
    lineHeight: 1.5,
  },
  citCard: {
    backgroundColor: BRAND.white,
    borderRadius: 5,
    paddingTop: 8,
    paddingBottom: 8,
    paddingLeft: 10,
    paddingRight: 10,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: BRAND.border,
    borderStyle: 'solid',
  },
  citTitle: {
    fontSize: 9,
    fontWeight: 'bold',
    color: BRAND.dark,
    marginBottom: 2,
  },
  citExcerpt: {
    fontSize: 8,
    color: BRAND.muted,
    lineHeight: 1.4,
  },
  citSeries: {
    fontSize: 7,
    color: BRAND.cyan,
    fontWeight: 'bold',
    marginTop: 2,
  },
});

const CHART_BAR_W = 254;
const CHART_BAR_H = 12;

function FindingsBarChart({ items }: { items: ChartItem[] }) {
  const maxVal = Math.max(...items.map(i => i.value), 1);
  return (
    <View>
      {items.map((item, i) => {
        const filledW = Math.max(3, (item.value / maxVal) * CHART_BAR_W);
        const label = item.label.length > 22 ? item.label.slice(0, 22) + '\u2026' : item.label;
        return (
          <View key={i} style={styles.chartRow}>
            <Text style={styles.chartRowLabel}>{label}</Text>
            <Svg width={CHART_BAR_W + 4} height={CHART_BAR_H + 4} style={{ flexShrink: 0, marginRight: 4 }}>
              <Rect
                x={0}
                y={2}
                width={CHART_BAR_W}
                height={CHART_BAR_H}
                fill={BRAND.lightVio}
                rx={3}
                ry={3}
              />
              <Rect
                x={0}
                y={2}
                width={filledW}
                height={CHART_BAR_H}
                fill={BRAND.violet}
                rx={3}
                ry={3}
              />
            </Svg>
            <Text style={styles.chartRowValue}>{item.displayValue}</Text>
          </View>
        );
      })}
    </View>
  );
}

function recActionText(r: string | { action: string; cta?: string }): string {
  return typeof r === 'string' ? r : r.action;
}

export function AiResponsePDF({
  query,
  summary,
  findings,
  recommendations,
  citations,
  reportsAnalysed = 0,
  companyName,
  generatedDate,
}: AiPdfProps) {
  const date =
    generatedDate ??
    new Date().toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' });

  const chartItems: ChartItem[] = findings
    .map(f => {
      const extracted = extractNumericValue(f.text);
      if (extracted === null) return null;
      const label =
        f.sourceTitle && f.sourceTitle.length < 38
          ? f.sourceTitle
          : f.text.slice(0, 30) + (f.text.length > 30 ? '\u2026' : '');
      return { label, value: extracted.value, displayValue: extracted.display } as ChartItem;
    })
    .filter((item): item is ChartItem => item !== null)
    .slice(0, 7);

  const footerLabel = [
    'INNOVATR',
    'CONFIDENTIAL',
    ...(companyName ? [companyName.toUpperCase()] : []),
    date,
  ].join(' \u00B7 ');

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* ── Fixed header ────────────────────────────────── */}
        <View style={styles.pageHeader} fixed>
          <Text style={styles.headerBrand}>INNOVATR</Text>
          <Text style={styles.headerTagline}>AI RESEARCH REPORT</Text>
        </View>

        {/* ── Fixed footer ────────────────────────────────── */}
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>{footerLabel}</Text>
          <Text
            style={styles.footerPage}
            render={({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
              `${pageNumber} / ${totalPages}`
            }
          />
        </View>

        {/* ── Cover section ───────────────────────────────── */}
        <View style={styles.coverSection}>
          <Text style={styles.overline}>RESEARCH INSIGHT</Text>
          <Text style={styles.queryText}>{query}</Text>
          <View style={styles.metaRow}>
            {reportsAnalysed > 0 && (
              <Text style={styles.metaChip}>{reportsAnalysed} source{reportsAnalysed !== 1 ? 's' : ''} analysed</Text>
            )}
            <Text style={styles.metaChip}>{date}</Text>
            {companyName && <Text style={styles.metaChip}>{companyName}</Text>}
          </View>
        </View>

        {/* ── Summary — light violet tint ──────────────────── */}
        {summary.length > 0 && (
          <View style={styles.summaryBox} wrap={false}>
            <Text style={styles.summaryLabel}>SUMMARY</Text>
            <MdContent text={summary} />
          </View>
        )}

        {/* ── Key Findings — coral overline, violet numbering ─ */}
        {findings.length > 0 && (
          <View style={styles.section}>
            {/* Label + first card kept together so the heading is never orphaned */}
            <View wrap={false}>
              <Text style={styles.findingsSectionLabel}>KEY FINDINGS</Text>
              {(() => {
                const f = findings[0];
                return (
                  <View style={styles.findingCard}>
                    <View style={styles.findingNumCircle}>
                      <Text style={styles.findingNumText}>1</Text>
                    </View>
                    <View style={styles.findingBody}>
                      <Text style={styles.findingText}>{stripMdInline(f.text)}</Text>
                      {f.sourceTitle && (
                        <Text style={styles.findingSource}>
                          {f.sourceTitle}{f.series ? ` \u00B7 ${f.series}` : ''}
                        </Text>
                      )}
                    </View>
                  </View>
                );
              })()}
            </View>
            {findings.slice(1, 5).map((f, i) => (
              <View key={i + 1} style={styles.findingCard} wrap={false}>
                <View style={styles.findingNumCircle}>
                  <Text style={styles.findingNumText}>{i + 2}</Text>
                </View>
                <View style={styles.findingBody}>
                  <Text style={styles.findingText}>{stripMdInline(f.text)}</Text>
                  {f.sourceTitle && (
                    <Text style={styles.findingSource}>
                      {f.sourceTitle}{f.series ? ` \u00B7 ${f.series}` : ''}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* ── Bar chart (numeric findings only) ───────────── */}
        {chartItems.length >= 1 && (
          <View style={styles.chartSection} wrap={false}>
            <Text style={styles.chartLabel}>NUMERIC FINDINGS</Text>
            <FindingsBarChart items={chartItems} />
          </View>
        )}

        {/* ── Recommended Next Steps — cyan left accent ────── */}
        {recommendations.length > 0 && (
          <View style={styles.section}>
            {/* Label + first card kept together */}
            <View wrap={false}>
              <Text style={styles.sectionLabel}>RECOMMENDED NEXT STEPS</Text>
              {(() => {
                const r = recommendations[0];
                return (
                  <View style={styles.recCard}>
                    <View style={styles.recAccent} />
                    <View style={styles.recContent}>
                      <View style={styles.recNumCircle}>
                        <Text style={styles.recNumText}>1</Text>
                      </View>
                      <Text style={styles.recText}>{stripMdInline(recActionText(r))}</Text>
                    </View>
                  </View>
                );
              })()}
            </View>
            {recommendations.slice(1, 5).map((r, i) => (
              <View key={i + 1} style={styles.recCard} wrap={false}>
                <View style={styles.recAccent} />
                <View style={styles.recContent}>
                  <View style={styles.recNumCircle}>
                    <Text style={styles.recNumText}>{i + 2}</Text>
                  </View>
                  <Text style={styles.recText}>{stripMdInline(recActionText(r))}</Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* ── Source Reports ──────────────────────────────── */}
        {citations.length > 0 && (
          <View style={styles.section}>
            {/* Label + first card kept together */}
            <View wrap={false}>
              <Text style={styles.sectionLabel}>SOURCE REPORTS</Text>
              {(() => {
                const c = citations[0];
                return (
                  <View style={styles.citCard}>
                    <Text style={styles.citTitle}>{c.title}</Text>
                    {c.excerpt && (
                      <Text style={styles.citExcerpt}>
                        {c.excerpt.slice(0, 130)}{c.excerpt.length > 130 ? '\u2026' : ''}
                      </Text>
                    )}
                    {c.series && <Text style={styles.citSeries}>{c.series}</Text>}
                  </View>
                );
              })()}
            </View>
            {citations.slice(1, 6).map((c, i) => (
              <View key={i + 1} style={styles.citCard} wrap={false}>
                <Text style={styles.citTitle}>{c.title}</Text>
                {c.excerpt && (
                  <Text style={styles.citExcerpt}>
                    {c.excerpt.slice(0, 130)}{c.excerpt.length > 130 ? '\u2026' : ''}
                  </Text>
                )}
                {c.series && <Text style={styles.citSeries}>{c.series}</Text>}
              </View>
            ))}
          </View>
        )}
      </Page>
    </Document>
  );
}
