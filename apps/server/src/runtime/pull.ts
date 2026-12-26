import type { PullProgress } from "@gates-local/contracts";
import { RuntimeRefusal } from "./engine.ts";
import type { KeptPull, KeptPulls } from "./kept-pulls.ts";
import { ollamaRuntime } from "./ollama-engine.ts";
import { canonicalTag } from "./recommended.ts";

export const PULL_PUSH_INTERVAL_MS = 250;
const RATE_SMOOTHING = 0.3;
const RATE_QUIET_MS = 3000;
export const PULL_STALL_MS = 15_000;
const MINUTE = 60_000;
export const PULL_RETRY_DELAYS_MS: readonly number[] = [10_000, 30_000, MINUTE, ...Array.from({ length: 11 }, () => 5 * MINUTE)];
// why: a download that never got a byte may never get one, so it says so within two minutes
const TRIES_BEFORE_DATA = 3;

export type StopReason = "runtime-changed" | "closing";

export interface PullManager {
  pull(name: string, updateOf?: string): PullProgress;
  cancel(name: string): boolean;
  forget(name: string, installedDigest: string): void;
  pending(): readonly PullProgress[];
  listed(): readonly PullProgress[];
  stop(why?: StopReason): void;
}

export const PULL_STOPPED_MESSAGE = "Download stopped because the runtime changed.";
export const PULL_INTERRUPTED = "Interrupted when Gates Local closed.";
export const PULL_STALLED = "Stalled, waiting for data";
export const PULL_RETRYING = "Can't connect, trying again";
const OLLAMA_GONE = "Ollama stopped answering. Try again once it is running.";
const PART_KEPT = "The part already downloaded is kept.";

export interface PullManagerOptions {
  admit?(): void;
  baseUrl: () => string | undefined;
  push: (progress: PullProgress) => void;
  onDone?: (name: string) => void | Promise<void>;
  sizeOf?: (name: string, signal: AbortSignal) => number | undefined | Promise<number | undefined>;
  shortOfRoom?: (name: string, signal: AbortSignal) => Promise<string | undefined>;
  kept?: KeptPulls;
  now?: () => number;
  intervalMs?: number;
  stallMs?: number;
  idleMs?: number;
  retryDelaysMs?: readonly number[];
  log?: (line: string) => void;
}

interface Job {
  name: string;
  progress: PullProgress;
  controller: AbortController;
  layers: Map<string, { total: number; completed: number }>;
  // why: the files this request has named; a file's first count is what was there, not speed
  named: Set<string>;
  size?: number;
  unsized?: boolean;
  lastPushAt: number;
  savedAt?: number;
  trailing?: ReturnType<typeof setTimeout>;
  quiet?: ReturnType<typeof setTimeout>;
  waiting?: string;
  rateAt: number;
  rateBytes: number;
  rate?: number;
  seenBytes: number;
  mostBytes: number;
  tries: number;
  retry?: ReturnType<typeof setTimeout>;
  earlierBytes: number;
  ended: boolean;
}

type FailureKind = "disk" | "missing" | "older" | "locked" | "damaged" | "gone" | "network";

// external: Ollama and Go's network errors carry no code in a pull's answer, only these words
const FAILURES: readonly (readonly [FailureKind, RegExp])[] = [
  ["disk", /no space left|disk full|not enough space|disk quota exceeded/i],
  ["older", /requires a newer version of ollama/i],
  ["missing", /file does not exist|not found|manifest unknown|invalid model name|invalid reference/i],
  ["locked", /permission denied|access is denied|read-only file system/i],
  ["damaged", /digest mismatch/i],
  ["gone", /stream ended before/i],
  ["network", /connection refused|connection reset|forcibly closed|broken pipe|network|time(?:d )?out|deadline exceeded|no such host|server misbehaving|dial tcp|tls handshake|\bEOF\b|max retries exceeded|: (?:429|5\d\d)\b/i],
];

const FAILURE_WORDS: Record<FailureKind, string> = {
  disk: "Not enough disk space. Free some, then try again.",
  missing: "Ollama has no model with this name. Check the name in the Ollama library.",
  older: "This model needs a newer Ollama.",
  locked: "Ollama can't write to its models folder.",
  damaged: "The download was damaged. Try again.",
  gone: OLLAMA_GONE,
  network: "Couldn't reach the download server. Check the network, then try again.",
};

const failureKind = (raw: string): FailureKind | undefined => FAILURES.find(([, words]) => words.test(raw))?.[0];

