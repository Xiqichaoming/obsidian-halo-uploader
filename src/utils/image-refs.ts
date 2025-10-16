/**
 * Image reference collector for Markdown/HTML/Wikilink syntaxes.
 * - Markdown: ![alt](path "title")
 * - HTML: <img src="path" ...>
 * - Wikilink: ![[image.png]] or ![[image.png|alt]]
 *
 * It filters out http(s) external URLs and non-image extensions by default.
 */

export interface ImageRef {
  type: "markdown" | "html" | "wikilink";
  /** Original matched text */
  original: string;
  /** Extracted path or target (without surrounding quotes) */
  target: string;
  /** Zero-based start index in the original content */
  start: number;
  /** Zero-based end index (exclusive) */
  end: number;
  /** Optional alt text (markdown/html/wikilink) */
  alt?: string;
  /** Optional title (markdown) */
  title?: string;
}

export interface CollectOptions {
  /** Allowed image extensions; if empty, accept any non-http(s) */
  allowedExtensions?: string[];
}

const DEFAULT_EXTS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"];

export function collectImageRefs(content: string, options: CollectOptions = {}): ImageRef[] {
  const exts = (options.allowedExtensions?.length ? options.allowedExtensions : DEFAULT_EXTS).map((e) =>
    e.toLowerCase(),
  );

  const results: ImageRef[] = [];

  // Pre-scan: Markdown reference definitions
  // Example:
  // [id]: path/to/img.png "title"
  // [id]: <path/to/img.png>
  // Case-insensitive label
  const refDefs = new Map<string, { url: string; title?: string }>();
  {
    const defRe = /(^|\n)[ \t]{0,3}\[([^\]]+)\]:\s*(<([^>]+)>|([^\s\n]+))(?:(?:\s+)("([^"]*)"|'([^']*)'|\([^)]*\)))?/g;
    let m: RegExpExecArray | null = defRe.exec(content);
    while (m !== null) {
      const label = (m[2] || "").trim().toLowerCase();
      let url = (m[4] || m[5] || "").trim();
      // strip angle brackets already handled; ensure no surrounding quotes
      if ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) {
        url = url.slice(1, -1);
      }
      const t = (m[7] || m[8] || "").trim();
      const title = t || undefined;
      if (label && url) {
        refDefs.set(label, { url, title });
      }
      m = defRe.exec(content);
    }
  }

  // 1) Markdown: ![alt](path "title")
  // 采用宽松匹配，内部再拆分 URL 与尾部带引号的 title
  const mdImg = /!\[([^\]]*)\]\((.*?)\)/g;
  {
    let m: RegExpExecArray | null = mdImg.exec(content);
    while (m !== null) {
      const original = m[0];
      const alt = (m[1] || "").trim();
      let inner = (m[2] || "").trim();
      let title: string | undefined;

      // 拆分尾部 title：匹配末尾的 "..." 或 '...'
      const titleMatch = inner.match(/\s+("([^"]*)"|'([^']*)')\s*$/);
      if (titleMatch) {
        title = titleMatch[2] || titleMatch[3] || undefined;
        inner = inner.slice(0, titleMatch.index).trim();
      }

      // 去掉 <...> 包裹
      if (inner.startsWith("<") && inner.endsWith(">")) {
        inner = inner.slice(1, -1);
      }
      // 去掉引号包裹
      if ((inner.startsWith('"') && inner.endsWith('"')) || (inner.startsWith("'") && inner.endsWith("'"))) {
        inner = inner.slice(1, -1);
      }

      const targetRaw = inner;
      if (targetRaw && !isExternal(targetRaw)) {
        const start = m.index ?? 0;
        const end = start + original.length;
        results.push({ type: "markdown", original, target: targetRaw, start, end, alt, title });
      }
      m = mdImg.exec(content);
    }
  }

  // 2) HTML: <img src="path" ...>
  // Capture src attribute; be tolerant to single/double quotes
  const htmlImg = /<img\s+[^>]*?src\s*=\s*("([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>/gi;
  {
    let m: RegExpExecArray | null = htmlImg.exec(content);
    while (m !== null) {
      const original = m[0];
      const src = (m[2] || m[3] || m[4] || "").trim();
      if (src && !isExternal(src)) {
        const altMatch = original.match(/\salt\s*=\s*("([^"]*)"|'([^']*)')/i);
        const alt = altMatch ? (altMatch[2] || altMatch[3] || "").trim() : undefined;
        const start = m.index ?? 0;
        const end = start + original.length;
        results.push({ type: "html", original, target: src, start, end, alt });
      }
      m = htmlImg.exec(content);
    }
  }

  // 3) Wikilink: ![[image.png]] or ![[image.png|alt]]
  // Note: Obsidian supports pipelines like ![[image.png|100x100]]; we keep target before '|'
  const wikiImg = /!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g;
  {
    let m: RegExpExecArray | null = wikiImg.exec(content);
    while (m !== null) {
      const original = m[0];
      const targetRaw = (m[1] || "").trim();
      const altOrPipe = (m[2] || "").trim();
      if (targetRaw && !isExternal(targetRaw)) {
        const start = m.index ?? 0;
        const end = start + original.length;
        const alt = altOrPipe && !looksLikeSizeOrParams(altOrPipe) ? altOrPipe : undefined;
        results.push({ type: "wikilink", original, target: targetRaw, start, end, alt });
      }
      m = wikiImg.exec(content);
    }
  }

  // 4) Markdown reference-style images: ![alt][label] or ![alt][]
  // When second label is empty, alt text is used as label.
  {
    const refImg = /!\[([^\]]*)\]\s*\[([^\]]*)\]/g;
    let m: RegExpExecArray | null = refImg.exec(content);
    while (m !== null) {
      const original = m[0];
      const alt = (m[1] || "").trim();
      const labelRaw = (m[2] || "").trim();
      const label = (labelRaw || alt).toLowerCase();
      const def = refDefs.get(label);
      if (def && def.url && !isExternal(def.url)) {
        const start = m.index ?? 0;
        const end = start + original.length;
        results.push({ type: "markdown", original, target: def.url, start, end, alt, title: def.title });
      }
      m = refImg.exec(content);
    }
  }

  return results;
}

function isExternal(target: string): boolean {
  return /^https?:\/\//i.test(target);
}

function hasAllowedExt(target: string, exts: string[]): boolean {
  const lowered = target.toLowerCase();
  const qIndex = lowered.indexOf("?");
  const clean = qIndex >= 0 ? lowered.slice(0, qIndex) : lowered;
  return exts.some((ext) => clean.endsWith(ext));
}

function looksLikeSizeOrParams(v: string): boolean {
  // Heuristics: 100x100, 200, right/left/center, etc.
  if (/^\d+(x\d+)?$/i.test(v)) return true;
  if (/^(left|right|center|auto)$/i.test(v)) return true;
  return false;
}
