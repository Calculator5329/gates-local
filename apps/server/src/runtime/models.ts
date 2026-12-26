import type { CapabilityCache } from "./engine.ts";
import { runtimeAt } from "./route.ts";
import type { ChatPick } from "./pick.ts";
import type { Listener, LoadedModel, ModelInfo } from "./types.ts";

export type { CapabilityCache } from "./engine.ts";
export { RuntimeResponseError, UNKNOWN_CAPABILITIES, UNREPORTED_CAPABILITIES } from "./ollama-engine.ts";
export const capabilitiesUnknown = (m: { readonly capabilities: readonly string[] }): boolean => m.capabilities.includes("unknown");

export function listModels(baseUrl: string, timeoutMs = 5000, cache?: CapabilityCache, stopped?: () => boolean): Promise<ModelInfo[]> {
  return runtimeAt(baseUrl).listModels({ timeoutMs, ...(cache ? { cache } : {}), ...(stopped ? { stopped } : {}) });
}

export function listLoaded(baseUrl: string, timeoutMs = 5000, signal?: AbortSignal): Promise<LoadedModel[]> {
  return runtimeAt(baseUrl).listLoaded({ timeoutMs, ...(signal ? { signal } : {}) });
}

const key = (models: readonly ModelInfo[]) => JSON.stringify(models);

type Refreshed = { models: readonly ModelInfo[]; changed: boolean };

export type ModelCatalog = {
  current(): readonly ModelInfo[] | undefined;
  refresh(options?: { force?: boolean }): Promise<Refreshed>;
  onChange(listener: Listener<readonly ModelInfo[]>): () => void;
  stop(): void;
};

export type ModelCatalogOptions = {
  timeoutMs?: number;
  minIntervalMs?: number;
  now?: () => number;
  folderOnly?: () => boolean;
  pick?: (models: readonly ModelInfo[], baseUrl: string) => Promise<ChatPick | undefined>;
  pickKey?: () => string;
  retryMs?: number;
  timers?: RetryTimers;
  log?: (line: string) => void;
};

export type RetryTimers = { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };
const realTimers: RetryTimers = {
  set(fn, ms) {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  },
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const RETRY_MAX_MS = 5 * 60_000;

export function createModelCatalog(baseUrl: () => string | undefined, options: number | ModelCatalogOptions = {}): ModelCatalog {
  const opts: ModelCatalogOptions = typeof options === "number" ? { timeoutMs: options } : options;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const minIntervalMs = opts.minIntervalMs ?? 0;
  const now = opts.now ?? Date.now;
  const folderOnly = opts.folderOnly ?? (() => false);
  let readFolderOnly = false;
  let models: ModelInfo[] | undefined;
  let last: { at: number; url: string | undefined; result: Promise<Refreshed> } | undefined;
  const listeners = new Set<Listener<readonly ModelInfo[]>>();
  const capabilities: CapabilityCache = new Map();
  let lastPick: { key: string; pick: ChatPick } | undefined;
  const retryBaseMs = opts.retryMs ?? 5000;
  let retryMs = retryBaseMs;
  const timers = opts.timers ?? realTimers;
  let retry: unknown;
  let stopped = false;

  const withPick = async (listed: ModelInfo[], url: string): Promise<{ models: ModelInfo[]; settled: boolean }> => {
    if (opts.pick === undefined) return { models: listed, settled: true };
    const pickKey = `${key(listed)}|${url}|${opts.pickKey?.() ?? ""}`;
    let pick = lastPick?.key === pickKey ? lastPick.pick : undefined;
    let failed = false;
    if (lastPick?.key !== pickKey) {
      try {
        pick = await opts.pick(listed, url);
      } catch (e) {
        opts.log?.(`chat pick failed: ${(e as Error).message}`);
        pick = undefined;
        failed = true;
      }
      lastPick = pick?.complete === true ? { key: pickKey, pick } : undefined;
    }
    const chosen = pick;
    const stamped = chosen === undefined ? listed : listed.map((m) => (m.name === chosen.name ? { ...m, pick: chosen.pick } : m));
    return { models: stamped, settled: !failed && (chosen === undefined || chosen.complete) };
  };

  let backoffUrl: string | undefined;
  const cancelRetry = () => {
    if (retry !== undefined) timers.clear(retry);
    retry = undefined;
  };
  const scheduleRetry = (url: string | undefined, settled: boolean) => {
    if (url !== backoffUrl) {
      cancelRetry();
      retryMs = retryBaseMs;
      backoffUrl = url;
    }
    if (settled) {
      cancelRetry();
      retryMs = retryBaseMs;
      return;
    }
    if (stopped || retryBaseMs <= 0 || url === undefined || retry !== undefined) return;
    retry = timers.set(() => {
      retry = undefined;
      if (stopped || baseUrl() !== url) return;
      const run = inFlight.get(url) ?? catalog.refresh({ force: true });
      run.catch((e: unknown) => {
        opts.log?.(`model discovery retry failed: ${(e as Error).message}`);
        if (baseUrl() === url) scheduleRetry(url, false);
      });
    }, retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  };

  const unchanged = (): Refreshed => ({ models: models ?? [], changed: false });
  const fetchNow = async (url: string | undefined): Promise<Refreshed> => {
    const alone = folderOnly();
    const listed = url ? await listModels(url, timeoutMs, capabilities, () => stopped) : [];
    if (stopped) return unchanged();
    const picked = url ? await withPick(listed, url) : { models: listed, settled: true };
    const next = picked.models;
    // why: fetches for one runtime never overlap, so the last to settle here is the newest
    if (stopped || baseUrl() !== url) return unchanged();
    // why: Ollama came up or went while this read ran, so its list is not what is there now
    if (folderOnly() !== alone) return fetchNow(url);
    readFolderOnly = alone;
    const changed = models === undefined || key(models) !== key(next);
    models = next;
    scheduleRetry(url, picked.settled && !next.some(capabilitiesUnknown));
    if (changed) for (const l of listeners) l(next);
    return { models: next, changed };
  };

  const inFlight = new Map<string | undefined, Promise<Refreshed>>();
  const queued = new Map<string | undefined, Promise<Refreshed>>();
  const start = (url: string | undefined): Promise<Refreshed> => {
    const result = fetchNow(url);
    inFlight.set(url, result);
    last = { at: now(), url, result };
    const done = () => {
      if (inFlight.get(url) === result) inFlight.delete(url);
    };
    result.then(done, () => {
      done();
      if (last?.result === result) last = undefined;
    });
    return result;
  };

  const catalog: ModelCatalog = {
    current: () => models,
    stop() {
      stopped = true;
      cancelRetry();
    },
    refresh(how) {
      if (stopped) return Promise.resolve(unchanged());
      const url = baseUrl();
      const force = how?.force === true;
      if (!force && last !== undefined && last.url === url && readFolderOnly === folderOnly() && now() - last.at < minIntervalMs) return last.result;
      const running = inFlight.get(url);
      const waiting = queued.get(url);
      if (waiting !== undefined && (force || running === undefined)) return waiting;
      if (running === undefined) return start(url);
      if (!force) return running;
      const result: Promise<Refreshed> = running
        .then(
          () => undefined,
          () => undefined,
        )
        .then(() => {
          if (queued.get(url) === result) queued.delete(url);
          return catalog.refresh({ force: true });
        });
      queued.set(url, result);
      return result;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return catalog;
}
