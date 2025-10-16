import { type App, type TFile, requestUrl } from "obsidian";
import type { HaloImageUploadSetting, HaloSite } from "../settings";

export interface UploadOptions {
  site: HaloSite;
  /** Max image size in MB, optional policy gate at client side */
  maxSizeMB?: number;
  /** Allowed file extensions, e.g. [".png", ".jpg", ".webp", ".gif", ".svg"] */
  allowedExtensions?: string[];
  /** Request timeout (ms) for upload */
  timeoutMs?: number;
  /** Retry times on transient failure */
  retry?: number;
  /** Optional Halo storage policy name; when omitted, server default policy is used */
  policyName?: string;
}

export interface UploadResult {
  /** Publicly accessible URL returned by Halo */
  url: string;
  /** Optional attachment/asset id returned by Halo */
  id?: string;
  /** Raw JSON returned by Halo for debugging/extensibility */
  raw?: unknown;
}

/**
 * Validate whether current token has required permission to manage uploads.
 * NOTE: The exact permission key for attachment/image upload may vary by Halo version.
 * We default to checking against an expected permission string if provided; otherwise
 * reuse the existing check for `uc:posts:manage` to keep behavior benign in step 1.
 */
export async function validateImageUploadPermission(site: HaloSite, requiredPermission?: string): Promise<boolean> {
  try {
    const resp = await requestUrl({
      url: `${site.url}/apis/api.console.halo.run/v1alpha1/users/-/permissions`,
      headers: { Authorization: `Bearer ${site.token}` },
    });
    const perms: string[] = resp.json?.uiPermissions || [];
    if (requiredPermission) {
      return perms.includes(requiredPermission);
    }
    // fallback to existing post permission used elsewhere in plugin
    return perms.includes("uc:posts:manage");
  } catch {
    return false;
  }
}

/**
 * Upload an image using Halo attachments API.
 * Endpoint (per docs): POST /apis/api.console.halo.run/v1alpha1/attachments/upload
 * Content-Type: multipart/form-data
 */
