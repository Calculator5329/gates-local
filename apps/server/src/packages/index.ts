import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as Schema from "effect/Schema";
import type { PackageCell, PackageCellRef, PackagesStatus } from "@gates-local/contracts";
import type { ShelfMounts } from "@gates-local/harness/sandbox";
import type { Handlers } from "../ws/server.ts";
import { createRevisions } from "../ws/revisions.ts";
import { decode, parseJson } from "../runtime/schemas.ts";
import type { Compile } from "./compile.ts";
import { loadPins, type Language, type Pins } from "./pins.ts";
import { cellKey, openStore, StoreError, type Artifact, type Cell, type Store } from "./store.ts";

export interface PackagesDeps {
  dir: string;
  pinsFile?: string;
  platform?: NodeJS.Platform;
  fetch?: typeof fetch;
  compile?: Compile;
  log?: (line: string) => void;
}
export type Packages = ReturnType<typeof createPackages>;

const PARALLEL_DOWNLOADS = 4;
const PROGRESS_MS = 250;
const MAX_ASKS = 500;

const Wanted = Schema.Struct({ wanted: Schema.Array(Schema.String) });
const Ask = Schema.Struct({ language: Schema.Literals(["python", "node"]), name: Schema.String, times: Schema.Int, last: Schema.Finite });
type Ask = typeof Ask.Type;
const Asks = Schema.Struct({ asks: Schema.Array(Ask) });

function readJson<S extends Schema.ConstraintDecoder<unknown>>(file: string, schema: S): S["Type"] | undefined {
  if (!existsSync(file)) return undefined;
  const json = parseJson(readFileSync(file, "utf8"));
  const decoded = json.ok ? decode(schema, json.value) : undefined;
  return decoded?.ok ? decoded.value : undefined;
}

function writeJson(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, file);
}

