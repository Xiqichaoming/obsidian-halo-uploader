import type { ImageRef } from "./image-refs";

export interface ReplacementItem {
  ref: ImageRef;
  url: string;
}

export interface ReplaceOptions {
  /** Convert Obsidian wikilinks to markdown image syntax */
  wikilinkToMarkdown?: boolean;
}

export interface ReplaceResult {
  content: string;
  replacedCount: number;
  totalRefs: number;
}

/**
 * Apply image URL replacements to content.
 * - Markdown: ![alt](... "title")
 * - HTML <img src="...">: replace only src attribute value, keep other attributes
 * - Wikilink: convert to markdown image if enabled, otherwise keep as-is
 */
export function applyImageReplacements(
  content: string,
  items: ReplacementItem[],
  options: ReplaceOptions = {},
): ReplaceResult {
  if (!items?.length) return { content, replacedCount: 0, totalRefs: 0 };
  const wikilinkToMarkdown = options.wikilinkToMarkdown ?? true;

  // Sort by start desc to avoid index shift while replacing
  const sorted = [...items].sort((a, b) => b.ref.start - a.ref.start);
  let out = content;
  let count = 0;

  for (const it of sorted) {
    const { ref, url } = it;
    const before = out.slice(0, ref.start);
    const original = out.slice(ref.start, ref.end);
    const after = out.slice(ref.end);

    let replaced = original;
    if (ref.type === "markdown") {
      const alt = ref.alt || "";
      const title = ref.title ? ` "${ref.title}"` : "";
      replaced = `![${alt}](${url}${title})`;
    } else if (ref.type === "html") {
      replaced = original.replace(/src\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i, (m0, m1) => {
        const quote = m1?.startsWith('"') ? '"' : m1?.startsWith("'") ? "'" : "";
        return `src=${quote}${url}${quote}`;
      });
    } else if (ref.type === "wikilink") {
      if (wikilinkToMarkdown) {
        const alt = ref.alt || "";
        replaced = `![${alt}](${url})`;
      } else {
        // keep original without change
        replaced = original;
      }
    }

    if (replaced !== original) count++;
    out = before + replaced + after;
  }
  return { content: out, replacedCount: count, totalRefs: items.length };
}
