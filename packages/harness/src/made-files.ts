import type { BigIntStats } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { bytePath, childName, fileKind, shownName, sizeWords, type ByteName } from "./workspace.ts";
import type { FileRef } from "./types.ts";

// why: a build that writes thousands of files must not flood the reply; the rest are counted
export const MADE_FILES_SHOWN = 8;

// why: installs and caches fill these as a side effect; dot names are skipped, as Apply skips them
const NOT_SHOWN = new Set(["node_modules", "__pycache__", "venv", "site-packages"]);
const cardable = (name: Buffer) => name[0] !== 0x2e && !NOT_SHOWN.has(name.toString("latin1"));

export type WorkspaceSnapshot = ReadonlyMap<ByteName, { stamp: string; bytes: number }>;

const isGone = (e: unknown) => {
  const code = (e as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
};

// why: lstat only, so no file is opened, no link followed, and a file removed mid-walk is skipped
export async function snapshotWorkspace(root: string): Promise<WorkspaceSnapshot> {
  const files = new Map<ByteName, { stamp: string; bytes: number }>();
  const folders: ByteName[] = [""];
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    let names: Buffer[];
    try { names = await readdir(bytePath(root, folder), { encoding: "buffer" }); } catch (e) {
      if (isGone(e)) continue;
      throw e;
    }
    for (const name of names) {
      if (!cardable(name)) continue;
      const relative = childName(folder, name);
      let info: BigIntStats;
      try { info = await lstat(bytePath(root, relative), { bigint: true }); } catch (e) {
        if (isGone(e)) continue;
        throw e;
      }
      if (info.isDirectory()) folders.push(relative);
      else if (info.isFile()) files.set(relative, { stamp: `${info.size}:${info.mtimeNs}:${info.ino}`, bytes: Number(info.size) });
    }
  }
  return files;
}

const UTF8 = new TextDecoder("utf-8", { fatal: true });
// why: a card opens its file by name later, which a non-UTF-8 name or a backslash cannot do
function cardPath(relative: ByteName): string | undefined {
  try { UTF8.decode(Buffer.from(relative, "latin1")); } catch { return undefined; }
  const text = shownName(relative);
  return text.includes("\\") || text.length > 1024 ? undefined : text;
}

const depth = (p: string) => p.split("/").length;
const byPlace = (a: FileRef, b: FileRef) => depth(a.path) - depth(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** A bounded list for the next turn. The Library already lists attached files. */
export async function workspaceList(root: string, attached: ReadonlySet<string>): Promise<string> {
  const snapshot = await snapshotWorkspace(root).catch(() => undefined);
  if (!snapshot) return "";
  const names: string[] = [];
  let total = 0;
  let length = 0;
  for (const [relative, { bytes }] of snapshot) {
    const name = cardPath(relative);
    if (name === undefined || attached.has(name)) continue;
    total++;
    if (names.length >= 20) continue;
    const size = bytes < 1024 ? `${bytes} ${bytes === 1 ? "byte" : "bytes"}` : sizeWords(bytes);
    const entry = `${JSON.stringify(name)} ${size}`;
    if (length + entry.length > 1024) continue;
    names.push(entry);
    length += entry.length + 2;
  }
  if (total > names.length) names.push(`+${total - names.length} more`);
  return names.join(", ");
}

// why: top-level files first, so a script's output shows before a build's many pages
export function madeFiles(before: WorkspaceSnapshot, after: WorkspaceSnapshot): { files: FileRef[]; more: number } {
  const changed: FileRef[] = [];
  for (const [relative, now] of after) {
    if (before.get(relative)?.stamp === now.stamp) continue;
    const name = cardPath(relative);
    if (name !== undefined) changed.push({ path: name, bytes: now.bytes, kind: fileKind(name) });
  }
  changed.sort(byPlace);
  return { files: changed.slice(0, MADE_FILES_SHOWN), more: Math.max(0, changed.length - MADE_FILES_SHOWN) };
}
