import { Client } from "@replit/object-storage";
import { promises as fs } from "fs";
import path from "path";

// ── Object Storage client ─────────────────────────────────────────────────────

let client: Client | null = null;
let initError: string | null = null;
let objectStorageWorking: boolean | null = null; // null = untested

function getClient(): Client | null {
  if (!client && !initError) {
    try {
      client = new Client();
    } catch (error) {
      initError = error instanceof Error ? error.message : "Failed to initialize App Storage";
      console.warn("[app-storage] Object Storage not available:", initError);
    }
  }
  return client;
}

/**
 * Probe Object Storage once to decide whether to use it or fall back to disk.
 * Result is cached so the probe only runs on the first call.
 */
async function isObjectStorageAvailable(): Promise<boolean> {
  if (objectStorageWorking !== null) return objectStorageWorking;
  const c = getClient();
  if (!c) { objectStorageWorking = false; return false; }
  try {
    const r = await c.list({ prefix: "__probe__" });
    objectStorageWorking = r.ok;
  } catch {
    objectStorageWorking = false;
  }
  if (!objectStorageWorking) {
    console.warn("[app-storage] Object Storage unavailable — using local disk fallback (server/uploads/)");
  }
  return objectStorageWorking;
}

// ── Local disk fallback ───────────────────────────────────────────────────────

const LOCAL_UPLOADS_DIR = path.join(process.cwd(), "server", "uploads");

async function localPath(fileName: string): Promise<string> {
  const resolved = path.join(LOCAL_UPLOADS_DIR, fileName);
  // Containment check — prevent path traversal
  if (!resolved.startsWith(LOCAL_UPLOADS_DIR + path.sep) && resolved !== LOCAL_UPLOADS_DIR) {
    throw new Error(`Rejected path traversal attempt: ${fileName}`);
  }
  return resolved;
}

async function diskUpload(buffer: Buffer, fileName: string): Promise<boolean> {
  try {
    const dest = await localPath(fileName);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, buffer);
    return true;
  } catch (err) {
    console.error("[app-storage] Disk upload failed:", err);
    return false;
  }
}

async function diskDownload(fileName: string): Promise<Buffer | null> {
  try {
    const src = await localPath(fileName);
    return await fs.readFile(src);
  } catch {
    return null;
  }
}

async function diskDelete(fileName: string): Promise<boolean> {
  try {
    const p = await localPath(fileName);
    await fs.unlink(p);
    return true;
  } catch {
    return false;
  }
}

async function diskExists(fileName: string): Promise<boolean> {
  try {
    const p = await localPath(fileName);
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function diskList(prefix?: string): Promise<string[]> {
  async function walk(dir: string, base: string): Promise<string[]> {
    let results: string[] = [];
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(dir, e.name);
        const rel = path.join(base, e.name);
        if (e.isDirectory()) {
          results = results.concat(await walk(full, rel));
        } else {
          results.push(rel);
        }
      }
    } catch { /* empty dir or missing */ }
    return results;
  }
  const all = await walk(LOCAL_UPLOADS_DIR, "");
  const normalized = all.map(f => f.replace(/\\/g, "/"));
  return prefix ? normalized.filter(f => f.startsWith(prefix)) : normalized;
}

// ── Public API ────────────────────────────────────────────────────────────────

export interface UploadResult {
  ok: boolean;
  path?: string;
  error?: string;
}

export async function uploadFile(buffer: Buffer, fileName: string): Promise<UploadResult> {
  if (await isObjectStorageAvailable()) {
    const c = getClient()!;
    try {
      const result = await c.uploadFromBytes(fileName, buffer);
      if (result.ok) return { ok: true, path: fileName };
      // Object Storage failed for this specific upload — fall through to disk
      console.warn("[app-storage] Object Storage upload failed, falling back to disk:", result.error?.message);
    } catch (err) {
      console.error("[app-storage] Object Storage upload threw, falling back to disk:", err);
    }
  }
  // Disk fallback
  const ok = await diskUpload(buffer, fileName);
  return ok ? { ok: true, path: fileName } : { ok: false, error: "File upload failed (disk fallback)" };
}

export async function downloadFile(fileName: string): Promise<Buffer | null> {
  if (await isObjectStorageAvailable()) {
    const c = getClient()!;
    try {
      const result = await c.downloadAsBytes(fileName);
      if (result.ok && result.value) return Buffer.from(result.value[0]);
      // Fall through to disk
    } catch { /* fall through */ }
  }
  // Disk fallback
  return diskDownload(fileName);
}

export async function deleteFile(fileName: string): Promise<boolean> {
  let deleted = false;
  if (await isObjectStorageAvailable()) {
    const c = getClient()!;
    try {
      const r = await c.delete(fileName);
      deleted = r.ok;
    } catch { /* fall through */ }
  }
  // Also try disk (file may exist on either backend)
  const diskOk = await diskDelete(fileName);
  return deleted || diskOk;
}

export async function listFiles(prefix?: string): Promise<string[]> {
  if (await isObjectStorageAvailable()) {
    const c = getClient()!;
    try {
      const opts = prefix ? { prefix } : undefined;
      const result = await c.list(opts);
      if (result.ok && result.value) return result.value.map((obj) => obj.name);
    } catch { /* fall through */ }
  }
  return diskList(prefix);
}

export async function fileExists(fileName: string): Promise<boolean> {
  if (await isObjectStorageAvailable()) {
    const c = getClient()!;
    try {
      const r = await c.exists(fileName);
      if (r.ok && r.value) return true;
    } catch { /* fall through */ }
  }
  return diskExists(fileName);
}

export function isStorageAvailable(): boolean {
  // Always true — disk fallback is always available
  return true;
}

/**
 * Return where a given storageKey is physically stored.
 * Probes the actual storage backend for the specific key — object-storage
 * if the key exists there, otherwise disk (or disk if no key is provided).
 */
export async function getStorageLocation(storageKey: string | null | undefined): Promise<"object-storage" | "disk"> {
  if (!storageKey) return "disk";
  if (await isObjectStorageAvailable()) {
    const c = getClient()!;
    try {
      const r = await c.exists(storageKey);
      if (r.ok && r.value) return "object-storage";
    } catch { /* fall through */ }
  }
  return "disk";
}
