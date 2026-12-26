import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, realpath, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { containsPath, EITHER_SEPARATOR, leavesByText, samePath, shownFsError } from "./paths.ts";
import type { FileRef, ToolResult } from "./types.ts";

/**
 * The chat workspace's cap. `bytes` counts each entry at the larger of its size and its
 * blocks on disk, so a sparse file counts at the size a copy out of the workspace would have.
 * `entries` counts files, folders and links alike.
 */
export interface WorkspaceLimits { bytes: number; entries: number }
export const WORKSPACE_LIMITS: WorkspaceLimits = { bytes: 512 * 1024 * 1024, entries: 10_000 };

/**
 * A workspace-relative name kept as its raw bytes, one character per byte (latin1), with `/`
 * between parts. A shell can make names that are not UTF-8; read as UTF-8 they would open
 * nothing and escape the count, so every walk and watch of the workspace goes by bytes.
 */
export type ByteName = string;
/** The host path of `relative` under `root`, as bytes for the fs calls. */
export const bytePath = (root: string, relative: ByteName): Buffer =>
  Buffer.concat([Buffer.from(root), Buffer.from(relative === "" ? "" : `/${relative}`, "latin1")]);
/** A ByteName as the model and the person read it. */
export const shownName = (relative: ByteName): string => Buffer.from(relative, "latin1").toString("utf8");
/** `name` (a Dirent or watch name read as a Buffer) inside `folder`. */
export const childName = (folder: ByteName, name: Buffer): ByteName =>
  folder === "" ? name.toString("latin1") : `${folder}/${name.toString("latin1")}`;

/**
 * What the workspace holds. `linkedOut`: every workspace name, relative, of a regular file that
 * also has a hard link outside the workspace. `over`: the walk stopped past a limit, so the
 * counts are only what it saw by then.
 */
export interface WorkspaceUsage { bytes: number; entries: number; linkedOut: ByteName[]; over: boolean }

/** What one entry counts toward the cap. */
export const entryBytes = (info: Stats) => Math.max(info.size, (info.blocks ?? 0) * 512);
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const OWNER_ALL = 0o700;

/**
 * Walks the workspace without following links. With `stopPast`, it stops as soon as either
 * count passes that limit (the shell's watcher needs only the yes or no). An entry removed
 * while the walk reads it is skipped; any other error is thrown, so a caller never mistakes a
 * walk it could not finish for a small workspace.
 *
 * `repair`: a folder a shell call left without the owner's read, write or search bit gets them
 * back before it is read. Only for a moment when nothing runs in the workspace (before a call):
 * the chmod goes by name.
 */
export async function workspaceUsage(root: string, stopPast?: WorkspaceLimits, options: { repair?: boolean } = {}): Promise<WorkspaceUsage> {
  let bytes = 0;
  let entries = 0;
  const links = new Map<string, { nlink: number; names: string[] }>();
  const folders: ByteName[] = [""];
  const past = () => stopPast !== undefined && (bytes > stopPast.bytes || entries > stopPast.entries);
  const reopen = async (at: Buffer, mode: number) => {
    if (options.repair && (mode & OWNER_ALL) !== OWNER_ALL) await chmod(at, (mode & 0o7777) | OWNER_ALL);
  };
  if (options.repair) await reopen(bytePath(root, ""), (await lstat(root)).mode);
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    let names: Buffer[];
    try { names = await readdir(bytePath(root, folder), { encoding: "buffer" }); } catch (e) {
      if (isGone(e)) continue;
      throw e;
    }
    for (const name of names) {
      const relative = childName(folder, name);
      let info: Stats;
      try { info = await lstat(bytePath(root, relative)); } catch (e) {
        if (isGone(e)) continue;
        throw e;
      }
      entries++;
      bytes += entryBytes(info);
      if (info.isDirectory()) {
        await reopen(bytePath(root, relative), info.mode);
        folders.push(relative);
      } else if (info.isFile() && info.nlink > 1) {
        const key = `${info.dev}:${info.ino}`;
        const known = links.get(key);
        if (known) known.names.push(relative);
        else links.set(key, { nlink: info.nlink, names: [relative] });
      }
      if (past()) return { bytes, entries, linkedOut: [], over: true };
    }
  }
  // why: every name is detached; keeping only the first left the others writable through
  const linkedOut = [...links.values()].filter(l => l.names.length < l.nlink).flatMap(l => l.names);
  return { bytes, entries, linkedOut, over: false };
}

