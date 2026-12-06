import path from "node:path";

export const SAVE_MAX_BYTES = 50 * 1024 * 1024;

export interface SaveFileInput {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export interface SavePdfInput {
  readonly name: string;
  readonly url: string;
}

const UNSAFE = new Set("<>:\"|?*");
const kept = (c: string) => c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127 && !UNSAFE.has(c);

// why: the page's name is a suggestion; no folder part or control character reaches the dialog
export function saveName(name: unknown, fallback: string): string {
  const base = typeof name === "string" ? path.basename(name.replaceAll("\\", "/")) : "";
  const clean = [...base].filter(kept).join("").trim().slice(0, 120);
  return clean === "" || clean === "." || clean === ".." ? fallback : clean;
}

export function pdfName(name: unknown): string {
  const base = saveName(name, "page.pdf");
  return /\.pdf$/i.test(base) ? base : `${base.replace(/\.[a-z0-9]{1,8}$/i, "")}.pdf`;
}

export function saveFileInput(input: unknown): SaveFileInput | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const { name, bytes } = input as { name?: unknown; bytes?: unknown };
  if (!(bytes instanceof Uint8Array) || bytes.length > SAVE_MAX_BYTES) return undefined;
  return { name: saveName(name, "file"), bytes };
}

// why: the print window loads one page address from our own server and nothing else
export function savePdfInput(input: unknown, port: number | undefined): SavePdfInput | undefined {
  if (typeof input !== "object" || input === null || port === undefined) return undefined;
  const { name, url } = input as { name?: unknown; url?: unknown };
  if (typeof url !== "string" || !new RegExp(`^http://127\\.0\\.0\\.1:${port}/pages/[0-9a-f]{32}$`).test(url)) return undefined;
  return { name: pdfName(name), url };
}
