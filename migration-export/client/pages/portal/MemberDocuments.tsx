import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import {
  Upload, Trash2, RefreshCw, FileText, FileSpreadsheet, Loader2,
  CheckCircle2, XCircle, Clock, Zap, AlertTriangle, FolderOpen, Lock,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import PortalLayout from "./PortalLayout";

/* ── Design tokens ─────────────────────────────────────── */
const VDK   = "#1E1B3A";
const VIO   = "#5566EE";
const CORAL = "#E8503A";
const N200  = "#EBEBEB";
const N400  = "#A89078";
const N500  = "#8A7260";
const SUCCESS = "#2A9E5C";
const AMBER   = "#B8911A";

const MAX_FILE_SIZE_MB = 25;
const ACCEPTED_EXTS = [".pdf", ".docx", ".csv"];
const ACCEPTED_MIME = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/csv",
  "application/csv",
  "text/plain",
];

type DocStatus = "pending" | "extracting" | "extracted" | "analysing" | "ai_ready" | "failed";

interface MemberDoc {
  id: string;
  title: string;
  filename: string;
  fileSize: number;
  mimeType: string;
  status: DocStatus;
  isAiReady: boolean;
  aiSummary: string | null;
  aiTags: string[] | null;
  extractionMethod: string | null;
  pageCount: number | null;
  errorMessage: string | null;
  createdAt: string;
}

function statusLabel(status: DocStatus): string {
  switch (status) {
    case "pending":    return "Queued";
    case "extracting": return "Extracting text…";
    case "extracted":  return "Analysing…";
    case "analysing":  return "Analysing…";
    case "ai_ready":   return "Ready";
    case "failed":     return "Failed";
  }
}

function StatusBadge({ status }: { status: DocStatus }) {
  const styles: Record<DocStatus, { bg: string; color: string; Icon: any }> = {
    pending:    { bg: `${AMBER}15`,   color: AMBER,   Icon: Clock },
    extracting: { bg: `${VIO}15`,    color: VIO,     Icon: Loader2 },
    extracted:  { bg: `${VIO}15`,    color: VIO,     Icon: Loader2 },
    analysing:  { bg: `${VIO}15`,    color: VIO,     Icon: Loader2 },
    ai_ready:   { bg: `${SUCCESS}15`,color: SUCCESS,  Icon: CheckCircle2 },
    failed:     { bg: `${CORAL}15`,  color: CORAL,    Icon: XCircle },
  };
  const { bg, color, Icon } = styles[status] ?? styles.pending;
  const spinning = status === "extracting" || status === "extracted" || status === "analysing";
  return (
    <span
      className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
      style={{ background: bg, color }}
    >
      <Icon className={`w-3 h-3 ${spinning ? "animate-spin" : ""}`} />
      {statusLabel(status)}
    </span>
  );
}

