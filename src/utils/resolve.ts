import { type App, TAbstractFile, TFile } from "obsidian";
import type { ImageRef } from "./image-refs";

export interface ResolveOptions {
  allowedExtensions?: string[];
}

export interface ResolvedImage {
  ref: ImageRef;
  file: TFile;
  /** vault-relative path (e.g. folder/asset.png) */
  path: string;
  ext: string;
  size: number;
  mtime: number;
}

export interface UnresolvedImage {
  ref: ImageRef;
  reason: string;
}

export interface ResolveResult {
  resolved: ResolvedImage[];
  unresolved: UnresolvedImage[];
}

const DEFAULT_EXTS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"];

/**
 * Resolve collected ImageRef targets to TFile within current vault.
 * - For wikilinks, prefer metadataCache.getFirstLinkpathDest
 * - For markdown/html, try path-based resolution relative to the note folder, falling back to linkpath resolver
 */
export function resolveImageRefs(
  app: App,
  noteFile: TFile,
  refs: ImageRef[],
  options: ResolveOptions = {},
): ResolveResult {
  const exts = (options.allowedExtensions?.length ? options.allowedExtensions : DEFAULT_EXTS).map((e) =>
    e.toLowerCase(),
  );
  const baseDir = dirname(noteFile.path);

  const resolved: ResolvedImage[] = [];
  const unresolved: UnresolvedImage[] = [];

  for (const ref of refs) {
    const cleanTarget = stripQueryAndHash(ref.target);
    const decoded = safeDecodeURI(cleanTarget);
    let file: TFile | undefined;

    if (ref.type === "wikilink") {
      file = app.metadataCache.getFirstLinkpathDest(decoded, noteFile.path) as TFile | undefined;
    } else {
      // markdown/html: try path resolution first
      const pathGuess = resolveAgainst(baseDir, decoded);
      file = getFileByPath(app, pathGuess);
      if (!file) {
        // try vault-absolute (leading slash)
        const abs = decoded.startsWith("/") ? decoded.slice(1) : decoded;
        file = getFileByPath(app, abs);
      }
      if (!file) {
        // fall back to linkpath resolver
        file = app.metadataCache.getFirstLinkpathDest(decoded, noteFile.path) as TFile | undefined;
      }
    }

    if (!file) {
      unresolved.push({ ref, reason: "file_not_found" });
      continue;
    }

    const ext = `.${(file.extension || "").toLowerCase()}`;
    if (!exts.includes(ext)) {
      unresolved.push({ ref, reason: "extension_not_allowed" });
      continue;
    }

    const size = file.stat && typeof file.stat.size === "number" ? file.stat.size : 0;
    const mtime = file.stat && typeof file.stat.mtime === "number" ? file.stat.mtime : Date.now();

    resolved.push({ ref, file, path: file.path, ext, size, mtime });
  }

  return { resolved, unresolved };
}

function getFileByPath(app: App, vaultPath: string): TFile | undefined {
  const af = app.vault.getAbstractFileByPath(vaultPath);
  if (af instanceof TFile) return af as TFile;
  return undefined;
}

function dirname(p: string): string {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? "" : p.slice(0, idx);
}

function resolveAgainst(baseDir: string, target: string): string {
  if (!baseDir) return normalize(target);
  if (target.startsWith("/")) return normalize(target.slice(1));
  const combined = (baseDir ? `${baseDir}/` : "") + target;
  return normalize(combined);
}

function normalize(p: string): string {
  const parts = p.split("/");
  const stack: string[] = [];
  for (const raw of parts) {
    const seg = raw.trim();
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      stack.pop();
    } else {
      stack.push(seg);
    }
  }
  return stack.join("/");
}

function stripQueryAndHash(p: string): string {
  const i = p.search(/[?#]/);
  return i >= 0 ? p.slice(0, i) : p;
}

function safeDecodeURI(p: string): string {
  try {
    return decodeURI(p);
  } catch {
    return p;
  }
}