const isGone = (e: unknown) => {
  const code = (e as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
};

/** A size as the model and the person read it: MB from one megabyte up, KB below. */
export const sizeWords = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.round(bytes / 1024)} KB`;

const EXTENSION_KINDS: Readonly<Record<string, FileRef["kind"]>> = {
  html: "html", htm: "html", md: "markdown", markdown: "markdown",
  txt: "text", log: "text", csv: "text", tsv: "text",
  pdf: "pdf", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", svg: "image",
};
const CODE_EXTENSIONS = new Set(["py", "js", "mjs", "cjs", "ts", "tsx", "jsx", "sh", "bash", "rb", "go", "rs", "c", "h", "cpp", "hpp", "java", "kt", "swift", "lua", "pl", "php", "sql", "json", "yaml", "yml", "toml", "ini", "css", "scss", "xml", "r", "jl", "cs", "zig"]);
/** The kind the file card draws, from the name's extension. */
export function fileKind(relative: string): FileRef["kind"] {
  const extension = path.posix.extname(relative).slice(1).toLowerCase();
  return EXTENSION_KINDS[extension] ?? (CODE_EXTENSIONS.has(extension) ? "code" : "other");
}

/** The shell sees the workspace here; write and edit also take paths written this way. */
export const WORKSPACE_MOUNT = "/workspace";

// external: a path that ends in one of these names opens a device on Windows, never the file
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])$/i;
// external: Windows cuts a final dot or space from a name, and reads a colon as a hidden stream
// eslint-disable-next-line no-control-regex -- control characters are what it must refuse
const WINDOWS_REFUSES = /[<>:"|?*\u0001-\u001f]|[. ]$/;
const WINDOWS_NAME_LIMIT = 255;

/**
 * A model-written workspace path as its parts. Refused by its text alone: empty, a NUL,
 * absolute (other than under WORKSPACE_MOUNT), a drive, a parent part, or on Windows a name
 * Windows cannot keep.
 */
export function workspaceParts(requested: unknown, platform: NodeJS.Platform): string[] {
  if (typeof requested !== "string" || requested.trim() === "") throw new TypeError("path must be a non-empty string");
  if (requested.includes("\0")) throw new TypeError("path must not contain a NUL character");
  const inMount = requested === WORKSPACE_MOUNT || requested.startsWith(`${WORKSPACE_MOUNT}/`);
  const relative = inMount ? requested.slice(WORKSPACE_MOUNT.length).replace(/^\/+/, "") : requested;
  if (leavesByText(relative, platform)) throw new Error(`${requested}: outside the workspace; use a path relative to it, like notes/plan.md`);
  const parts = relative.split(EITHER_SEPARATOR).filter(part => part !== "" && part !== ".");
  if (parts.length === 0) throw new Error(`${requested}: names the workspace itself; give a file path inside it`);
  if (platform === "win32") {
    const long = parts.find(part => part.length > WINDOWS_NAME_LIMIT);
    if (long !== undefined) throw new Error(`${parts.join("/")}: the name is too long`);
    const bad = parts.find(part => WINDOWS_REFUSES.test(part) || WINDOWS_DEVICE.test(part));
    if (bad !== undefined) throw new Error(`${parts.join("/")}: Windows cannot keep the name "${bad}"; pick one without < > : " | ? *, with no dot or space at its end, that is not a device such as NUL or COM1`);
  }
  return parts;
}

// why: a workspace folder swapped for a link would carry every later write outside it.
async function checkRoot(root: string, platform: NodeJS.Platform): Promise<void> {
  let real: string;
  try { real = await realpath(root); } catch (e) { throw shownFsError("The workspace", e, "could not be opened"); }
  if (!samePath(real, root, platform)) throw new Error("The workspace folder moved; it is not used until the app sets it again.");
}

