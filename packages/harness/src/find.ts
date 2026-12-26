const WINDOW_BYTES = 256 * 1024;
const SHOWN_BEFORE = 100;
const SHOWN_AFTER = 300;
export const FIND_MAX_CHARS = 1000;
// why: room after a match for the longest text to find and what is shown after it
const REACH_BYTES = 8 * 1024;

const insideCharacter = (byte: number | undefined) => byte !== undefined && (byte & 0xc0) === 0x80;

export function wholeCharacters(bytes: Buffer): Buffer {
  for (let back = 1; back <= Math.min(3, bytes.length); back++) {
    const byte = bytes[bytes.length - back]!;
    if (insideCharacter(byte)) continue;
    const needs = byte >= 0xf0 ? 4 : byte >= 0xe0 ? 3 : byte >= 0xc0 ? 2 : 1;
    return needs > back ? bytes.subarray(0, bytes.length - back) : bytes;
  }
  return bytes;
}

const eitherCase = (c: string) => [...new Set([c, c.toLowerCase(), c.toUpperCase()])]
  .map(form => Buffer.from(form).toString("latin1").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
// why: matched on bytes held one per character, so an index is a byte offset in any encoding
const bytePattern = (find: string) => new RegExp([...find].map(c => `(?:${eitherCase(c)})`).join(""), "g");

export interface FoundLines { lines: string[]; searchOnFrom?: number }
export interface FindInput {
  read: (into: Buffer, atByte: number) => Promise<number>;
  size: number;
  find: string;
  from: number;
  maxLines: number;
  maxChars: number;
}

// why: a long line gives only the part around the match, or one line could fill the whole answer
export async function findLines({ read, size, find, from, maxLines, maxChars }: FindInput): Promise<FoundLines> {
  const pattern = bytePattern(find);
  const buffer = Buffer.alloc(WINDOW_BYTES);
  const lines: string[] = [];
  let used = 0;
  let next = from;
  let shownThrough = from;
  for (let at = from;;) {
    const got = await read(buffer, at);
    const bytes = buffer.subarray(0, got);
    const text = bytes.toString("latin1");
    const last = got <= REACH_BYTES + SHOWN_BEFORE || at + got >= size;
    const settled = last ? got : got - REACH_BYTES;
    pattern.lastIndex = next - at;
    for (let match = pattern.exec(text); match && match.index < settled; match = pattern.exec(text)) {
      const matchEnd = match.index + match[0].length;
      if (at + matchEnd <= shownThrough) continue;
      const lineStart = Math.min(match.index, text.lastIndexOf("\n", match.index - 1) + 1);
      const newline = text.indexOf("\n", matchEnd);
      const lineEnd = newline < 0 ? got : newline;
      let start = Math.max(lineStart, match.index - SHOWN_BEFORE, Math.min(match.index, shownThrough - at));
      if (start > lineStart) while (start < match.index && insideCharacter(bytes[start])) start++;
      const end = Math.min(lineEnd, matchEnd + SHOWN_AFTER);
      const part = bytes.subarray(start, end);
      const line = `${at + start}: ${(end < lineEnd ? wholeCharacters(part) : part).toString("utf8").replace(/\r$/, "")}`;
      if (lines.length >= maxLines || (lines.length > 0 && used + line.length >= maxChars)) return { lines, searchOnFrom: at + start };
      lines.push(line);
      used += line.length + 1;
      shownThrough = at + end;
      next = end === newline ? shownThrough + 1 : at + matchEnd;
      pattern.lastIndex = next - at;
    }
    if (last) return { lines };
    next = Math.max(next, at + settled);
    at += settled - SHOWN_BEFORE;
  }
}
