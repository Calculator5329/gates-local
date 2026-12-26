import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import * as Schema from "effect/Schema";
import { PY_ROOT, WHEELS, type CatalogLine, type ShelfMounts } from "@gates-local/harness/sandbox";
import type { Compile } from "./compile.ts";
import { decode, parseJson } from "../runtime/schemas.ts";
import { normalName, type Language, type NpmPin, type Pins, type RuntimePin, type WheelPin } from "./pins.ts";
import { readTarGz, readZip, symlinkStaysInside, unsafeName, type ArchiveRead } from "./unpack.ts";

export type Cell = { shelf: string; language: Language };
export const cellKey = (cell: Cell) => `${cell.shelf}:${cell.language}`;

export type Artifact =
  | { kind: "runtime"; key: string; language: Language; pin: RuntimePin }
  | { kind: "wheel"; key: string; pin: WheelPin }
  | { kind: "npm"; key: string; pin: NpmPin };

const Item = Schema.Struct({ version: Schema.String, hash: Schema.String, bytes: Schema.Number, scripts: Schema.optionalKey(Schema.Array(Schema.String)) });
type Item = typeof Item.Type;
const Installed = Schema.Struct({ items: Schema.Record(Schema.String, Item) });

export class StoreError extends Error {}
// why: a fault of the connection, not of the file, so asking once more can help
class DroppedError extends StoreError {}
class StalledError extends DroppedError {}

export type DownloadWaits = { idleMs: number; againMs: readonly number[] };
const DOWNLOAD_WAITS: DownloadWaits = { idleMs: 30_000, againMs: [1_000, 3_000] };
// external: HTTP 408 and 429 ask the caller to come back, as a 5xx from an overloaded server does
const askAgain = (status: number) => status >= 500 || status === 408 || status === 429;
const STALLED = "The download stalled for 30 seconds. Retry.";

export type DiskSync = { tree: (dir: string, signal: AbortSignal) => Promise<void>; file: (fd: number) => void };
// why: one sync of the drive; an fsync for each of a package's thousands of files is far slower
export const DISK_SYNC: DiskSync = { tree: async (dir, signal) => { await promisify(execFile)("sync", ["-f", dir], { signal }); }, file: fsyncSync };

export function writeWhole(file: string, value: unknown, sync?: (fd: number) => void) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  try {
    const fd = openSync(temp, "w");
    try { writeFileSync(fd, JSON.stringify(value)); sync?.(fd); } finally { closeSync(fd); }
    renameSync(temp, file);
  } catch (error) { rmSync(temp, { recursive: true, force: true }); throw error; }
}
export type Fault = "damaged" | "unreadable";
export function readWhole<S extends Schema.ConstraintDecoder<unknown>>(file: string, schema: S): { value?: S["Type"]; fault?: Fault } {
  let text: string;
  try { text = readFileSync(file, "utf8"); }
  catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? {} : { fault: "unreadable" }; }
  const json = parseJson(text);
  const decoded = json.ok ? decode(schema, json.value) : undefined;
  return decoded?.ok ? { value: decoded.value } : { fault: "damaged" };
}
export const isFull = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOSPC";
const SCRIPT_NAME = /^[A-Za-z0-9][\w.-]{0,63}$/;
const ENTRY_POINT = /^([A-Za-z_][\w.]*):([A-Za-z_][\w]*(?:\.[A-Za-z_]\w*)*)$/;

export const PYTHON_SHEBANG = "#!/opt/gates/python/bin/python3";

function artifactsOf(pins: Pins): Artifact[] {
  return [
    { kind: "runtime", key: "runtime:python", language: "python", pin: pins.python },
    { kind: "runtime", key: "runtime:node", language: "node", pin: pins.node },
    ...pins.wheels.map((pin): Artifact => ({ kind: "wheel", key: `wheel:${pin.name}`, pin })),
    ...pins.npm.map((pin): Artifact => ({ kind: "npm", key: `npm:${pin.path}`, pin })),
  ];
}