export function plainPullError(raw: string): string {
  const kind = failureKind(raw);
  return kind === undefined ? `Download failed: ${raw.trim()}` : FAILURE_WORDS[kind];
}

// why: Ollama's own answer is a refusal; anything else thrown is the connection to Ollama itself
const fromOllama = (e: unknown): e is Error => e instanceof RuntimeRefusal || e instanceof PullFailure;
const said = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const networkFailed = (e: unknown) => fromOllama(e) && !(e instanceof PullFailure && e.plain) && failureKind(e.message) === "network";

function reasonFor(e: unknown, partKept: boolean): string {
  if (e instanceof PullFailure && e.plain) return e.message;
  if (!fromOllama(e)) return OLLAMA_GONE;
  const kind = failureKind(e.message);
  return partKept && (kind === "disk" || kind === "network") ? `${FAILURE_WORDS[kind]} ${PART_KEPT}` : plainPullError(e.message);
}

const bytes = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);

export const pullKey = (name: string) => canonicalTag(name.trim().toLowerCase());

const asKept = (p: PullProgress, updateOf: string | undefined): KeptPull => ({
  ...(updateOf === undefined ? {} : { updateOf }),
  name: p.name,
  completedBytes: p.completedBytes,
  ...(p.totalBytes === undefined ? {} : { totalBytes: p.totalBytes }),
  ...(p.state === "error" && p.message !== undefined ? { message: p.message } : {}),
});

