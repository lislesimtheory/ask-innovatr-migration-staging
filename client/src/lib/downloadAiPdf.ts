export interface AiPdfProps {
  query: string;
  summary: string;
  findings: { text: string; sourceTitle?: string; series?: string }[];
  recommendations: Array<string | { action: string; cta?: string }>;
  citations: { title: string; series?: string; excerpt?: string; url?: string }[];
  reportsAnalysed?: number;
  companyName?: string;
  generatedDate?: string;
}

export async function downloadAiPdf(props: AiPdfProps): Promise<void> {
  const [{ pdf }, { createElement }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('react'),
  ]);
  const { AiResponsePDF } = await import('../components/portal/AiResponsePDF');
  const element = createElement(AiResponsePDF, props);
  const blob = await pdf(element).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const slug = props.query.slice(0, 40).replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  a.download = `innovatr-research-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