const neededBy = (artifact: Artifact, cells: readonly Cell[]) => artifact.kind === "runtime"
  ? cells.some(c => c.language === artifact.language)
  : cells.some(c => (artifact.kind === "wheel") === (c.language === "python") && artifact.pin.shelves.includes(c.shelf));

const MAX_REDIRECTS = 5;

async function reach(start: URL, both: AbortSignal, signal: AbortSignal, idle: AbortSignal, get: typeof fetch): Promise<Response> {
  let at = start;
  for (let hop = 0; ; hop++) {
    let response: Response;
    try { response = await get(at, { signal: both, credentials: "omit", redirect: "manual" }); }
    catch (error) { signal.throwIfAborted(); throw idle.aborted ? new StalledError(STALLED) : new DroppedError("The download could not connect. Check your connection and retry.", { cause: error }); }
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (location === null) return response;
    await response.body?.cancel();
    // why: each hop is checked before it is followed, so no plain-HTTP server is ever asked
    const next = new URL(location, at);
    if (next.protocol !== "https:") throw new StoreError("A package address redirected away from HTTPS; nothing was installed.");
    if (hop >= MAX_REDIRECTS) throw new StoreError("A package address redirected too many times; nothing was installed.");
    at = next;
  }
}

async function fetchVerified(pin: { url: string; size: number; hash: string }, signal: AbortSignal, progress: (bytes: number) => void, get: typeof fetch, idleMs: number): Promise<Buffer> {
  const url = new URL(pin.url);
  if (url.protocol !== "https:") throw new StoreError("A package address is not HTTPS; nothing was downloaded.");
  const idle = new AbortController();
  let timer = setTimeout(() => idle.abort(), idleMs);
  const both = AbortSignal.any([signal, idle.signal]);
  try {
    const response = await reach(url, both, signal, idle.signal, get);
    if (!response.ok || !response.body) throw new (askAgain(response.status) ? DroppedError : StoreError)(`The package index answered HTTP ${response.status} for ${path.posix.basename(url.pathname)}. Retry later.`);
    const [algorithm, expected] = pin.hash.split(":") as ["sha256" | "sha512", string];
    const hash = createHash(algorithm);
    const parts: Buffer[] = [];
    let bytes = 0;
    try {
      for await (const chunk of response.body) {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), idleMs);
        bytes += chunk.length;
        if (bytes > pin.size) throw new StoreError(`${path.posix.basename(url.pathname)} is larger than its pinned size; nothing was installed.`);
        hash.update(chunk);
        parts.push(Buffer.from(chunk));
        progress(chunk.length);
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof StoreError) throw error;
      throw idle.signal.aborted ? new StalledError(STALLED) : new DroppedError("The download was cut off. Retry.", { cause: error });
    }
    // why: with no length stated, a connection closed early looks like the end of the file
    if (bytes < pin.size && !response.headers.has("content-length")) throw new DroppedError("The download was cut off. Retry.");
    if (bytes !== pin.size) throw new StoreError(`${path.posix.basename(url.pathname)} is not its pinned size; nothing was installed.`);
    if (hash.digest("hex") !== expected) throw new StoreError(`${path.posix.basename(url.pathname)} did not match its checksum; nothing was installed.`);
    return Buffer.concat(parts);
  } finally { clearTimeout(timer); }
}

function throughLink(link: { at: string; target: string }, linked: ReadonlySet<string>): boolean {
  const parts = [...link.at.split("/").slice(0, -1), ...link.target.split("/")];
  const kept: string[] = [];
  for (const [i, part] of parts.entries()) {
    if (part === "" || part === ".") continue;
    if (part === "..") { kept.pop(); continue; }
    kept.push(part);
    if (i < parts.length - 1 && linked.has(kept.join("/"))) return true;
  }
  return false;
}

