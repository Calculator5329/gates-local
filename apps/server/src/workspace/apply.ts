import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, readlink, realpath, rename, unlink, type FileHandle } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { fileKind, WORKSPACE_LIMITS } from "@gates-local/harness";
import type { ApplyItem, ApplyPlan } from "@gates-local/contracts";
import { lineDiff } from "./diff.ts";
import { expandHome } from "../settings/paths.ts";

const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
// why: a fifo opened for reading would wait forever; with this it opens and fstat refuses it
const NO_WAIT = constants.O_NONBLOCK ?? 0;
const TEXT_KINDS = new Set(["text", "markdown", "html", "code"]);
// why: past this size on either side a diff is too long to read on the confirm screen.
const DIFF_BYTES = 256 * 1024;
// why: no workspace file can be larger than the workspace, so neither side reads past it
const FILE_MAX = WORKSPACE_LIMITS.bytes;
const FILE_MAX_WORDS = `${FILE_MAX / 1024 / 1024} MB`;
const CHUNK = 1024 * 1024;

type Expected = { absent: true } | { absent: false; size: number; mtimeMs: number; digest: string };

// why: the server keeps what it would write, so the confirm never trusts paths from the client.
interface Planned { item: ApplyItem; from: string; to: string; mode: number; digest: string; expected: Expected }

export interface ApplyPlaces { workspace: string; target: string; dataDir: string }

export interface KeptFile { path: string; why: string }

// why: tests land the owner's own edit here, just before each file's last check of the folder
export interface ApplyHooks { beforeWrite?: (relative: string) => Promise<void> | void }

export async function planApply(places: ApplyPlaces): Promise<ApplyPlan> {
  return (await plan(places)).shown;
}

// why: the token is recomputed here, so a list that changed after the person looked is refused
export async function applyPlan(places: ApplyPlaces, token: string, hooks: ApplyHooks = {}): Promise<{ written: number; target: string; kept: KeptFile[] }> {
  const fresh = await plan(places);
  if (fresh.shown.token !== token) throw new Error("The workspace or the folder changed since you looked. Review the list again.");
  let written = 0;
  const kept: KeptFile[] = [];
  for (const file of fresh.writes) {
    const why = await writeOne(fresh.shown.target, file, hooks);
    if (why === undefined) written++;
    else kept.push({ path: file.item.path, why });
  }
  return { written, target: fresh.shown.target, kept };
}

async function canonicalTarget(places: ApplyPlaces): Promise<{ target: string; workspace: string; data: string }> {
  const typed = expandHome(places.target);
  if (!path.isAbsolute(typed)) throw new Error("Pick a folder by its full path.");
  let target: string;
  try { target = await realpath(typed); } catch { throw new Error(`${places.target}: no such folder.`); }
  if (!(await lstat(target)).isDirectory()) throw new Error(`${places.target}: not a folder.`);
  const workspace = await realpath(places.workspace).catch(() => { throw new Error("This chat has no workspace files yet."); });
  const data = await realpath(places.dataDir);
  if (inside(target, workspace) || inside(workspace, target)) throw new Error("Pick a folder outside this chat's workspace.");
  if (inside(target, data)) throw new Error("Pick a folder outside the app's own data folder.");
  return { target, workspace, data };
}

const inside = (child: string, parent: string) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

