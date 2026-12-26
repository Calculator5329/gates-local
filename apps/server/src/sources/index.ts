import { randomUUID } from "node:crypto";
import { accessSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmdirSync, statSync, writeFileSync, type Stats } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import * as S from "effect/Schema";
import { Source, type SyncChange } from "@gates-local/contracts";
import { createRevisions } from "../ws/revisions.ts";
import { expandHome } from "../settings/paths.ts";
import { canonicalPathSync, containsPath } from "@gates-local/harness/paths";
import { SQL_TIMEOUT_MS } from "@gates-local/harness/sql";
import type { LibraryEntry } from "@gates-local/harness";
import { lstatIfAny, openChild, openDir, openEntry, sameFile, unlinkIfAny, type Dir } from "./anchored.ts";
import { ownedSources, type OwnedSlot, type HeldImport, type WorkerIdentity } from "./owned.ts";
import type { SourceImport } from "@gates-local/contracts";

export interface Sources {
  list(): Source[];
  published(): readonly Source[];
  stamp(value: readonly Source[]): SyncChange;
  entries(): LibraryEntry[];
  add(input: { kind: Source["kind"]; path: string; label?: string }, signal?: AbortSignal): Promise<Source>;
  remove(id: string): void;
  refresh(id: string, signal?: AbortSignal): Promise<Source>;
  onChange(listener: (sources: Source[]) => void): () => void;
  allocateOwned(): OwnedSlot;
  discardOwned(id: string): void;
  rememberWorker(job: SourceImport, worker: WorkerIdentity): void;
  forgetWorker(id: string): void;
  heldImports(): HeldImport[];
  addOwned(slot: OwnedSlot, input: { kind: "sqlite" | "folder"; label: string; sizeBytes?: number; managed: NonNullable<Source["managed"]> }, signal?: AbortSignal): Promise<Source>;
}

const decodeRegistry = S.decodeUnknownSync(S.Array(Source));
const withoutDetail = (s: Source) => { if (s.state !== "error") return s; const { detail: _, ...rest } = s; return rest; };
const SQLITE_HEADER = Buffer.from("SQLite format 3\0", "latin1");
const MAX_TABLES = 500;
export const SQLITE_FILE_REFUSED = "This is a SQLite database; add it as a database source so the model reads a snapshot, never the live file.";

// external: SQLite's VACUUM INTO reads a consistent view, WAL included, and takes no writer lock
const VACUUM_WORKER = `
const { workerData, parentPort } = require("node:worker_threads");
const { DatabaseSync } = require("node:sqlite");
const live = new DatabaseSync(workerData.live, { readOnly: true, timeout: 5000, allowExtension: false });
try { live.prepare("VACUUM INTO ?").run(workerData.pending); } finally { live.close(); }
try {
  const copy = new DatabaseSync(workerData.pending, { readOnly: true, allowExtension: false });
  try {
    const all = copy.prepare("SELECT name, type FROM pragma_table_list WHERE schema = 'main' AND type IN ('table', 'virtual') AND substr(name, 1, 7) <> 'sqlite_' ORDER BY name").all();
    const tables = all.slice(0, ${MAX_TABLES}).map(({ name, type }) => type === "virtual" ? { name } : { name, rows: Number(copy.prepare('SELECT count(*) AS n FROM "' + name.replaceAll('"', '""') + '"').get().n) });
    parentPort.postMessage({ tables, count: all.length });
  } finally { copy.close(); }
} catch {}
`;
type Listed = { tables: NonNullable<Source["tables"]>; count: number };
function vacuumInto(live: string, pending: string, signal?: AbortSignal): Promise<Listed | undefined> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(VACUUM_WORKER, { eval: true, workerData: { live, pending } });
    let tables: Listed | undefined;
    worker.once("message", (m: Listed) => { tables = m; });
    let failure: Error | undefined;
    const abort = () => { void worker.terminate().catch((error: unknown) => { failure = error instanceof Error ? error : new Error(String(error)); }); };
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    worker.once("error", (e: unknown) => { failure = e instanceof Error ? e : new Error(String(e)); });
    worker.once("exit", code => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) reject(new Error("Import interrupted while Gates Local is closing."));
      else if (failure) reject(failure);
      else if (code === 0) resolve(tables);
      else reject(new Error(`Snapshot worker exited ${code}`));
    });
  });
}