function writeEntries(read: ArchiveRead, into: string, place: (entryPath: string) => string | undefined, links: boolean): number {
  let bytes = 0;
  const later: { at: string; file: string; target: string }[] = [];
  for (const entry of read.entries) {
    const at = place(entry.path);
    if (at === undefined || unsafeName(at)) continue;
    const file = path.join(into, at);
    if (entry.kind === "dir") { mkdirSync(file, { recursive: true }); continue; }
    if (entry.kind === "symlink") { if (links && symlinkStaysInside({ path: at, target: entry.target })) later.push({ at, file, target: entry.target }); continue; }
    mkdirSync(path.dirname(file), { recursive: true });
    const data = entry.data();
    writeFileSync(file, data, { flag: "wx", mode: entry.executable ? 0o755 : 0o644 });
    bytes += data.length;
  }
  // why: the inside check reads a path as written; one under or through another link sits elsewhere
  const linked = new Set(later.map(link => link.at));
  const underLink = (at: string) => at.split("/").slice(0, -1).some((_, i, parts) => linked.has(parts.slice(0, i + 1).join("/")));
  // why: links are made last, so no file of the archive is ever written through one
  for (const link of later) {
    if (underLink(link.at) || throughLink(link, linked)) continue;
    mkdirSync(path.dirname(link.file), { recursive: true });
    symlinkSync(link.target, link.file);
  }
  return bytes;
}

function folderBytes(dir: string): number {
  let bytes = 0;
  // why: not readdir's recursive mode, which follows a link back up the tree and never ends
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) bytes += folderBytes(at);
    else if (entry.isFile()) bytes += statSync(at).size;
  }
  return bytes;
}

function wheelPlace(entryPath: string): string | undefined {
  const data = /^[^/]+\.data\/([^/]+)\/(.+)$/.exec(entryPath);
  if (!data) return entryPath;
  if (data[1] === "purelib" || data[1] === "platlib") return data[2];
  if (data[1] === "scripts" && !data[2]!.includes("/")) return `.bin/${data[2]}`;
  return undefined;
}

function consoleScripts(dir: string, read: ArchiveRead): string[] {
  const names: string[] = [];
  const points = read.entries.find(e => e.kind === "file" && /^[^/]+\.dist-info\/entry_points\.txt$/.test(e.path));
  if (points?.kind === "file") {
    let section = "";
    for (const raw of points.data().toString("utf8").split("\n")) {
      const line = raw.trim();
      if (line.startsWith("[")) { section = line; continue; }
      if (section !== "[console_scripts]" || !line.includes("=")) continue;
      const [name, target] = line.split("=", 2).map(s => s.trim().split(" ")[0]!) as [string, string];
      const point = ENTRY_POINT.exec(target);
      if (!SCRIPT_NAME.test(name) || !point) continue;
      const head = point[2]!.split(".")[0]!;
      mkdirSync(path.join(dir, ".bin"), { recursive: true });
      writeFileSync(path.join(dir, ".bin", name), `${PYTHON_SHEBANG}\nimport sys\nfrom ${point[1]} import ${head}\nsys.exit(${point[2]}())\n`, { mode: 0o755 });
      names.push(name);
    }
  }
  for (const entry of read.entries) {
    const at = entry.kind === "file" ? wheelPlace(entry.path) : undefined;
    if (!at?.startsWith(".bin/")) continue;
    const file = path.join(dir, at);
    const text = readFileSync(file);
    // external: Python wheel scripts start `#!python`, which pip rewrites to its own interpreter
    if (text.subarray(0, 8).toString("latin1") === "#!python") writeFileSync(file, Buffer.concat([Buffer.from(PYTHON_SHEBANG), text.subarray(text.indexOf(0x0a))]), { mode: 0o755 });
    else chmodSync(file, 0o755);
    names.push(path.basename(at));
  }
  return [...new Set(names)];
}

export interface StoreDeps {
  root: string;
  pins: Pins;
  fetch?: typeof fetch;
  compile?: Compile;
  waits?: DownloadWaits;
  sync?: DiskSync;
  log?: (line: string) => void;
}
export type Store = ReturnType<typeof openStore>;