async function plan(places: ApplyPlaces): Promise<{ shown: ApplyPlan; writes: Planned[] }> {
  const { target, workspace, data } = await canonicalTarget(places);
  const items: ApplyItem[] = [];
  const writes: Planned[] = [];
  let unchanged = 0;
  const hash = createHash("sha256").update(target);
  const folders = [""];
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    const names = (await readdir(path.join(workspace, folder))).toSorted();
    for (const name of names) {
      const relative = folder === "" ? name : `${folder}/${name}`;
      const from = path.join(workspace, relative);
      const info = await lstat(from);
      const skip = (why: string) => { items.push({ path: relative, change: "skipped", why, bytes: 0, kind: fileKind(relative) }); hash.update(`skip\0${relative}\0${why}\n`); };
      if (name.startsWith(".")) { skip(name.startsWith(".gates-") ? "left over from a write; not applied" : "hidden; not applied"); continue; }
      if (info.isSymbolicLink()) { skip(await linkWords(from, workspace)); continue; }
      if (info.isDirectory()) { folders.push(relative); continue; }
      if (!info.isFile()) { skip("not a regular file; not applied"); continue; }
      const to = path.join(target, ...relative.split("/"));
      if (inside(to, data)) { skip("would land in the app's own data folder; not applied"); continue; }
      const kind = fileKind(relative);
      const wantText = TEXT_KINDS.has(kind);
      const source = await readBounded(from, wantText);
      if (source === "not-file") { skip("not a regular file; not applied"); continue; }
      if (source === "too-large") { skip(`larger than ${FILE_MAX_WORDS}; not applied`); continue; }
      const there = await targetState(target, relative, wantText);
      if (typeof there === "string") { skip(there); continue; }
      if (there.exists && there.digest === source.digest) { unchanged++; hash.update(`same\0${relative}\0${source.digest}\n`); continue; }
      const diff = there.exists && source.text !== undefined && there.text !== undefined && isText(source.text) && isText(there.text)
        ? lineDiff(there.text.toString("utf8"), source.text.toString("utf8")) : undefined;
      const mode = there.exists ? there.mode : 0o644;
      const runDropped = (source.mode & 0o111) !== 0 && (mode & 0o111) === 0;
      const item: ApplyItem = {
        path: relative, change: there.exists ? "changed" : "new", bytes: source.size, kind,
        ...(runDropped ? { runDropped: true } : {}), ...(diff === undefined ? {} : { diff }),
      };
      items.push(item);
      const expected: Expected = there.exists ? { absent: false, size: there.size, mtimeMs: there.mtimeMs, digest: there.digest } : { absent: true };
      writes.push({ item, from, to, mode, digest: source.digest, expected });
      hash.update(`${item.change}\0${relative}\0${source.digest}\0${there.exists ? there.digest : ""}\n`);
    }
  }
  items.sort((x, y) => x.path.localeCompare(y.path));
  return { shown: { target, items, unchanged, token: hash.digest("hex") }, writes };
}

async function linkWords(from: string, workspace: string): Promise<string> {
  const pointsTo = path.resolve(path.dirname(from), await readlink(from));
  return inside(pointsTo, workspace) ? "a link; links are not applied" : "a link pointing outside the workspace; refused";
}

type Seen = { exists: false } | ({ exists: true } & Read);

// why: each step is lstat'ed so a link anywhere on the way is a skip, never followed.
async function targetState(target: string, relative: string, wantText: boolean): Promise<string | Seen> {
  const parts = relative.split("/");
  let at = target;
  for (const [index, part] of parts.entries()) {
    at = path.join(at, part);
    const info = await lstat(at).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return undefined; throw e; });
    if (info === undefined) return { exists: false };
    const shown = parts.slice(0, index + 1).join("/");
    if (info.isSymbolicLink()) return `the folder has a link at ${shown}; Apply never writes through links`;
    const last = index === parts.length - 1;
    if (!last && !info.isDirectory()) return `the folder has a file at ${shown}, where this needs a folder`;
    if (last && info.isDirectory()) return "the folder has a folder with this name";
    if (last) {
      const read = await readBounded(at, wantText);
      if (read === "not-file") return "the folder has something other than a file here";
      if (read === "too-large") return `the folder's file is larger than ${FILE_MAX_WORDS}; not replaced`;
      return { exists: true, ...read };
    }
  }
  return { exists: false };
}

interface Read { size: number; mode: number; mtimeMs: number; digest: string; text?: Buffer }