export async function uploadImage(app: App, file: TFile, options: UploadOptions): Promise<UploadResult> {
  const settings: Required<Pick<UploadOptions, "maxSizeMB" | "allowedExtensions" | "timeoutMs" | "retry">> = {
    maxSizeMB: options.maxSizeMB ?? 10,
    allowedExtensions: options.allowedExtensions ?? [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"],
    timeoutMs: options.timeoutMs ?? 20000,
    retry: options.retry ?? 1,
  };

  // Policy gates
  const ext = `.${(file.extension ?? "").toLowerCase()}`;
  if (!settings.allowedExtensions.map((x) => x.toLowerCase()).includes(ext)) {
    throw new Error(`Image extension not allowed: ${ext}`);
  }

  const bytes = await app.vault.readBinary(file);
  const sizeBytes = bytes.byteLength;
  const maxBytes = settings.maxSizeMB * 1024 * 1024;
  if (sizeBytes === 0) {
    throw new Error("Image file is empty (0 bytes)");
  }
  if (sizeBytes > maxBytes) {
    throw new Error(`Image size exceeds limit: ${(sizeBytes / (1024 * 1024)).toFixed(2)}MB > ${settings.maxSizeMB}MB`);
  }

  // Build multipart body
  const fileName = file.name;
  const { body, contentType } = buildMultipartFormData("file", fileName, bytes, options.policyName);

  // Some Halo deployments accept policyName via query as well; include when provided for compatibility
  const baseUrl = `${options.site.url}/apis/api.console.halo.run/v1alpha1/attachments/upload`;
  const url = options.policyName ? `${baseUrl}?policyName=${encodeURIComponent(options.policyName)}` : baseUrl;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.site.token}`,
    Accept: "application/json",
    // contentType must include boundary; requestUrl will set Content-Type header from this field
  };

  const doOnce = async () =>
    requestUrl({
      url,
      method: "POST",
      headers,
      contentType,
      body,
    });

  let lastErr: unknown;
  for (let attempt = 0; attempt <= settings.retry; attempt++) {
    try {
      const resp = await doOnce();
      const json = resp.json as unknown;
      let publicUrl = extractAttachmentUrl(json);
      let id = extractAttachmentId(json);
      if (!publicUrl) {
        // try deep-search as a fallback for different Halo versions/schemas
        publicUrl =
          extractFromAnnotations(json) || deepFindFirstUrl(json) || extractFromAccessUrls(json) || extractFromLinks(json);
      }
      if (!id) {
        id = deepFindFirstId(json);
      }
      // Last-resort: search any string containing current filename; if starts with '/', prefix site url
      if (!publicUrl) {
        const fn = fileName;
        const cand = deepFindStringContaining(json, fn);
        if (cand) {
          if (/^https?:\/\//i.test(cand)) publicUrl = cand;
          else if (cand.startsWith("/")) publicUrl = joinUrl(options.site.url, cand);
          else publicUrl = joinUrl(options.site.url, "/" + cand);
        }
      }
      if (!publicUrl) {
        throw new Error("Upload succeeded but no public URL found in response");
      }
      // Normalize to absolute URL if server returns relative path
      let finalUrl = publicUrl;
      if (!/^https?:\/\//i.test(finalUrl)) {
        if (!finalUrl.startsWith("/")) finalUrl = "/" + finalUrl;
        finalUrl = joinUrl(options.site.url, finalUrl);
      }
      return { url: finalUrl, id, raw: json };
    } catch (e) {
      lastErr = e;
      // Swallow diagnostic logs in production build; keep retry/backoff behavior only
      if (attempt === settings.retry) break;
      // small backoff
      await delay(200 * (attempt + 1));
    }
  }
  try {
    // Final failure: throw minimal error without verbose console logs
  } catch {}
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** Build a multipart/form-data body for a single file field */
function buildMultipartFormData(
  fieldName: string,
  fileName: string,
  fileBytes: ArrayBuffer,
  policyName?: string,
): {
  body: ArrayBuffer;
  contentType: string;
} {
  const boundary = `----obsidian-halo-${Math.random().toString(16).slice(2)}`;
  const encoder = new TextEncoder();
  const CRLF = "\r\n";

  const head = `--${boundary}${CRLF}Content-Disposition: form-data; name="${fieldName}"; filename="${escapeQuotes(
    fileName,
  )}"${CRLF}Content-Type: ${mimeFromExt(fileName)}${CRLF}${CRLF}`;
  const mid = policyName
    ? `${CRLF}--${boundary}${CRLF}Content-Disposition: form-data; name="policyName"${CRLF}${CRLF}${policyName}`
    : "";
  const tail = `${CRLF}--${boundary}--${CRLF}`;

  const headBytes = encoder.encode(head).buffer;
  const midBytes = mid ? encoder.encode(mid).buffer : undefined;
  const tailBytes = encoder.encode(tail).buffer;

  const totalLen = headBytes.byteLength + fileBytes.byteLength + (midBytes?.byteLength || 0) + tailBytes.byteLength;
  const out = new Uint8Array(totalLen);

  let offset = 0;
  out.set(new Uint8Array(headBytes), offset);
  offset += headBytes.byteLength;
  out.set(new Uint8Array(fileBytes), offset);
  offset += fileBytes.byteLength;
  if (midBytes) {
    out.set(new Uint8Array(midBytes), offset);
    offset += midBytes.byteLength;
  }
  out.set(new Uint8Array(tailBytes), offset);

  return { body: out.buffer, contentType: `multipart/form-data; boundary=${boundary}` };
}

function escapeQuotes(name: string): string {
  return name.replace(/"/g, '\\"');
}

function mimeFromExt(fileName: string): string {
  const ext = fileName.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    case "svg":
      return "image/svg+xml";
    default:
      return "application/octet-stream";
  }
}

function extractAttachmentUrl(json: unknown): string | undefined {
  const j = json as Record<string, unknown>;
  const status = (j?.status as Record<string, unknown>) || undefined;
  const spec = (j?.spec as Record<string, unknown>) || undefined;
  const data = (j?.data as Record<string, unknown>) || undefined;
  const acc = (status?.accessUrls as Record<string, unknown>) || undefined;
  return (
    (status?.permalink as string | undefined) ||
    (spec?.permalink as string | undefined) ||
    (acc?.permalink as string | undefined) ||
    (acc?.url as string | undefined) ||
    (acc?.publicUrl as string | undefined) ||
    (acc?.downloadUrl as string | undefined) ||
    (j?.url as string | undefined) ||
    (j?.permalink as string | undefined) ||
    (j?.downloadURL as string | undefined) ||
    (data?.url as string | undefined) ||
    (data?.permalink as string | undefined)
  );
}