function startsWithSqliteHeader(file: string): boolean {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(SQLITE_HEADER.length);
    return readSync(fd, head, 0, head.length, 0) === head.length && head.equals(SQLITE_HEADER);
  } finally { closeSync(fd); }
}

const what = (stat: Stats | undefined) => stat?.isSymbolicLink() ? "a link" : "not a folder";
const ownFile = (stat: Stats | undefined) => stat?.isFile() === true && stat.nlink === 1;
const snapshotName = (id: string) => `${id}.db`;
// why: past the longest a reply's query may hold the copy, so a refresh outlasts it
const HELD_WAIT_MS = SQL_TIMEOUT_MS + 2_000;
const HELD_STEP_MS = 100;
const HELD_CODES = new Set(["EBUSY", "EPERM", "EACCES"]);
export const SNAPSHOT_IN_USE = "The app's copy of this database is in use, so it could not be replaced. Refresh it again in a moment.";
// external: Windows refuses to delete or replace a file while any program has it open
const heldOpen = (error: unknown, platform: NodeJS.Platform) => platform === "win32" && HELD_CODES.has((error as NodeJS.ErrnoException).code ?? "");
const archivedCopies = (archive: Dir, id: string) => archive.names().flatMap(name => {
  const stat = archive.lstat(name);
  return name.startsWith(`${id}.`) && ownFile(stat) ? [{ name, mtimeMs: stat!.mtimeMs }] : [];
}).toSorted((a, b) => b.mtimeMs - a.mtimeMs);

export type SwapStep = "copy-chosen" | "copy-promoting" | "copy-held" | "dir-chmod" | "dir-listed" | "archive-listed";
export interface SourcesDeps {
  dataDir: string;
  now?: () => number;
  log?: (line: string) => void;
  platform?: NodeJS.Platform;
  // why: only tests pass it; nothing from sources.json, the wire or the model reaches it
  beforeStep?: (step: SwapStep, name: string) => void;
  heldWaitMs?: number;
}

