---
name: Object Storage disk fallback
description: Replit Object Storage not provisioned — app-storage.ts falls back to local disk (server/uploads/)
---

Object Storage (`@replit/object-storage`) returns `ok: false, error: "Error: Error code undefined"` for ALL operations (list, upload, download, exists) in this repl — the backing service is not provisioned.

**Fix applied**: `server/app-storage.ts` now probes Object Storage on first use and, if unavailable, transparently falls back to `server/uploads/<key>` on local disk for all operations.

**Why:** Without this, uploaded files were silently lost (pdfUrl was saved to DB but file never actually stored). Extraction then failed with "File not found or could not be fetched".

**How to apply:** Any new `uploadFile`/`downloadFile` call automatically gets the fallback — no changes needed at call sites. If Object Storage is ever provisioned, the probe will detect it and use it instead.

**Implication for existing data:** Files "uploaded" before this fix (e.g. Revlon PDFs) were never stored — they need to be re-uploaded. New uploads go to disk and survive restarts (Replit filesystem is persistent in dev; for deployed apps, Object Storage should be enabled).
