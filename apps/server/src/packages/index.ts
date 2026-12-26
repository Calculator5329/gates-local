import { createHash } from "node:crypto";
import path from "node:path";
import * as Schema from "effect/Schema";
import type { PackageCell, PackageCellRef, PackagesStatus } from "@gates-local/contracts";
import type { ShelfMounts } from "@gates-local/harness/sandbox";
import type { Handlers } from "../ws/server.ts";
import { createRevisions } from "../ws/revisions.ts";
import { volumeFree } from "../image/download.ts";
import { loadPins, type Language, type Pins } from "./pins.ts";
import { cellKey, DISK_SYNC, isFull, openStore, readWhole, StoreError, writeWhole, type Artifact, type Cell, type Store, type StoreDeps } from "./store.ts";

export interface PackagesDeps extends Pick<StoreDeps, "fetch" | "compile" | "waits" | "sync" | "log"> {
  dir: string;
  pinsFile?: string;
  admit?(): void;
  platform?: NodeJS.Platform;
  free?: (dir: string) => Promise<number>;
}
export type Packages = ReturnType<typeof createPackages>;

const PARALLEL_DOWNLOADS = 4;
const PROGRESS_MS = 250;
const MAX_ASKS = 500;

const CLOSED = "The download stopped when the app closed. Retry.";
const FILES_GONE = "Some of its files are missing. Retry.";
const RECORD_FAULT = { damaged: "The record of its files is damaged. Retry.", unreadable: "The record of its files cannot be read. Retry." };
// why: a drive gives out whole blocks, about 9% more than the bytes of these many small files
const BLOCKS = 1.1;

const Wanted = Schema.Struct({ wanted: Schema.Array(Schema.String), list: Schema.optionalKey(Schema.String) });
const Ask = Schema.Struct({ language: Schema.Literals(["python", "node"]), name: Schema.String, times: Schema.Int, last: Schema.Finite });
type Ask = typeof Ask.Type;
const Asks = Schema.Struct({ asks: Schema.Array(Ask) });

const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const failure = (error: unknown) => error instanceof StoreError ? error.message
  : isFull(error) ? "The disk is full. Free some space, then retry."
  : `A package could not be unpacked (${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}). Retry.`;

const notSaved = (error: unknown) => isFull(error) ? "the disk is full." : `the choice could not be saved (${(error as NodeJS.ErrnoException).code ?? "unknown error"}).`;

function limiter(size: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= size) await new Promise<void>(resolve => waiting.push(resolve));
    running++;
    try { return await task(); } finally { running--; waiting.shift()?.(); }
  };
}

type Shared = { promise: Promise<void>; controller: AbortController; waiters: number; listeners: Set<(bytes: number) => void> };
type Job = { controller: AbortController; done: number; total: number; settled: Promise<void>; roomGiven?: boolean };

function unavailable(reason: string): PackagesStatus {
  return { available: false, reason, python: "", node: "", runtimes: { python: 0, node: 0 }, runtimeBytes: 0, diskBytes: 0, allBytes: 0, shelves: [], cells: [] };
}

const ignore = () => {};
const depth = (a: Artifact) => a.kind === "runtime" ? 0 : a.kind === "wheel" ? 1 : a.pin.path.split("/node_modules/").length;
// why: wheels compile with the runtime, and an npm parent must land before what nests in it
function waves(todo: readonly Artifact[]): Artifact[][] {
  const out: Artifact[][] = [];
  for (const a of todo) (out[depth(a)] ??= []).push(a);
  return out.filter(wave => wave.length > 0);
}