// why: runtimes first (wheels compile with Python), and an npm parent before what nests in it
const order = (a: Artifact) => a.kind === "runtime" ? 0 : a.kind === "wheel" ? 1 : 2 + a.pin.path.split("/node_modules/").length;
const inside = (dir: string) => existsSync(dir) ? readdirSync(dir).map(name => path.join(dir, name)) : [];
const remove = (dir: string) => rmSync(dir, { recursive: true, force: true });
// why: a tar is its files plus a header and padding each, so twice the pinned size bounds it
const tarOf = (a: Artifact, data: Buffer) => readTarGz(data, 1, a.pin.unpacked * 2 + 64e6);

export function openStore(deps: StoreDeps) {
  const { root, pins } = deps;
  const all = artifactsOf(pins);
  const get = deps.fetch ?? fetch;
  const waits = deps.waits ?? DOWNLOAD_WAITS;
  const sync = deps.sync ?? DISK_SYNC;
  const record = path.join(root, "installed.json");
  const items = new Map<string, Item>();
  function loadRecord() {
    const { value, fault } = readWhole(record, Installed);
    for (const [key, item] of Object.entries(value?.items ?? {})) items.set(key, item);
    return fault;
  }
  let recordFault = loadRecord();
  if (recordFault) deps.log?.(`packages: the record of installed files is ${recordFault}`);
  rmSync(path.join(root, ".work"), { recursive: true, force: true });

  // why: an item kept from an older list sits at its recorded version, which a new pin may not name
  const dirAt = (key: string, version: string) => {
    const [kind, name = ""] = key.split(/:(.*)/s);
    return kind === "runtime" ? path.join(root, "runtimes", `${name}-${version}`)
      : kind === "wheel" ? path.join(root, "wheels", `${name}-${version}`)
      : path.join(root, "npm", name);
  };
  const dirOf = (a: Artifact) => dirAt(a.key, a.pin.version);
  const save = () => writeWhole(record, { items: Object.fromEntries(items) }, sync.file);
  // why: an npm folder holds the packages nested in it, so their records go with it
  const withNested = (gone: readonly string[]) => new Set([...gone, ...[...items.keys()].filter(key => gone.some(parent => parent.startsWith("npm:") && key.startsWith(`${parent}/`)))]);
  const forget = (key: string) => { for (const gone of withNested([key])) items.delete(gone); };

  // why: a kill after an install's rename and before its record leaves a folder no record names
  function sweep() {
    if (recordFault === "unreadable") return;
    const kept = [...items].map(([key, item]) => dirAt(key, item.version));
    // why: only a name this list knows, at any version, is surely a package of the app's own
    const ofPackage = (at: string, names: readonly string[]) => names.some(name => path.basename(at).startsWith(`${name}-`) && /^\d/.test(path.basename(at).slice(name.length + 1)));
    const wheels = pins.wheels.map(w => w.name);
    const known = [
      ...inside(path.join(root, "runtimes")).filter(at => ofPackage(at, ["python", "node"])),
      ...inside(path.join(root, "wheels")).filter(at => ofPackage(at, wheels)),
      ...all.filter(a => a.kind === "npm" && !unsafeName(a.pin.path)).map(dirOf),
    ];
    for (const at of known) if (!kept.some(dir => dir === at || dir.startsWith(at + path.sep))) remove(at);
  }
  function dropLost(): ReadonlySet<string> {
    const lost = withNested([...items].filter(([key, item]) => !existsSync(dirAt(key, item.version))).map(([key]) => key));
    for (const key of lost) items.delete(key);
    return lost;
  }
  const lostAtOpen = dropLost();

  // why: replacing a temporarily locked record would forget every other shelf
  function retryRead() {
    if (recordFault !== "unreadable") return;
    recordFault = loadRecord();
    if (recordFault === "unreadable") throw new StoreError("The record of its files cannot be read. Retry.");
    dropLost();
  }

  const current = (a: Artifact) => { const item = items.get(a.key); return item !== undefined && item.version === a.pin.version && item.hash === a.pin.hash; };

  const need = (cells: readonly Cell[]) => all.filter(a => neededBy(a, cells));
  const missing = (cells: readonly Cell[]) => need(cells).filter(a => !current(a)).toSorted((a, b) => order(a) - order(b));
  const pythonExe = `bin/python${pins.pythonTag.slice(2, 3)}.${pins.pythonTag.slice(3)}`;
  const pythonRoot = dirOf(all[0]!);
  const compileFor = async (a: Artifact, work: string) => {
    if (!deps.compile || (a.kind !== "wheel" && !(a.kind === "runtime" && a.language === "python"))) return;
    if (a.kind === "wheel" && !current(all[0]!)) return;
    const runtimeAt = a.kind === "runtime" ? work : pythonRoot;
    try { await deps.compile(work, a.kind === "runtime" ? PY_ROOT : `${WHEELS}/${a.pin.name}`, { root: runtimeAt, exe: pythonExe, version: pins.python.version }); }
    catch (error) { deps.log?.(`packages: ${a.key} was not precompiled: ${(error as Error).message.slice(0, 200)}`); }
  };

  let syncFailed = false;
  async function syncTree(dir: string, signal: AbortSignal) {
    try { await sync.tree(dir, signal); }
    catch (error) {
      if (signal.aborted || syncFailed) return;
      syncFailed = true;
      deps.log?.(`packages: installs are not synced to disk: ${(error as Error).message.slice(0, 200)}`);
    }
  }

  let heardAt = -Infinity;
  async function download(pin: Artifact["pin"], signal: AbortSignal, progress: (bytes: number) => void): Promise<Buffer> {
    for (let tries = 0; ; tries++) {
      let got = 0;
      try { return await fetchVerified(pin, signal, bytes => { got += bytes; heardAt = performance.now(); progress(bytes); }, get, waits.idleMs); }
      catch (error) {
        const pause = waits.againMs[tries];
        // why: with no file hearing anything of late the network is gone, and asking again only waits
        const silent = error instanceof StalledError && performance.now() - heardAt > waits.idleMs / 2;
        if (!(error instanceof DroppedError) || pause === undefined || silent) throw error;
        progress(-got);
        await sleep(pause, undefined, { signal });
      }
    }
  }

  async function install(a: Artifact, signal: AbortSignal, progress: (bytes: number) => void): Promise<void> {
    if (a.kind === "npm" && unsafeName(a.pin.path)) throw new StoreError(`The package list names an unsafe path: ${a.pin.path}`);
    const data = await download(a.pin, signal, progress);
    signal.throwIfAborted();
    const dir = dirOf(a);
    const work = path.join(root, ".work", `${a.key.replace(/[^\w.-]/g, "_")}-${process.pid}-${Date.now()}`);
    remove(work);
    mkdirSync(work, { recursive: true });
    let moved = false;
    try {
      let bytes: number;
      let scripts: string[] | undefined;
      if (a.kind === "wheel") {
        const read = readZip(data);
        bytes = writeEntries(read, work, wheelPlace, false);
        scripts = consoleScripts(work, read);
        await compileFor(a, work);
      } else if (a.kind === "runtime") {
        bytes = writeEntries(tarOf(a, data), work, p => p, true);
        await compileFor(a, work);
      } else {
        bytes = writeEntries(tarOf(a, data), work, p => p, false);
        for (const target of Object.values(a.pin.bins ?? {})) {
          const file = path.join(work, path.posix.normalize(target));
          if (file.startsWith(work + path.sep) && existsSync(file)) chmodSync(file, 0o755);
        }
      }
      await syncTree(work, signal);
      signal.throwIfAborted();
      if (a.kind !== "npm") bytes = folderBytes(work);
      if (a.kind === "npm") {
        // why: packages nested under this one already landed inside the old folder; keep them
        const nested = path.join(dir, "node_modules");
        if (existsSync(nested) && !existsSync(path.join(work, "node_modules"))) { renameSync(nested, path.join(work, "node_modules")); moved = true; }
      }
      const before = items.get(a.key);
      if (before !== undefined && dirAt(a.key, before.version) !== dir) remove(dirAt(a.key, before.version));
      remove(dir);
      mkdirSync(path.dirname(dir), { recursive: true });
      renameSync(work, dir);
      items.set(a.key, { version: a.pin.version, hash: a.pin.hash, bytes, ...(scripts && scripts.length > 0 ? { scripts } : {}) });
      // why: an unrecorded folder is one collect never finds, so it goes with its record
      try { save(); } catch (error) { forget(a.key); remove(dir); throw error; }
    } catch (error) {
      // why: nested packages moved into work leave with it, so the parent and their records go too
      const broken = moved && existsSync(work);
      remove(work);
      if (broken) { forget(a.key); remove(dir); }
      if (isFull(error)) throw new StoreError("The disk is full. Free some space, then retry.");
      throw error;
    }
  }

  function collect(keep: readonly Cell[]): number {
    const wanted = new Set(need(keep).filter(current).map(a => a.key));
    const unused = withNested([...items.keys()].filter(k => !wanted.has(k)));
    if (unused.size === 0) return 0;
    let freed = 0;
    for (const key of unused) {
      const item = items.get(key)!;
      if (!unsafeName(key.slice(key.indexOf(":") + 1)) && !unsafeName(item.version)) remove(dirAt(key, item.version));
      freed += item.bytes;
      items.delete(key);
    }
    // why: a stale record does no harm: the next start drops every line whose folder is gone
    try { save(); } catch (error) { deps.log?.(`packages: the record was not saved: ${(error as Error).message}`); }
    return freed;
  }

  const diskBytes = () => [...items.values()].reduce((sum, item) => sum + item.bytes, 0);
  const complete = (cell: Cell) => need([cell]).every(current);

  function mounts(on: readonly Cell[], labels: ReadonlyMap<string, string>): ShelfMounts {
    const ready = on.filter(complete);
    const use = need(ready);
    const has = (language: Language) => ready.some(c => c.language === language);
    const python = has("python") ? { root: pythonRoot, exe: pythonExe, version: pins.python.version } : undefined;
    const node = has("node") ? { root: dirOf(all[1]!), version: pins.node.version } : undefined;
    const wheels = use.filter(a => a.kind === "wheel");
    const top = use.filter((a): a is Extract<Artifact, { kind: "npm" }> => a.kind === "npm" && a.pin.path.split("/node_modules/").length === 1);
    const catalog: CatalogLine[] = [];
    for (const a of all) {
      if (a.kind === "runtime") continue;
      const language = a.kind === "wheel" ? "python" : "node";
      if (a.kind === "npm" && a.pin.path !== `node_modules/${a.pin.name}`) continue;
      catalog.push({ language, name: a.pin.name, on: use.includes(a), shelf: labels.get(a.pin.shelves[0] ?? "") ?? "" });
    }
    return {
      ...(python ? { python } : {}),
      ...(node ? { node } : {}),
      wheels: wheels.map(a => ({ name: a.pin.name, dir: dirOf(a) })),
      scripts: wheels.flatMap(a => (items.get(a.key)?.scripts ?? []).map(name => ({ name, wheel: a.pin.name }))),
      modules: top.map(a => ({ name: a.pin.name, dir: dirOf(a) })),
      bins: top.flatMap(a => Object.entries(a.pin.bins ?? {}).map(([name, target]) => ({ name, target: `${a.pin.name}/${path.posix.normalize(target)}` }))),
      catalog,
      shelves: pins.shelves.map(s => ({
        label: s.label,
        python: ready.some(c => c.shelf === s.id && c.language === "python") ? s.python : [],
        node: ready.some(c => c.shelf === s.id && c.language === "node") ? s.node : [],
      })).filter(s => s.python.length + s.node.length > 0),
    };
  }

  const keptBytes = (a: Artifact) => (current(a) ? items.get(a.key)?.bytes : undefined);
  return { all, need, missing, recordFault, retryRead, sweep, lostAtOpen, dropLost, install, collect, diskBytes, keptBytes, complete, mounts, current, normalName };
}