function extractAttachmentId(json: unknown): string | undefined {
  const j = json as Record<string, unknown>;
  const meta = (j?.metadata as Record<string, unknown>) || undefined;
  const data = (j?.data as Record<string, unknown>) || undefined;
  return (meta?.name as string | undefined) || (j?.id as string | undefined) || (data?.id as string | undefined);
}

function delay(ms: number) {
  return new Promise((res) => setTimeout(res, ms));
}

function truncate(s: string, max: number): string {
  try {
    if (s.length <= max) return s;
    return s.slice(0, max) + "...";
  } catch {
    return s;
  }
}

// Deep helpers to be resilient to schema variations
function deepFindFirstUrl(input: unknown): string | undefined {
  try {
    const seen = new Set<unknown>();
    const queue: unknown[] = [input];
    const urlKeyRe = /url|permalink|download/i;
    while (queue.length) {
      const cur = queue.shift();
      if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
      seen.add(cur);
      if (Array.isArray(cur)) {
        for (const v of cur) queue.push(v);
        continue;
      }
      const obj = cur as Record<string, unknown>;
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string" && urlKeyRe.test(k)) {
          if (/^https?:\/\//i.test(v)) return v;
        } else if (v && typeof v === "object") {
          queue.push(v);
        }
      }
    }
  } catch {}
  return undefined;
}

function deepFindFirstId(input: unknown): string | undefined {
  try {
    const seen = new Set<unknown>();
    const queue: unknown[] = [input];
    const idKeyRe = /(^|\.)id$|(^|\.)name$/i;
    while (queue.length) {
      const cur = queue.shift();
      if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
      seen.add(cur);
      if (Array.isArray(cur)) {
        for (const v of cur) queue.push(v);
        continue;
      }
      const obj = cur as Record<string, unknown>;
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string" && idKeyRe.test(k)) {
          return v;
        } else if (v && typeof v === "object") {
          queue.push(v);
        }
      }
    }
  } catch {}
  return undefined;
}

function extractFromAccessUrls(input: unknown): string | undefined {
  try {
    const j = input as any;
    const acc = j?.status?.accessUrls || j?.data?.status?.accessUrls;
    if (acc && typeof acc === "object") {
      return (
        acc.permalink || acc.url || acc.publicUrl || acc.downloadUrl || acc.previewUrl || undefined
      );
    }
  } catch {}
  return undefined;
}

function extractFromLinks(input: unknown): string | undefined {
  try {
    const j = input as any;
    const links = j?.status?.links || j?.data?.status?.links || j?.links;
    if (Array.isArray(links)) {
      for (const it of links) {
        if (it && typeof it === "object") {
          const href = (it as any).href || (it as any).url;
          if (typeof href === "string" && /^https?:\/\//i.test(href)) return href;
        }
      }
    }
  } catch {}
  return undefined;
}

function extractFromAnnotations(input: unknown): string | undefined {
  try {
    const j = input as any;
    const ann = j?.metadata?.annotations;
    if (ann && typeof ann === "object") {
      const uri = ann["storage.halo.run/uri"] as unknown;
      const rel = ann["storage.halo.run/local-relative-path"] as unknown;
      if (typeof uri === "string" && uri) return uri; // often like "/upload/xxx.png"
      if (typeof rel === "string" && rel) return rel; // often like "upload/xxx.png"
    }
  } catch {}
  return undefined;
}

function deepFindStringContaining(input: unknown, needle: string): string | undefined {
  try {
    const seen = new Set<unknown>();
    const queue: unknown[] = [input];
    const n = needle.toLowerCase();
    while (queue.length) {
      const cur = queue.shift();
      if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
      seen.add(cur);
      if (Array.isArray(cur)) {
        for (const v of cur) queue.push(v);
        continue;
      }
      const obj = cur as Record<string, unknown>;
      for (const [, v] of Object.entries(obj)) {
        if (typeof v === "string" && v.toLowerCase().includes(n)) return v;
        if (v && typeof v === "object") queue.push(v);
      }
    }
  } catch {}
  return undefined;
}

function joinUrl(base: string, path: string): string {
  if (!base) return path;
  if (!path) return base;
  if (base.endsWith("/") && path.startsWith("/")) return base + path.slice(1);
  if (!base.endsWith("/") && !path.startsWith("/")) return base + "/" + path;
  return base + path;
}