const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
const failure = (error: unknown) => error instanceof StoreError ? error.message
  : error instanceof Error && "code" in error && error.code === "ENOSPC" ? "The disk is full. Free some space, then retry."
  : `A package could not be unpacked (${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}). Retry.`;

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
type Job = { controller: AbortController; done: number; total: number; settled: Promise<void> };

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
  const asks = new Map((readJson(asksFile, Asks)?.asks ?? []).map(a => [`${a.language} ${a.name}`, a]));
  const recordAsks = (found: readonly { language: "python" | "node"; name: string }[]) => {
    for (const { language, name } of found) {
      const key = `${language} ${name}`;
      asks.set(key, { language, name, times: (asks.get(key)?.times ?? 0) + 1, last: Date.now() });
    }
    const kept = [...asks.values()].toSorted((a, b) => b.last - a.last).slice(0, MAX_ASKS);
    try { writeJson(asksFile, { asks: kept }); } catch (error) { deps.log?.(`packages: the asks tally was not saved: ${(error as Error).message}`); }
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
      stamp: revisions.stamp,
      onChange: (_listener: (value: PackagesStatus) => void) => () => {},
      mounts: (): ShelfMounts | undefined => undefined,
      asks: (): readonly Ask[] => [...asks.values()],
      close: () => {},
    };
  }

  const store: Store = openStore({ root: path.join(deps.dir, pins.platform), pins, fetch: deps.fetch, compile: deps.compile, log: deps.log });
  const labels = new Map(pins.shelves.map(s => [s.id, s.label]));
  const grid: Cell[] = pins.shelves.flatMap(s => [
    ...(s.python.length > 0 && !s.pythonIn ? [{ shelf: s.id, language: "python" as const }] : []),
    ...(s.node.length > 0 ? [{ shelf: s.id, language: "node" as const }] : []),
  ]);
  // why: a kept artifact's real size wins; before install, the pinned size with bytecode stands in
  const onDisk = (a: Artifact) => store.keptBytes(a) ?? (a.kind === "npm" ? a.pin.unpacked : a.pin.disk ?? a.pin.unpacked);
  const sizeOf = (artifacts: readonly Artifact[]) => artifacts.reduce((total, a) => total + onDisk(a), 0);

  const stateFile = path.join(deps.dir, "state.json");
  const wanted = new Set((readJson(stateFile, Wanted)?.wanted ?? []).filter(key => grid.some(c => cellKey(c) === key)));
  const saveWanted = () => writeJson(stateFile, { wanted: [...wanted] });
  const jobs = new Map<string, Job>();
  const failed = new Map<string, string>();
  for (const cell of grid) {
    if (wanted.has(cellKey(cell)) && !store.complete(cell)) failed.set(cellKey(cell), "The download stopped when the app closed. Retry.");
  }
  const wantedCells = () => grid.filter(c => wanted.has(cellKey(c)));
  const isOn = (cell: Cell) => wanted.has(cellKey(cell)) && !jobs.has(cellKey(cell)) && store.complete(cell);
  try { store.collect(wantedCells()); } catch (error) { deps.log?.(`packages: leftovers were not removed: ${(error as Error).message}`); }

  const build = (): PackagesStatus => {
    const counted = new Set<string>();
    const cells = grid.map((cell): PackageCell => {
      const key = cellKey(cell);
      const job = jobs.get(key);
      const message = failed.get(key);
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
    const old = shared.get(a.key);
    if (old?.controller.signal.aborted) await old.promise.catch(() => {});
    signal.throwIfAborted();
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

  function start(cell: Cell) {
    const key = cellKey(cell);
    const prior = jobs.get(key);
    if (prior && !prior.controller.signal.aborted) return;
    const todo = store.missing([cell]);
    const controller = new AbortController();
    const job: Job = { controller, done: 0, total: todo.reduce((sum, a) => sum + a.pin.size, 0), settled: Promise.resolve() };
    failed.delete(key);
    jobs.set(key, job);
    const progress = (bytes: number) => { job.done += bytes; emitSoon(); };
    job.settled = (async () => {
      try {
        // why: switched on again while the switch-off still stops the old download; it goes first
        await prior?.settled;
        for (const wave of waves(prior ? store.missing([cell]) : todo)) {
          // why: one failure leaves the job (and its switch-off) in place until the rest settle
          const results = await Promise.allSettled(wave.map(a => installShared(a, controller.signal, progress)));
          const refused = results.find(r => r.status === "rejected");
          if (refused) throw refused.reason;
        }
        deps.log?.(`packages: ${key} is on (${mb(job.total)} downloaded)`);
      } catch (error) {
        if (!controller.signal.aborted) {
          failed.set(key, failure(error));
          deps.log?.(`packages: ${key} failed: ${failure(error)}`);
        }
      } finally {
        if (jobs.get(key) === job) jobs.delete(key);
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

  async function set(ref: PackageCellRef, on: boolean): Promise<PackagesStatus> {
    const cell = cellOf(ref);
    const key = cellKey(cell);
    if (on) {
      wanted.add(key);
      saveWanted();
      if (!store.complete(cell)) start(cell);
      else emit();
      return current;
    }
    wanted.delete(key);
    saveWanted();
    failed.delete(key);
    const job = jobs.get(key);
    if (job) {
      job.controller.abort(new DOMException("Switched off.", "AbortError"));
      await job.settled;
    }
    const freed = store.collect(wantedCells());
    if (freed > 0) deps.log?.(`packages: ${key} off, ${mb(freed)} freed`);
    emit();
    return current;
  }

  for (const key of wanted) {
    if (failed.has(key)) continue;
    const cell = grid.find(c => cellKey(c) === key);
    if (cell && !store.complete(cell)) start(cell);
  }

  function mounts(): ShelfMounts {
    return { ...store.mounts(grid.filter(isOn), labels), asked: recordAsks };
  }

  return {
    handlers: {
      "packages.status": (_params, ctx) => { const value = current; ctx?.capture?.([revisions.stamp(value)]); return value; },
      "packages.set": async ({ shelf, language, on }, ctx) => { const value = await set({ shelf, language }, on); ctx?.capture?.([revisions.stamp(value)]); return value; },
      "packages.retry": (ref, ctx) => {
        const cell = cellOf(ref);
        if (wanted.has(cellKey(cell)) && !store.complete(cell)) start(cell);
        const value = current;
        ctx?.capture?.([revisions.stamp(value)]);
        return value;
      },
    } satisfies Partial<Handlers>,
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
