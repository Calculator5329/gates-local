const CONTEXT = 3;
// why: the table below is lines × lines cells; past this many the diff is not drawn.
const MAX_CELLS = 4_000_000;
const MAX_CHARS = 20_000;

export function lineDiff(before: string, after: string): string | undefined {
  const a = splitLines(before);
  const b = splitLines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) return undefined;
  // why: longest common subsequence of the changed middle, filled from the end.
  const width = m + 1;
  const lcs = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * width + j] = a[start + i] === b[start + j] ? lcs[(i + 1) * width + j + 1]! + 1 : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!);
    }
  }
  const ops: { kind: " " | "-" | "+"; text: string; ai: number; bi: number }[] = [];
  for (let k = 0; k < start; k++) ops.push({ kind: " ", text: a[k]!, ai: k, bi: k });
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) { ops.push({ kind: " ", text: a[start + i]!, ai: start + i, bi: start + j }); i++; j++; }
    // why: on a tie the removed line goes first, as diff tools show it.
    else if (i < n && (j === m || lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!)) { ops.push({ kind: "-", text: a[start + i]!, ai: start + i, bi: start + j }); i++; }
    else { ops.push({ kind: "+", text: b[start + j]!, ai: start + i, bi: start + j }); j++; }
  }
  for (let k = 0; k < a.length - endA; k++) ops.push({ kind: " ", text: a[endA + k]!, ai: endA + k, bi: endB + k });
  return hunks(ops);
}

function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

function hunks(ops: readonly { kind: " " | "-" | "+"; text: string; ai: number; bi: number }[]): string {
  const changed = ops.flatMap((op, index) => op.kind === " " ? [] : [index]);
  const out: string[] = [];
  let at = 0;
  while (at < changed.length) {
    const first = Math.max(0, changed[at]! - CONTEXT);
    let last = changed[at]!;
    while (at + 1 < changed.length && changed[at + 1]! - last <= 2 * CONTEXT) last = changed[++at]!;
    at++;
    const slice = ops.slice(first, Math.min(ops.length, last + CONTEXT + 1));
    const oldCount = slice.filter(op => op.kind !== "+").length;
    const newCount = slice.filter(op => op.kind !== "-").length;
    out.push(`@@ -${slice[0]!.ai + (oldCount ? 1 : 0)},${oldCount} +${slice[0]!.bi + (newCount ? 1 : 0)},${newCount} @@`);
    for (const op of slice) out.push(`${op.kind}${op.text}`);
  }
  const text = out.join("\n");
  return text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n… diff cut at ${MAX_CHARS.toLocaleString("en-US")} characters` : text;
}