function fileIcon(mimeType: string) {
  if (mimeType.includes("csv") || mimeType.includes("text")) return FileSpreadsheet;
  return FileText;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface RaStatus {
  isEnabled: boolean;
  enableMyDocs: boolean;
}

export default function MemberDocuments() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  const { data: raStatus } = useQuery<RaStatus>({
    queryKey: ["/api/member/ra/status"],
    queryFn: async () => {
      const r = await fetch("/api/member/ra/status", { credentials: "include" });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    enabled: !!user,
  });

  const { data: docs = [], isLoading } = useQuery<MemberDoc[]>({
    queryKey: ["/api/member/documents", user?.companyId],
    queryFn: async () => {
      const res = await fetch("/api/member/documents", { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
    enabled: !!user,
    refetchInterval: (query) => {
      const data = query.state.data as MemberDoc[] | undefined;
      if (!data) return 5000;
      const hasProcessing = data.some(d =>
        d.status === "pending" || d.status === "extracting" ||
        d.status === "extracted" || d.status === "analysing"
      );
      return hasProcessing ? 3000 : false;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/member/documents/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await res.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/member/documents"] });
      toast({ title: "Document removed" });
    },
    onError: (err: any) => toast({ title: "Delete failed", description: err.message, variant: "destructive" }),
  });

  const reanalyseMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/member/documents/${id}/reanalyse`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await res.text());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/member/documents"] });
      toast({ title: "Re-processing started" });
    },
    onError: (err: any) => toast({ title: "Re-process failed", description: err.message, variant: "destructive" }),
  });

  async function uploadFile(file: File, title?: string) {
    const ext = file.name.toLowerCase().match(/\.[^.]+$/)?.[0] ?? "";
    if (!ACCEPTED_EXTS.includes(ext)) {
      toast({ title: "Unsupported file type", description: "Please upload a PDF, DOCX, or CSV file.", variant: "destructive" });
      return;
    }
    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      toast({ title: "File too large", description: `Maximum size is ${MAX_FILE_SIZE_MB} MB.`, variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (title) formData.append("title", title);
      const res = await fetch("/api/member/documents", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Upload failed" }));
        throw new Error(body.error ?? "Upload failed");
      }
      await qc.invalidateQueries({ queryKey: ["/api/member/documents"] });
      setTitleDraft("");
      toast({ title: "Document uploaded", description: "Processing started — it will be ready shortly." });
    } catch (err: any) {
      toast({ title: "Upload failed", description: err.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  }

  function handleFiles(files: FileList | File[]) {
    const arr = Array.from(files);
    for (const file of arr) uploadFile(file, titleDraft || undefined);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  }

  const aiReadyCount = docs.filter(d => d.isAiReady).length;

  // ── Feature disabled gate ─────────────────────────────────────────────────
  if (raStatus && raStatus.enableMyDocs === false) {
    return (
      <PortalLayout>
        <div className="flex flex-col gap-6 p-6 max-w-4xl mx-auto">
          <div>
            <h1 className="text-2xl font-bold" style={{ color: VDK }}>My Documents</h1>
          </div>
          <div
            className="rounded-xl flex flex-col items-center justify-center gap-0 py-14 px-6"
            style={{ border: `2px solid ${VIO}25`, background: "#fff", minHeight: 220 }}
          >
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center mb-4"
              style={{ background: `${VIO}12` }}
            >
              <Lock className="w-5 h-5" style={{ color: VIO }} />
            </div>
            <div className="text-sm font-bold mb-1 text-center" style={{ color: VDK }}>
              My Documents not included
            </div>
            <p className="text-xs leading-relaxed text-center max-w-xs" style={{ color: N500 }}>
              Document upload is not enabled for your account. Contact the Innovatr team to unlock this feature.
            </p>
          </div>
        </div>
      </PortalLayout>
    );
  }

  return (
    <PortalLayout>
      <div className="flex flex-col gap-6 p-6 max-w-4xl mx-auto">

        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-bold" style={{ color: VDK }}>My Documents</h1>
            <p className="text-sm mt-0.5" style={{ color: N500 }}>
              Upload PDFs, DOCX, or CSV files — they&apos;ll be processed and available as context in your Research Assistant.
            </p>
          </div>
          {docs.length > 0 && (
            <span
              className="text-xs font-semibold px-3 py-1.5 rounded-full"
              style={{ background: `${SUCCESS}15`, color: SUCCESS }}
              data-testid="text-ai-ready-count"
            >
              {aiReadyCount} of {docs.length} ready for AI
            </span>
          )}
        </div>

        {/* Upload area */}
        <div
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => !uploading && inputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-3 p-8 rounded-xl cursor-pointer transition-colors select-none"
          style={{
            border: `2px dashed ${dragOver ? VIO : N200}`,
            background: dragOver ? `${VIO}08` : "transparent",
          }}
          data-testid="upload-dropzone"
        >
          {uploading ? (
            <Loader2 className="w-8 h-8 animate-spin" style={{ color: VIO }} />
          ) : (
            <Upload className="w-8 h-8" style={{ color: dragOver ? VIO : N400 }} />
          )}
          <div className="text-center">
            <p className="text-sm font-semibold" style={{ color: dragOver ? VIO : VDK }}>
              {uploading ? "Uploading…" : "Drop files here or click to browse"}
            </p>
            <p className="text-xs mt-0.5" style={{ color: N500 }}>
              PDF, DOCX, CSV — max {MAX_FILE_SIZE_MB} MB per file
            </p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_EXTS.join(",")}
            multiple
            className="hidden"
            onChange={e => { if (e.target.files) handleFiles(e.target.files); e.target.value = ""; }}
            data-testid="input-file-upload"
          />
        </div>

        {/* Info banner */}
        <div
          className="flex items-start gap-3 p-3 rounded-lg text-xs"
          style={{ background: `${VIO}10`, border: `1px solid ${VIO}25`, color: VDK }}
        >
          <Zap className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: VIO }} />
          <span>
            Uploaded documents are extracted and summarised by AI. Once <strong>Ready</strong>, enable the{" "}
            <strong>My Documents</strong> source pill in your Research Assistant to include them as context.
            Documents are private to your company.
          </span>
        </div>

        {/* Document list */}
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: VIO }} />
          </div>
        ) : docs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4" style={{ color: N400 }}>
            <FolderOpen className="w-12 h-12" />
            <p className="text-sm font-medium">No documents yet</p>
            <p className="text-xs text-center max-w-xs" style={{ color: N500 }}>
              Upload your first document above. Once processed, the AI can use it to answer your research questions.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {docs.map(doc => {
              const Icon = fileIcon(doc.mimeType);
              return (
                <div
                  key={doc.id}
                  className="flex flex-col gap-2 p-4 rounded-xl"
                  style={{ border: `1px solid ${N200}`, background: "#fff" }}
                  data-testid={`card-document-${doc.id}`}
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                        style={{ background: `${VIO}10` }}
                      >
                        <Icon className="w-4 h-4" style={{ color: VIO }} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate" style={{ color: VDK }}
                          data-testid={`text-doc-title-${doc.id}`}>
                          {doc.title}
                        </p>
                        <p className="text-xs truncate" style={{ color: N500 }}>
                          {doc.filename} · {formatBytes(doc.fileSize)}
                          {doc.pageCount ? ` · ${doc.pageCount} pages` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <StatusBadge status={doc.status} />
                      {doc.status === "failed" && (
                        <button
                          onClick={() => reanalyseMutation.mutate(doc.id)}
                          disabled={reanalyseMutation.isPending}
                          className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors"
                          style={{ background: `${AMBER}15`, color: AMBER }}
                          data-testid={`button-reanalyse-${doc.id}`}
                          title="Retry processing"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Retry
                        </button>
                      )}
                      <button
                        onClick={() => deleteMutation.mutate(doc.id)}
                        disabled={deleteMutation.isPending}
                        className="p-1.5 rounded-lg transition-colors"
                        style={{ color: N400 }}
                        data-testid={`button-delete-${doc.id}`}
                        title="Remove document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {doc.status === "failed" && doc.errorMessage && (
                    <div
                      className="flex items-start gap-2 p-2 rounded-lg text-xs"
                      style={{ background: `${CORAL}10`, color: CORAL }}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                      <span>{doc.errorMessage}</span>
                    </div>
                  )}

                  {doc.aiSummary && (
                    <p className="text-xs leading-relaxed" style={{ color: N500 }}
                      data-testid={`text-ai-summary-${doc.id}`}>
                      {doc.aiSummary}
                    </p>
                  )}

                  {doc.aiTags && doc.aiTags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {doc.aiTags.map(tag => (
                        <span
                          key={tag}
                          className="text-[10px] font-medium px-2 py-0.5 rounded-full"
                          style={{ background: `${VIO}10`, color: VIO }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </PortalLayout>
  );
}
