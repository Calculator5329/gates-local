/** Compare complete HTTP URLs, not origins or prefixes. Invalid targets never match. */
export function linkKey(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch { return undefined; }
}

/** A label and a destination can include a parenthesised suffix and an optional title. */
export const MARKDOWN_LINK = /(\[[^\]\n]+\]\(\s*((?:[^()\s"<>]|\([^()\s]*\))+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?\s*\))/;

/** URLs supplied as text or Markdown targets; sentence punctuation is not part of a bare URL. */
export function urlsFromText(text: string): string[] {
  const found = new Set<string>();
  const bare = /(https?:\/\/[^\s<>"'`)\]]+)/;
  for (const match of text.matchAll(new RegExp(`${MARKDOWN_LINK.source}|${bare.source}`, "gi"))) {
    const value = match[2] ?? match[3]?.replace(/[.,;:!?]+$/, "");
    const key = value === undefined ? undefined : linkKey(value);
    if (key !== undefined) found.add(key);
  }
  return [...found];
}