// why: a second hard link could be a file outside, so only single-link regular files are written.
async function resolveInside(root: string, parts: readonly string[], create: boolean, platform: NodeJS.Platform) {
  const shown = parts.join("/");
  let folder = root;
  for (const [index, part] of parts.slice(0, -1).entries()) {
    const next = path.join(folder, part);
    const sofar = parts.slice(0, index + 1).join("/");
    let info = await lstat(next).catch((e: unknown) => {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw shownFsError(sofar, e);
    });
    if (!info) {
      if (!create) throw new Error(`${shown}: no such file`);
      await mkdir(next).catch((e: unknown) => { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw shownFsError(sofar, e, "could not be made"); });
      info = await lstat(next).catch((e: unknown) => { throw shownFsError(sofar, e); });
    }
    if (info.isSymbolicLink()) throw new Error(`${sofar}: is a link; write and edit never follow links`);
    if (!info.isDirectory()) throw new Error(`${sofar}: not a folder`);
    folder = next;
  }
  const real = await realpath(folder).catch((e: unknown) => { throw shownFsError(shown, e); });
  if (!containsPath(root, real, platform)) throw new Error(`${shown}: outside the workspace`);
  const target = path.join(folder, parts.at(-1)!);
  const info = await lstat(target).catch((e: unknown) => {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw shownFsError(shown, e);
  });
  if (info?.isSymbolicLink()) throw new Error(`${shown}: is a link; write and edit never follow links`);
  if (info?.isDirectory()) throw new Error(`${shown}: is a folder`);
  if (info && !info.isFile()) throw new Error(`${shown}: not a regular file`);
  if (info && info.nlink > 1) throw new Error(`${shown}: has another hard link; copy it with the shell first`);
  return { shown, folder, target, info };
}

// why: renaming a new file over the name never writes through whatever the old name pointed at.
async function replaceFile(folder: string | Buffer, target: string | Buffer, data: Buffer, mode: number, shown: string): Promise<void> {
  const tempName = `.gates-${randomUUID()}.tmp`;
  const temp = typeof folder === "string" ? path.join(folder, tempName) : Buffer.concat([folder, Buffer.from(`/${tempName}`)]);
  try {
    const handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NOFOLLOW, mode);
    try { await handle.writeFile(data); } finally { await handle.close(); }
    await rename(temp, target);
  } catch (e) {
    await unlink(temp).catch(() => undefined);
    throw shownFsError(shown, e, "could not be written");
  }
}

function checkRoom(usage: WorkspaceUsage, limits: WorkspaceLimits, freed: number, added: number, newEntries: number, shown: string): void {
  const after = usage.bytes - freed + added;
  if (after > limits.bytes) throw new Error(`${shown}: not written; the workspace would hold ${sizeWords(after)}, past its ${sizeWords(limits.bytes)} cap. Remove files with the shell first.`);
  if (usage.entries + newEntries > limits.entries) throw new Error(`${shown}: not written; the workspace holds ${usage.entries} files and folders, its cap is ${limits.entries}.`);
}

/** Where write and edit run, and the cap they keep. `attached`: names the person's attached files hold for the shell. */
export interface WorkspaceTarget { root: string; platform: NodeJS.Platform; limits: WorkspaceLimits; attached?: ReadonlySet<string> }

const ref = (shown: string, bytes: number): FileRef => ({ path: shown, bytes, kind: fileKind(shown) });

// why: the shell sees an attached file at its name, so a write there would hide it or be hidden
function ownParts(ws: WorkspaceTarget, requested: unknown): string[] {
  const parts = workspaceParts(requested, ws.platform);
  const [only, ...more] = parts;
  if (only !== undefined && more.length === 0 && ws.attached?.has(only)) throw new Error(`${only}: a file the person attached, read-only; write your version under another name`);
  return parts;
}

export async function workspaceFileForRead(ws: WorkspaceTarget, requested: string) {
  const parts = workspaceParts(requested, ws.platform);
  await checkRoot(ws.root, ws.platform);
  const { shown, target, info } = await resolveInside(ws.root, parts, false, ws.platform);
  if (!info) throw new Error(`${shown}: no such file`);
  return { shown, target, before: info };
}