export function createSources(deps: SourcesDeps): Sources {
  mkdirSync(deps.dataDir, { recursive: true });
  const dataDir = canonicalPathSync(deps.dataDir);
  const owned = ownedSources(dataDir);
  const platform = deps.platform ?? process.platform;
  const step = deps.beforeStep ?? (() => undefined);
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => undefined);
  const snapshotsPath = path.join(dataDir, "snapshots");
  try { mkdirSync(snapshotsPath, { mode: 0o700 }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  const snapshots = openDir(snapshotsPath, platform);
  if (!snapshots) throw new Error(`Refused ${snapshotsPath}: it is ${what(lstatIfAny(snapshotsPath))}, and database snapshots are kept only in a real folder there. It was left in place, and nothing was read or changed through it; move it away and start the app again.`);
  snapshots.chmod(0o700);
  const moved = () => new Error(`The snapshots folder ${snapshotsPath} was moved or replaced while the app was running; nothing was written, changed or deleted there. Restart the app.`);
  const registryPath = path.join(dataDir, "sources.json");
  const snapshotPath = (id: string) => path.join(snapshotsPath, snapshotName(id));

  type Loaded = { sources: Source[]; registry: "decoded" | "missing" | "corrupt" };
  const load = (): Loaded => {
    if (!existsSync(registryPath)) return { sources: [], registry: "missing" };
    try {
      const loaded = [...decodeRegistry(JSON.parse(readFileSync(registryPath, "utf8")))];
      // why: an id forms a snapshot file name, so a corrupt one is refused before it makes a path
      for (const source of loaded) if (!/^[a-zA-Z0-9_-]+$/.test(source.id)) throw new Error(`invalid source id ${JSON.stringify(source.id)}`);
      return { registry: "decoded", sources: loaded.map((s): Source => s.state !== "refreshing" ? s
        : s.kind !== "sqlite" || ownFile(snapshots.lstat(snapshotName(s.id))) ? { ...s, state: "ready" }
        : { ...s, state: "error", detail: "The last refresh did not finish; refresh this source again." }) };
    } catch (e) {
      const aside = `${registryPath}.bad-${now()}`;
      renameSync(registryPath, aside);
      log(`sources.json could not be read (${(e as Error).message}); kept it as ${path.basename(aside)} and started with no sources`);
      return { sources: [], registry: "corrupt" };
    }
  };
  const loaded = load();
  const removals = owned.recover();
  let sources = loaded.sources.filter(source => !removals.includes(source.id));
  const ARCHIVE = "_archive";
  const openArchive = (): Dir | undefined => {
    if (!snapshots.lstat(ARCHIVE)) return undefined;
    const archive = openChild(snapshots, ARCHIVE, platform);
    if (!archive) log(`refused snapshots/_archive: it is ${what(snapshots.lstat(ARCHIVE))}; it was left in place, and nothing was read, changed, moved or deleted through it`);
    return archive;
  };
  const setAside = (name: string) => {
    let unclaimed = `_archive-unclaimed-${now()}`;
    if (snapshots.lstat(unclaimed)) unclaimed = `${unclaimed}-${randomUUID()}`;
    renameSync(snapshots.at(name), snapshots.at(unclaimed));
    return unclaimed;
  };
  const makePrivate = (dir: Dir, name: string) => {
    if (!dir.placed()) return;
    step("dir-chmod", name);
    dir.chmod(0o700);
    const names = dir.names();
    step("dir-listed", name);
    for (const child of names) {
      const entry = openEntry(dir, child, platform);
      if (!entry) continue;
      try {
        if (entry.dir) makePrivate(entry.dir, child);
        else if (ownFile(entry.stat) && dir.placed()) entry.chmod(0o600);
      } finally { entry.close(); }
    }
  };
  const promote = (archive: Dir, name: string, id: string) => {
    step("copy-chosen", name);
    const entry = openEntry(archive, name, platform);
    if (!entry || !ownFile(entry.stat) || !archive.placed()) { entry?.close(); return; }
    try {
      entry.chmod(0o600);
      step("copy-promoting", name);
      renameSync(archive.at(name), snapshots.at(snapshotName(id)));
      const landed = snapshots.lstat(snapshotName(id));
      if (landed && !sameFile(landed, entry.stat)) {
        const unclaimed = setAside(snapshotName(id));
        log(`snapshots/_archive/${name} was not the copy it checked when it was moved; what was moved was renamed to snapshots/${unclaimed} and left as it is`);
      }
    } finally { entry.close(); }
  };
  const archiveStat = snapshots.lstat(ARCHIVE);
  if (archiveStat && !archiveStat.isDirectory()) openArchive();
  else if (archiveStat && loaded.registry !== "decoded") {
    // why: left in place, the folder would meet a decoded registry at a later start
    const unclaimed = setAside(ARCHIVE);
    const kept = openChild(snapshots, unclaimed, platform);
    try { if (kept) makePrivate(kept, unclaimed); }
    catch (e) { log(`snapshots/${unclaimed} could not be made private (${(e as Error).message})`); }
    finally { kept?.close(); }
    log(`snapshots/_archive was kept as snapshots/${unclaimed} because sources.json was ${loaded.registry === "missing" ? "missing" : "could not be read"}; nothing in it was deleted`);
  } else if (archiveStat) {
    const archive = openArchive();
    try {
      if (archive) {
        for (const source of sources) {
          if (source.kind !== "sqlite" || snapshots.lstat(snapshotName(source.id))) continue;
          const newest = archivedCopies(archive, source.id)[0];
          if (newest) promote(archive, newest.name, source.id);
        }
        // why: only the app's own copies are the old layout's to delete; anything else is the owner's
        const left = archive.names();
        if (left.every(name => ownFile(archive.lstat(name)))) {
          for (const name of left) { if (!archive.placed()) throw new Error("it was moved during the cleanup"); unlinkIfAny(archive, name); }
          if (archive.placed()) rmdirSync(snapshots.at(ARCHIVE));
        } else {
          const unclaimed = setAside(ARCHIVE);
          log(`snapshots/_archive held links, folders or files with other names, not only snapshot copies; it was renamed to snapshots/${unclaimed} and left as it is (nothing was read, changed or moved through it)`);
        }
      }
    } catch (e) { log(`snapshots/_archive could not be cleaned up (${(e as Error).message}); it is retried at the next start`); }
    finally { archive?.close(); }
  }
  const listeners = new Set<(sources: Source[]) => void>();
  const list = () => sources.map(s => ({ ...s }));
  let published: readonly Source[] = list();
  const revisions = createRevisions<readonly Source[]>("sources", published);
  const save = () => {
    const pending = registryPath + ".pending";
    writeFileSync(pending, JSON.stringify(sources, null, 2), { mode: 0o600 });
    renameSync(pending, registryPath);
    const value = list();
    published = revisions.commit(value);
    for (const listener of listeners) listener(value);
  };
  const checkPath = (input: { path: string; kind: Source["kind"]; id?: string; managed?: Source["managed"] }): string => {
    const canonical = canonicalPathSync(input.path);
    const appOwned = input.id !== undefined && owned.owns({ id: input.id, path: canonical });
    if (!appOwned && (containsPath(dataDir, canonical) || (input.kind === "folder" && containsPath(canonical, dataDir)))) throw new Error("Cannot connect the app's own data directory or a folder containing it");
    const stat = statSync(canonical);
    if (input.kind === "folder" ? !stat.isDirectory() : !stat.isFile()) throw new Error(`Source path must be a ${input.kind === "folder" ? "folder" : "file"}`);
    accessSync(canonical, constants.R_OK | (input.kind === "folder" ? constants.X_OK : 0));
    if (input.kind === "file" && startsWithSqliteHeader(canonical)) throw new Error(SQLITE_FILE_REFUSED);
    return canonical;
  };
  const unlinkUnlessHeld = (dir: Dir, name: string): boolean => {
    try { unlinkIfAny(dir, name); return true; }
    catch (e) {
      if (!heldOpen(e, platform)) throw e;
      log(`${name} is open in another program; it was left in place`);
      return false;
    }
  };
  const removeSnapshots = (id: string): boolean => {
    if (!snapshots.placed()) { log(moved().message); return true; }
    let gone = true;
    for (const name of snapshots.names()) if (name === snapshotName(id) || (name.startsWith(`${id}.`) && name.endsWith(".pending.db"))) gone = unlinkUnlessHeld(snapshots, name) && gone;
    // why: the old layout's copies outlive a start whose cleanup could not finish
    const archive = openArchive();
    if (!archive) return gone;
    try {
      const copies = archivedCopies(archive, id);
      step("archive-listed", id);
      for (const { name } of copies) if (archive.placed()) gone = unlinkUnlessHeld(archive, name) && gone;
    } finally { archive.close(); }
    return gone;
  };
  const eraseOwned = (id: string) => {
    const pending = "A requested Library removal is still pending and will be retried at the next start.";
    try { if (removeSnapshots(id)) owned.finishRemoval(id); else log(pending); }
    catch (e) { if (!heldOpen(e, platform)) throw e; log(pending); }
  };
  const putSnapshot = async (pending: string, id: string, signal?: AbortSignal) => {
    for (let waited = 0; ; waited += HELD_STEP_MS) {
      try { renameSync(snapshots.at(pending), snapshots.at(snapshotName(id))); return; }
      catch (e) {
        if (!heldOpen(e, platform) || !ownFile(snapshots.lstat(snapshotName(id)))) throw e;
        if (waited >= (deps.heldWaitMs ?? HELD_WAIT_MS)) throw new Error(SNAPSHOT_IN_USE, { cause: e });
      }
      step("copy-held", pending);
      await delay(HELD_STEP_MS, undefined, { signal });
      if (!snapshots.placed()) throw moved();
    }
  };
  const materialize = async (source: Source, signal?: AbortSignal): Promise<Source> => {
    signal?.throwIfAborted();
    const canonical = checkPath(source);
    if (source.kind !== "sqlite") return { ...withoutDetail(source), path: canonical, state: "ready", sizeBytes: statSync(canonical).size };
    if (!snapshots.placed()) throw moved();
    const pending = `${source.id}.${randomUUID()}.pending.db`;
    let listed: Listed | undefined;
    try {
      listed = await vacuumInto(canonical, snapshots.at(pending), signal);
      signal?.throwIfAborted();
      if (!snapshots.placed()) throw moved();
      const copy = openEntry(snapshots, pending, platform);
      try {
        if (!copy || !ownFile(copy.stat)) throw new Error("The snapshot was replaced while it was being made; refresh this source again.");
        copy.chmod(0o600);
        await putSnapshot(pending, source.id, signal);
      } finally { copy?.close(); }
    } finally { if (snapshots.placed()) unlinkUnlessHeld(snapshots, pending); }
    const { tables: _older, tableCount: _olderCount, ...rest } = withoutDetail(source);
    const tables = listed === undefined ? {} : { tables: listed.tables, ...(listed.count > listed.tables.length ? { tableCount: listed.count } : {}) };
    // why: a sample keeps the size its catalog row showed, not the smaller compacted copy's
    const sizeBytes = source.managed?.kind === "sample" ? statSync(canonical).size : snapshots.lstat(snapshotName(source.id))?.size ?? 0;
    return { ...rest, path: canonical, state: "ready", snapshotAt: now(), sizeBytes, ...tables };
  };
  const find = (id: string) => {
    const source = sources.find(s => s.id === id);
    if (!source) throw new Error(`Library source ${id} was not found`);
    return source;
  };
  const register = async (input: Source, complete?: () => void, signal?: AbortSignal): Promise<Source> => {
    try {
      const materialized = await materialize(input, signal);
      signal?.throwIfAborted();
      const source = input.managed?.kind === "repository" && input.sizeBytes !== undefined ? { ...materialized, sizeBytes: input.sizeBytes } : materialized;
      // why: completion must be durable before the registry can expose the copy
      complete?.();
      sources = [...sources, source]; save(); return { ...source };
    } catch (e) { removeSnapshots(input.id); throw e; }
  };
  if (removals.length > 0) {
    if (loaded.registry === "decoded") save();
    for (const id of removals) {
      try { eraseOwned(id); }
      catch { log("A requested Library removal is still pending and will be retried at the next start."); }
    }
  }
  return {
    list,
    published: () => published,
    stamp: revisions.stamp,
    entries: () => sources.filter(s => {
      if (s.state !== "ready") return false;
      try { return checkPath(s) === s.path; } catch { return false; }
    }).map(s => ({ id: s.id, kind: s.kind, label: s.label, path: s.path, ...(s.kind === "sqlite" ? { snapshotPath: snapshotPath(s.id) } : {}) })),
    async add(input, signal) {
      signal?.throwIfAborted();
      const canonical = checkPath({ kind: input.kind, path: expandHome(input.path) });
      return register({ id: randomUUID(), kind: input.kind, path: canonical, label: input.label?.trim() || path.basename(canonical), addedAt: now(), state: "refreshing" }, undefined, signal);
    },
    allocateOwned: () => owned.allocate(),
    discardOwned: id => owned.discard(id),
    rememberWorker: (job, worker) => owned.rememberWorker(job, worker),
    forgetWorker: id => owned.forgetWorker(id),
    heldImports: () => owned.heldImports(),
    async addOwned(slot, input, signal) {
      signal?.throwIfAborted();
      if (!owned.owns({ id: slot.id, path: slot.path })) throw new Error("This Library import is not owned by the app.");
      return register({ id: slot.id, path: slot.path, ...input, addedAt: now(), state: "refreshing" }, () => owned.complete(slot.id), signal);
    },
    remove(id) {
      const source = find(id);
      const appOwned = owned.owns(source);
      if (appOwned) owned.requestRemoval(id);
      sources = sources.filter(s => s.id !== id); save();
      if (appOwned) eraseOwned(id);
      // why: a copy still open is on no list any more, so the next start needs a record of it
      else if (!removeSnapshots(id)) owned.requestRemoval(id);
    },
    async refresh(id, signal) {
      signal?.throwIfAborted();
      const old = find(id);
      sources = sources.map(s => s.id === id ? { ...withoutDetail(s), state: "refreshing" } : s); save();
      let source: Source;
      try { source = await materialize(old, signal); }
      catch (e) { source = { ...old, state: "error", detail: (e as Error).message }; }
      if (!sources.some(s => s.id === id)) { removeSnapshots(id); throw new Error(`Library source ${id} was removed during its refresh`); }
      sources = sources.map(s => s.id === id ? source : s); save(); return { ...source };
    },
    onChange(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
