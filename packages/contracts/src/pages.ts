export interface PageBlock {
  readonly code: string;
  readonly closed: boolean;
  readonly start: number;
  readonly end: number;
}

/** The reply renderer and the page reader must agree on the extent of an example. */
export const CODE_FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/;

/** A shorter fence or a different marker inside a code example is part of the example. */
export function readFence(lines: readonly string[], at: number) {
  const open = CODE_FENCE.exec(lines[at] ?? "");
  const marker = open?.[1] ?? "```";
  const body: string[] = [];
  let i = at + 1;
  for (; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^\s*(`+|~+)\s*$/.exec(line)?.[1]?.startsWith(marker)) {
      return { lang: open?.[2] ?? "", text: body.join("\n"), closed: true, end: i + 1 };
    }
    if (line !== "" || i !== lines.length - 1) body.push(line);
  }
  return { lang: open?.[2] ?? "", text: body.join("\n"), closed: false, end: i };
}

const STARTS = ["<!doctype html", "<html"];

/** A whole document: it starts with a doctype or an html tag. */
export function isPageDoc(code: string): boolean {
  const head = code.trimStart().slice(0, 16).toLowerCase();
  return STARTS.some((s) => head.startsWith(s));
}

/** What has arrived of an open block can still become a document (nothing yet, or the start of one). */
export function mayBePage(code: string): boolean {
  const head = code.trimStart().slice(0, 16).toLowerCase();
  return STARTS.some((s) => head.startsWith(s) || s.startsWith(head));
}

/** Every fenced html block in `text` that is a page, or, while open, may become one. */
export function pageBlocks(text: string): PageBlock[] {
  if (!text.includes("```") && !text.includes("~~~")) return [];
  const out: PageBlock[] = [];
  const lines = text.split(/\r\n?|\n/);
  const offsets = [0];
  for (const m of text.matchAll(/\r\n?|\n/g)) offsets.push(m.index + m[0].length);
  let i = 0;
  while (i < lines.length) {
    if (!CODE_FENCE.test(lines[i] ?? "")) { i++; continue; }
    const start = offsets[i] ?? 0;
    const { lang, text: code, end: next, closed } = readFence(lines, i);
    i = next;
    if (lang.toLowerCase() !== "html") continue;
    const end = closed ? (offsets[i - 1] ?? 0) + (lines[i - 1] ?? "").length : text.length;
    if (closed ? isPageDoc(code) : mayBePage(code)) out.push({ code, closed, start, end });
  }
  return out;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The page's `<title>`, else "Page". */
export function pageTitle(code: string): string {
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(code)?.[1] ?? "";
  const text = raw
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? m;
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    })
    .replace(/\s+/g, " ")
    .trim();
  return text === "" ? "Page" : text.slice(0, 80);
}