export function createPullManager(options: PullManagerOptions): PullManager {
  const now = options.now ?? Date.now;
  const interval = options.intervalMs ?? PULL_PUSH_INTERVAL_MS;
  const stallMs = options.stallMs ?? PULL_STALL_MS;
  const delays = options.retryDelaysMs ?? PULL_RETRY_DELAYS_MS;
  const log = options.log ?? (() => undefined);
  const queue: Job[] = [];
  let running: Job | undefined;
  const stopped = new Map<string, PullProgress>();
  const previous = new Map<string, string>();
  for (const { updateOf, ...p } of options.kept?.read() ?? []) {
    const key = pullKey(p.name);
    if (updateOf !== undefined) previous.set(key, updateOf);
    stopped.set(key, { ...p, state: "error", message: p.message ?? PULL_INTERRUPTED });
  }

  const active = () => [...(running && !running.ended ? [running] : []), ...queue].map((j) => j.progress);

  const worthKeeping = (p: PullProgress) => p.completedBytes > 0 || p.message === PULL_INTERRUPTED || previous.has(pullKey(p.name));
  const save = () => options.kept?.save([...[...stopped.values()].filter(worthKeeping), ...active()].map(p => asKept(p, previous.get(pullKey(p.name)))));

  const push = (progress: PullProgress) => {
    try {
      options.push(progress);
    } catch (e) {
      log(`models.pull push failed: ${(e as Error).message}`);
    }
  };

  const send = (job: Job) => {
    clearTimeout(job.trailing);
    job.trailing = undefined;
    job.lastPushAt = now();
    push(job.progress);
  };

  const setState = (job: Job, next: Partial<PullProgress> & Pick<PullProgress, "state">) => {
    const { bytesPerSecond: _rate, message: _message, ...rest } = job.progress;
    job.progress = { ...rest, ...next };
    send(job);
  };

  const end = (job: Job, state: "done" | "error" | "cancelled", next: Partial<PullProgress>) => {
    if (job.ended) return;
    job.ended = true;
    clearTimeout(job.retry);
    clearTimeout(job.quiet);
    setState(job, { ...next, state });
    if (state === "error") stopped.set(pullKey(job.name), job.progress);
    else previous.delete(pullKey(job.name));
    save();
  };

  const fail = (job: Job, message: string) =>
    end(job, "error", { completedBytes: Math.max(job.progress.completedBytes, job.earlierBytes), message });

  const sums = (job: Job) => {
    let listed = 0;
    let completed = 0;
    for (const l of job.layers.values()) {
      listed += l.total;
      completed += l.completed;
    }
    return { listed, completed };
  };

  const sized = (job: Job, size: number | undefined) => {
    if (job.ended) return;
    if (size === undefined || !Number.isFinite(size) || size <= 0) job.unsized = true;
    else job.size = Math.round(size);
    if (job.progress.state === "downloading" && job.layers.size > 0) progressed(job);
  };

  const shown = (job: Job): PullProgress => {
    const { listed, completed } = sums(job);
    const total = options.sizeOf === undefined || job.unsized === true ? listed : job.size === undefined ? 0 : Math.max(job.size, listed);
    return {
      name: job.name,
      state: "downloading",
      completedBytes: completed,
      ...(total > 0 ? { totalBytes: total } : {}),
      ...(job.waiting !== undefined ? { message: job.waiting } : job.rate === undefined ? {} : { bytesPerSecond: Math.round(job.rate) }),
    };
  };

  const measureRate = (job: Job, t: number) => {
    const { completed } = sums(job);
    const quiet = t - job.rateAt > RATE_QUIET_MS;
    if (quiet) job.rate = undefined;
    if (completed <= job.rateBytes) return;
    const dt = (t - job.rateAt) / 1000;
    if (!quiet && dt > 0) {
      const sample = (completed - job.rateBytes) / dt;
      job.rate = job.rate === undefined ? sample : RATE_SMOOTHING * sample + (1 - RATE_SMOOTHING) * job.rate;
    }
    job.rateAt = t;
    job.rateBytes = completed;
  };

  const progressed = (job: Job, flush = false) => {
    if (job.ended) return;
    const t = now();
    if (sums(job).completed > 0 && (job.savedAt === undefined || t - job.savedAt >= 5000)) {
      job.progress = shown(job);
      job.savedAt = t;
      save();
    }
    if (!flush && t - job.lastPushAt < interval && job.progress.state === "downloading") {
      job.progress = shown(job);
      // external: Ollama can go quiet mid-layer, so a held push goes out when the interval is up
      job.trailing ??= setTimeout(() => {
        job.trailing = undefined;
        if (job.progress.state === "downloading") progressed(job, true);
      }, interval - (t - job.lastPushAt));
      job.trailing.unref?.();
      return;
    }
    measureRate(job, t);
    job.progress = shown(job);
    send(job);
  };

  const wait = (job: Job, words: string) => {
    job.waiting = words;
    job.rate = undefined;
    progressed(job, true);
  };

  const listenFrom = (job: Job) => {
    clearTimeout(job.quiet);
    job.quiet = setTimeout(() => {
      if (job.waiting === undefined) wait(job, PULL_STALLED);
    }, stallMs);
    job.quiet.unref?.();
  };

  const counted = (job: Job, digest: string, total: number, completed: number) => {
    const before = job.layers.get(digest)?.completed ?? 0;
    job.layers.set(digest, { total, completed });
    const sum = sums(job).completed;
    if (!job.named.has(digest)) {
      job.named.add(digest);
      job.rateAt = now();
      job.rateBytes = sum;
      job.seenBytes += completed - before;
    }
    if (sum > job.seenBytes) {
      job.seenBytes = sum;
      job.waiting = undefined;
      listenFrom(job);
    } else if (job.waiting !== undefined) return;
    progressed(job);
  };

  const handleLine = (job: Job, line: Record<string, unknown>): "continue" | "done" => {
    if (job.ended) return "continue";
    if (typeof line["error"] === "string") throw new PullFailure(line["error"]);
    const status = typeof line["status"] === "string" ? line["status"] : "";
    const digest = typeof line["digest"] === "string" ? line["digest"] : undefined;
    const total = bytes(line["total"]);
    if (digest !== undefined && total !== undefined) {
      counted(job, digest, total, Math.min(total, bytes(line["completed"]) ?? 0));
    } else if (status === "success") {
      return "done";
    } else if (/verifying|writing manifest|removing/i.test(status) && job.progress.state !== "verifying") {
      clearTimeout(job.quiet);
      job.waiting = undefined;
      setState(job, { state: "verifying" });
    }
    return "continue";
  };

  const address = () => {
    const baseUrl = options.baseUrl();
    if (baseUrl === undefined) throw new PullFailure("Ollama is not running, so nothing can be downloaded.", true);
    return baseUrl;
  };

  const request = async (job: Job) => {
    const baseUrl = address();
    job.named.clear();
    job.rateAt = now();
    listenFrom(job);
    const idle = new AbortController();
    const signal = AbortSignal.any([job.controller.signal, idle.signal]);
    const timeout = setTimeout(() => idle.abort(), options.idleMs ?? 5 * MINUTE);
    timeout.unref();
    try {
      await ollamaRuntime(baseUrl).pull(job.name, signal, (line) => {
        const result = handleLine(job, line);
        if (job.progress.state === "verifying") clearTimeout(timeout);
        else timeout.refresh();
        return result;
      });
    } catch (error) {
      if (idle.signal.aborted) throw new PullFailure("Download timed out waiting for data.");
      throw error;
    } finally {
      clearTimeout(timeout);
      clearTimeout(job.quiet);
    }
  };

  const begin = (job: Job) => {
    address();
    job.rateAt = now();
    setState(job, { state: "downloading", completedBytes: 0 });
    try {
      const size = options.sizeOf?.(job.name, job.controller.signal);
      if (typeof size === "number" || size === undefined) sized(job, size);
      else size.then((n) => sized(job, n)).catch(() => sized(job, undefined));
    } catch {
      sized(job, undefined);
    }
  };

  const run = async (job: Job) => {
    if (job.progress.state === "queued") begin(job);
    const short = await options.shortOfRoom?.(job.name, job.controller.signal);
    if (short !== undefined) throw new PullFailure(short, true);
    if (job.ended) return;
    try {
      await request(job);
    } catch (e) {
      if (job.ended || !networkFailed(e)) throw e;
      const { completed } = sums(job);
      if (completed > job.mostBytes) job.tries = 0;
      job.mostBytes = Math.max(job.mostBytes, completed);
      const delay = (job.mostBytes > 0 ? delays : delays.slice(0, TRIES_BEFORE_DATA))[job.tries++];
      if (delay === undefined) throw e;
      log(`download of ${job.name} tries again in ${delay} ms: ${said(e)}`);
      job.retry = setTimeout(() => { job.retry = undefined; next(); }, delay);
      job.retry.unref();
      wait(job, PULL_RETRYING);
    }
  };

  const next = () => {
    if (running !== undefined) return;
    const job = queue.find(j => j.retry === undefined);
    if (job === undefined) return;
    queue.splice(queue.indexOf(job), 1);
    running = job;
    run(job)
      .then(async () => {
        if (job.ended || job.retry !== undefined) return;
        const total = sums(job).listed || job.progress.totalBytes || job.progress.completedBytes;
        end(job, "done", { completedBytes: total, ...(total > 0 ? { totalBytes: total } : {}) });
        try {
          await options.onDone?.(job.name);
        } catch (e) {
          log(`refresh after downloading ${job.name} failed: ${(e as Error).message}`);
        }
      })
      .catch((e: unknown) => {
        if (job.ended) return;
        log(`download of ${job.name} failed: ${said(e)}`);
        fail(job, reasonFor(e, job.progress.completedBytes > 0));
      })
      .finally(() => {
        if (!job.ended && job.retry !== undefined) queue.push(job);
        running = undefined;
        next();
      });
  };

  const find = (name: string) => (running?.name === name && !running.ended ? running : queue.find((j) => j.name === name));

  const dismiss = (key: string) => {
    const failure = stopped.get(key);
    if (failure === undefined) return false;
    stopped.delete(key);
    previous.delete(key);
    save();
    push({ name: failure.name, state: "cancelled", completedBytes: failure.completedBytes });
    return true;
  };

  return {
    pull(name, updateOf) {
      options.admit?.();
      const existing = find(name);
      if (existing) return existing.progress;
      const key = pullKey(name);
      const job: Job = {
        name,
        progress: { name, state: "queued", completedBytes: 0 },
        controller: new AbortController(),
        layers: new Map(),
        named: new Set(),
        lastPushAt: 0,
        rateAt: 0,
        rateBytes: 0,
        seenBytes: 0,
        mostBytes: 0,
        tries: 0,
        earlierBytes: stopped.get(key)?.completedBytes ?? 0,
        ended: false,
      };
      stopped.delete(key);
      if (updateOf === undefined) previous.delete(key);
      else previous.set(key, updateOf);
      queue.push(job);
      save();
      if (running !== undefined) send(job);
      next();
      return job.progress;
    },
    cancel(name) {
      const job = find(name);
      if (job !== undefined) {
        if (job !== running) queue.splice(queue.indexOf(job), 1);
        end(job, "cancelled", { message: "Download cancelled." });
        job.controller.abort();
        return true;
      }
      return dismiss(pullKey(name));
    },
    forget(name, installedDigest) {
      const key = pullKey(name);
      if (previous.get(key) !== installedDigest) dismiss(key);
    },
    pending: active,
    listed: () => [...active(), ...stopped.values()],
    stop(why = "runtime-changed") {
      const message = why === "closing" ? PULL_INTERRUPTED : PULL_STOPPED_MESSAGE;
      for (const job of [...(running ? [running] : []), ...queue.splice(0)]) {
        fail(job, message);
        job.controller.abort();
      }
    },
  };
}

class PullFailure extends Error {
  readonly plain: boolean;
  constructor(message: string, plain = false) {
    super(message);
    this.name = "PullFailure";
    this.plain = plain;
  }
}