/** `write { path, content }`: makes or replaces a file, and any missing folders on its way. */
export async function writeWorkspaceFile(ws: WorkspaceTarget, input: Record<string, unknown>): Promise<ToolResult> {
  const parts = ownParts(ws, input["path"]);
  const content = input["content"];
  if (typeof content !== "string") throw new TypeError("content must be a string");
  await checkRoot(ws.root, ws.platform);
  const data = Buffer.from(content, "utf8");
  const usage = await workspaceUsage(ws.root);
  const before = await resolveInside(ws.root, parts, false, ws.platform).catch(() => undefined);
  checkRoom(usage, ws.limits, before?.info ? entryBytes(before.info) : 0, data.length, before ? (before.info ? 0 : 1) : parts.length, parts.join("/"));
  const at = await resolveInside(ws.root, parts, true, ws.platform);
  await replaceFile(at.folder, at.target, data, at.info ? at.info.mode & 0o777 : 0o644, at.shown);
  return { output: `Wrote ${at.shown} (${data.length} bytes)`, summary: `Wrote ${at.shown}`, file: ref(at.shown, data.length) };
}

const occurrences = (text: string, part: string) => text.split(part).length - 1;

/**
 * `edit { path, old, new }`: replaces the one place `old` appears. A fenced body ends in a
 * newline the file's last line may lack, so when `old` with its final newline is not found,
 * both are tried without it.
 */
export async function editWorkspaceFile(ws: WorkspaceTarget, input: Record<string, unknown>): Promise<ToolResult> {
  const parts = ownParts(ws, input["path"]);
  const givenOld = input["old"];
  const givenNew = input["new"];
  if (typeof givenOld !== "string" || givenOld === "") throw new TypeError("old must be a non-empty string");
  if (typeof givenNew !== "string") throw new TypeError("new must be a string");
  let old = givenOld;
  let replacement = givenNew;
  await checkRoot(ws.root, ws.platform);
  const at = await resolveInside(ws.root, parts, false, ws.platform);
  if (!at.info) throw new Error(`${at.shown}: no such file; use write to make it`);
  const handle = await open(at.target, constants.O_RDONLY | NOFOLLOW).catch((e: unknown) => { throw shownFsError(at.shown, e); });
  let text: string;
  let mode: number;
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink > 1) throw new Error(`${at.shown}: changed while it was read; try again`);
    if (info.size > ws.limits.bytes) throw new Error(`${at.shown}: too large to edit`);
    mode = info.mode & 0o777;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(await handle.readFile()); }
    catch { throw new Error(`${at.shown}: not text; edit changes text files only`); }
  } finally { await handle.close(); }
  let found = occurrences(text, old);
  if (found === 0 && old.endsWith("\n")) {
    const trimmed = old.slice(0, -1);
    if (trimmed !== "" && occurrences(text, trimmed) === 1) {
      old = trimmed;
      replacement = replacement.endsWith("\n") ? replacement.slice(0, -1) : replacement;
      found = 1;
    }
  }
  if (found === 0) throw new Error(`${at.shown}: old text not found; copy it exactly from the file`);
  if (found > 1) throw new Error(`${at.shown}: old text found ${found} times; include more lines so it is found once`);
  const data = Buffer.from(text.replace(old, () => replacement), "utf8");
  checkRoom(await workspaceUsage(ws.root), ws.limits, at.info.size, data.length, 0, at.shown);
  await replaceFile(at.folder, at.target, data, mode, at.shown);
  return { output: `Edited ${at.shown} (${data.length} bytes)`, summary: `Edited ${at.shown}`, file: ref(at.shown, data.length) };
}

/**
 * Gives every name in `usage.linkedOut` its own copy, so a shell bound to the workspace can
 * never write through a hard link into a file outside it. Run before each shell call; the
 * caller measures again after it and refuses to launch if any name is still linked out.
 */
export async function detachOutsideLinks(root: string, usage: WorkspaceUsage): Promise<void> {
  for (const relative of usage.linkedOut) {
    const target = bytePath(root, relative);
    const handle = await open(target, constants.O_RDONLY | NOFOLLOW).catch(() => undefined);
    if (!handle) continue;
    let data: Buffer;
    let mode: number;
    try { mode = (await handle.stat()).mode & 0o777; data = await handle.readFile(); } finally { await handle.close(); }
    const slash = relative.lastIndexOf("/");
    await replaceFile(bytePath(root, slash < 0 ? "" : relative.slice(0, slash)), target, data, mode, shownName(relative));
  }
}