export function createPackages(deps: PackagesDeps) {
  const platform = deps.platform ?? process.platform;
  const loaded = platform === "linux" ? loadPins(deps.pinsFile) : undefined;
  const pins: Pins | undefined = loaded?.ok ? loaded.pins : undefined;
  const reason = platform !== "linux" ? "Packages for the shell are Linux only for now."
    : loaded && !loaded.ok ? loaded.message : "";
  if (loaded && !loaded.ok) deps.log?.(`packages: ${loaded.message}`);
  const listeners = new Set<(value: PackagesStatus) => void>();
  const asksFile = path.join(deps.dir, "asks.json");
  const asks = new Map((readWhole(asksFile, Asks).value?.asks ?? []).map(a => [`${a.language} ${a.name}`, a]));
  const recordAsks = (found: readonly { language: "python" | "node"; name: string }[]) => {
    for (const { language, name } of found) {
      const key = `${language} ${name}`;
      asks.set(key, { language, name, times: (asks.get(key)?.times ?? 0) + 1, last: Date.now() });
    }
    const kept = [...asks.values()].toSorted((a, b) => b.last - a.last).slice(0, MAX_ASKS);
    try { writeWhole(asksFile, { asks: kept }); } catch (error) { deps.log?.(`packages: the asks tally was not saved: ${(error as Error).message}`); }
  };

  if (!pins) {
    const value = unavailable(reason);
    const revisions = createRevisions<PackagesStatus>("packages", value);
    const refuse = () => { throw new Error(reason); };
    return {
      handlers: {
        "packages.status": (_params, ctx) => { ctx?.capture?.([revisions.stamp(value)]); return value; },
        "packages.set": refuse,
        "packages.retry": refuse,
      } satisfies Partial<Handlers>,
      installing: () => false,
      stamp: revisions.stamp,
      onChange: (_listener: (value: PackagesStatus) => void) => () => {},
      mounts: (): ShelfMounts | undefined => undefined,
      asks: (): readonly Ask[] => [...asks.values()],
      close: () => {},
    };
  }

  const store: Store = openStore({ root: path.join(deps.dir, pins.platform), pins, fetch: deps.fetch, compile: deps.compile, waits: deps.waits, sync: deps.sync, log: deps.log });
  const labels = new Map(pins.shelves.map(s => [s.id, s.label]));
  const grid: Cell[] = pins.shelves.flatMap(s => [
    ...(s.python.length > 0 && !s.pythonIn ? [{ shelf: s.id, language: "python" as const }] : []),
    ...(s.node.length > 0 ? [{ shelf: s.id, language: "node" as const }] : []),
  ]);
  // why: a kept artifact's real size wins; before install, the pinned size with bytecode stands in
  const onDisk = (a: Artifact) => store.keptBytes(a) ?? (a.kind === "npm" ? a.pin.unpacked : a.pin.disk ?? a.pin.unpacked);
  const sizeOf = (artifacts: readonly Artifact[]) => artifacts.reduce((total, a) => total + onDisk(a), 0);

  const stateFile = path.join(deps.dir, "state.json");
  const { value: state, fault: stateFault } = readWhole(stateFile, Wanted);
  // why: with the switches lost, a shelf whose every file is installed was on, so it stays on
  const wanted = new Set(stateFault ? grid.filter(store.complete).map(cellKey) : (state?.wanted ?? []).filter(key => grid.some(c => cellKey(c) === key)));
  if (stateFault) deps.log?.(`packages: the switches file is ${stateFault}; installed shelves stay on`);
  const list = createHash("sha256").update(JSON.stringify(pins)).digest("hex");
  let reachedList = state ? state.list : list;
  const jobs = new Map<string, Job>();
  const failed = new Map<string, string>();
  const wantedCells = () => grid.filter(c => wanted.has(cellKey(c)));
  const saveWanted = () => {
    // why: until every shelf has this list's files, the next start has an update left to finish
    if (wantedCells().every(store.complete)) reachedList = list;
    writeWhole(stateFile, { wanted: [...wanted], list: reachedList }, (deps.sync ?? DISK_SYNC).file);
  };
  const failLost = (lost: ReadonlySet<string>) => {
    const hit = wantedCells().filter(c => !jobs.has(cellKey(c)) && store.need([c]).some(a => lost.has(a.key)));
    for (const cell of hit) failed.set(cellKey(cell), FILES_GONE);
    return hit.length > 0;
  };
  // decision: docs/decisions.md "Package shelves for the shell tool"
  if (reachedList === list) {
    const why = store.recordFault ? RECORD_FAULT[store.recordFault] : CLOSED;
    for (const cell of wantedCells()) if (!store.complete(cell)) failed.set(cellKey(cell), why);
    failLost(store.lostAtOpen);
  }
  const saveReached = () => {
    if (reachedList === list || !wantedCells().every(store.complete)) return;
    try { saveWanted(); } catch (error) { deps.log?.(`packages: the switches were not saved: ${(error as Error).message}`); }
  };
  saveReached();
  const isOn = (cell: Cell) => wanted.has(cellKey(cell)) && !jobs.has(cellKey(cell)) && store.complete(cell);
  // why: with the switches lost, nothing here can say which files are not needed
  if (!stateFault) try { store.collect(wantedCells()); store.sweep(); } catch (error) { deps.log?.(`packages: leftovers were not removed: ${(error as Error).message}`); }

  const build = (): PackagesStatus => {
    const counted = new Set<string>();
    const cells = grid.map((cell): PackageCell => {
      const key = cellKey(cell);
      const job = jobs.get(key);
      // why: another shelf's Retry may have brought back the files this one was missing
      const message = isOn(cell) ? undefined : failed.get(key);
      let share = 0;
      if (isOn(cell)) {
        for (const a of store.need([cell])) {
          if (a.kind === "runtime" || counted.has(a.key)) continue;
          counted.add(a.key);
          share += store.keptBytes(a) ?? 0;
        }
      }
      const base = { ...cell, bytes: sizeOf(store.need([cell]).filter(a => a.kind !== "runtime")), share };
      if (job) return { ...base, state: "downloading", done: job.done, total: job.total };
      if (message !== undefined) return { ...base, state: "failed", message };
      return { ...base, state: isOn(cell) ? "on" : "off" };
    });
    const runtimes = store.all.filter((a): a is Extract<Artifact, { kind: "runtime" }> => a.kind === "runtime");
    const runtimeOf = (language: Language) => sizeOf(runtimes.filter(a => a.language === language));
    return {
      available: true,
      python: pins.python.version.split(".").slice(0, 2).join("."),
      node: pins.node.version.split(".")[0] ?? "",
      runtimes: { python: runtimeOf("python"), node: runtimeOf("node") },
      runtimeBytes: runtimes.reduce((total, a) => total + (store.keptBytes(a) ?? 0), 0),
      diskBytes: store.diskBytes(),
      allBytes: sizeOf(store.need(grid)),
      shelves: pins.shelves.map(s => ({ id: s.id, label: s.label, python: s.python, node: s.node, ...(s.pythonIn ? { pythonIn: s.pythonIn } : {}) })),
      cells,
    };
  };
  let current = build();
  const revisions = createRevisions<PackagesStatus>("packages", current);
  const emit = () => { const value = current = revisions.commit(build()); for (const listener of listeners) listener(value); };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const emitSoon = () => { timer ??= setTimeout(() => { timer = undefined; emit(); }, PROGRESS_MS); };

  const limit = limiter(PARALLEL_DOWNLOADS);
  const shared = new Map<string, Shared>();
  async function installShared(a: Artifact, signal: AbortSignal, progress: (bytes: number) => void): Promise<void> {
    signal.throwIfAborted();
    for (let old = shared.get(a.key); old?.controller.signal.aborted; old = shared.get(a.key)) await old.promise.catch(() => {});
    signal.throwIfAborted();
    // why: another shelf may have installed it since this one listed what it lacks
    if (store.current(a)) { progress(a.pin.size); return; }
    let entry = shared.get(a.key);
    if (!entry) {
      const controller = new AbortController();
      const fresh: Shared = { controller, waiters: 0, listeners: new Set(), promise: Promise.resolve() };
      fresh.promise = limit(async () => {
        controller.signal.throwIfAborted();
        await store.install(a, controller.signal, bytes => { for (const listener of fresh.listeners) listener(bytes); });
      }).finally(() => { if (shared.get(a.key) === fresh) shared.delete(a.key); });
      shared.set(a.key, fresh);
      entry = fresh;
    }
    const joined = entry;
    joined.waiters++;
    joined.listeners.add(progress);
    let leave = ignore;
    const left = new Promise<never>((_resolve, reject) => {
      leave = () => {
        joined.listeners.delete(progress);
        if (--joined.waiters === 0) joined.controller.abort(signal.reason);
        reject(signal.reason);
      };
      signal.addEventListener("abort", leave, { once: true });
    });
    try { await Promise.race([joined.promise, left]); }
    finally { signal.removeEventListener("abort", leave); joined.listeners.delete(progress); }
  }

  // why: one file that has used its tries ends the shelf's queue; those under way still land
  async function installWave(wave: readonly Artifact[], signal: AbortSignal, progress: (bytes: number) => void) {
    const queue = [...wave];
    let refused: { error: unknown } | undefined;
    const worker = async () => {
      for (let next = queue.shift(); next && !refused; next = queue.shift()) {
        try { await installShared(next, signal, progress); } catch (error) { refused ??= { error }; }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_DOWNLOADS }, worker));
    if (refused) throw refused.error;
  }

  async function takeRoom(job: Job) {
    let free: number;
    try { free = await (deps.free ?? volumeFree)(deps.dir); }
    catch (error) { deps.log?.(`packages: free space was not read: ${(error as Error).message}`); return; }
    const sharing = grid.filter(c => { const other = jobs.get(cellKey(c)); return other === job || other?.roomGiven; });
    const need = sizeOf(store.missing(sharing)) * BLOCKS;
    if (need > free) throw new StoreError(`Needs ${Math.ceil(need / 1e6).toLocaleString("en-US")} MB free; ${Math.floor(free / 1e6).toLocaleString("en-US")} MB is free on this drive. Free some space, then retry.`);
    job.roomGiven = true;
  }

  function start(cell: Cell) {
    const key = cellKey(cell);
    const prior = jobs.get(key);
    if (prior && !prior.controller.signal.aborted) return;
    try { store.retryRead(); } catch (error) {
      failed.set(key, failure(error));
      emit();
      return;
    }
    const todo = store.missing([cell]);
    const controller = new AbortController();
    const job: Job = { controller, done: 0, total: todo.reduce((sum, a) => sum + a.pin.size, 0), settled: Promise.resolve() };
    failed.delete(key);
    jobs.set(key, job);
    // why: a file asked for again takes back bytes that a shelf which joined late never counted
    const progress = (bytes: number) => { job.done = Math.max(0, job.done + bytes); emitSoon(); };
    job.settled = (async () => {
      try {
        // why: switched on again while the switch-off still stops the old download; it goes first
        await prior?.settled;
        await takeRoom(job);
        for (const wave of waves(prior ? store.missing([cell]) : todo)) await installWave(wave, controller.signal, progress);
        if (!store.complete(cell)) throw new StoreError(FILES_GONE);
        deps.log?.(`packages: ${key} is on (${mb(job.total)} downloaded)`);
      } catch (error) {
        if (!controller.signal.aborted) {
          failed.set(key, failure(error));
          deps.log?.(`packages: ${key} failed: ${failure(error)}`);
        }
      } finally {
        if (jobs.get(key) === job) jobs.delete(key);
        saveReached();
        emit();
      }
    })();
    emit();
  }

  const cellOf = (ref: PackageCellRef): Cell => {
    const cell = grid.find(c => c.shelf === ref.shelf && c.language === ref.language);
    if (!cell) throw new Error("That shelf has no packages for this language.");
    return cell;
  };

  const holds = new Set<readonly Cell[]>();
  const freeUnused = () => store.collect([...wantedCells(), ...[...holds].flat()]);

  async function set(ref: PackageCellRef, on: boolean): Promise<PackagesStatus> {
    const cell = cellOf(ref);
    const key = cellKey(cell);
    if (on) {
      deps.admit?.();
      const added = !wanted.has(key);
      wanted.add(key);
      try { saveWanted(); } catch (error) {
        if (added) wanted.delete(key);
        throw new StoreError(`Not switched on: ${notSaved(error)}`, { cause: error });
      }
      if (!store.complete(cell)) start(cell);
      else emit();
      return current;
    }
    wanted.delete(key);
    // why: a full disk may refuse this write until the shelf's files are gone, so it is tried again
    let saved = false;
    try { saveWanted(); saved = true; } catch (error) { deps.log?.(`packages: ${key} is freed before it is saved as off: ${(error as Error).message}`); }
    failed.delete(key);
    const job = jobs.get(key);
    if (job) {
      job.controller.abort(new DOMException("Switched off.", "AbortError"));
      await job.settled;
    }
    const freed = freeUnused();
    if (freed > 0) deps.log?.(`packages: ${key} off, ${mb(freed)} freed`);
    emit();
    if (!saved) try { saveWanted(); } catch (error) { throw new StoreError(`Switched off until the next start: ${notSaved(error)}`, { cause: error }); }
    return current;
  }

  for (const key of wanted) {
    if (failed.has(key)) continue;
    const cell = grid.find(c => cellKey(c) === key);
    if (cell && !store.complete(cell)) start(cell);
  }

  function mounts(): ShelfMounts {
    if (failLost(store.dropLost())) emit();
    const on = grid.filter(isOn);
    const hold = () => {
      const held = [...on];
      holds.add(held);
      return () => {
        if (!holds.delete(held)) return;
        try {
          const freed = freeUnused();
          if (freed === 0) return;
          deps.log?.(`packages: ${mb(freed)} freed after the last command using it`);
          emit();
        } catch (error) { deps.log?.(`packages: unused files were not removed: ${(error as Error).message}`); }
      };
    };
    return { ...store.mounts(on, labels), asked: recordAsks, hold };
  }

  return {
    handlers: {
      "packages.status": (_params, ctx) => { const value = current; ctx?.capture?.([revisions.stamp(value)]); return value; },
      "packages.set": async ({ shelf, language, on }, ctx) => { const value = await set({ shelf, language }, on); ctx?.capture?.([revisions.stamp(value)]); return value; },
      "packages.retry": (ref, ctx) => {
        deps.admit?.();
        const cell = cellOf(ref);
        if (wanted.has(cellKey(cell)) && !store.complete(cell)) start(cell);
        const value = current;
        ctx?.capture?.([revisions.stamp(value)]);
        return value;
      },
    } satisfies Partial<Handlers>,
    installing: () => jobs.size > 0,
    stamp: revisions.stamp,
    onChange(listener: (value: PackagesStatus) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    mounts,
    asks: (): readonly Ask[] => [...asks.values()],
    close() {
      clearTimeout(timer);
      for (const job of jobs.values()) job.controller.abort(new DOMException("The app closed.", "AbortError"));
    },
  };
}
