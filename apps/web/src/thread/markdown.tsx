import { type ReactNode, memo, useCallback, useRef, useState } from "react";
import { useCopy } from "../lib/ui/copy.ts";
import { observeBox } from "../lib/ui/kit/events.ts";
import { CODE_FENCE as FENCE, isPageDoc, linkKey, MARKDOWN_LINK, mayBePage, readFence as fenceAt } from "@gates-local/contracts";
import { Icon } from "../lib/ui/icons.tsx";
import { PageChip, WritingChip } from "../pages/PageChip.tsx";
import { INLINE_MAX, InlineHtml, InlineWriting } from "../pages/InlineHtml.tsx";

import "./markdown.css";

interface Item {
  readonly text: string;
  readonly children: Block[];
}

type Block =
  | { t: "p"; text: string }
  | { t: "h"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { t: "ul"; items: Item[] }
  | { t: "ol"; start: number; items: Item[] }
  | { t: "code"; lang: string; text: string; closed: boolean }
  | { t: "math"; text: string }
  | { t: "rule" }
  | { t: "quote"; children: Block[] }
  | { t: "table"; head: string[]; rows: string[][]; num: boolean[]; align: (string | undefined)[] };

function cells(line: string): string[] {
  const text = line.trim().replace(/^\|/, "");
  const row: string[] = [];
  let cell = "";
  let start = 0;
  for (const part of text.matchAll(/\\[\\|]|`[^`]*`|\|/g)) {
    cell += text.slice(start, part.index);
    if (part[0] === "|") { row.push(cell.trim()); cell = ""; }
    else cell += part[0] === "\\|" ? "|" : part[0];
    start = part.index + part[0].length;
  }
  if (start < text.length || cell !== "") row.push((cell + text.slice(start)).trim());
  return row;
}

const isRule = (line: string) => line.includes("|") && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line);

const DIVIDER = /^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const MARK = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/;
const blank = (line: string | undefined) => (line ?? "").trim() === "";
const indentOf = (line: string) => line.length - line.trimStart().length;

interface Span {
  readonly end: number;
  readonly closed: boolean;
}

const MATH_LINES = 60;

// why: a finished reply's unclosed $$ is not maths, so its text shows as the model typed it
function mathAt(lines: readonly string[], at: number, finished: boolean): (Span & { text: string }) | null {
  const open = /^\s*(\$\$|\\\[)(.*)$/.exec(lines[at] ?? "");
  if (open === null) return null;
  const close = open[1] === "$$" ? "$$" : "\\]";
  const body: string[] = [];
  for (let j = at; j < lines.length; j++) {
    // why: real maths is a few lines; a cap keeps a reply of thousands of "\[" lines linear
    if (j - at > MATH_LINES) return null;
    const line = j === at ? (open[2] ?? "") : (lines[j] ?? "");
    const end = line.indexOf(close);
    if (end < 0) {
      body.push(line);
      continue;
    }
    if (!/^\s*[.,;:]?\s*$/.test(line.slice(end + close.length))) return null;
    body.push(line.slice(0, end));
    const text = body.join("\n").trim();
    return text === "" ? null : { text, closed: true, end: j + 1 };
  }
  return finished ? null : { text: body.join("\n").trim(), closed: false, end: lines.length };
}

// why: past this depth a deeper marker is a sibling, so thousands of nested items stay a flat walk
const MAX_NEST = 6;

// why: models write loose lists, with blank lines, code or maths between steps; one list holds it
function listAt(lines: readonly string[], from: number, finished: boolean, depth: number): { block: Block; end: number; stable: boolean } {
  const first = MARK.exec(lines[from] ?? "");
  const base = first?.[1]?.length ?? 0;
  const ordered = /\d/.test(first?.[2] ?? "");
  const sibling = (line: string | undefined) => {
    const m = DIVIDER.test(line ?? "") ? null : MARK.exec(line ?? "");
    return m !== null && ((m[1]?.length ?? 0) < base + 2 || depth >= MAX_NEST) && /\d/.test(m[2] ?? "") === ordered ? m : null;
  };
  const nested = (line: string | undefined) => !blank(line) && indentOf(line ?? "") >= base + 2;
  const items: { text: string[]; body: string[]; col: number }[] = [];
  let i = from;
  let settled = lines.length;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const m = sibling(line);
    if (m !== null) {
      items.push({ text: [m[4] ?? ""], body: [], col: (m[1]?.length ?? 0) + (m[2]?.length ?? 0) + (m[3]?.length ?? 0) });
      i++;
      continue;
    }
    const item = items[items.length - 1];
    if (item === undefined) break;
    if (nested(line)) {
      const opensBlock = MARK.test(line) || FENCE.test(line) || mathAt(lines, i, finished) !== null;
      if (item.body.length === 0 && !opensBlock) item.text.push(line.trim());
      else item.body.push(line.slice(Math.min(indentOf(line), item.col)));
      i++;
      continue;
    }
    let j = i;
    while (j < lines.length && blank(lines[j])) j++;
    if (j === lines.length) break;
    if (sibling(lines[j]) !== null) {
      i = j;
      continue;
    }
    if (nested(lines[j])) {
      item.body.push(...lines.slice(i, j).map(() => ""));
      i = j;
      continue;
    }
    const block = FENCE.test(lines[j] ?? "") ? fenceAt(lines, j) : mathAt(lines, j, finished);
    if (block === null) {
      settled = j;
      break;
    }
    let k = block.end;
    while (k < lines.length && blank(lines[k])) k++;
    if (block.closed && sibling(lines[k]) !== null) {
      item.body.push(...lines.slice(i, block.end));
      i = block.end;
      continue;
    }
    if (block.closed && k < lines.length) settled = k;
    break;
  }
  const done = items.map((it) => ({ text: it.text.join("\n"), children: parse(it.body.join("\n"), finished, depth + 1).map((e) => e.block) }));
  const start = Number.parseInt(first?.[2] ?? "1", 10);
  const block: Block = ordered ? { t: "ol", start: Number.isNaN(start) ? 1 : start, items: done } : { t: "ul", items: done };
  return { block, end: i, stable: settled < lines.length - 1 };
}

function parse(src: string, finished: boolean, depth = 0): { block: Block; start: number; stable: boolean }[] {
  const lines = src.split(/\r\n?|\n/);
  const offsets = [0];
  for (const m of src.matchAll(/\r\n?|\n/g)) offsets.push(m.index + m[0].length);
  const out: { block: Block; start: number; stable: boolean }[] = [];
  let i = 0;
  let start = 0;
  const push = (block: Block, stable = i < lines.length - 1) => out.push({ block, start: offsets[start] ?? 0, stable });
  while (i < lines.length) {
    start = i;
    const line = lines[i] ?? "";
    if (line.trim() === "") {
      i++;
      continue;
    }
    if (FENCE.test(line)) {
      const fence = fenceAt(lines, i);
      i = fence.end;
      push({ t: "code", lang: fence.lang, text: fence.text, closed: fence.closed }, fence.closed);
      continue;
    }
    const math = mathAt(lines, i, finished);
    if (math !== null) {
      i = math.end;
      push({ t: "math", text: math.text }, math.closed && i < lines.length - 1);
      continue;
    }
    if (DIVIDER.test(line)) {
      i++;
      push({ t: "rule" }, i < lines.length);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      i++;
      push({ t: "h", level: (h[1]?.length ?? 1) as 1 | 2 | 3 | 4 | 5 | 6, text: h[2] ?? "" }, i < lines.length);
      continue;
    }
    if (line.includes("|") && isRule(lines[i + 1] ?? "")) {
      const head = cells(line);
      const align = cells(lines[i + 1] ?? "").map(rule => rule.endsWith(":")
        ? rule.startsWith(":") ? "center" : "right"
        : rule.startsWith(":") ? "left" : undefined);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").includes("|") && (lines[i] ?? "").trim() !== "") rows.push(cells(lines[i++] ?? ""));
      const num = head.map((_, c) => rows.length > 0 && rows.every((r) => /^[-+]?[\d.,]+\s*%?$/.test(r[c] ?? "")));
      push({ t: "table", head, rows, num, align });
      continue;
    }
    if (MARK.test(line)) {
      const list = listAt(lines, i, finished, depth);
      i = list.end;
      push(list.block, list.stable);
      continue;
    }
    // why: a typed line break stays one (QA 2026-12-06), so lines join with \n and draw with pre-line
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i] ?? "")) body.push((lines[i++] ?? "").replace(/^\s*>\s?/, ""));
      const text = body.join("\n");
      const children: Block[] = depth >= MAX_NEST ? [{ t: "p", text }] : parse(text, finished, depth + 1).map(entry => entry.block);
      push({ t: "quote", children });
      continue;
    }
    const para: string[] = [];
    let maths: Span | null = null;
    while (i < lines.length) {
      const l = lines[i] ?? "";
      if (l.trim() === "" || FENCE.test(l) || /^#{1,6}\s/.test(l) || DIVIDER.test(l) || MARK.test(l) || /^\s*>/.test(l)) break;
      if (l.includes("|") && isRule(lines[i + 1] ?? "")) break;
      if (para.length > 0 && (maths = mathAt(lines, i, finished)) !== null) break;
      para.push(l.trim());
      i++;
    }
    // why: a paragraph cut by maths that is still open may yet run on, if that maths never closes
    push({ t: "p", text: para.join("\n") }, i < lines.length - 1 && maths?.closed !== false);
  }
  return out;
}

// why: a $..$ with a space inside its edges or a digit after it is money, as in "$5 and $10"
const INLINE = new RegExp([
  /(`[^`]+`)/,
  /(?<!\*)(\*{3}[^*]+\*{3}|(?<!\d)\*\*(?!\s)(?:[^*]|\*(?!\*))+\*?\*\*(?!\*)|(?<!\w)__[^_]+__(?!\w))/,
  /((?<!\*)\*[^*\s][^*]*\*(?!\*)|(?<!\w)_[^_\s][^_]*_(?!\w))/,
  MARKDOWN_LINK,
  /(https?:\/\/[^\s<>)\]]+)|!\[([^\]]*)\]\((?:[^()\n]|\([^()]*\))*\)|(\$\$[^$\n]+?\$\$|\\\(.+?\\\)|\\\[.+?\\\]|\$(?![\s$])(?:\\.|[^$\n\\])*?[^\s$\\]\$(?!\d))/,
  /file:\/\/\/workspace\/([^\s<>"'`]+)/,
  /\\(?<escaped>[\\*`_~<>|])/,
  /~~(?<deleted>[^~\n]+)~~/,
  /(?<br><br\s*\/?>)|<(?<tag>sub|sup|kbd)>(?<body>[^<>\n]*)<\/\k<tag>>/,
  /&(?<entity>amp|lt|gt|quot|apos|nbsp);/,
].map(pattern => pattern.source).join("|"), "g");

const UNFINISHED = new RegExp(INLINE.source + /|(?<mark>(?<![\d*])\*\*|(?<!\*)\*(?![\s*])|`)/.source, "g");
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

const TEX = /[\\^_{}]/;
const WORD = /(?<![\p{L}\d])\p{L}{2,}|\p{Lo}/u;
const AMOUNT = /^[-+~]?\.?\d[\d.,]*[kKmMbB]?(?![\w(.,])/;

// decision: docs/decisions.md "A price between two dollar signs stays text"
function isPrice(between: string, before: string): boolean {
  if (TEX.test(between)) return false;
  if (/\d/.test(before)) return WORD.test(between) || !/^\p{L}/u.test(between);
  return AMOUNT.test(between) && WORD.test(between);
}

function wrapUrl(url: string): ReactNode[] {
  return (url.match(/[^/-]{1,32}[/-]?|[/-]/g) ?? [url]).flatMap((part, i) => (i === 0 ? [part] : [<wbr key={i} />, part]));
}

export function inline(text: string, partial = false, allowedLinks?: ReadonlySet<string>): ReactNode[] {
  if (partial) {
    // why: the label alone is as wide as the link it will become
    const pending = /`[^`]*(?:`|$)|\[[^\]]+\]\([^)]*\)|(\[([^\]]+)\]\([^)]*$)/g;
    for (const m of text.matchAll(pending)) if (m[1]) return [...inline(text.slice(0, m.index), true, allowedLinks), m[2]];
  }
  if (partial) for (const m of text.matchAll(UNFINISHED)) {
    const mark = m.groups?.mark;
    if (mark === undefined) continue;
    const before = inline(text.slice(0, m.index), false, allowedLinks);
    const Tag = mark === "`" ? "code" : mark === "**" ? "strong" : "em";
    const body = text.slice(m.index + mark.length);
    return [...before, <Tag key={before.filter((x) => typeof x === "object").length}>{mark === "**" ? body.replace(/\*$/, "") : body}</Tag>];
  }
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  const marks = new RegExp(INLINE);
  for (let m = marks.exec(text); m !== null; m = marks.exec(text)) {
    const at = m.index;
    const s = m[0];
    if (s.startsWith("$") && isPrice(s.replace(/^\$+|\$+$/g, ""), text.charAt(at - 1))) {
      // why: the price's last $ may open real maths, so the search goes on from inside it
      marks.lastIndex = at + 1;
      continue;
    }
    if (at > last) out.push(text.slice(last, at));
    if (m[1]) out.push(<code key={n++}>{s.slice(1, -1)}</code>);
    // why: bold and italic hold maths, code and links too (a lemma in italics carries $p$)
    else if (m[2]) out.push(<strong key={n++}>{inline(s.slice(2, -2), false, allowedLinks)}</strong>);
    else if (m[3]) out.push(<em key={n++}>{inline(s.slice(1, -1), false, allowedLinks)}</em>);
    else if (m[4]) {
      const label = s.slice(1, s.indexOf("]("));
      const url = m[5] ?? "";
      if (!/^https?:\/\//i.test(url) || linkKey(url) === undefined) {
        out.push(url.startsWith("mailto:") ? `${label} (${url.slice(7)})` : label);
        last = at + s.length;
        continue;
      }
      if (allowedLinks !== undefined && !allowedLinks.has(linkKey(url) ?? "")) {
        out.push(<span key={n++}>{label} ({wrapUrl(url)})</span>);
        last = at + s.length;
        continue;
      }
      const isUrl = /^https?:\/\//.test(label);
      out.push(
        <a key={n++} href={m[5]} className={isUrl ? "url" : undefined} data-testid="chat.markdown.link" target="_blank" rel="noreferrer noopener">
          {isUrl ? wrapUrl(label) : label}
        </a>,
      );
    } else if (m[7] !== undefined) {
      out.push(m[7] || "Image unavailable");
    } else if (m[8]) {
      const edge = s.startsWith("$") && !s.startsWith("$$") ? 1 : 2;
      out.push(<code key={n++}>{s.slice(edge, -edge)}</code>);
    } else if (m[9]) {
      out.push(m[9]);
    } else if (m.groups?.escaped) {
      out.push(m.groups.escaped);
    } else if (m.groups?.deleted) {
      out.push(<del key={n++}>{inline(m.groups.deleted, false, allowedLinks)}</del>);
    } else if (m.groups?.br) {
      out.push(<br key={n++} />);
    } else if (m.groups?.tag) {
      const Tag = m.groups.tag as "sub" | "sup" | "kbd";
      out.push(<Tag key={n++}>{m.groups.body}</Tag>);
    } else if (m.groups?.entity) {
      out.push(ENTITIES[m.groups.entity]);
    } else {
      const url = s.replace(/[.,;:!?]+$/, "");
      out.push(allowedLinks !== undefined && !allowedLinks.has(linkKey(url) ?? "") ? <span key={n++} className="url">{wrapUrl(url)}</span> : (
        <a key={n++} href={url} className="url" data-testid="chat.markdown.url" target="_blank" rel="noreferrer noopener">
          {wrapUrl(url)}
        </a>
      ));
      last = at + url.length;
      continue;
    }
    last = at + s.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function markEdges(el: HTMLElement): void {
  const sides = [el.scrollLeft > 1 ? "start" : "", el.scrollLeft < el.scrollWidth - el.clientWidth - 1 ? "end" : ""].filter((x) => x !== "").join(" ");
  if (sides === "") delete el.dataset.more;
  else el.dataset.more = sides;
}

// why: a new callback per content, so a block whose content changes is read again
function useEdges<T extends HTMLElement>(content: unknown) {
  return useCallback((el: T | null) => {
    // why: reading the size here would lay out every block of a long thread at once
    if (el === null || !window.matchMedia("(max-width: 1023px)").matches) return undefined;
    return observeBox(el, () => markEdges(el), { atOnce: false });
  }, [content]);
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, copy] = useCopy(code);
  const pre = useEdges<HTMLPreElement>(code);
  // why: under 420 px an unwrapped command is cut mid-token; the toggle still unwraps it
  const [wrap, setWrap] = useState(() => typeof matchMedia === "function" && matchMedia("(max-width: 419px)").matches);
  return (
    <div className="cb">
      <div className="cb-h">
        {lang !== "" ? <span className="cb-lang">{lang}</span> : null}
        <button type="button" className="cb-wrap" data-testid="chat.markdown.wrap-code" aria-label="Wrap lines" data-tip="Wrap lines" aria-pressed={wrap} onClick={() => setWrap((w) => !w)}>
          <Icon id="wrap" />
        </button>
        <button
          type="button"
          className={copied !== null ? "cb-copy on" : "cb-copy"}
          data-testid="chat.markdown.copy-code"
          aria-label="Copy code"
          data-tip={copied !== null ? undefined : "Copy code"}
          onClick={copy}
        >
          <Icon id={copied ? "check" : "copy"} />
          {copied !== null ? <span role="status">{copied ? "Copied" : "Couldn't copy"}</span> : null}
        </button>
      </div>
      <pre ref={pre} className={wrap ? "wrap" : undefined}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

const SHORT_CELL = 32;

function Table({ b, partial, allowedLinks }: { b: Extract<Block, { t: "table" }>; partial: boolean; allowedLinks?: ReadonlySet<string> }) {
  const ref = useEdges<HTMLTableElement>(b.rows.length);
  // why: a short column holds one line on a phone, so a sideways cut lands in its words
  const kind = b.head.map((h, c) => {
    const short = [h, ...b.rows.map((r) => r[c] ?? "")].every((t) => t.length <= SHORT_CELL);
    return [b.num[c] ? "n" : "", short ? "s" : ""].filter(Boolean).join(" ") || undefined;
  });
  // why: a phone stacks each row as a card, and each line there names its column
  const label = b.head.map((h) => h.replaceAll(/[*_`]/g, "").trim());
  return (
    <table ref={ref}>
      <thead>
        <tr>
          {b.head.map((cell, j) => (
            <th key={j} className={kind[j]} data-align={b.align[j]}>
              {inline(cell, partial, allowedLinks)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {b.rows.map((r, j) => (
          <tr key={j}>
            {b.head.map((_, col) => (
              <td key={col} className={kind[col]} data-label={label[col]} data-align={b.align[col]}>
                <span>{inline(r[col] ?? "", partial, allowedLinks)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function listLabel(text: string, partial: boolean, allowedLinks?: ReadonlySet<string>) {
  const task = /^\[([ xX])\]\s+/.exec(text);
  if (!task) return inline(text, partial, allowedLinks);
  return <label><input type="checkbox" disabled checked={task[1] !== " "} /> {inline(text.slice(task[0].length), partial, allowedLinks)}</label>;
}

const MarkdownBlock = memo(function MarkdownBlock({ b, partial, allowedLinks, quoted }: { b: Block; partial: boolean; allowedLinks?: ReadonlySet<string>; quoted?: boolean }) {
  switch (b.t) {
    case "p":
      return <p>{inline(b.text, partial, allowedLinks)}</p>;
    case "h": {
      const H = `h${b.level}` as const;
      return <H>{inline(b.text, partial, allowedLinks)}</H>;
    }
    case "ul":
    case "ol": {
      const items = b.items.map((it, j) => (
        <li key={j}>
          {listLabel(it.text, partial, allowedLinks)}
          {it.children.map((c, k) => <MarkdownBlock key={k} b={c} partial={partial} allowedLinks={allowedLinks} quoted={quoted} />)}
        </li>
      ));
      // why: a list split by prose goes on from the number the model typed, never from 1 again
      return b.t === "ol" ? <ol start={b.start === 1 ? undefined : b.start}>{items}</ol> : <ul>{items}</ul>;
    }
    case "math":
      // why: no maths typesetter yet, so the source stands apart as its own block, never mixed into prose
      return (
        <div className="math" data-testid="chat.markdown.math">
          <code>{b.text}</code>
        </div>
      );
    case "code":
      if (!quoted && b.lang.toLowerCase() === "html") {
        if (b.closed && isPageDoc(b.text)) return <PageChip code={b.text} />;
        if (!b.closed && partial) return mayBePage(b.text) ? <WritingChip code={b.text} /> : <InlineWriting />;
        if (b.closed && b.text.trim() !== "" && b.text.length <= INLINE_MAX) return <InlineHtml code={b.text} source={<CodeBlock lang={b.lang} code={b.text} />} />;
      }
      return <CodeBlock lang={b.lang} code={b.text} />;
    case "rule":
      return <hr />;
    case "quote": {
      const first = b.children[0];
      return <blockquote>{b.children.length === 1 && first?.t === "p"
        ? inline(first.text, partial, allowedLinks)
        : b.children.map((child, k) => <MarkdownBlock key={k} b={child} partial={partial} allowedLinks={allowedLinks} quoted />)}</blockquote>;
    }
    case "table":
      return <Table b={b} partial={partial} allowedLinks={allowedLinks} />;
  }
});

export function createMarkdownParser() {
  let source = "";
  let offset = 0;
  let completed: Block[] = [];
  let blocks: Block[] = [];
  return (text: string, appendOnly = true): { blocks: Block[]; retained: number } => {
    if (text === source) return { blocks, retained: blocks.length };
    if (!appendOnly || text.length <= source.length) { offset = 0; completed = []; }
    const retained = completed.length;
    const suffix = parse(text.slice(offset), !appendOnly);
    blocks = completed.concat(suffix.map((entry) => entry.block));
    const mutable = suffix.findIndex((entry, i) => !entry.stable || i === suffix.length - 1);
    if (mutable >= 0) {
      offset += suffix[mutable]!.start;
      completed = completed.concat(suffix.slice(0, mutable).map((entry) => entry.block));
    }
    source = text;
    return { blocks, retained };
  };
}

// why: `.md` is the answer, so a thought drawn the same way carries its own root class
export const Markdown = memo(function Markdown({ text, live, allowedLinks, thought = false }: { text: string; live?: boolean; allowedLinks?: ReadonlySet<string>; thought?: boolean }) {
  const parser = useRef<ReturnType<typeof createMarkdownParser> | null>(null);
  parser.current ??= createMarkdownParser();
  const previous = useRef<{ live: boolean | undefined; allowedLinks: ReadonlySet<string> | undefined; rows: ReactNode[] }>({ live, allowedLinks, rows: [] });
  const result = parser.current(text, live === true);
  const retained = live === previous.current.live && allowedLinks === previous.current.allowedLinks ? result.retained : 0;
  const rows = previous.current.rows.slice(0, retained);
  for (let i = retained; i < result.blocks.length; i++) rows.push(<MarkdownBlock key={i} b={result.blocks[i]!} partial={live === true} allowedLinks={allowedLinks} />);
  previous.current = { live, allowedLinks, rows };
  const root = thought ? "tmd" : "md";
  return <div className={live === true ? `${root} live` : root}>{rows}</div>;
});