// why: the open handle is checked, so a file swapped after lstat cannot be a fifo or a huge read
async function readBounded(file: string, wantText: boolean): Promise<Read | "not-file" | "too-large"> {
  const handle = await open(file, constants.O_RDONLY | NO_FOLLOW | NO_WAIT).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ELOOP" || e.code === "ENXIO") return undefined;
    throw e;
  });
  if (handle === undefined) return "not-file";
  try {
    const info = await handle.stat();
    if (!info.isFile()) return "not-file";
    if (info.size > FILE_MAX) return "too-large";
    const keep = wantText && info.size <= DIFF_BYTES;
    const hash = createHash("sha256");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of chunksOf(handle)) {
      size += chunk.length;
      if (size > FILE_MAX) return "too-large";
      hash.update(chunk);
      if (keep && size <= DIFF_BYTES) chunks.push(Buffer.from(chunk));
    }
    const text = keep && size <= DIFF_BYTES ? Buffer.concat(chunks) : undefined;
    return { size, mode: info.mode & 0o777, mtimeMs: info.mtimeMs, digest: hash.digest("hex"), ...(text ? { text } : {}) };
  } finally { await handle.close(); }
}

async function* chunksOf(handle: FileHandle): AsyncGenerator<Buffer> {
  const buffer = Buffer.allocUnsafe(CHUNK);
  for (;;) {
    const { bytesRead } = await handle.read(buffer, 0, CHUNK, null);
    if (bytesRead === 0) return;
    yield buffer.subarray(0, bytesRead);
  }
}

const isText = (bytes: Buffer) => !bytes.includes(0) && Buffer.from(bytes.toString("utf8"), "utf8").equals(bytes);

const CHANGED = "changed since you looked; left as it is";
const APPEARED = "appeared since you looked; left as it is";

async function writeOne(target: string, file: Planned, hooks: ApplyHooks): Promise<string | undefined> {
  const parts = file.item.path.split("/");
  let folder = target;
  for (const part of parts.slice(0, -1)) {
    folder = path.join(folder, part);
    await mkdir(folder).catch((e: NodeJS.ErrnoException) => { if (e.code !== "EEXIST") throw e; });
    const info = await lstat(folder);
    if (!info.isDirectory()) throw new Error(`${file.item.path}: a folder on the way changed while applying; stopped.`);
  }
  if (file.expected.absent) {
    await hooks.beforeWrite?.(file.item.path);
    // why: O_EXCL never replaces a file the owner made in the folder since the list
    const made = await open(file.to, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW, file.mode).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "EEXIST") return undefined;
      throw e;
    });
    if (made === undefined) return APPEARED;
    await fill(made, file, file.to);
    return undefined;
  }
  const temp = path.join(folder, `.gates-apply-${randomUUID()}.tmp`);
  const handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW, file.mode);
  await fill(handle, file, temp);
  await hooks.beforeWrite?.(file.item.path);
  const now = await readBounded(file.to, false).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return undefined; throw e; });
  const expected = file.expected;
  if (now === undefined || typeof now === "string" || now.size !== expected.size || now.mtimeMs !== expected.mtimeMs || now.digest !== expected.digest) {
    await unlink(temp);
    return CHANGED;
  }
  await rename(temp, file.to);
  return undefined;
}

// why: on a mismatch or error only Apply's own new file is removed, never the owner's
async function fill(out: FileHandle, file: Planned, made: string): Promise<void> {
  try {
    await copyChecked(file.from, out, file.digest, file.item.path);
    await out.chmod(file.mode);
  } catch (e) {
    await out.close();
    await unlink(made);
    throw e;
  }
  await out.close();
}

async function copyChecked(from: string, out: FileHandle, digest: string, shown: string): Promise<void> {
  const source = await open(from, constants.O_RDONLY | NO_FOLLOW | NO_WAIT);
  try {
    const info = await source.stat();
    if (!info.isFile() || info.size > FILE_MAX) throw new Error(`${shown}: changed in the workspace while applying; stopped.`);
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of chunksOf(source)) {
      size += chunk.length;
      if (size > FILE_MAX) throw new Error(`${shown}: changed in the workspace while applying; stopped.`);
      hash.update(chunk);
      for (let at = 0; at < chunk.length;) at += (await out.write(chunk, at, chunk.length - at)).bytesWritten;
    }
    if (hash.digest("hex") !== digest) throw new Error(`${shown}: changed in the workspace while applying; stopped.`);
  } finally { await source.close(); }
}
