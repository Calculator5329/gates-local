import { mkdtemp, open as openFile, readFile, readdir, rm, symlink, writeFile, mkdir } from "node:fs/promises";
import * as files from "node:fs/promises";
import { readFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FitReport, GpuStatus, ImageChoice, ImageDownload, ImageEvent, ImagePresets, ModelLoad, Params } from "@gates-local/contracts";
import { imageFitEdges } from "@gates-local/contracts/testing";
import { startFakeOllama } from "../../../../test/fake-ollama/fake-ollama.ts";
import { createModelLoader } from "../runtime/load.ts";
import { listLoaded } from "../runtime/models.ts";
import { DEFAULT_CHOICE, imageToolChoice, NO_GPU, PRESETS, resolveChoice, SLOW } from "./presets.ts";
import { cellsFor } from "./styles.ts";
import { comfyInfo, KLEIN_COMPACT_FILES, KLEIN_FILES, MOSS_FILES, SDXL_FILES, ZIMAGE_FILES } from "../../test/comfy/info.ts";
import { createGpuLease } from "../gpu/lease.ts";
import { openThreadStore } from "../threads/store.ts";
import { startWsServer } from "../ws/server.ts";
import { canonicalAddress, createImageModule, fitSentence, IMAGES_UNSET, imageFitError, imageRoom, isLocalHost, localAddresses, ranLong, RUN_LIMIT_MS, sharedFolder, STUCK_HOLD_MS, STUCK_HOLD_NOTE, waitedLong, type ImageDeps, type ImageModule } from "./module.ts";
import { createMemoryOwner } from "../gpu/memory.ts";
import { createImageHandlers } from "./handlers.ts";
import { createComfyService } from "./service.ts";
import { createServerShutdown, HARD_EXIT_MS } from "../shutdown.ts";
import { pngFacts } from "../pictures/png.ts";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, writeFile: vi.fn(actual.writeFile) };
});
vi.mock("../pictures/png.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../pictures/png.ts")>();
  return { ...actual, pngFacts: vi.fn(actual.pngFacts) };
});

const png = Buffer.from("iVBORw0KGgo=", "base64");
const noop = () => undefined;
/** One websocket frame of prompt p1, as ComfyUI sends it. */
const frame = (type: string, data: object = {}) => ({ type, data: { prompt_id: "p1", ...data } });
/** This machine is 192.168.1.20 and is called mybox; the hosts file maps mybox to 127.0.1.1. */
const NAMES: Record<string, readonly string[]> = {
  "mybox": ["127.0.1.1"], "mybox.home.arpa": ["192.168.1.20"], "remote-comfy": ["10.0.0.5"],
  "elsewhere": ["10.0.0.9"], "split-name": ["10.0.0.7", "192.168.1.20"],
};
const fakeLookup = async (name: string) => {
  // An absolute name ("mybox.") resolves as its table entry, with no search suffix.
  const found = NAMES[name] ?? NAMES[name.replace(/\.$/, "")];
  if (!found) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: "ENOTFOUND" });
  return found;
};
/** A host as config() passes it: the URL parser's hostname spelling. */
const configHostname = (h: string) => new URL(`http://${h}:8188`).hostname;
const instances: { close(): Promise<void> }[] = [];
const dirs: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks(); vi.useRealTimers();
  try {
    for (const instance of instances.splice(0).toReversed()) await instance.close();
  } finally {
    await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
  }
});

/** What a fixture adds beside ImageDeps: the memory owner's wiring, as services.ts wires it. */
interface OwnerOptions {
  /** A chat model left (services.ts: the loader forgets it). */
  onModelUnloaded?: (model: string) => void;
  /** Models a running chat reply uses: never asked to leave. */
  replying?: () => readonly string[];
  /** The owner's bound on each wait (unload, settle) and its poll. */
  waitMs?: number;
  pollMs?: number;
  /** The Ollama is the app's own, which holds only what the app loaded. */
  holdsOne?: boolean;
}

/**
 * `realOllama`: requests to this address go to that server (the repo's fake Ollama), the rest to the fake Comfy below.
 * The module hands off through one memory owner (gpu/memory.ts) unless `options.memory` replaces it.
 */
async function fixture(options: Partial<ImageDeps> & OwnerOptions = {}, realOllama?: string) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "gates-image-"));
  dirs.push(dataDir);
  const lease = createGpuLease();
  const events: ImageEvent[] = [];
  const downloads: ImageDownload[] = [];
  /** threads.changed pushes, by thread id. */
  const changed: string[] = [];
  /** image.presets pushes, and what waits for the next one. */
  const presets: ImagePresets[] = [];
  const presetsWaiting: Array<() => void> = [];
  const calls: string[] = [];
  let enabled = true, answering = true, present = true, pid = 42, freeBytes = 20_000;
  let hold = false, missingModel = false, die = false;
  let busy = false, noImage = false, invalidPng = false;
  const running = new Set<string>(); // hosts whose fake ComfyUI is running a prompt; each address has its own queue
  let swapPidOnQueue = false;
  let freeAfterStart: number | undefined;
  let activeOverride: boolean | undefined;
  let activeState: string | undefined;
  let resident = 0;
  let comfyUrl: string | undefined, cpu = false, gpuError = false, stuck = false, queueErrors = 0;
  let measurements = 0;
  let choice: ImageChoice | undefined, noMoss = false, flux: boolean | "full" = false;
  // bare: ComfyUI lists Z-Image's files alone (no FLUX.2 VAE from MOSS); imageFolder: Settings' picked download folder
  let bare = false, imageFolder: string | undefined;
  /** Set: the websocket frames ComfyUI sends for a prompt, from its graph, in place of one progress and the end. */
  let frames: ((graph: Record<string, { class_type: string }>) => object[]) | undefined;
  // ComfyUI's template, saved-workflow and folder routes (path and query): what each answers; any other is a 404
  let workflowRoutes: Record<string, unknown> = {};
  let moreLoras: string[] = []; // LoRAs /object_info lists besides the app's own
  // Ollama's /api/ps (undefined: it answers 500), empty until a test lists chat models (ollamaLists);
  // an unload (keep_alive 0) drops the model from it and frees what it held: app-chat 6000 bytes, any other 0
  let listed: string[] | undefined = [];
  const chatBytes: Record<string, number> = { "app-chat": 6000 };
  /** Models /api/ps keeps listing after their unload (a runner that never exits). */
  let sticky: string[] = [];
  const graphs: Record<string, { class_type: string; inputs: Record<string, unknown> }>[] = [];
  const ollamaPosts: unknown[] = [];
  let fakeFetch!: typeof fetch;
  let socket: EventTarget | undefined;
  const store = openThreadStore(path.join(dataDir, "threads.sqlite"));
  instances.push({ close: async () => store.close() });
  const { onModelUnloaded, replying, waitMs = 50, pollMs = 5, holdsOne, ...imageOptions } = options;
  // The settle after something left reads the same GPU the fit does (services.ts: one nvidia-smi).
  const reader = "readGpu" in imageOptions ? imageOptions.readGpu : async () => ({ freeBytes });
  const ollamaUrl = realOllama ?? "http://fake-ollama";
  const memory = createMemoryOwner({
    ollamaUrl: () => ollamaUrl,
    listLoaded: async (url, signal) => {
      if (realOllama !== undefined) return listLoaded(url, undefined, signal);
      const res = await fakeFetch(new URL("/api/ps", url), { signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return ((await res.json()) as { models: { name: string }[] }).models.map((m) => ({ name: m.name, sizeBytes: 0, sizeVramBytes: 0 }));
    },
    replying: () => replying?.() ?? [],
    ...(holdsOne === undefined ? {} : { holdsOne: () => holdsOne }),
    engine: () => module,
    fetch: (input, init) => fakeFetch(input, init),
    onUnloaded: (model) => onModelUnloaded?.(model),
    ...(reader === undefined ? {} : { readFree: async () => (await reader()).freeBytes }),
    waitMs, pollMs,
  });
  const module = createImageModule({
    dataDir, lease, store, requiredBytes: 10_000, idleMs: 20,
    log: () => {},
    // No test reaches real DNS or this machine's real interfaces.
    localAddresses: () => ["192.168.1.20"], lookupHost: fakeLookup,
    settings: () => ({ imageGen: enabled, ...(comfyUrl ? { comfyUrl } : {}), ...(choice ? { imageChoice: choice } : {}), ...(imageFolder ? { imageFolder } : {}) }),
    memory,
    readGpu: async () => {
      measurements++;
      if (gpuError) throw Object.assign(new Error("nvidia-smi failed"), { code: "gpu-unreadable" });
      return { freeBytes, holders: "whisper 2000 bytes; other-app 3000 bytes", tenants: [{ pid, usedBytes: resident }] };
    },
    service: {
      inspect: async () => { calls.push("inspect"); return { present, active: activeOverride ?? answering, activeState: activeState ?? ((activeOverride ?? answering) ? "active" : "inactive"), pid }; },
      start: async () => { calls.push("start"); answering = true; activeState = "active"; if (freeAfterStart !== undefined) freeBytes = freeAfterStart; },
      // a stopped engine's queue goes with its process
      stop: async () => { calls.push("stop"); answering = false; activeState = "inactive"; running.delete("127.0.0.1:8188"); },
    },
    socket: () => {
      socket = new EventTarget();
      Object.defineProperty(socket, "readyState", { value: 1 });
      Object.assign(socket, { close() {} });
      return socket as WebSocket;
    },
    fetch: fakeFetch = async (input, init) => {
      const url = new URL(String(input)); calls.push(url.pathname);
      if (realOllama !== undefined && String(input).startsWith(realOllama)) { ollamaPosts.push(JSON.parse(String(init?.body))); return fetch(input, init); }
      if (url.host === "fake-ollama") {
        if (url.pathname === "/api/ps") return listed === undefined ? new Response("down", { status: 500 }) : Response.json({ models: listed.map((name) => ({ name })) });
        const body = JSON.parse(String(init?.body)) as { model: string; keep_alive?: number }; ollamaPosts.push(body);
        expect(body.keep_alive, "the only request the image path makes of Ollama is an unload").toBe(0);
        if (!sticky.includes(body.model)) listed = listed?.filter((m) => m !== body.model);
        freeBytes += chatBytes[body.model] ?? 0; return Response.json({});
      }
      if (!answering) throw new Error("offline");
      if (url.pathname.startsWith("/templates/") || url.pathname.startsWith("/userdata") || url.pathname.startsWith("/internal/")) {
        const route = `${url.pathname}${url.search}`;
        return route in workflowRoutes ? Response.json(workflowRoutes[route]) : new Response("not found", { status: 404 });
      }
      if (url.pathname === "/system_stats") return Response.json({ system: { comfyui_version: "fake" }, devices: [{ type: cpu ? "cpu" : "cuda", torch_vram_total: resident }] });
      // Z-Image int8's and MOSS's files (missingModel: neither diffusion model; noMoss: MOSS's text encoder gone), a person's own SDXL files, and with `flux` Klein's
      if (url.pathname === "/object_info" && bare) return Response.json(comfyInfo(ZIMAGE_FILES));
      if (url.pathname === "/object_info") return Response.json(comfyInfo(
        { ...ZIMAGE_FILES, ...missingModel ? { diffusion_models: [] } : {} },
        { ...MOSS_FILES, ...missingModel ? { diffusion_models: [] } : {}, ...noMoss ? { text_encoders: [] } : {} },
        { ...SDXL_FILES, loras: [...SDXL_FILES.loras ?? [], ...moreLoras] },
        ...flux ? [KLEIN_FILES] : [], ...flux === true ? [KLEIN_COMPACT_FILES] : [],
      ));
      if (url.pathname === "/queue") { if (queueErrors-- > 0) throw new Error("queue temporarily unavailable"); if (swapPidOnQueue) pid = 99; return Response.json({ queue_running: busy ? [[1, "foreign"]] : running.has(url.host) ? [[1, "p1"]] : [], queue_pending: [] }); }
      if (url.pathname === "/prompt") {
        running.add(url.host);
        const body = JSON.parse(String(init?.body));
        graphs.push(body.prompt);
        if (!flux) expect(Object.values(body.prompt as Record<string, { inputs: { text?: unknown } }>).map((n) => n.inputs.text)).toContain("a tree");
        if (frames !== undefined) {
          const sent = frames(body.prompt);
          void (async () => {
            for (const one of sent) { await new Promise((r) => setTimeout(r, 2)); socket?.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(one) })); }
            running.delete(url.host);
          })();
          return Response.json({ prompt_id: "p1" });
        }
        queueMicrotask(() => {
          socket?.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type: "progress", data: { prompt_id: "p1", value: 2, max: 4 } }) }));
          if (die) { running.delete(url.host); answering = false; socket?.dispatchEvent(new Event("close")); }
          else if (!hold) { running.delete(url.host); socket?.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type: "executing", data: { prompt_id: "p1", node: null } }) })); }
        });
        return Response.json({ prompt_id: "p1" });
      }
      if (url.pathname === "/history/p1") return Response.json(hold ? {} : { p1: { outputs: noImage ? {} : { "8": { images: [{ filename: "out.png", subfolder: "", type: "output" }] } } } });
      if (url.pathname === "/view") return new Response(invalidPng ? Buffer.from("not a PNG") : png);
      if (url.pathname === "/interrupt") { if (!stuck) running.delete(url.host); return Response.json({}); }
      if (url.pathname === "/free") { expect(JSON.parse(String(init?.body))).toEqual({ unload_models: true, free_memory: true }); return Response.json({}); }
      throw new Error(`unexpected ${url.pathname}`);
    },
    push: (channel, payload) => {
      if (channel === "image.event") events.push(payload as ImageEvent);
      if (channel === "image.download") downloads.push(payload as ImageDownload);
      if (channel === "threads.changed") changed.push((payload as { threadId: string }).threadId);
      if (channel === "image.presets") { presets.push(payload as ImagePresets); for (const sent of presetsWaiting.splice(0)) sent(); }
    },
    ...imageOptions,
  });
  instances.push(module);
  const handlers = createImageHandlers({ image: module });
  return { module, handlers, lease, store, memory, events, downloads, changed, presets, 
    /** Resolves once `count` image.presets pushes have gone out in all. */
    presetsSent: async (count: number) => { while (presets.length < count) await new Promise<void>((sent) => { presetsWaiting.push(sent); }); },
    calls, dataDir, ollamaPosts, graphs, ps: () => fakeFetch("http://fake-ollama/api/ps"), measurements: () => measurements,
    choose: (next: ImageChoice | undefined) => { choice = next; },
    files: (v: { noMoss?: boolean; flux?: boolean | "full"; loras?: string[]; bare?: boolean }) => { noMoss = v.noMoss ?? noMoss; flux = v.flux ?? flux; moreLoras = v.loras ?? moreLoras; bare = v.bare ?? bare; },
    pickFolder: (folder: string | undefined) => { imageFolder = folder; },
    sendFrames: (make: typeof frames) => { frames = make; },
    workflows: (routes: Record<string, unknown>) => { workflowRoutes = routes; },
    // A name that starts "foreign" is another program's; the rest are models this app loaded.
    ollamaLists: (models: string[] | undefined) => { listed = models; for (const m of models ?? []) if (!m.startsWith("foreign")) memory.loaded.loaded(m, 16384); },
    stickyChat: (models: string[]) => { sticky = models; },
    configure: (v: { enabled?: boolean; answering?: boolean; present?: boolean; pid?: number; freeBytes?: number; hold?: boolean; missingModel?: boolean; die?: boolean; swapPidOnQueue?: boolean; freeAfterStart?: number; activeOverride?: boolean; activeState?: string; resident?: number; comfyUrl?: string; cpu?: boolean; gpuError?: boolean; stuck?: boolean; queueErrors?: number; busy?: boolean; noImage?: boolean; invalidPng?: boolean }) => {
      enabled = v.enabled ?? enabled; answering = v.answering ?? answering; present = v.present ?? present;
      pid = v.pid ?? pid; freeBytes = v.freeBytes ?? freeBytes; hold = v.hold ?? hold;
      missingModel = v.missingModel ?? missingModel; die = v.die ?? die;
      swapPidOnQueue = v.swapPidOnQueue ?? swapPidOnQueue; freeAfterStart = v.freeAfterStart ?? freeAfterStart;
      activeOverride = v.activeOverride ?? activeOverride;
      activeState = v.activeState ?? activeState; resident = v.resident ?? resident;
      comfyUrl = v.comfyUrl ?? comfyUrl; cpu = v.cpu ?? cpu; gpuError = v.gpuError ?? gpuError; stuck = v.stuck ?? stuck; queueErrors = v.queueErrors ?? queueErrors;
      busy = v.busy ?? busy; noImage = v.noImage ?? noImage; invalidPng = v.invalidPng ?? invalidPng;
    },
  };
}

/** A folder's free space is the real disk's, which other work moves between two reads: it and the read time are left out of a comparison. */
const steady = (p: unknown): unknown => JSON.parse(JSON.stringify(p, (k, v: unknown) => (k === "freeBytes" || k === "readAt" ? 0 : v)));

describe("image lifecycle (injected fake Comfy HTTP/WebSocket and Ollama)", () => {
  it.each(["owned", "foreign", "changed", "unreadable"])("SN-CO-06 shutdown's deadline stops only the current app-started unit (%s)", async kind => {
    let up = kind === "foreign";
    const stop = vi.fn();
    const read = vi.fn(() => {
      if (kind === "unreadable") throw new Error("Unit read timed out");
      return kind === "changed" ? "99" : "42";
    });
    let f: Awaited<ReturnType<typeof fixture>>;
    const service = createComfyService("linux", async args => {
      if (args[1] === "start") { up = true; f.configure({ answering: true }); }
      if (args[1] === "stop") up = false;
      return `LoadState=loaded\nActiveState=${up ? "active" : "inactive"}\nMainPID=42\n`;
    }, { read, stop });
    f = await fixture({ service, idleMs: 60_000 });
    f.configure({ answering: up, hold: true });
    const job = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.calls).toContain("/prompt"));
    expect(f.module.activeJobs?.()).toBe(1);
    let release: () => void = vi.fn();
    const stalled = new Promise<void>(resolve => { release = resolve; });
    const idle = { close: noop };
    const exit = vi.fn();
    vi.useFakeTimers();
    const shutdown = createServerShutdown({ admission: idle, stopAutomatic: noop, app: { shutdown: noop }, update: idle, imports: { close: () => stalled }, loader: idle, image: f.module, server: () => idle, store: idle, models: { close: noop, killRuntimeNow: noop }, log: noop, exit });
    const closing = shutdown("SIGTERM");
    try {
      await vi.advanceTimersByTimeAsync(HARD_EXIT_MS);
      expect(exit).toHaveBeenCalledExactlyOnceWith(1);
      expect(stop).toHaveBeenCalledTimes(kind === "owned" ? 1 : 0);
      expect(read).toHaveBeenCalledTimes(kind === "foreign" ? 0 : 1);
      f.module.killRuntimeNow?.();
      expect(stop).toHaveBeenCalledTimes(kind === "owned" ? 1 : 0);
      expect(read).toHaveBeenCalledTimes(kind === "foreign" ? 0 : 1);
    } finally { vi.useRealTimers(); release(); await closing; await f.module.wait(job.jobId); }
  });
  it.each(["started by the app", "not started by the app"])("a shutdown's deadline between ComfyUI's start and the record of it leaves none running (%s)", async kind => {
    const ours = kind === "started by the app";
    let up = false, reads = 0, release: () => void = noop;
    const held = new Promise<void>(resolve => { release = resolve; });
    const stop = vi.fn();
    let f: Awaited<ReturnType<typeof fixture>>;
    const service = createComfyService("linux", async args => {
      if (args[1] === "start") { up = true; return ""; }
      reads++;
      if (up) await held;
      return `LoadState=loaded\nActiveState=${up ? "active" : ours ? "inactive" : "activating"}\nMainPID=${up ? 42 : 0}\n`;
    }, { read: () => "42", stop });
    f = await fixture({ service, idleMs: 60_000 });
    f.configure({ answering: false });
    const job = await f.module.generate({ prompt: "a tree" });
    try {
      if (ours) await vi.waitFor(() => { expect(up).toBe(true); expect(reads).toBeGreaterThan(1); });
      else await vi.waitFor(() => expect(f.module.current().state).toBe("starting"));
      f.module.killRuntimeNow();
      f.module.killRuntimeNow();
      expect(stop).toHaveBeenCalledTimes(ours ? 1 : 0);
    } finally { f.configure({ answering: true }); f.module.cancel(job.jobId); release(); await f.module.wait(job.jobId); }
  });
  it("AU-01 image jobs pass admission before any job or Comfy request", async () => {
    const options = { admit: () => { throw Object.assign(new Error("Gates Local is closing to update."), { code: "update-installing" }); } };
    const f = await fixture(options);
    await expect(f.module.generate({ prompt: "Do not start" })).rejects.toMatchObject({ code: "update-installing" });
    await expect(f.module.download("flux2-klein-4b")).rejects.toMatchObject({ code: "update-installing" });
    expect(f.module.activeJobs?.()).toBe(0);
    expect(f.calls).toEqual([]);
  });
  it("rolls back the retry card if linking the original attempt fails", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    f.store.saveImageJob({ jobId: "failed", threadId: thread.id, state: "error" }, "a tree");
    const db = new DatabaseSync(f.store.dbPath);
    db.exec("CREATE TRIGGER refuse_retry_link BEFORE UPDATE ON messages WHEN OLD.id = 'failed' BEGIN SELECT RAISE(ABORT, 'write failed'); END");
    try {
      await expect(f.module.generate({ prompt: "a tree", threadId: thread.id, retryOf: "failed" })).rejects.toThrow("write failed");
      expect(f.store.getThread(thread.id).messages).toMatchObject([{ id: "failed", imageJob: { state: "error" } }]);
      expect(f.store.getThread(thread.id).messages).toHaveLength(1);
      expect(f.lease.status().waiting).toEqual([]);
    } finally { db.close(); }
  });
  it("keeps retry identity after completion and database reopen, using the original prompt", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    f.store.saveImageJob({ jobId: "failed", threadId: thread.id, state: "error" }, "a tree");
    const retry = await f.module.generate({ prompt: "an altered prompt", threadId: thread.id, retryOf: "failed" });
    await f.module.wait(retry.jobId);
    expect(f.store.getThread(thread.id).messages[1]).toMatchObject({ content: "a tree", imageJob: { state: "done" } });
    const reopened = openThreadStore(f.store.dbPath);
    try {
      expect(reopened.claimImageRetry(thread.id, "failed", "duplicate", { preset: "z-image-int8", width: 1024, height: 1024 })).toEqual({ jobId: retry.jobId, prompt: "a tree", choice: { preset: "z-image-int8", width: 1024, height: 1024 }, created: false });
      expect(await f.module.generate({ prompt: "a tree", threadId: thread.id, retryOf: "failed" })).toEqual(retry);
      expect(reopened.getThread(thread.id).messages).toHaveLength(2);
      expect(f.calls.filter(c => c === "/prompt")).toHaveLength(1);
    } finally { reopened.close(); }
  });
  it("rejects retries of a running job or a job from another thread", async () => {
    const f = await fixture(); const thread = f.store.createThread(); const other = f.store.createThread();
    const release = await f.lease.acquire("chat");
    const job = await f.module.generate({ prompt: "a tree", threadId: thread.id });
    try {
      await expect(f.module.generate({ prompt: "a tree", threadId: thread.id, retryOf: job.jobId })).rejects.toThrow("only a failed or cancelled");
      await expect(f.module.generate({ prompt: "a tree", threadId: other.id, retryOf: job.jobId })).rejects.toThrow("not in this thread");
      expect(f.store.getThread(thread.id).messages).toHaveLength(1);
      expect(f.store.getThread(other.id).messages).toHaveLength(0);
    } finally { f.module.cancel(job.jobId); release(); await f.module.wait(job.jobId); }
  });
  it("deduplicates two clients retrying the same failed image and records both cards atomically", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    f.configure({ missingModel: true });
    const original = await f.module.generate({ prompt: "a tree", threadId: thread.id });
    await f.module.wait(original.jobId);
    f.configure({ missingModel: false });
    const observer = openThreadStore(f.store.dbPath);
    const release = await f.lease.acquire("chat");
    const attempts = await Promise.all([1, 2].map(() => f.module.generate({ prompt: "a tree", threadId: thread.id, retryOf: original.jobId })));
    try {
      expect(attempts[0]?.jobId).toBe(attempts[1]?.jobId);
      expect(observer.getThread(thread.id).messages).toMatchObject([
        { id: original.jobId, imageJob: { state: "error", retryJobId: attempts[0]?.jobId } },
        { id: attempts[0]?.jobId, imageJob: { state: "queued" } },
      ]);
      expect(f.lease.status().waiting).toEqual(["image"]);
    } finally { for (const job of attempts) f.module.cancel(job.jobId); release(); await Promise.all(attempts.map(job => f.module.wait(job.jobId))); observer.close(); }
  });
  it("recovers queued and running cards after reopening the database, without touching ComfyUI", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    for (const state of ["queued", "running"] as const) f.store.saveImageJob({ jobId: state, threadId: thread.id, state }, "private prompt");
    f.store.close();
    const store = openThreadStore(f.store.dbPath);
    instances.push({ close: async () => store.close() });
    const fetcher = vi.fn(); const log = vi.fn();
    const recovered = createImageModule({ dataDir: f.dataDir, store, lease: f.lease, fetch: fetcher, log,
      settings: () => ({ imageGen: false }), push: () => {},
    });
    instances.push(recovered);
    expect(store.getThread(thread.id).messages.map(m => m.imageJob)).toEqual(["queued", "running"].map(jobId => ({
      jobId, threadId: thread.id, state: "error", errorKind: "restarted", message: "The app restarted before this image finished; try again.",
    })));
    expect(fetcher).not.toHaveBeenCalled();
    expect(log.mock.calls).toEqual([["job queued failed kind=restarted"], ["job running failed kind=restarted"]]);
  });
  it("ends a job whose lease stays busy, without spending a render budget or contacting ComfyUI", async () => {
    const f = await fixture({ queueTimeoutMs: 10 });
    const thread = f.store.createThread();
    const release = await f.lease.acquire("chat");
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id });
    try {
      await vi.waitFor(() => expect(f.store.getThread(thread.id).messages[0]).toMatchObject({ imageJob: { state: "error", errorKind: "timeout" } }), { timeout: 250 });
    } finally { f.module.cancel(jobId); release(); await f.module.wait(jobId); }
    expect(f.calls).toEqual([]);
  });
  it("persists a waiting card before returning, then updates the same card through completion", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    const release = await f.lease.acquire("chat");
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id });
    expect(f.store.getThread(thread.id).messages).toMatchObject([{ id: jobId, imageJob: { state: "queued" } }]);
    release(); await f.module.wait(jobId);
    expect(f.store.getThread(thread.id).messages).toMatchObject([{ id: jobId, imageJob: { state: "done" }, images: [`images/${jobId}.png`] }]);
  });
  it("indexes a finished picture with the seed it drew and its run time, and makes its thumbnail before done", async () => {
    const seenAtThumbnail: string[] = [];
    const thumbnail = vi.fn(async (_jobId: string, _png: Buffer) => { seenAtThumbnail.push(f.events.at(-1)?.state ?? "none"); });
    const f = await fixture({ thumbnail }); const thread = f.store.createThread({ title: "trees" });
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(jobId);
    const sampler = Object.values(f.graphs[0]!).find((node) => typeof node.inputs["seed"] === "number" || typeof node.inputs["noise_seed"] === "number")!;
    const drawn = sampler.inputs["seed"] ?? sampler.inputs["noise_seed"];
    expect(thumbnail).toHaveBeenCalledExactlyOnceWith(jobId, png);
    expect(seenAtThumbnail).toEqual(["running"]);
    const { pictures } = f.store.pictures.list({ limit: 10 });
    // The fake's PNG has no size of its own, so the size is the one the job ran.
    const ran = f.events.at(-1)!.choice!;
    expect(pictures).toEqual([{
      jobId, threadId: thread.id, threadTitle: "trees", prompt: "a tree", preset: ran.preset, width: ran.width, height: ran.height,
      seed: drawn, steps: sampler.inputs["steps"], queuedAt: expect.any(Number), doneAt: expect.any(Number), runMs: expect.any(Number), bytes: png.length, imagePath: `images/${jobId}.png`,
    }]);
    expect(typeof drawn).toBe("number");
    // A thumbnail that fails leaves the picture made.
    const failing = await fixture({ thumbnail: async () => { throw new Error("encoder failed"); } }); const other = failing.store.createThread();
    const second = await failing.module.generate({ prompt: "a tree", threadId: other.id }); await failing.module.wait(second.jobId);
    expect(failing.events.at(-1)).toMatchObject({ state: "done" });
    expect(failing.store.pictures.list({ limit: 10 }).count).toBe(1);
  });
  it.each(["fit", "missing", "model", "disconnected", "timeout", "off", "cancelled", "busy", "workflow", "invalid", "save", "config"] as const)("persists the %s end state with an actionable reason", async (kind) => {
    const log = vi.fn();
    const f = await fixture({ jobTimeoutMs: kind === "timeout" ? 40 : 1000, log });
    const thread = f.store.createThread();
    if (kind === "fit") f.configure({ freeBytes: 0 });
    if (kind === "missing") f.configure({ answering: false, present: false });
    if (kind === "model") f.configure({ missingModel: true });
    if (kind === "disconnected") f.configure({ die: true });
    if (kind === "timeout") f.configure({ hold: true });
    if (kind === "busy") f.configure({ busy: true });
    if (kind === "workflow") f.configure({ noImage: true });
    if (kind === "invalid") f.configure({ invalidPng: true });
    if (kind === "save") vi.mocked(files.writeFile).mockRejectedValueOnce(new Error("No space left"));
    if (kind === "config") f.configure({ comfyUrl: "file:///bad" });
    const release = kind === "off" || kind === "cancelled" ? await f.lease.acquire("chat") : undefined;
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id });
    if (kind === "off") f.configure({ enabled: false });
    if (kind === "cancelled") f.module.cancel(jobId);
    release?.(); await f.module.wait(jobId);
    const card = f.store.getThread(thread.id).messages[0];
    expect(card).toMatchObject({ id: jobId, imageJob: { state: kind === "cancelled" ? "cancelled" : "error", message: expect.any(String), errorKind: expect.any(String) } });
    expect(card?.images).toBeUndefined();
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^job [\w-]+ failed kind=[\w-]+$/));
  });
  it("reports off, missing and stopped without starting anything", async () => {
    const f = await fixture();
    f.configure({ enabled: false }); expect((await f.module.status()).state).toBe("off");
    const off = await f.module.generate({ prompt: "a tree" }); await f.module.wait(off.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-off" });
    f.configure({ enabled: true, answering: false, present: false }); expect((await f.module.status()).state).toBe("missing");
    f.configure({ present: true }); expect((await f.module.status()).state).toBe("stopped");
    expect(f.calls).not.toContain("start");
  });
  it("reports an active external unit awaiting HTTP as starting, without adopting or starting it", async () => {
    const f = await fixture(); f.configure({ answering: false, activeOverride: true });
    // the status says what failed, why and what to do, in the words every failure uses
    expect(await f.module.status()).toMatchObject({ state: "starting", owner: "external", detail: "Couldn't reach ComfyUI because it is still starting; try again in a moment." });
    await f.module.stopIdle(); expect(f.calls).not.toContain("start"); expect(f.calls).not.toContain("stop");
  });
  it("saves a fitting image, pushes progress, appends to its thread and leaves external Comfy running", async () => {
    const f = await fixture(); const thread = f.store.createThread({});
    const { jobId } = await f.handlers["image.generate"]({ prompt: "a tree", threadId: thread.id });
    await f.module.wait(jobId);
    expect(f.events.some((e) => e.progress === 0.5)).toBe(true);
    expect(f.events.at(-1)?.state).toBe("done");
    expect(await readFile(path.join(f.dataDir, "images", `${jobId}.png`))).toEqual(png);
    expect(f.store.getThread(thread.id).messages[0]?.images).toEqual([`images/${jobId}.png`]);
    await f.module.stopIdle(); expect(f.calls).not.toContain("stop"); expect(f.calls).not.toContain("/api/generate");
  });
  it.each(["inactive", "failed"])("starts a stopped %s unit and stops it at idle only while MainPID matches", async (activeState) => {
    const f = await fixture(); f.configure({ answering: false, activeState });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect((await f.module.status()).owner).toBe("app"); expect(f.calls).toContain("start");
    vi.useFakeTimers(); await f.module.stopIdle(); expect(f.calls).toContain("stop");
    vi.useRealTimers();
    f.configure({ answering: false }); const next = await f.module.generate({ prompt: "a tree" }); await f.module.wait(next.jobId);
    f.configure({ pid: 99 }); const count = f.calls.filter((c) => c === "stop").length;
    await f.module.stopIdle(); expect(f.calls.filter((c) => c === "stop")).toHaveLength(count);
  });
  it("asks every chat model this app loaded that no reply uses to leave, and measures again; a different setup still short refuses with numbers and occupants", async () => {
    const f = await fixture({ replying: () => ["replying-chat"] }); f.configure({ freeBytes: 5000 });
    f.ollamaLists(["foreign-chat", "app-chat", "replying-chat"]);
    const first = await f.module.generate({ prompt: "a tree" }); await f.module.wait(first.jobId);
    expect(f.events.at(-1)?.state).toBe("done"); expect(f.calls.filter((c) => c === "/api/generate")).toHaveLength(1);
    expect(f.ollamaPosts, "another program's model and a model a running reply uses are never asked").toEqual([{ model: "app-chat", keep_alive: 0 }]);
    expect(await (await f.ps()).json()).toEqual({ models: [{ name: "foreign-chat" }, { name: "replying-chat" }] });
    f.configure({ freeBytes: 100 }); f.choose({ preset: "moss-image", width: 1024, height: 1024 });
    const next = await f.module.generate({ prompt: "a tree" }); await f.module.wait(next.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
    expect(f.module.current().detail).toMatch(/needs 0.0 GiB, 0.0 GiB free, 0.0 GiB short.*whisper.*other-app/);
    expect(f.lease.status().holder).toBeNull();
  });
  it("the swap waits for the memory: a read that still shows the old number after the unload does not refuse", async () => {
    // GiB-sized numbers: the settle counts a rise under 64 MiB as flat
    const gib = 1024 ** 3;
    let unloaded = false, after = 0;
    const f = await fixture({ requiredBytes: 10 * gib, waitMs: 5000, pollMs: 1, onModelUnloaded: () => { unloaded = true; }, readGpu: async () => {
      if (unloaded) after++;
      return { freeBytes: unloaded && after > 1 ? 12 * gib : 5 * gib, holders: "ollama", tenants: [] };
    } });
    f.ollamaLists(["app-chat"]);
    f.choose({ preset: "z-image-int8", width: 1024, height: 1024 }); // saved: the fit runs first, ComfyUI after it
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.ollamaPosts).toEqual([{ model: "app-chat", keep_alive: 0 }]);
    expect(f.events.at(-1)?.state).toBe("done");
    expect(after, "the settle read past the lagging read, then the fit read once").toBeGreaterThan(2);
    // "Freeing memory" is said while the unload and the wait run, and only then: the wait's own
    // event ends it, before ComfyUI's start and the model load, not the render's first progress
    const running = f.events.filter((e) => e.state === "running");
    const freeing = running.findIndex((e) => e.phase === "freeing");
    expect(running.map((e) => e.phase ?? "making").slice(0, freeing + 1)).toEqual(["making", "freeing"]);
    expect(running[freeing + 1]).toEqual(expect.objectContaining({ progress: 0 }));
    expect(running[freeing + 1]).not.toHaveProperty("phase");
    expect(running.slice(freeing + 1).map((e) => e.phase)).not.toContain("freeing");
    expect(f.events.at(-1)).not.toHaveProperty("phase");
  });
  it("a reading after the unload that cannot be right (negative free) ends in the error alone, with no freeing-ended event before it", async () => {
    // ComfyUI's credit covers the need on that reading, so the fit alone would say it fits
    const f: Awaited<ReturnType<typeof fixture>> = await fixture({ waitMs: 50, pollMs: 1, onModelUnloaded: () => f.configure({ freeBytes: -1, resident: 20_000 }) });
    f.configure({ freeBytes: 5000 }); f.ollamaLists(["app-chat"]);
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.ollamaPosts).toEqual([{ model: "app-chat", keep_alive: 0 }]);
    expect(f.events.at(-1)).toMatchObject({ state: "error" });
    expect(f.module.current().detail).toContain("could not be measured after unloading");
    const running = f.events.filter((e) => e.state === "running");
    expect(running.at(-1), "the last running event is the freeing step; the error ends it").toMatchObject({ phase: "freeing" });
  });
  it("memory back at exactly the need after the unload: made at once, no wait for the bound", async () => {
    let unloaded = false, after = 0;
    const f = await fixture({ waitMs: 5000, pollMs: 1, onModelUnloaded: () => { unloaded = true; }, readGpu: async () => {
      if (unloaded) after++;
      return { freeBytes: unloaded ? 10_000 : 5000, holders: "ollama", tenants: [] }; // requiredBytes is 10_000
    } });
    f.ollamaLists(["app-chat"]);
    const started = Date.now();
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("done");
    expect(Date.now() - started).toBeLessThan(2000);
    expect(after, "the settle's three reads (two flat), then the fit's one").toBeLessThanOrEqual(4);
  });
  it("the swap refuses when the model never leaves: after the bound, not before, and not hung", async () => {
    let askedAt = 0, reads = 0;
    const f = await fixture({ waitMs: 300, pollMs: 20, readGpu: async () => { reads++; return { freeBytes: 5000, holders: "ollama", tenants: [{ pid: 7, role: "ollama", usedBytes: 6000 }] }; } });
    f.ollamaLists(["app-chat"]); f.stickyChat(["app-chat"]);
    const started = f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.ollamaPosts).toHaveLength(1), { interval: 1 });
    askedAt = Date.now(); reads = 0;
    const { jobId } = await started; await f.module.wait(jobId);
    const waited = Date.now() - askedAt;
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
    expect(f.events.at(-1)?.message, "still listed when the wait ended: named as what holds the memory").toContain("app-chat");
    expect(f.events.at(-1)).not.toHaveProperty("phase");
    expect(waited).toBeGreaterThanOrEqual(280);
    expect(waited).toBeLessThan(3000);
    expect(f.calls.filter((c) => c === "/api/ps").length, "it read /api/ps through the wait").toBeGreaterThan(3);
    expect(reads, "then one reading decided").toBeGreaterThanOrEqual(1);
  });
  describe("a refusal says what is true, in one sentence from the measured holders", () => {
    const gib = 1024 ** 3;
    /**
     * `listed`: what Ollama's /api/ps lists before the handoff ("down": it cannot be read); `sticky`: the
     * models it still lists after their unload. 3.5 GiB free fits no setup: none offered.
     */
    const refuse = async (options: Partial<ImageDeps>, listed: string[] | "down" = ["foreign-chat", "app-chat"], sticky: string[] = []) => {
      const f = await fixture({ requiredBytes: 9 * gib, ...options });
      f.ollamaLists(listed === "down" ? undefined : listed);
      f.stickyChat(sticky);
      const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
      return { f, said: f.events.at(-1)?.message ?? "" };
    };
    it("a chat model of the app's Ollama still listed after the wait: names it and never says to close another app", async () => {
      const { f, said } = await refuse({ readGpu: async () => ({ freeBytes: 3.5 * gib, holders: "ollama; whisper", tenants: [
        { pid: 7, label: "whisper-server", role: "whisper", usedBytes: 2 * gib }, { pid: 8, label: "ollama", role: "ollama", usedBytes: 8.3 * gib }] }) }, undefined, ["app-chat"]);
      expect(said).toBe("The image needs 9.0 GiB and 3.5 GiB is free; this app's chat model app-chat still holds 8.3 GiB, try again in a moment.");
      expect(said).not.toMatch(/close/i);
      expect(f.module.current().detail, "the long form stays in the status").toContain("GPU memory by process: ollama; whisper");
    });
    it("with no model-specific count, another runner's memory never goes against the chat model", async () => {
      const { said } = await refuse({ readGpu: async () => ({ freeBytes: 3.5 * gib, holders: "ollama", tenants: [
        { ...chat(9 * gib), pid: 9 }, chat(1 * gib)] }) }, undefined, ["app-chat"]);
      expect(said).toBe("The image needs 9.0 GiB and 3.5 GiB is free; this app's chat model app-chat is still loaded, try again in a moment.");
    });
    it("another app holding the most: names it and says to close it", async () => {
      const { said } = await refuse({ readGpu: async () => ({ freeBytes: 3.5 * gib, holders: "media-vault", tenants: [
        { pid: 8, label: "ollama", role: "ollama", usedBytes: 1 * gib }, { pid: 9, label: "media-vault vision runtime", role: "occupant", usedBytes: 6 * gib }] }) });
      expect(said).toBe("The image needs 9.0 GiB and 3.5 GiB is free; media-vault vision runtime holds 6.0 GiB, close it.");
    });
    it("every model of the app's Ollama left and Ollama memory still holds the most: another Ollama's, not called this app's", async () => {
      const { f, said } = await refuse({ readGpu: async () => ({ freeBytes: 3.5 * gib, holders: "ollama", tenants: [
        { pid: 8, label: "ollama", role: "ollama", usedBytes: 7 * gib }] }) });
      expect(f.ollamaPosts, "only the app's was asked; another program's stays").toEqual([{ model: "app-chat", keep_alive: 0 }]);
      expect(said).toBe("The image needs 9.0 GiB and 3.5 GiB is free; a chat model this app did not load holds 7.0 GiB, stop it.");
    });
    it("nothing is credited to ComfyUI: the need is the setup's whole need, and ComfyUI is never named as the holder", async () => {
      const { said } = await refuse({ readGpu: async () => ({ freeBytes: 1 * gib, holders: "ComfyUI", tenants: [
        { pid: 42, label: "python3", role: "occupant", usedBytes: 2 * gib }, { pid: 9, label: "steam", role: "occupant", usedBytes: 3 * gib }] }) });
      expect(said).toBe("The image needs 9.0 GiB and 1.0 GiB is free; steam holds 3.0 GiB, close it.");
    });
    it("every chat model left, another app holding the rest: names that app", async () => {
      const { said } = await refuse({ readGpu: async () => ({ freeBytes: 3.5 * gib, holders: "rest", tenants: [{ pid: 9, label: "steam", role: "occupant", usedBytes: 7 * gib }] }) });
      expect(said).toBe("The image needs 9.0 GiB and 3.5 GiB is free; steam holds 7.0 GiB, close it.");
    });
    it("a chat model still listed but another app holding the most: names that app, not the chat model", async () => {
      const { said } = await refuse({ readGpu: async () => ({ freeBytes: 3.5 * gib, holders: "rest", tenants: [
        { pid: 8, label: "ollama", role: "ollama", usedBytes: 2 * gib }, { pid: 9, label: "steam", role: "occupant", usedBytes: 7 * gib }] }) }, undefined, ["app-chat"]);
      expect(said).toBe("The image needs 9.0 GiB and 3.5 GiB is free; steam holds 7.0 GiB, close it.");
    });
    it("Ollama's list unreadable: names Ollama and claims nothing about whose model it is", async () => {
      const { said } = await refuse({ readGpu: async () => ({ freeBytes: 3.5 * gib, holders: "ollama", tenants: [{ pid: 8, label: "ollama", role: "ollama", usedBytes: 7 * gib }] }) }, "down");
      expect(said).toBe("The image needs 9.0 GiB and 3.5 GiB is free; Ollama holds 7.0 GiB.");
    });
  });
  describe("a refusal offers a way out only when one exists, from the picker's own list", () => {
    const gib = 1024 ** 3;
    const refused = async (choice: ImageChoice, freeBytes: number) => {
      const f = await fixture({ requiredBytes: undefined,
        readGpu: async () => ({ freeBytes, holders: "steam", tenants: [{ pid: 9, label: "steam", role: "occupant", usedBytes: 5 * gib }] }) });
      f.files({ flux: true }); f.choose(choice);
      expect((await f.module.presets()).presets.map((p) => p.id), "the list the picker shows").toEqual([...PRESETS.filter((p) => p.id !== "flux2-klein-4b-compact"), ...cellsFor("16")].map((p) => p.id));
      const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
      return f.events.at(-1)?.message;
    };
    // Klein is one row: the compact setup is not the picker's on this card, so the way out is the next listed setup that fits
    it("Klein refused where a smaller listed setup fits: names it, once", async () => {
      expect(await refused({ preset: "flux2-klein-4b", width: 1024, height: 768 }, 7.5 * gib))
        .toBe("The image needs 8.0 GiB and 7.5 GiB is free; steam holds 5.0 GiB, close it; Z-Image Turbo int8 1024×1024 would fit.");
    });
    it("Klein refused where every smaller setup needs more than is free: offers nothing", async () => {
      expect(await refused({ preset: "flux2-klein-4b", width: 1024, height: 1024 }, 3 * gib))
        .toBe("The image needs 8.0 GiB and 3.0 GiB is free; steam holds 5.0 GiB, close it.");
    });
    it("Klein refused with free memory exactly a listed setup's need: offers it", async () => {
      expect(await refused({ preset: "flux2-klein-4b", width: 1024, height: 1024 }, 4 * gib))
        .toBe("The image needs 8.0 GiB and 4.0 GiB is free; steam holds 5.0 GiB, close it; MOSS-Image 1024×1024 would fit.");
    });
    it("the smallest setup refused: says what holds the memory and nothing about size", async () => {
      expect(await refused({ preset: "moss-image", width: 1024, height: 1024 }, 3 * gib))
        .toBe("The image needs 4.0 GiB and 3.0 GiB is free; steam holds 5.0 GiB, close it.");
    });
  });
  describe("an unset default settles before the first fit, on the files ComfyUI lists", () => {
    const gib = 1024 ** 3;
    it("Klein appears on startup but the Z-Image sent still fits and runs", async () => {
      const f = await fixture({ requiredBytes: undefined, readGpu: async () => ({ freeBytes: 7 * gib, holders: "", tenants: [] }) });
      const before = await f.module.presets();
      expect(before.current.preset.id).toBe("z-image-int8");
      f.configure({ answering: false });
      f.files({ flux: "full" });
      f.ollamaLists(["app-chat"]);
      const { jobId } = await f.module.generate({ prompt: "a tree", choice: { preset: "z-image-int8", width: 1024, height: 1024 } });
      await f.module.wait(jobId);
      expect(f.calls).toContain("start");
      expect(f.events.at(-1)).toMatchObject({ state: "done", choice: { preset: "z-image-int8" } });
      expect(f.graphs).toHaveLength(1);
      expect(f.ollamaPosts).toEqual([{ model: "app-chat", keep_alive: 0 }]);
    });
    it("list never read, Klein absent: read first, Z-Image int8 fitted on its need (one thing in memory: the chat model leaves even though it would fit beside)", async () => {
      const f = await fixture({ requiredBytes: undefined, readGpu: async () => ({ freeBytes: 9.5 * gib, holders: "ollama", tenants: [chat(3 * gib)] }) });
      f.ollamaLists(["app-chat"]);
      const thread = f.store.createThread();
      const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id, choice: DEFAULT_CHOICE });
      await f.module.wait(jobId);
      expect(f.events.at(-1)?.state).toBe("done");
      expect(f.ollamaPosts, "the chat model left first").toEqual([{ model: "app-chat", keep_alive: 0 }]);
      expect(Object.values(f.graphs[0]!).map((n) => n.class_type)).toContain("ModelSamplingAuraFlow");
      // the card ran Z-Image and keeps the shape it was first drawn with
      expect(f.store.getThread(thread.id).messages[0]?.imageJob).toMatchObject({ state: "done", choice: { preset: "z-image-int8", width: 1024, height: 1024 }, sent: DEFAULT_CHOICE });
      expect(f.events[0]).toMatchObject({ state: "queued", choice: DEFAULT_CHOICE });
      expect(f.events[0]).not.toHaveProperty("sent");
    });
  });
  describe("the fit's edges, the same table the picker's mark is tested on (contracts imageFitEdges)", () => {
    // On the server nothing is credited: ComfyUI's own memory (creditedBytes) comes back when the
    // handoff asks it to free (POST /free), and a chat model's (freeableBytes) when it leaves; the
    // reading after that decides.
    it.each(imageFitEdges)("$name: $verdict", async ({ estimateBytes, freeBytes, creditedBytes, freeableBytes = 0, verdict }) => {
      let unloaded = false;
      const f: Awaited<ReturnType<typeof fixture>> = await fixture({ requiredBytes: estimateBytes, waitMs: 30, pollMs: 1, onModelUnloaded: () => { unloaded = true; },
        readGpu: async () => ({ freeBytes: freeBytes + (unloaded ? freeableBytes : 0) + (f.calls.includes("/free") ? creditedBytes : 0), holders: "ollama", tenants: [] }) });
      f.ollamaLists(freeableBytes > 0 ? ["app-chat"] : []);
      f.configure({ resident: creditedBytes }); // ComfyUI's own memory, read from its stats
      const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
      const answer = f.events.at(-1)?.errorKind === "wont-fit" ? "refuse" : f.ollamaPosts.length > 0 ? "frees" : "fits";
      expect(answer).toBe(verdict);
      if (verdict !== "refuse") expect(f.events.at(-1)?.state).toBe("done");
    });
  });
  describe("one thing in memory, against the preset's own need (size.bytes)", () => {
    const gib = 1024 ** 3;
    const { size } = resolveChoice(DEFAULT_CHOICE);
    it("a small chat model leaves too, though the image would fit beside it (owner ruling 2026-11-13)", async () => {
      const f = await fixture({ requiredBytes: undefined, readGpu: async () => ({ freeBytes: size.bytes, holders: "ollama", tenants: [chat(3 * gib)] }) });
      f.files({ flux: true }); // Klein's files listed: the default stays Klein, at Klein's need
      f.ollamaLists(["app-chat"]);
      const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
      expect(f.events.at(-1)?.state).toBe("done");
      expect(f.ollamaPosts).toEqual([{ model: "app-chat", keep_alive: 0 }]);
    });
    it("a large chat model is unloaded first: a byte short of the need swaps, then the image is made", async () => {
      let unloaded = false;
      const f = await fixture({ requiredBytes: undefined, onModelUnloaded: () => { unloaded = true; },
        readGpu: async () => unloaded ? { freeBytes: size.bytes + 11 * gib, holders: "", tenants: [] } : { freeBytes: size.bytes - 1, holders: "ollama", tenants: [chat(11 * gib)] } });
      f.files({ flux: true });
      f.ollamaLists(["app-chat"]);
      const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
      expect(f.ollamaPosts).toEqual([{ model: "app-chat", keep_alive: 0 }]);
      expect(f.events.at(-1)?.state).toBe("done");
    });
    it("send, image, send again: the image unloads the chat model and the second send loads it and answers", async () => {
      const fake = await startFakeOllama({ scenario: "threads", options: { firstTokenDelayMs: 0, tokenDelayMs: 0 } });
      instances.push({ close: () => fake.close() });
      const MODEL = "qwen3.5:9b";
      const pushes: ModelLoad[] = [];
      const loader = createModelLoader({ baseUrl: () => fake.url, push: (load) => pushes.push(load), listLoaded: (url) => listLoaded(url),
        fit: async (_model, numCtx) => ({ verdict: "fits", numCtx }) as FitReport });
      const send = async (prompt: string) => {
        const turn = loader.reserve(MODEL);
        await turn.admit(16384);
        const response = await fetch(`${fake.url}/api/chat`, { method: "POST", body: JSON.stringify({ model: MODEL, options: { num_ctx: 16384 }, messages: [{ role: "user", content: prompt }], stream: true }) });
        const text = await response.text();
        turn.firstToken(); turn.end();
        return text.split("\n").filter(Boolean).map((line) => (JSON.parse(line) as { message?: { content?: string } }).message?.content ?? "").join("");
      };
      expect(await send("first")).not.toBe("");
      expect(loader.appLoadedModels()).toEqual([MODEL]);
      // The GPU as the fake Ollama holds it: with the chat model resident the image does not fit
      const resident = () => fake.state().loaded.length > 0;
      const f = await fixture({ requiredBytes: undefined, replying: () => loader.replying(),
        onModelUnloaded: (model) => loader.unloaded(model),
        readGpu: async () => ({ freeBytes: resident() ? size.bytes - gib : size.bytes + 6 * gib, holders: "ollama", tenants: resident() ? [chat(7 * gib)] : [] }) }, fake.url);
      // services.ts gives the loader and the memory owner one record
      f.memory.loaded.loaded(MODEL, 16384);
      f.files({ flux: true });
      const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
      expect(f.events.at(-1)?.state).toBe("done");
      expect(f.ollamaPosts).toEqual([{ model: MODEL, keep_alive: 0 }]);
      expect(fake.state().loaded).toEqual([]);
      expect(loader.appLoadedModels()).toEqual([]);
      const loadsBefore = fake.state().loads.length;
      const pushed = pushes.length;
      expect(await send("second")).not.toBe("");
      expect(fake.state().loads.length, "the second send loads the model again").toBe(loadsBefore + 1);
      expect(pushes.slice(pushed).map((p) => p.state)).toEqual(["loading", "ready"]);
      expect(loader.appLoadedModels()).toEqual([MODEL]);
    });
    /**
     * The owner's restart: the chat model stayed in Ollama, so the app's loader never loaded it.
     * `turns` chat turns of this app run on it, then an image needs its memory; with `open` one more
     * turn is still replying on it when the image asks.
     */
    async function warmModel(turns: number, open = false, holdsOne = true, otherRunner = false) {
      const fake = await startFakeOllama({ scenario: "threads", options: { firstTokenDelayMs: 0, tokenDelayMs: 0, vramCapBytes: otherRunner ? 2 * gib : 0 } });
      instances.push({ close: () => fake.close() });
      const MODEL = "qwen3.5:9b";
      // Resident before the app's first read: another load put it there.
      await (await fetch(`${fake.url}/api/generate`, { method: "POST", body: JSON.stringify({ model: MODEL, prompt: "", stream: false, options: { num_ctx: 16384 } }) })).text();
      expect(fake.state().loaded.map((l) => l.name)).toEqual([MODEL]);
      const loader = createModelLoader({ baseUrl: () => fake.url, push: () => {}, listLoaded: (url) => listLoaded(url),
        fit: async (_model, numCtx) => ({ verdict: "fits", numCtx }) as FitReport });
      for (let i = 0; i < turns; i++) {
        const turn = loader.reserve(MODEL);
        await turn.admit(16384);
        const response = await fetch(`${fake.url}/api/chat`, { method: "POST", body: JSON.stringify({ model: MODEL, options: { num_ctx: 16384 }, messages: [{ role: "user", content: "hi" }], stream: true }) });
        await response.text();
        turn.firstToken(); turn.end();
      }
      // decision 2026-11-17: a turn on a model someone else loaded leaves it theirs
      expect(loader.appLoadedModels(), "warm: the loader never loaded it").toEqual([]);
      const running = open ? loader.reserve(MODEL) : undefined;
      await running?.admit(16384);
      const runners = otherRunner ? [chat(2.5 * gib), { ...chat(9 * gib), pid: 9 }] : [chat(7 * gib)];
      const resident = () => fake.state().loaded.length > 0;
      const f = await fixture({ requiredBytes: undefined, replying: () => loader.replying(), holdsOne,
        onModelUnloaded: (model) => loader.unloaded(model),
        readGpu: async () => ({ freeBytes: resident() ? size.bytes - gib : size.bytes + 6 * gib, holders: "ollama", tenants: resident() ? runners : [] }) }, fake.url);
      f.files({ flux: true });
      const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
      running?.end();
      return { f, fake, loader, MODEL };
    }
    it("a model warm before the app started, one chat turn on it, then an image: the image unloads it and is made", async () => {
      const { f, fake, loader, MODEL } = await warmModel(1);
      expect(f.events.at(-1)?.state).toBe("done");
      expect(f.ollamaPosts).toEqual([{ model: MODEL, keep_alive: 0 }]);
      expect(fake.state().loaded).toEqual([]);
      expect(loader.replying()).toEqual([]);
    });
    it("the same warm model with no turn of this app, in the app's own Ollama: asked to leave all the same (WIN-MEM-01)", async () => {
      const { f, fake, MODEL } = await warmModel(0);
      expect(f.events.at(-1)?.state).toBe("done");
      expect(f.ollamaPosts).toEqual([{ model: MODEL, keep_alive: 0 }]);
      expect(fake.state().loaded).toEqual([]);
    });
    it("a warm model in an Ollama the person runs, used for a turn of this app: another program's, so it stays and the refusal names it", async () => {
      const { f, fake, MODEL } = await warmModel(1, false, false);
      expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
      expect(f.events.at(-1)?.message).toContain("a chat model this app did not load holds 7.0 GiB");
      expect(f.ollamaPosts, "nothing unloaded").toEqual([]);
      expect(fake.state().loaded.map((l) => l.name)).toEqual([MODEL]);
    });
    it("with two runners a refusal uses the replying model's own /api/ps bytes, never a larger runner's", async () => {
      const { f, MODEL } = await warmModel(0, true, false, true);
      expect(f.events.at(-1)?.message).toContain(`this app's chat model ${MODEL} still holds 2.0 GiB`);
      expect(f.ollamaPosts).toEqual([]);
    });
    it("a reply still running on the warm model: never asked to leave, and the refusal names it", async () => {
      const { f, fake, MODEL } = await warmModel(0, true);
      expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
      expect(f.events.at(-1)?.message).toContain(`this app's chat model ${MODEL} still holds 7.0 GiB`);
      expect(f.ollamaPosts, "nothing unloaded").toEqual([]);
      expect(fake.state().loaded.map((l) => l.name)).toEqual([MODEL]);
    });
  });
  it("with no reader injected, the fit runs the nvidia-smi it is given (the e2e stack's fake), not the real one", async () => {
    const asked: string[] = [];
    const runNvidiaSmi = async (args: readonly string[]) => {
      asked.push(args[0] ?? "");
      return args[0]?.startsWith("--query-gpu") ? "16303, 4000, 12303\n" : "2101, /usr/local/bin/whisper-server, 2150\n";
    };
    const f = await fixture({ readGpu: undefined, runNvidiaSmi });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("done");
    expect(asked.some((a) => a.startsWith("--query-gpu"))).toBe(true);
  });
  it("a cancel ends the swap's wait at once", async () => {
    const f = await fixture({ waitMs: 60_000, pollMs: 20, readGpu: async () => ({ freeBytes: 5000, holders: "ollama", tenants: [] }) });
    f.ollamaLists(["app-chat"]); f.stickyChat(["app-chat"]); // its runner never exits: the wait runs to its bound
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.ollamaPosts).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const at = Date.now();
    expect(f.module.cancel(jobId)).toEqual({ cancelled: true }); await f.module.wait(jobId);
    expect(Date.now() - at).toBeLessThan(1000);
    expect(f.events.at(-1)?.state).toBe("cancelled");
  });
  it("cancels a queued image without interrupting Comfy", async () => {
    const f = await fixture(); const release = await f.lease.acquire("chat");
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    expect(f.module.cancel(jobId)).toEqual({ cancelled: true }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("cancelled"); expect(f.calls).not.toContain("/interrupt");
    expect(f.lease.status().waiting).toEqual([]); release();
  });
  // council climb-025 Q16: "try again when you are ready" sat beside the card's own Try again
  it("a cancelled picture says what cancelled it when that is known, and gives no advice", async () => {
    const f = await fixture(); const release = await f.lease.acquire("chat");
    const cancelled = await f.module.generate({ prompt: "a tree" });
    f.module.cancel(cancelled.jobId); await f.module.wait(cancelled.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "cancelled", message: "The image was cancelled." });
    const closing = await f.module.generate({ prompt: "a ship" });
    const closed = f.module.close(); release(); await closed; await f.module.wait(closing.jobId);
    expect(f.events.at(-1)).toMatchObject({ jobId: closing.jobId, state: "cancelled", message: "The image was cancelled when Gates Local closed." });
  });
  it("interrupts its running job and releases the lease", async () => {
    const f = await fixture(); f.configure({ hold: true });
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId); await f.module.wait(jobId);
    expect(f.calls).toContain("/interrupt"); expect(f.events.at(-1)?.state).toBe("cancelled"); expect(f.lease.status().holder).toBeNull();
    expect(f.module.current().state).toBe("ready");
  });
  it("releases on Comfy death and reports error; refuses absent checkpoints before submit", async () => {
    const f = await fixture(); f.configure({ die: true });
    const first = await f.module.generate({ prompt: "a tree" }); await f.module.wait(first.jobId);
    expect(f.events.at(-1)?.state).toBe("error"); expect(f.module.current().state).toBe("error"); expect(f.lease.status().holder).toBeNull();
    expect(f.events.at(-1)).toMatchObject({ errorKind: "image-disconnected", message: expect.stringContaining("ComfyUI disconnected") });
    expect(f.module.current().detail).toMatch(/offline/);
    expect(f.module.current().detail).not.toMatch(/may still be running/); expect(f.module.current().owner).toBe("none");
    f.configure({ die: false, answering: true, missingModel: true }); const second = await f.module.generate({ prompt: "a tree" }); await f.module.wait(second.jobId);
    // no preset's files at all: the card names the first default's first file
    // Council climb-025 Q16: the card's line is plain words; the file and its folder are its details
    expect(f.events.at(-1)).toMatchObject({ errorKind: "image-model", message: "The picture model isn't installed.", detail: expect.stringMatching(/^flux-2-klein-4b-fp8\.safetensors belongs in .*diffusion_models/) });
    expect(f.module.current().detail).toMatch(/flux-2-klein-4b-fp8.*install/i);
  });
  it("uses the idle timer after an app-owned job", async () => {
    const f = await fixture(); f.configure({ answering: false });
    vi.useFakeTimers(); const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    await vi.advanceTimersByTimeAsync(21); expect(f.calls).toContain("stop");
  });
  it("keeps the active image busy when another queued image is cancelled", async () => {
    const f = await fixture(); f.configure({ hold: true });
    const active = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    const queued = await f.module.generate({ prompt: "a tree" }); f.module.cancel(queued.jobId); await f.module.wait(queued.jobId);
    expect((await f.module.status()).state).toBe("busy");
    f.module.cancel(active.jobId); await f.module.wait(active.jobId);
  });
  it("a queued image that runs out its wait while another image runs leaves the engine busy", async () => {
    const f = await fixture({ queueTimeoutMs: 50 }); f.configure({ hold: true });
    const active = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    const queued = await f.module.generate({ prompt: "a tree" }); await f.module.wait(queued.jobId);
    expect(f.events.find((e) => e.jobId === queued.jobId && e.state === "error")?.errorKind).toBe("timeout");
    expect(f.module.current().state).toBe("busy");
    f.module.cancel(active.jobId); await f.module.wait(active.jobId);
  });
  it("image generation turned off while an image runs: the status says off at once", async () => {
    const f = await fixture(); f.configure({ hold: true });
    const active = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.configure({ enabled: false });
    expect((await f.module.status()).state).toBe("off");
    f.module.cancel(active.jobId); await f.module.wait(active.jobId);
  });
  it("rechecks MainPID after the idle queue read", async () => {
    const f = await fixture(); f.configure({ answering: false });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    f.configure({ swapPidOnQueue: true }); await f.module.stopIdle(); expect(f.calls).not.toContain("stop");
  });
  it("remeasures the room after Comfy starts, before submitting an image", async () => {
    const f = await fixture(); f.configure({ answering: false, freeAfterStart: 0 });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("error"); expect(f.calls).not.toContain("/prompt");
  });

  it.each(["unit-pid", "system-stats", "unknown-pid"])("a second image of the same setup on a warm ComfyUI runs at once: nothing measured, nothing freed (%s)", async (source) => {
    const gib = 1024 ** 3;
    let free = 10 * gib;
    // unknown-pid: the unit has no MainPID; a stray pid-0 row of 1 byte must not stand in for ComfyUI's /system_stats reservation.
    const f = await fixture({ requiredBytes: 9 * gib, ...(source === "unknown-pid" ? { readGpu: async () => ({ freeBytes: free, holders: "ComfyUI", tenants: [{ pid: 0, usedBytes: 1 }] }) } : {}) });
    f.configure({ freeBytes: 10 * gib });
    if (source === "system-stats") f.configure({ comfyUrl: "http://localhost:8188" });
    if (source === "unknown-pid") f.configure({ pid: 0 });
    const first = await f.module.generate({ prompt: "a tree" }); await f.module.wait(first.jobId);
    expect(f.events.at(-1)?.state).toBe("done");
    free = 2.5 * gib; f.configure({ freeBytes: 2.5 * gib, resident: 7.9 * gib });
    const frees = f.calls.filter((c) => c === "/free").length;
    const second = await f.module.generate({ prompt: "a tree" }); await f.module.wait(second.jobId);
    expect(f.events.at(-1)?.state).toBe("done");
    expect(f.calls.filter((c) => c === "/free").length, "the engine holds this setup: not asked to free").toBe(frees);
    expect(f.calls).not.toContain("/api/generate"); expect(f.ollamaPosts).toEqual([]);
  });

  it("nothing is credited to ComfyUI's MainPID: what its /free gives back is measured", async () => {
    const f: Awaited<ReturnType<typeof fixture>> = await fixture({ readGpu: async () => ({ freeBytes: f.calls.includes("/free") ? 10_400 : 2500, holders: "ComfyUI; whisper",
      tenants: [{ pid: 42, usedBytes: 3900 }, { pid: 42, usedBytes: 4000 }, { pid: 99, usedBytes: 100_000 }] }) });
    f.configure({ resident: 0 });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("done"); expect(f.calls).not.toContain("/api/generate");
    expect(f.calls.indexOf("/free")).toBeLessThan(f.calls.indexOf("/prompt"));
  });

  it("never credits another GPU holder to Comfy's MainPID", async () => {
    const f = await fixture({ readGpu: async () => ({ freeBytes: 1000, holders: "ComfyUI; whisper", tenants: [{ pid: 42, usedBytes: 1000 }, { pid: 99, usedBytes: 100_000 }] }) });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("error"); expect(f.calls).not.toContain("/prompt");
  });

  it("a cold healthy Comfy needs the full estimate and reports GiB with raw fit fields", async () => {
    const gib = 1024 ** 3;
    const f = await fixture({ requiredBytes: 9 * gib });
    f.configure({ freeBytes: 2.4 * gib, resident: 0 });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
    expect(f.module.current().detail).toContain("needs 9.0 GiB, 2.4 GiB free, 6.6 GiB short");
    expect(f.calls).not.toContain("/prompt");
    const error = imageFitError(9 * gib, 2.4 * gib, "whisper; ComfyUI");
    expect(error).toMatchObject({ code: "wont-fit", needBytes: 9 * gib, freeBytes: 2.4 * gib, shortfallBytes: 6.6 * gib, holders: "whisper; ComfyUI" });
    expect(error.message, "nothing is credited: the reading after the handoff is the free memory").not.toContain("credited");
  });

  it.each(["active", "activating", "deactivating", "reloading"])("generate waits for an external %s unit and never adopts it", async (activeState) => {
    const f = await fixture({ startupTimeoutMs: 0 });
    f.configure({ answering: false, activeOverride: activeState === "active", activeState });
    const discovered = await f.module.status();
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-missing" });
    expect(f.module.current().detail).toContain("startup timeout");
    expect(discovered).toMatchObject({ state: "starting", owner: "external" });
    await f.module.stopIdle(); expect(f.calls).not.toContain("start"); expect(f.calls).not.toContain("stop");
  });

  it("a stopped picture the engine on this card has not let go of keeps the card: a chat gets it only once the prompt has left the engine's queue", async () => {
    // The engine may still be loading the picture's files: a chat that got the card now would
    // measure and load beside it.
    const f = await fixture(); f.configure({ hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId);
    let chat: (() => void) | undefined;
    const claimed = f.lease.acquire("chat").then((release) => { chat = release; });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(f.lease.status().holder).toBe("image");
    // past the 30 s a Stop waits, and well past it
    await vi.advanceTimersByTimeAsync(60_001);
    const then = { holder: f.lease.status().holder, chat: chat !== undefined, status: f.module.current(), last: f.events.at(-1), stops: f.calls.filter((c) => c === "stop").length };
    // the engine lets go (a failed case ends here too, so nothing is left running)
    f.configure({ stuck: false }); await vi.advanceTimersByTimeAsync(12_000); await f.module.wait(jobId); await claimed;
    expect(then.holder, "who holds the card while the prompt is still in the engine's queue").toBe("image");
    expect(then.chat, "a chat was given the card beside the stuck picture").toBe(false);
    expect(then.status).toMatchObject({ state: "busy", detail: expect.stringMatching(/has not stopped the picture yet/) });
    expect(then.last).toMatchObject({ jobId, state: "running", phase: "stopping" });
    expect(then.stops, "nothing is stopped while it waits").toBe(0);
    // once the prompt has left: the picture is cancelled, the engine is ready, and the chat has the card
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "cancelled" });
    expect(f.module.current()).toMatchObject({ state: "ready" });
    expect(f.module.current().detail).toBeUndefined();
    expect(f.lease.status()).toMatchObject({ holder: "chat", holders: 1 });
    chat?.();
  });

  it("a stuck picture on an engine the app started: after the hold limit the app stops that engine, and the card is free", async () => {
    const f = await fixture(); f.configure({ answering: false, hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    expect(f.calls).toContain("start");
    f.module.cancel(jobId);
    await vi.advanceTimersByTimeAsync(30_000 + STUCK_HOLD_MS - 1_000);
    expect(f.lease.status().holder).toBe("image");
    expect(f.calls).not.toContain("stop");
    await vi.advanceTimersByTimeAsync(2_000); await f.module.wait(jobId);
    expect(f.calls.filter((c) => c === "stop")).toHaveLength(1);
    expect(f.lease.status().holder).toBeNull();
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "cancelled" });
    expect(f.module.current()).toMatchObject({ state: "stopped", owner: "none" });
    // the next picture starts the engine again and runs
    f.configure({ hold: false, stuck: false });
    const next = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(1_000); await f.module.wait(next.jobId);
    expect(f.events.at(-1), f.events.at(-1)?.message).toMatchObject({ jobId: next.jobId, state: "done" });
    expect(f.calls.filter((c) => c === "start")).toHaveLength(2);
  });

  it("a stuck picture on an engine the app did not start: that engine is never stopped, and after the hold limit the card is given back with the warning", async () => {
    const f = await fixture(); f.configure({ hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId);
    await vi.advanceTimersByTimeAsync(30_000 + STUCK_HOLD_MS - 1_000);
    expect(f.lease.status().holder).toBe("image");
    await vi.advanceTimersByTimeAsync(2_000); await f.module.wait(jobId);
    expect(f.lease.status().holder).toBeNull();
    expect(f.calls).not.toContain("stop"); expect(f.calls).not.toContain("start");
    expect(f.module.current()).toMatchObject({ state: "error", owner: "external", detail: expect.stringMatching(/may still be running/) });
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "cancelled" });
    // the next picture is refused in its own words while that prompt is still there
    const next = await f.module.generate({ prompt: "a tree" }); await f.module.wait(next.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-busy" });
    expect(f.module.current().detail).toContain("earlier image from this app");
    expect(f.calls).not.toContain("stop");
  });

  it("a stuck picture whose engine goes away gives the card back then, before the hold limit", async () => {
    const f = await fixture(); f.configure({ hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(f.lease.status().holder).toBe("image");
    // the person closes that ComfyUI
    f.configure({ answering: false, activeState: "inactive" });
    await vi.advanceTimersByTimeAsync(5_000); await f.module.wait(jobId);
    expect(f.lease.status().holder).toBeNull();
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "cancelled" });
    expect(f.module.current()).toMatchObject({ state: "stopped" });
    expect(f.calls).not.toContain("stop");
  });

  it("closing the app does not wait out a stuck picture: the hold ends at once and an engine the app started is stopped", async () => {
    const f = await fixture(); f.configure({ answering: false, hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(f.lease.status().holder).toBe("image");
    const closed = f.module.close();
    await vi.advanceTimersByTimeAsync(100); await closed;
    expect(f.lease.status().holder).toBeNull();
    expect(f.calls.filter((c) => c === "stop")).toHaveLength(1);
  });

  it("a test's address (GATES_LOCAL_COMFY_URL) with none in Settings: used, and comfyui.service is never inspected or started", async () => {
    const f = await fixture({ defaultUrl: "http://127.0.0.1:1" }); f.configure({ answering: false, activeState: "inactive" });
    expect((await f.module.status()).baseUrl).toBe("http://127.0.0.1:1");
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).not.toBe("done");
    expect(f.calls.filter((c) => c === "inspect" || c === "start" || c === "stop")).toEqual([]);
  });

  it("skips local GPU fit and service management for a remote Comfy", async () => {
    const f = await fixture(); f.configure({ comfyUrl: "http://remote-comfy:8188", gpuError: true });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("done"); expect(f.measurements()).toBe(0);
    expect(f.calls).not.toContain("/api/generate"); expect(f.calls).not.toContain("inspect");
  });

  it.each(["127.0.0.1", "localhost", "[::1]"])("skips VRAM fit for a CPU-only loopback Comfy at %s", async (host) => {
    const f = await fixture(); f.configure({ comfyUrl: `http://${host}:8188`, cpu: true, gpuError: true });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("done"); expect(f.measurements()).toBe(0);
    expect(f.calls).not.toContain("/api/generate"); expect(f.calls).not.toContain("inspect");
  });

  it("still refuses an unreadable loopback GPU without submitting or unloading", async () => {
    const f = await fixture(); f.configure({ gpuError: true });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-fit" });
    expect(f.calls).not.toContain("/prompt"); expect(f.calls).not.toContain("/api/generate");
  });

  it("a ComfyUI address that cannot be read is not the app's: its memory is freed only with a click (decision 2026-11-17)", async () => {
    const f = await fixture(); f.configure({ comfyUrl: "http://someone:secret@127.0.0.1:8188" });
    expect(await f.module.ours?.()).toBe(false);
    f.configure({ comfyUrl: "http://127.0.0.1:8188" });
    expect(await f.module.ours?.(), "a readable address the app did not start is not the app's either").toBe(false);
  });

  it("a ComfyUI the app started, replaced by another process at the same address, is no longer the app's", async () => {
    const f = await fixture(); f.configure({ answering: false });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.calls).toContain("start");
    expect(await f.module.ours?.(), "the one it started").toBe(true);
    f.configure({ pid: 99 });
    expect(await f.module.ours?.(), "another process now answers there").toBe(false);
  });

  it("re-arms idle stop after a transient queue failure", async () => {
    const f = await fixture(); f.configure({ answering: false }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    f.configure({ queueErrors: 1 });
    await vi.advanceTimersByTimeAsync(21); expect(f.module.current().detail).toMatch(/idle stop failed/);
    await vi.advanceTimersByTimeAsync(21); expect(f.calls).toContain("stop");
  });

  it("starts the job timeout after chat grants the lease", async () => {
    const f = await fixture({ jobTimeoutMs: 600_000 }); vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const timer = new AbortController(); setTimeout(() => timer.abort(new DOMException("Timed out", "TimeoutError")), ms); return timer.signal;
    });
    const release = await f.lease.acquire("chat");
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(600_001);
    const waiting = f.lease.status().waiting;
    release(); await f.module.wait(jobId);
    expect(waiting).toEqual(["image"]); expect(f.events.at(-1)?.state).toBe("done");
  });

  it("times out a running image only after its full lease budget", async () => {
    const f = await fixture(); f.configure({ hold: true }); vi.useFakeTimers();
    const release = await f.lease.acquire("chat");
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(600_001);
    const grantedAt = Date.now(); release();
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    await vi.advanceTimersByTimeAsync(grantedAt + 599_999 - Date.now());
    expect(f.lease.status().holder).toBe("image");
    await vi.advanceTimersByTimeAsync(101);
    const terminal = f.events.at(-1), holder = f.lease.status().holder;
    if (holder) { f.module.cancel(jobId); await vi.advanceTimersByTimeAsync(200); }
    await f.module.wait(jobId);
    expect(terminal).toMatchObject({ state: "error", errorKind: "timeout" });
    expect(holder).toBeNull();
  });

  it("a ComfyUI whose MainPID has no measured GPU row: nothing is credited; /free gives its weights back and the new reading admits", async () => {
    const gib = 1024 ** 3;
    // What /free gave back shows in every reading after it.
    const f: Awaited<ReturnType<typeof fixture>> = await fixture({ requiredBytes: 9 * gib, readGpu: async () => ({ freeBytes: f.calls.includes("/free") ? 10.4 * gib : 2.5 * gib, holders: "ComfyUI ([N/A])", tenants: [{ pid: 42 }] }) });
    f.configure({ resident: 7.9 * gib });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe("done"); expect(f.ollamaPosts).toEqual([]);
    expect(f.calls.filter((c) => c === "/free")).toHaveLength(1);
  });

  it.each(["0.0.0.0", "127.0.0.2", "[::ffff:127.0.0.1]", "192.168.1.20", "mybox", "localhost.", "mybox.", "[::ffff:192.168.1.20]", "mybox.home.arpa", "no-such-name"])("runs the VRAM fit for a ComfyUI on this machine at %s", async (host) => {
    const f = await fixture();
    f.configure({ comfyUrl: `http://${host}:8188`, gpuError: true });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-fit" });
    expect(f.measurements()).toBeGreaterThan(0); expect(f.calls).not.toContain("/prompt");
  });

  it("names local and remote hosts by address, resolving names", async () => {
    const own = ["192.168.1.20", "fe80::1"];
    const local = ["localhost", "a.localhost", "localhost.", "127.0.0.1", "127.9.9.9", "0.0.0.0", "[::]", "[::1]", "[::ffff:127.0.0.1]", "[::ffff:192.168.1.20]",
      "192.168.1.20", "[fe80::1]", "MyBox", "mybox.", "mybox.home.arpa", "split-name", "no-such-name"];
    const remote = ["192.168.1.21", "remote-comfy", "remote-comfy.", "10.0.0.5", "[::ffff:10.0.0.5]", "[2001:db8::1]", "128.0.0.1", "elsewhere"];
    for (const h of local) expect(await isLocalHost(configHostname(h), own, fakeLookup), h).toBe(true);
    for (const h of remote) expect(await isLocalHost(configHostname(h), own, fakeLookup), h).toBe(false);
  });

  it("resolves an absolute name with its trailing dot, as the HTTP request will", async () => {
    // ndots:5 with a search suffix: the absolute name is this machine, the relative one is a remote host.
    const asked: string[] = [];
    const resolver = async (name: string) => {
      asked.push(name);
      return name === "comfy.home.arpa." ? ["127.0.0.1"] : ["10.0.0.5"];
    };
    expect(await isLocalHost(configHostname("comfy.home.arpa."), ["192.168.1.20"], resolver)).toBe(true);
    expect(asked).toEqual(["comfy.home.arpa."]);
  });

  it.each(["cancel", "timeout"])("a DNS lookup that never answers ends on %s and frees the GPU lease", async (end) => {
    const f = await fixture({ lookupHost: () => new Promise<never>(() => {}), ...end === "timeout" ? { jobTimeoutMs: 10 } : {} });
    f.configure({ comfyUrl: "http://slow-dns:8188" });
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.lease.status().holder).toBe("image"));
    if (end === "cancel") f.module.cancel(jobId);
    await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject(end === "cancel" ? { state: "cancelled" } : { state: "error", errorKind: "timeout" });
    expect(f.lease.status().holder).toBeNull();
    expect(f.measurements()).toBe(0);
  });

  it.each(["done", "error"])("leaves no job timer behind after a %s job on an external Comfy", async (end) => {
    const f = await fixture(); vi.useFakeTimers();
    if (end === "error") f.configure({ missingModel: true });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)?.state).toBe(end); expect(vi.getTimerCount()).toBe(0);
  });

  it("remembers its own prompt stuck past the cancel deadline: refuses in its own words, and idle stop still stops the app's ComfyUI", async () => {
    // an engine that draws on the processor holds nothing on the card: its claim is not kept for a stuck prompt
    const f = await fixture(); f.configure({ answering: false, hold: true, stuck: true, cpu: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId);
    await vi.advanceTimersByTimeAsync(30_000); await f.module.wait(jobId);
    expect(f.module.current()).toMatchObject({ owner: "app", detail: expect.stringMatching(/may still be running/) });
    const next = await f.module.generate({ prompt: "a tree" }); await f.module.wait(next.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-busy" });
    expect(f.module.current().detail).toContain("earlier image from this app");
    await f.module.stopIdle();
    expect(f.calls).toContain("stop"); expect(f.module.current()).toMatchObject({ state: "stopped", owner: "none" });
  });

  it("keeps the app's own stuck prompt when another address's prompt also gets stuck, so idle stop still stops the app's ComfyUI", async () => {
    // both engines hold nothing on this card (one draws on the processor, one is another computer's)
    const f = await fixture(); f.configure({ answering: false, hold: true, stuck: true, cpu: true }); vi.useFakeTimers();
    const first = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(first.jobId); await vi.advanceTimersByTimeAsync(30_000); await f.module.wait(first.jobId);
    expect(f.calls).toContain("start");
    f.configure({ comfyUrl: "http://remote-comfy:8188" });
    const second = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.jobId === second.jobId && e.progress === 0.5)).toBe(true));
    f.module.cancel(second.jobId); await vi.advanceTimersByTimeAsync(30_000); await f.module.wait(second.jobId);
    expect(f.module.current().detail).toMatch(/may still be running/);
    await f.module.stopIdle();
    expect(f.calls).toContain("stop");
  });

  it("a reclaim cancelled after its first inspection never starts the idle read and gives the image claim back at once (R5-05)", async () => {
    let up = false;
    let cancel: AbortController | undefined;
    const unit = () => ({ present: true, active: up, activeState: up ? "active" : "inactive", pid: 42 });
    let f!: Awaited<ReturnType<typeof fixture>>;
    f = await fixture({ service: {
      // When armed, the abort lands after this inspection has resolved and before stopIdle's next statement runs.
      inspect: () => {
        const read = Promise.resolve(unit());
        const c = cancel; cancel = undefined;
        if (c) queueMicrotask(() => void read.then(() => c.abort(new Error("reclaim cancelled"))));
        return read;
      },
      start: async () => { up = true; f.configure({ answering: true }); },
      stop: async () => { f.calls.push("stop"); up = false; f.configure({ answering: false }); },
    } });
    f.configure({ answering: false });
    // ComfyUI coming up, and the unset choice settling to the files it lists, each send every window
    // the presets: those reads are done before the reclaim's calls are counted
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    await f.presetsSent(2);
    expect(f.module.current().owner).toBe("app");
    const before = f.calls.length;
    cancel = new AbortController();
    const signal = cancel.signal;
    await expect(f.module.stopIdle(signal)).rejects.toThrow("reclaim cancelled");
    expect(signal.aborted).toBe(true);
    expect(f.calls.slice(before)).toEqual([]);
    expect(f.lease.status()).toEqual({ holder: null, holders: 0, waiting: [] });
    expect(f.module.current().owner).toBe("app");
  });

  it("clears and unrefs the job timer once the image bytes are fetched, before the PNG is written", async () => {
    const f = await fixture({ jobTimeoutMs: 600_000 }); vi.useFakeTimers();
    const timers = vi.spyOn(globalThis, "setTimeout");
    const original = (await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises")).writeFile;
    let duringWrite: { timers: number; jobTimerRef: boolean | undefined } | undefined;
    const writer = vi.spyOn(files, "writeFile").mockImplementation(async (...args) => {
      const job = timers.mock.results[timers.mock.calls.findIndex((call) => call[1] === 600_000)]?.value as NodeJS.Timeout | undefined;
      if (String(args[0]).endsWith(".pending")) duringWrite = { timers: vi.getTimerCount(), jobTimerRef: job?.hasRef() };
      await original(...args);
    });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId); writer.mockRestore();
    expect(f.events.at(-1)?.state).toBe("done"); expect(duringWrite).toEqual({ timers: 0, jobTimerRef: false });
  });

  it("finishes the PNG and thread attachment when cancel arrives after fetching the bytes", async () => {
    const f = await fixture(); const thread = f.store.createThread({});
    const original = (await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises")).writeFile;
    let cancelResult: { cancelled: boolean } | undefined;
    const writer = vi.spyOn(files, "writeFile").mockImplementation(async (...args) => {
      await original(...args);
      if (String(args[0]).endsWith(".pending")) cancelResult = f.module.cancel(path.basename(String(args[0]), ".pending"));
    });
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(jobId); writer.mockRestore();
    expect(cancelResult).toEqual({ cancelled: false }); expect(f.events.at(-1)?.state).toBe("done");
    expect(await readFile(path.join(f.dataDir, "images", `${jobId}.png`))).toEqual(png);
    expect(await readdir(path.join(f.dataDir, "images"))).toEqual([`${jobId}.png`]);
    expect(f.store.getThread(thread.id).messages[0]?.images).toEqual([`images/${jobId}.png`]);
  });
});

const comfyFile = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../test/comfy/${name}`, import.meta.url), "utf8"));
const presetIds = async (f: Awaited<ReturnType<typeof fixture>>) => (await f.module.presets()).presets.map((p) => p.id);
/** The Ollama runner's row as nvidia-smi lists it, holding a chat model. */
const chat = (usedBytes: number) => ({ pid: 8, label: "ollama", role: "ollama", usedBytes });

/** One unset send; the choice its card ran, and every word the job said. */
async function run(f: Awaited<ReturnType<typeof fixture>>) {
  const job = await f.module.generate({ prompt: "a tree" }); await f.module.wait(job.jobId);
  return { last: f.events.at(-1), said: f.events.map((e) => e.message ?? "").join(" ") };
}

describe("image presets (fake ComfyUI file lists)", () => {
  const ids = presetIds;
  // a 16 GB card's style cells: the MOSS-Image ones run on the fixture's MOSS files, the rest need Klein's
  const cells16 = cellsFor("16").map((c) => c.id);
  const moss16 = cellsFor("16").filter((c) => c.family === "moss").map((c) => c.id);
  const general16 = { preset: "general--r2-2a-klein-compact8", width: 896, height: 896 };

  it("each preset's button name starts with a letter no other preset's does, so no cut makes two alike", async () => {
    const f = await fixture();
    f.files({ flux: true });
    const shorts = (await f.module.presets()).presets.map((p) => p.short ?? "");
    expect(shorts).toEqual(["Klein 4B", "Z-Image", "MOSS", "General", "Faces", "Heroes", "Retro pixel", "Sprites", "Backgrounds", "Icons", "Text", "Painterly"]);
    expect(new Set(shorts.map((s) => s.slice(0, 1).toLowerCase())).size).toBe(shorts.length);
  });

  it("lists only the presets whose every file ComfyUI reports, with estimated memory per size", async () => {
    const f = await fixture();
    const listed = await f.module.presets();
    expect(listed.presets.map((p) => p.id)).toEqual(["z-image-int8", "moss-image", ...moss16]);
    expect(moss16).toEqual(["portraits--moss-official25", "sprites--r2-1a-moss-official25", "backgrounds--r2-1b-moss-official25", "icons--r2-2a-moss-official25", "text-logos--moss-official25", "painterly--r2-2a-moss-official25"]);
    expect(listed.presets[1]).toMatchObject({ name: "MOSS-Image", family: "moss", measured: false });
    expect(listed.presets[1]!.sizes.map((s) => `${s.width}x${s.height}`)).toEqual(["1024x1024", "1024x768", "768x1024"]);
    expect(listed.presets[1]!.sizes[0]!.bytes).toBe(4 * 1024 ** 3);
    f.files({ noMoss: true });
    expect(await ids(f)).toEqual(["z-image-int8"]);
    f.configure({ missingModel: true });
    expect(await ids(f)).toEqual([]);
    f.configure({ missingModel: false }); f.files({ noMoss: false, flux: true });
    // the General group's tier setups, then the card level's style cells in the Defaults menu's order
    expect(await ids(f)).toEqual(["flux2-klein-4b", "z-image-int8", "moss-image", ...cells16]);
    expect(cells16.map((id) => id.split("--")[0])).toEqual(["general", "portraits", "characters", "pixel-art", "sprites", "backgrounds", "icons", "text-logos", "painterly"]);
    // Off is off: nothing is read from ComfyUI.
    f.configure({ enabled: false }); f.calls.length = 0;
    expect(await f.module.presets()).toMatchObject({ presets: [], current: { preset: { id: general16.preset } } });
    expect(f.calls).toEqual([]);
  });

  it("names what a send runs now: Settings' choice, else the default ComfyUI has, also before any file list", async () => {
    const f = await fixture();
    f.files({ noMoss: true });
    expect((await f.module.presets()).current).toMatchObject({ preset: { id: "z-image-int8", name: "Z-Image Turbo int8" }, width: 1024, height: 1024 });
    f.choose({ preset: "moss-image", width: 768, height: 1024 });
    // A choice ComfyUI cannot run today is still named: its card will say which file is missing.
    expect((await f.module.presets()).current).toMatchObject({ preset: { id: "moss-image" }, width: 768, height: 1024 });
    f.choose({ preset: "gone-in-a-later-build", width: 1, height: 1 });
    expect((await f.module.presets()).current).toMatchObject({ preset: { id: "z-image-int8" }, width: 1024, height: 1024 });
    // a choice saved by an older build that had SDXL Lightning names the default now
    f.choose({ preset: "sdxl-lightning", width: 768, height: 512 });
    expect((await f.module.presets()).current).toMatchObject({ preset: { id: "z-image-int8" }, width: 1024, height: 1024 });
    const fresh = await fixture();
    fresh.configure({ answering: false });
    expect(await fresh.module.presets()).toMatchObject({ presets: [], current: { preset: { id: general16.preset, name: "FLUX.2 Klein 4B general" }, width: 896, height: 896 } });
  });

  it("keeps ComfyUI's last file list while it is not running, also after a restart, and never starts it to read one", async () => {
    const f = await fixture();
    const first = await f.module.presets();
    expect(first.readAt).toEqual(expect.any(Number));
    f.configure({ answering: false }); f.calls.length = 0;
    expect(await f.module.presets()).toEqual(first);
    expect(f.calls).not.toContain("start");
    const restarted = await fixture({ dataDir: f.dataDir });
    restarted.configure({ answering: false });
    expect(await restarted.module.presets()).toEqual(first);
    const fresh = await fixture();
    fresh.configure({ answering: false });
    expect(await fresh.module.presets()).toMatchObject({ presets: [] });
    expect((await fresh.module.presets()).readAt).toBeUndefined();
  });

  it("Start ComfyUI starts the unit with no job, answers what it lists, and the idle stop still stops it", async () => {
    const f = await fixture();
    f.configure({ answering: false });
    expect((await f.module.presets()).readAt).toBeUndefined();
    const started = await f.handlers["image.start"]();
    expect(f.calls).toContain("start");
    expect(started.readAt).toEqual(expect.any(Number));
    expect(started.presets.map((p) => p.id)).toContain("moss-image");
    expect(f.module.current()).toMatchObject({ state: "ready", owner: "app" });
    await vi.waitFor(() => expect(f.calls).toContain("stop"));
    expect(f.module.current()).toMatchObject({ state: "stopped", owner: "none" });
  });

  it("the app's own engine, once installed, is what Start starts and the idle stop stops; an address in Settings still wins", async () => {
    const own = { installed: false, active: false, calls: [] as string[] };
    let f!: Awaited<ReturnType<typeof fixture>>;
    const address = "http://127.0.0.1:41234";
    f = await fixture({ own: {
      installed: () => own.installed, address: () => address,
      inspect: async () => ({ present: own.installed, active: own.active, activeState: own.active ? "active" : "inactive", pid: own.active ? 77 : 0 }),
      start: async () => { own.calls.push("start"); own.active = true; f.configure({ answering: true }); },
      stop: async () => { own.calls.push("stop"); own.active = false; f.configure({ answering: false }); },
      onExit: () => {},
    } });
    f.configure({ answering: false, present: false });
    await expect(f.module.start()).rejects.toThrow(IMAGES_UNSET);
    own.installed = true;
    expect(await f.module.status()).toMatchObject({ state: "stopped", baseUrl: address });
    await f.module.start();
    expect(own.calls).toEqual(["start"]);
    expect(f.calls).not.toContain("start");
    expect(f.module.current()).toMatchObject({ state: "ready", owner: "app", baseUrl: address });
    await vi.waitFor(() => expect(own.calls).toEqual(["start", "stop"]));
    expect(f.module.current()).toMatchObject({ state: "stopped", owner: "none", baseUrl: address });
    f.configure({ comfyUrl: "http://127.0.0.1:9999" });
    expect(await f.module.status()).toMatchObject({ state: "missing", baseUrl: "http://127.0.0.1:9999" });
    expect(own.calls).toEqual(["start", "stop"]);
  });

  it("the card's engine ends while it starts and the processor's build is beside it: that one starts instead, and nothing is said to have failed", async () => {
    // own.ts in small: the card's build is not there after its start; failed() passes it over
    const own = { card: true, active: false, started: [] as string[], answered: 0, failed: 0 };
    let f!: Awaited<ReturnType<typeof fixture>>;
    const address = "http://127.0.0.1:41234";
    const lines: string[] = [];
    f = await fixture({ log: (line) => { lines.push(line); }, own: {
      installed: () => true, address: () => address,
      inspect: async () => ({ present: true, active: own.active, activeState: own.active ? "active" : "inactive", pid: own.active ? 77 : 0 }),
      start: async () => { own.started.push(own.card ? "card" : "processor"); if (!own.card) { own.active = true; f.configure({ answering: true, cpu: true }); } },
      stop: async () => { own.active = false; f.configure({ answering: false }); },
      onExit: () => {},
      build: () => own.card ? { version: "1.0.0", cpu: false } : { version: "1.0.0-cpu", cpu: true },
      failed: () => { own.failed++; if (!own.card) return undefined; own.card = false; return "1.0.0"; },
      answered: () => { own.answered++; },
    }, gpuStatus: async () => ({ vendor: "nvidia", name: "Test card", totalBytes: 16 * 1024 ** 3, occupants: [], systemMemoryAvailableBytes: 0, measuredAt: 0 }) });
    f.configure({ answering: false });
    await f.module.status();
    expect(f.module.engine().room).toBeGreaterThan(15 * 1024 ** 3);
    await f.module.start();
    expect(own.started).toEqual(["card", "processor"]);
    expect(own.answered).toBe(1);
    expect(f.module.current()).toMatchObject({ state: "ready", owner: "app", baseUrl: address });
    // the limits and the room are the processor's from here on
    expect(f.module.engine().room).toBe(0);
    expect(lines.some((line) => line.includes("1.0.0") && line.includes("processor"))).toBe(true);
  });

  it("an engine with nothing to fall back to, or one still running at the deadline, fails in the start's own words", async () => {
    const own = { active: false, failed: 0, answered: 0 };
    let f!: Awaited<ReturnType<typeof fixture>>;
    const service = (start: () => void) => ({
      installed: () => true, address: () => "http://127.0.0.1:41234", logFile: () => "/app/runtime/comfyui.log",
      inspect: async () => ({ present: true, active: own.active, activeState: own.active ? "active" : "inactive", pid: own.active ? 77 : 0 }),
      start: async () => { start(); },
      stop: async () => { own.active = false; },
      onExit: () => {},
      failed: () => { own.failed++; return undefined; },
      answered: () => { own.answered++; },
    });
    f = await fixture({ own: service(() => {}) });
    f.configure({ answering: false });
    // Council climb-025 Q16: "Check its log" said where no log was; the app's own engine names its file
    await expect(f.module.start()).rejects.toThrow("ComfyUI started but is not running. Its log is /app/runtime/comfyui.log.");
    expect(own.failed).toBe(1);
    // running and not answering yet: it is left to finish, and is not a build that failed
    f = await fixture({ startupTimeoutMs: 0, own: service(() => { own.active = true; }) });
    f.configure({ answering: false });
    await expect(f.module.start()).rejects.toThrow("ComfyUI did not become ready within the startup timeout. Its log is /app/runtime/comfyui.log.");
    expect(own.failed).toBe(1);
    expect(own.answered).toBe(0);
    // the fake engine ends, and the module reads that, before the fixture closes
    own.active = false;
    expect(await f.module.status()).toMatchObject({ state: "stopped", owner: "none" });
  });

  it("the held engine value: the own engine's end is written when it happens, and the room is read with the status", async () => {
    let ended: ((pid: number) => void) | undefined;
    const own = { active: false };
    let f!: Awaited<ReturnType<typeof fixture>>;
    f = await fixture({ own: {
      installed: () => true, address: () => "http://127.0.0.1:41234",
      inspect: async () => ({ present: true, active: own.active, activeState: own.active ? "active" : "inactive", pid: own.active ? 77 : 0 }),
      start: async () => { own.active = true; f.configure({ answering: true }); },
      stop: async () => { own.active = false; f.configure({ answering: false }); },
      onExit: (listener) => { ended = listener; },
    }, gpuStatus: async () => ({ vendor: "nvidia", name: "Test card", totalBytes: 16 * 1024 ** 3, occupants: [], systemMemoryAvailableBytes: 0, measuredAt: 0 }) });
    f.configure({ answering: false });
    await f.module.status();
    expect(f.module.engine()).toMatchObject({ address: "http://127.0.0.1:41234", owner: "none", state: "stopped" });
    expect(f.module.engine().room).toBeGreaterThan(15 * 1024 ** 3);
    await f.module.start();
    expect(f.module.engine()).toMatchObject({ owner: "app", state: "ready", pid: 77 });
    own.active = false; f.configure({ answering: false });
    ended!(77);
    expect(f.module.engine()).toMatchObject({ owner: "none", state: "stopped" });
    expect(f.module.engine().pid).toBeUndefined();
  });

  it("the app's own engine runs and Settings points at another ComfyUI: that one is named outside, an image on it too", async () => {
    const own = { active: false };
    let f!: Awaited<ReturnType<typeof fixture>>;
    f = await fixture({ own: {
      installed: () => true, address: () => "http://127.0.0.1:41234",
      inspect: async () => ({ present: true, active: own.active, activeState: own.active ? "active" : "inactive", pid: own.active ? 77 : 0 }),
      start: async () => { own.active = true; f.configure({ answering: true }); },
      stop: async () => { own.active = false; },
      onExit: () => undefined,
    } });
    f.configure({ answering: false });
    await f.module.start();
    expect(f.module.current()).toMatchObject({ owner: "app", state: "ready" });
    f.configure({ comfyUrl: "http://127.0.0.1:8188", hold: true });
    expect(await f.module.status()).toMatchObject({ owner: "external", state: "ready", baseUrl: "http://127.0.0.1:8188" });
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    expect(f.module.current()).toMatchObject({ owner: "external", state: "busy" });
    f.module.cancel(jobId); await f.module.wait(jobId);
  });

  it("WIN-MEM-04: an address set in Settings that does not answer is not running there, never not set up, and is left alone", async () => {
    const f = await fixture();
    f.configure({ answering: false, comfyUrl: "http://127.0.0.1:9999" });
    expect(await f.module.status()).toEqual({ state: "missing", owner: "none", baseUrl: "http://127.0.0.1:9999", addressSet: true, detail: "No ComfyUI answers at http://127.0.0.1:9999." });
    await expect(f.module.start()).rejects.toThrow("ComfyUI at http://127.0.0.1:9999 is not running. Start it there, then try again.");
    const job = await f.module.generate({ prompt: "a tree" }); await f.module.wait(job.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", message: "ComfyUI at http://127.0.0.1:9999 is not running. Start it there, then try again." });
    expect(f.calls.filter((c) => c === "inspect" || c === "start" || c === "stop")).toEqual([]);
  });

  it("WIN-MEM-06: a render says each stage ComfyUI reports, in order, and nothing it did not", async () => {
    const f = await fixture();
    f.sendFrames((graph) => {
      const node = (pattern: RegExp) => Object.entries(graph).find(([, n]) => pattern.test(n.class_type))?.[0];
      return [
        frame("execution_start"),
        frame("executing", { node: node(/^CLIPLoader/) }), frame("executing", { node: node(/^UNETLoader/) }),
        frame("executing", { node: node(/^CLIPTextEncode/) }), frame("executing", { node: node(/Sampler/) }),
        ...[1, 2, 3, 4].map((value) => frame("progress", { value, max: 4 })),
        frame("executing", { node: node(/^VAELoader/) }), frame("executing", { node: node(/^VAEDecode/) }),
        frame("executing", { node: null }),
      ];
    });
    const job = await f.module.generate({ prompt: "a tree", choice: { preset: "z-image-int8", width: 1024, height: 1024 } }); await f.module.wait(job.jobId);
    const said = f.events.filter((e) => e.state === "running" && e.stage !== undefined).map((e) => `${e.stage}${e.steps ? ` ${e.steps.done}/${e.steps.total}` : ""}`);
    expect(said.filter((s, i) => s !== said[i - 1])).toEqual(["queued", "loading", "encoding", "sampling", "sampling 1/4", "sampling 2/4", "sampling 3/4", "sampling 4/4", "loading", "decoding"]);
    expect(f.events.at(-1)).toMatchObject({ state: "done" });
    // the plain fake sends one progress frame and the end: sampling 2/4, and no stage it did not report
    const plain = await fixture();
    const second = await plain.module.generate({ prompt: "a tree", choice: { preset: "z-image-int8", width: 1024, height: 1024 } }); await plain.module.wait(second.jobId);
    expect(plain.events.filter((e) => e.state === "running" && e.stage !== undefined).map((e) => e.stage)).toEqual(["queued", "sampling"]);
  });

  it("a render's events say sampled from its first sampling on, so a loading after it is not read as the cold first load", async () => {
    const f = await fixture();
    f.sendFrames((graph) => {
      const node = (pattern: RegExp) => Object.entries(graph).find(([, n]) => pattern.test(n.class_type))?.[0];
      return [
        frame("execution_start"), frame("executing", { node: node(/^UNETLoader/) }), frame("executing", { node: node(/Sampler/) }),
        frame("progress", { value: 1, max: 2 }), frame("executing", { node: node(/^VAELoader/) }), frame("executing", { node: node(/^VAEDecode/) }),
        frame("executing", { node: null }),
      ];
    });
    const job = await f.module.generate({ prompt: "a tree", choice: { preset: "z-image-int8", width: 1024, height: 1024 } }); await f.module.wait(job.jobId);
    const said = f.events.filter((e) => e.stage !== undefined).map((e) => `${e.stage}${e.sampled === true ? " sampled" : ""}`);
    expect(said.filter((s, i) => s !== said[i - 1])).toEqual(["queued", "loading", "sampling sampled", "loading sampled", "decoding sampled"]);
    expect(f.events.at(-1)).toMatchObject({ state: "done", sampled: true });
  });

  it("every presets read goes to every window, and one begun earlier that ends later is not sent over a newer one", async () => {
    let gate: Promise<void> | undefined, open: () => void = noop, entered: () => void = noop;
    const card = { vendor: "nvidia", name: "Test card", totalBytes: 16 * 1024 ** 3, occupants: [], systemMemoryAvailableBytes: 0, measuredAt: 0 } as const;
    const f = await fixture({ gpuStatus: async () => { if (gate) { entered(); await gate; } return card; } });
    gate = new Promise<void>((resolve) => { open = resolve; });
    const reached = new Promise<void>((resolve) => { entered = resolve; });
    // the older read stops in its room read, after its file list
    const older = f.module.presets();
    await reached;
    gate = undefined;
    f.files({ flux: true });
    const newer = await f.module.presets();
    expect(newer.presets.map((p) => p.id)).toContain("flux2-klein-4b");
    expect(f.presets).toEqual([newer]);
    open();
    await older;
    // the older read answers its own asker, and no window is sent it
    expect(f.presets).toEqual([newer]);
    // a read begun after both is sent
    const third = await f.module.presets();
    expect(f.presets).toEqual([newer, third]);
  });

  it("a settings change from any window: generation or its address asks ComfyUI again and sends the status and presets; the folder and the pick send the presets; others send nothing", async () => {
    type Listener = Parameters<NonNullable<ImageDeps["onSettings"]>>[0];
    type Shown = Parameters<Listener>[0];
    let listener: Listener | undefined;
    const f = await fixture({ onSettings: (l) => { listener = l; } });
    if (listener === undefined) throw new Error("the module did not listen for settings");
    const status = vi.spyOn(f.module, "status"), read = vi.spyOn(f.module, "presets");
    const base: Shown = { imageGen: true };
    // generation or the address: ComfyUI is asked again (its status push), then the presets go out
    for (const [next, previous] of [[base, { imageGen: false }], [{ ...base, comfyUrl: "http://127.0.0.1:8189" }, base]] as const) {
      const asked = status.mock.calls.length, sent = f.presets.length;
      listener(next, previous);
      expect(status).toHaveBeenCalledTimes(asked + 1);
      await f.presetsSent(sent + 1);
    }
    // the folder (its free space) and the pick: the presets alone, read at once
    status.mockClear(); read.mockClear();
    listener({ ...base, imageFolder: "/models" }, base);
    expect(read).toHaveBeenCalledTimes(1);
    listener({ ...base, imageChoice: { preset: "moss-image", width: 768, height: 1024 } }, base);
    expect(read).toHaveBeenCalledTimes(2);
    // anything else: nothing is read
    listener({ ...base, imageChoice: { preset: "moss-image", width: 768, height: 1024 } }, { ...base, imageChoice: { preset: "moss-image", width: 768, height: 1024 } });
    expect(read).toHaveBeenCalledTimes(2);
    expect(status).not.toHaveBeenCalled();
    await f.presetsSent(f.presets.length + 1);
  });

  it("ComfyUI coming up or turning off sends every window the presets read again; asking again while nothing changed sends nothing", async () => {
    const f = await fixture();
    await f.module.status();
    await vi.waitFor(() => expect(f.presets, "ComfyUI came up").toHaveLength(1));
    await f.module.status();
    await new Promise((r) => setTimeout(r, 20));
    expect(f.presets, "ready again").toHaveLength(1);
    f.configure({ enabled: false });
    await f.module.status();
    await vi.waitFor(() => expect(f.presets, "generation turned off").toHaveLength(2));
    f.configure({ enabled: true });
    await f.module.status();
    await vi.waitFor(() => expect(f.presets, "ComfyUI came up again").toHaveLength(3));
  });

  it("Start ComfyUI says why when there is nothing to start", async () => {
    const f = await fixture();
    f.configure({ answering: false, present: false });
    await expect(f.module.start()).rejects.toThrow(IMAGES_UNSET);
    f.configure({ enabled: false });
    await expect(f.module.start()).rejects.toThrow("Image generation is off. Turn it on in Settings first.");
    expect(f.calls).not.toContain("start");
  });

  describe("the workflows ComfyUI has", () => {
    const list = "/userdata?dir=workflows&recurse=true&split=false&full_info=false";
    // a saved copy of the app's own MOSS-Image graph, saving under another name
    const mine = structuredClone(PRESETS.find((p) => p.id === "moss-image")!.workflow) as Record<string, { inputs: Record<string, unknown> }>;
    mine["9"]!.inputs["filename_prefix"] = "mine";
    const routes = {
      "/templates/index.json": comfyFile("template-index.json"),
      "/templates/image_sdxl_simple.json": comfyFile("templates/image_sdxl_simple.json"),
      [list]: ["mine.json"],
      "/userdata/workflows%2Fmine.json": mine,
    };

    it("are listed after the app's own, kept while ComfyUI is stopped and after a restart", async () => {
      const f = await fixture();
      f.workflows(routes);
      const first = await f.module.presets();
      expect(first.presets.map((p) => p.id)).toEqual(["z-image-int8", "moss-image", ...moss16, "saved:mine.json"]);
      expect(first.presets.at(-1)).toMatchObject({ name: "mine", group: "Your workflows", family: "moss", sizes: [{ width: 1024, height: 1024 }] });
      expect(first.others?.at(-1)).toMatchObject({ id: "template:image_sdxl_simple", group: "ComfyUI templates", needs: { files: ["sd_xl_base_1.0.safetensors"] } });
      f.configure({ answering: false });
      expect(await f.module.presets()).toEqual(first);
      const restarted = await fixture({ dataDir: f.dataDir });
      restarted.configure({ answering: false });
      expect(await restarted.module.presets()).toEqual(first);
    });

    it("a list that cannot be read this time keeps the last one read; one that reads empty empties it", async () => {
      const f = await fixture();
      f.workflows(routes);
      await f.module.presets();
      f.workflows({});
      const kept = async () => { const listed = await f.module.presets(); return [...listed.presets, ...listed.others ?? []].map((p) => p.id).filter((id) => id.includes(":")); };
      expect(await kept()).toEqual(["saved:mine.json", "template:image_sdxl_simple"]);
      f.workflows({ ...routes, [list]: [] });
      expect(await kept()).toEqual(["template:image_sdxl_simple"]);
    });

    it("the files in its folders are listed in Your models, read from their headers, and kept like the rest", async () => {
      const folder = path.join(await mkdtemp(path.join(tmpdir(), "gates-image-loras-")), "loras");
      await mkdir(folder);
      // an SDXL LoRA's header (its second text encoder), and no weights
      const json = Buffer.from(JSON.stringify({ "lora_te2_text_model_encoder_layers_0_mlp_fc1.lora_down.weight": { dtype: "F16", shape: [16, 1280], data_offsets: [0, 0] } }));
      const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(json.length));
      await writeFile(path.join(folder, "ink.safetensors"), Buffer.concat([length, json]));
      // a LoRA for a family Image mode has no setup for, named by its metadata
      const zi = Buffer.from(JSON.stringify({ __metadata__: { "modelspec.architecture": "z-image-turbo/lora" } }));
      const ziLength = Buffer.alloc(8); ziLength.writeBigUInt64LE(BigInt(zi.length));
      await writeFile(path.join(folder, "zi.safetensors"), Buffer.concat([ziLength, zi]));
      const f = await fixture();
      f.files({ loras: ["ink.safetensors", "zi.safetensors"] });
      f.workflows({ "/internal/folder_paths": { loras: [folder], checkpoints: [] } });
      const first = await f.module.presets();
      // no SDXL checkpoint in its folders: the SDXL LoRA has nothing to run on, and says so
      expect(first.others?.find((p) => p.id === "file:loras/ink.safetensors")).toMatchObject({ name: "ink style", group: "Your models", family: "sdxl", why: "A SDXL LoRA; it needs a SDXL model, and none is installed." });
      expect(first.others?.at(-1)).toMatchObject({ id: "file:loras/zi.safetensors", family: "zimage", why: expect.stringContaining("no Z-Image Turbo setup that takes a LoRA") });
      f.workflows({});
      expect(steady(await f.module.presets())).toEqual(steady(first));
      f.configure({ answering: false });
      const restarted = await fixture({ dataDir: f.dataDir });
      restarted.configure({ answering: false });
      const again = await restarted.module.presets();
      expect([again.presets.at(-1), again.others?.at(-1)]).toEqual([first.presets.at(-1), first.others?.at(-1)]);
      await rm(path.dirname(folder), { recursive: true, force: true });
    });

    it("a list that cannot be read at a new address keeps nothing from the address read before", async () => {
      const f = await fixture();
      f.workflows(routes);
      const first = await f.module.presets();
      expect([...first.presets, ...first.others ?? []].map((p) => p.id)).toEqual(expect.arrayContaining(["saved:mine.json", "template:image_sdxl_simple"]));
      f.workflows({});
      f.configure({ comfyUrl: "http://localhost:8188" });
      const there = await f.module.presets();
      expect(there.readAt).toEqual(expect.any(Number));
      expect([...there.presets, ...there.others ?? []].map((p) => p.id).filter((id) => id.includes(":"))).toEqual([]);
    });

    it("a saved workflow read at one address is no setup a send can name at another", async () => {
      const f = await fixture();
      f.workflows(routes);
      expect((await f.module.presets()).presets.map((p) => p.id)).toContain("saved:mine.json");
      f.configure({ comfyUrl: "http://127.0.0.1:9999", answering: false });
      await expect(f.module.generate({ prompt: "a tree", choice: { preset: "saved:mine.json", width: 1024, height: 1024 } })).rejects.toThrow("There is no image preset saved:mine.json.");
      expect(f.events).toEqual([]);
    });

    describe("downloading the files a setup needs", () => {
      // a fake file server in this process: any address answers with a few bytes named after its file
      let version = 1;
      /** Set: a GET sends this many bytes, then waits until its request is aborted, as a real fetch's body does. */
      let holdAfter: number | undefined;
      const served: string[] = [];
      const fileServer: typeof fetch = async (input, init) => {
        const url = new URL(String(input)), name = path.basename(url.pathname);
        served.push(`${init?.method ?? "GET"} ${url.host}${url.pathname}`);
        const body = Buffer.from(`${name} v${version}`);
        const headers = { "content-length": String(body.length) };
        if (init?.method === "HEAD") return new Response(null, { headers });
        if (holdAfter === undefined) return new Response(body, { headers });
        const sent = body.subarray(0, holdAfter), signal = init?.signal;
        return new Response(new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(sent));
            signal?.addEventListener("abort", () => controller.error(signal.reason));
          },
        }), { headers });
      };
      // these fake bytes are not the files the app's records name, so most tests check pins alone
      /** Free bytes on every download folder's volume. */
      let free = 10 ** 12;
      const download = { fetch: fileServer, allow: () => true, freeBytes: async () => free, intervalMs: 0 };
      // every test starts with the fake server idle, whether or not it calls setup: a Stop test leaves holdAfter set
      beforeEach(() => { served.length = 0; version = 1; holdAfter = undefined; free = 10 ** 12; });
      // a saved MOSS-Image copy with a model of the person's own: a file with no download address
      const own = structuredClone(mine);
      own["18:1"]!.inputs["unet_name"] = "my-own.safetensors";
      const withOwn = { ...routes, [list]: ["mine.json", "own.json"], "/userdata/workflows%2Fown.json": own };
      const setup = async (records: "checked" | "pins only" = "pins only", workflows: Record<string, unknown> = routes, deps: Partial<ImageDeps> = {}) => {
        const root = await mkdtemp(path.join(tmpdir(), "gates-image-models-"));
        const kinds = ["checkpoints", "loras", "diffusion_models", "text_encoders", "vae"];
        const f = await fixture({ ...deps, download: records === "checked" ? download : { ...download, records: false } });
        f.workflows({ ...workflows, "/internal/folder_paths": Object.fromEntries(kinds.map((k) => [k, [path.join(root, k), "/elsewhere/" + k]])) });
        return { f, root, done: (n: number) => vi.waitFor(() => expect(f.downloads.filter((p) => p.state !== "downloading" && p.state !== "verifying")).toHaveLength(n)) };
      };

      it("fetches each missing file into a gates-local folder inside ComfyUI's first folder of its kind", async () => {
        const { f, root, done } = await setup();
        // FLUX.2's VAE is there already (MOSS-Image loads it too): only Klein's other two are fetched
        const pending = f.module.download("flux2-klein-4b");
        const active = f.module.downloading?.();
        expect(await pending).toEqual({ files: ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b.safetensors"] });
        await done(2);
        expect(active).toBe(true);
        expect(f.module.downloading?.()).toBe(false);
        expect(await readFile(path.join(root, "diffusion_models", "gates-local", "flux-2-klein-4b-fp8.safetensors"), "utf8")).toBe("flux-2-klein-4b-fp8.safetensors v1");
        expect(await readFile(path.join(root, "text_encoders", "gates-local", "qwen_3_4b.safetensors"), "utf8")).toBe("qwen_3_4b.safetensors v1");
        const finished = f.downloads.filter((p) => p.state === "done");
        expect(finished.map((p) => p.name)).toEqual(["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b.safetensors"]);
        for (const p of finished) expect(p.message).toBeUndefined();
        expect(served[0]).toBe("HEAD huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8/resolve/" + served[0]!.split("/resolve/")[1]);
      });

      it("a file of the wrong size under a model's name is kept under a dated name when the model is fetched again, and the download's last word says so", async () => {
        const { f, root, done } = await setup();
        await f.module.download("flux2-klein-4b");
        await done(2);
        // The person puts a model of their own there under the same name: another size, so the setup fetches its file again.
        const folder = path.join(root, "diffusion_models", "gates-local"), name = "flux-2-klein-4b-fp8.safetensors";
        await writeFile(path.join(folder, name), "a model of the person's own under the same name");
        expect(await f.module.download("flux2-klein-4b")).toEqual({ files: [name] });
        await done(3);
        const names = await readdir(folder);
        const aside = names.find((n) => n.startsWith(`${name}.replaced-`));
        expect(names.toSorted()).toEqual([name, aside]);
        expect(await readFile(path.join(folder, aside!), "utf8")).toBe("a model of the person's own under the same name");
        expect(await readFile(path.join(folder, name), "utf8")).toBe(`${name} v1`);
        expect(f.downloads.at(-1)).toMatchObject({ name, state: "done", ended: true, message: `A file named ${name} was already there. It was kept as ${aside}.` });
      });

      it("WIN-SETUP-01: the disk is planned before any transfer; 4.6 GiB free does not start Klein compact's three files, 876 GiB does", async () => {
        const { f, root } = await setup("checked");
        f.files({ bare: true }); // ComfyUI has none of the three
        const GiB = 1024 ** 3, left = 4_070_624_520 + 3_848_213_998 + 336_211_292;
        free = Math.round(4.6 * GiB);
        await expect(f.module.download("flux2-klein-4b-compact")).rejects.toMatchObject({ code: "image-disk", message: `Not enough disk space in ${root}: 7.7 GiB is left to fetch and 4.6 GiB is free.` });
        expect(served).toEqual([]);
        expect(f.downloads).toEqual([]);
        // the picker's row says the same two numbers before anything is pressed
        const listed = await f.module.presets();
        expect(listed.disk).toEqual({ folder: root, freeBytes: Math.round(4.6 * GiB), picked: false });
        // (Klein is one row, the full one, on a card of unknown size: the General cell runs on the same three files)
        expect(listed.others?.find((p) => p.id === "general--r2-2a-klein-compact8")?.needs).toMatchObject({ download: true, bytes: left, leftBytes: left });
        free = 876 * GiB;
        expect((await f.module.download("flux2-klein-4b-compact")).files).toHaveLength(3);
        await vi.waitFor(() => expect(served[0]).toMatch(/^HEAD .*flux-2-klein-4b-fp8\.safetensors$/));
      });

      it("a download needs no engine: stopped, it goes where ComfyUI last said; never told, it waits for a picked folder; the app's own engine stays off", async () => {
        const { f, root, done } = await setup();
        f.files({ bare: true });
        await f.module.presets(); // read while it runs: its files and folders are kept
        f.configure({ answering: false }); f.calls.length = 0;
        expect(await f.module.download("flux2-klein-4b-compact")).toEqual({ files: ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b_fp4_flux2.safetensors", "flux2-vae.safetensors"] });
        await done(3);
        expect(await readdir(path.join(root, "vae", "gates-local"))).toEqual(["flux2-vae.safetensors"]);
        expect(f.calls).not.toContain("start");
        // nothing read from this ComfyUI ever, and no folder picked: no guess on the system drive
        const fresh = await fixture({ download: { ...download, records: false } });
        fresh.configure({ answering: false });
        expect((await fresh.module.presets()).disk).toEqual({ picked: false });
        await expect(fresh.module.download("flux2-klein-4b-compact")).rejects.toMatchObject({ code: "image-folder" });
        const picked = await mkdtemp(path.join(tmpdir(), "gates-image-picked-")); dirs.push(picked);
        fresh.pickFolder(picked);
        // a picked folder and the person's own ComfyUI: the one line its extra_model_paths.yaml needs (decision 21)
        expect((await fresh.module.presets()).disk).toEqual({ folder: picked, freeBytes: 10 ** 12, picked: true, line: expect.stringContaining(`base_path: '${picked}'`) });
        await fresh.module.download("flux2-klein-4b-compact");
        await vi.waitFor(() => expect(fresh.downloads.at(-1)).toMatchObject({ state: "done", ended: true }));
        expect(await readdir(path.join(picked, "diffusion_models", "gates-local"))).toEqual(["flux-2-klein-4b-fp8.safetensors"]);
        expect(fresh.calls).not.toContain("start");
        // the app's own engine, installed and stopped: its models folder in the app's data, and it is not started
        const engine = await mkdtemp(path.join(tmpdir(), "gates-image-engine-")); dirs.push(engine);
        const started: string[] = [];
        const appEngine = await fixture({ download: { ...download, records: false }, own: {
          installed: () => true, address: () => "http://127.0.0.1:41234", modelsDir: () => engine,
          inspect: async () => ({ present: true, active: false, activeState: "inactive", pid: 0 }),
          start: async () => { started.push("start"); }, stop: async () => {}, onExit: () => {},
        } });
        appEngine.configure({ answering: false });
        expect((await appEngine.module.presets()).disk).toEqual({ folder: engine, freeBytes: 10 ** 12, picked: false });
        await appEngine.module.download("flux2-klein-4b-compact");
        await vi.waitFor(() => expect(appEngine.downloads.at(-1)).toMatchObject({ state: "done", ended: true }));
        expect(await readdir(path.join(engine, "text_encoders", "gates-local"))).toEqual(["qwen_3_4b_fp4_flux2.safetensors"]);
        expect(started).toEqual([]);
        expect(appEngine.calls).not.toContain("start");
      });

      it("the setup's download leaves out the files already whole where it goes, as the download skips them; a part or a file of another size still counts", async () => {
        // Klein compact's three files, at the app's record sizes; a sparse file is whole at its size and holds no disk
        const sizes = { "diffusion_models/flux-2-klein-4b-fp8.safetensors": 4_070_624_520, "text_encoders/qwen_3_4b_fp4_flux2.safetensors": 3_848_213_998, "vae/flux2-vae.safetensors": 336_211_292 };
        const all = Object.values(sizes).reduce((a, b) => a + b, 0);
        const place = async (root: string, file: keyof typeof sizes, bytes = sizes[file]) => {
          const at = path.join(root, path.dirname(file), "gates-local", path.basename(file));
          await mkdir(path.dirname(at), { recursive: true });
          const handle = await openFile(at, "w");
          try { await handle.truncate(bytes); } finally { await handle.close(); }
        };
        // the app's own engine not built yet: the setup's model goes to its models folder once it is
        const engine = await mkdtemp(path.join(tmpdir(), "gates-image-engine-")); dirs.push(engine);
        let built = false;
        const f = await fixture({ download, own: {
          installed: () => built, address: () => "http://127.0.0.1:41234", modelsDir: () => engine,
          inspect: async () => ({ present: false, active: false, activeState: "inactive", pid: 0 }),
          start: async () => {}, stop: async () => {}, onExit: () => {},
        } });
        f.configure({ answering: false });
        expect(await f.module.setupLeft("flux2-klein-4b-compact")).toBe(all);
        await place(engine, "vae/flux2-vae.safetensors");
        await place(engine, "text_encoders/qwen_3_4b_fp4_flux2.safetensors");
        // a file cut short is fetched whole again: it counts at its size
        await place(engine, "diffusion_models/flux-2-klein-4b-fp8.safetensors", 1000);
        expect(await f.module.setupLeft("flux2-klein-4b-compact")).toBe(sizes["diffusion_models/flux-2-klein-4b-fp8.safetensors"]);
        await place(engine, "diffusion_models/flux-2-klein-4b-fp8.safetensors");
        expect(await f.module.setupLeft("flux2-klein-4b-compact")).toBe(0);
        // the download, run once the engine is built (as the setup runs it), agrees: nothing to fetch
        built = true;
        expect(await f.module.download("flux2-klein-4b-compact")).toEqual({ files: [] });
        // a picked folder is where the setup's download goes: its files are the ones counted
        const picked = await mkdtemp(path.join(tmpdir(), "gates-image-picked-")); dirs.push(picked);
        f.pickFolder(picked);
        expect(await f.module.setupLeft("flux2-klein-4b-compact")).toBe(all);
      });

      it("a file that is not the one the app's record names is not put with ComfyUI's models, and the download stops there", async () => {
        const { f, root, done } = await setup("checked");
        await f.module.download("flux2-klein-4b");
        await done(1);
        expect(f.downloads.at(-1)).toMatchObject({ name: "flux-2-klein-4b-fp8.safetensors", state: "error", ended: true });
        expect(f.downloads.at(-1)?.message).toBe("flux-2-klein-4b-fp8.safetensors is not the file expected, so it was not put with ComfyUI's models. Download it again.");
        expect((await readdir(path.join(root, "diffusion_models", "gates-local"))).toSorted()).toEqual(["flux-2-klein-4b-fp8.safetensors.part"]);
        expect(served.filter((s) => s.includes("qwen_3_4b"))).toEqual([]);
      });

      it("pins a file's sha256 on its first download; a later one that differs is not put in place", async () => {
        const { f, root, done } = await setup();
        await f.module.download("template:image_sdxl_simple");
        await done(1);
        expect(f.downloads.at(-1)).toEqual({ preset: "template:image_sdxl_simple", file: 1, files: 1, name: "sd_xl_base_1.0.safetensors", state: "done", completedBytes: 29, totalBytes: 29, setupCompletedBytes: 29, setupTotalBytes: 29, ended: true });
        await rm(path.join(root, "checkpoints", "gates-local"), { recursive: true });
        version = 2;
        await f.module.download("template:image_sdxl_simple");
        await done(2);
        expect(f.downloads.at(-1)).toMatchObject({ state: "error", message: expect.stringMatching(/^sd_xl_base_1.0.safetensors is not the file expected/) });
        expect(await readdir(path.join(root, "checkpoints", "gates-local"))).not.toContain("sd_xl_base_1.0.safetensors");
      });

      it("a workflow cannot send a download outside the five model folders: not by .., an absolute path, a link or a folder of another kind", async () => {
        const text = JSON.stringify(routes["/templates/image_sdxl_simple.json"]);
        const outside = await mkdtemp(path.join(tmpdir(), "gates-image-outside-")); dirs.push(outside);
        const bad = ["custom_nodes", "../outside", `checkpoints/../../${path.basename(outside)}`, outside, "checkpoints/linked"];
        const names = bad.map((_, i) => `bad${i}.json`);
        const workflows = bad.map((directory, i) => [`/userdata/workflows%2Fbad${i}.json`, JSON.parse(text.replaceAll('"directory":"checkpoints"', `"directory":${JSON.stringify(directory)}`))] as const);
        const hostile = await setup("pins only", { ...routes, [list]: names, ...Object.fromEntries(workflows) });
        await mkdir(path.join(hostile.root, "checkpoints"), { recursive: true });
        await symlink(outside, path.join(hostile.root, "checkpoints", "linked"));
        for (const picked of [undefined, hostile.root]) {
          hostile.f.pickFolder(picked);
          const { others } = await hostile.f.module.presets();
          for (const [i, name] of names.entries()) {
            expect(others?.find((p) => p.id === `saved:${name}`)?.needs, bad[i]).toEqual({ files: ["sd_xl_base_1.0.safetensors"] });
            await expect(hostile.f.module.download(`saved:${name}`), bad[i]).rejects.toMatchObject({ code: "image-download" });
          }
        }
        expect(await readdir(hostile.root)).toEqual(["checkpoints"]);
        expect(await readdir(outside)).toEqual([]);
        expect(served).toEqual([]);
        // control: a model folder the person linked to another drive is theirs, and ComfyUI loads from it
        const { f, root, done } = await setup();
        await symlink(outside, path.join(root, "checkpoints"));
        await f.module.download("template:image_sdxl_simple");
        await done(1);
        expect(await readdir(path.join(outside, "gates-local"))).toEqual(["sd_xl_base_1.0.safetensors"]);
      });

      it("a part that starts again gives its space back: it does not make its own download too big for the disk", async () => {
        const { f, root, done } = await setup("checked");
        await f.module.download("flux2-klein-4b");
        await done(1); // refused by its sha256: its bytes stay, with no note, and are written over next time
        const part = path.join(root, "diffusion_models", "gates-local", "flux-2-klein-4b-fp8.safetensors.part");
        const handle = await openFile(part, "r+");
        try { await handle.truncate(4_070_624_520); } finally { await handle.close(); }
        free = 8_044_982_048;
        expect((await f.module.download("flux2-klein-4b")).files).toHaveLength(2);
        await done(2);
      });

      it("refuses one ComfyUI on another computer, a file with no address, and a second download while one runs", async () => {
        const { f } = await setup("pins only", withOwn);
        f.configure({ missingModel: true });
        await expect(f.module.download("saved:own.json")).rejects.toThrow("own: my-own.safetensors has no download address. Install it in ComfyUI's model folders yourself.");
        const first = f.module.download("moss-image");
        await expect(f.module.download("flux2-klein-4b")).rejects.toThrow("A model download is already running; it finishes first.");
        await first;
        await vi.waitFor(() => expect(f.downloads.filter((p) => p.state === "done")).toHaveLength(1));
        f.configure({ comfyUrl: "http://192.0.2.5:8188" }); served.length = 0;
        await expect(f.module.download("flux2-klein-4b")).rejects.toThrow("Start ComfyUI on this computer first: downloads go into its model folders.");
        expect(served).toEqual([]);
      });

      it("says which setups it can fetch, and each push names the setup and the file's place; the last says it ended", async () => {
        const { f, done } = await setup("pins only", withOwn);
        f.files({ noMoss: true });
        const listed = await f.module.presets();
        const needs = (id: string) => listed.others?.find((p) => p.id === id)?.needs;
        expect(needs("flux2-klein-4b")).toMatchObject({ download: true });
        // a saved workflow's own file has no address: there is nothing to press
        expect(needs("saved:own.json")).toEqual({ files: ["my-own.safetensors", "qwen3.5_9b_w4a8_gptq.safetensors"] });
        await f.module.download("flux2-klein-4b");
        await done(2);
        expect(f.downloads.filter((p) => p.state === "done").map((p) => [p.preset, p.file, p.files, p.ended ?? false]))
          .toEqual([["flux2-klein-4b", 1, 2, false], ["flux2-klein-4b", 2, 2, true]]);
        await vi.waitFor(async () => expect((await f.module.presets()).download).toBeUndefined());
      });

      it("each push counts the whole setup's bytes: the files before this one, this one's so far, and every file's size", async () => {
        // the fake's files are their names and " v1"
        const [a, b] = ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b.safetensors"].map((n) => `${n} v1`.length) as [number, number];
        // with the app's records, a file not yet fetched counts at its recorded size (these fake bytes then fail its sha256)
        const checked = await setup("checked");
        await checked.f.module.download("flux2-klein-4b");
        await checked.done(1);
        expect(checked.f.downloads.find((p) => p.state === "downloading")).toMatchObject({ setupCompletedBytes: 0, setupTotalBytes: a + 8_044_982_048 });
        // with no records (the fake's own files) each size comes from where it is served, asked before the first byte
        const { f, done } = await setup();
        await f.module.download("flux2-klein-4b");
        await done(2);
        const finished = f.downloads.filter((p) => p.state === "done");
        expect(finished.map((p) => p.setupCompletedBytes)).toEqual([a, a + b]);
        expect(finished.at(-1)!.setupTotalBytes).toBe(a + b);
      });

      it("a Stop pressed while the download is still being planned stops it before any file is fetched", async () => {
        const { f, done } = await setup();
        const started = f.module.download("template:image_sdxl_simple");
        expect(await f.handlers["image.stopDownload"]({ preset: "template:image_sdxl_simple" })).toEqual({ stopped: true });
        expect(await started).toEqual({ files: ["sd_xl_base_1.0.safetensors"] });
        await done(1);
        expect(f.downloads.at(-1)).toMatchObject({ state: "cancelled", ended: true, completedBytes: 0 });
        expect(served.filter((s) => s.includes("sd_xl_base"))).toEqual([]);
      });

      it("Stop ends that setup's download and keeps the part; while it runs the list carries its progress", async () => {
        const { f, root } = await setup();
        holdAfter = 5;
        await f.module.download("template:image_sdxl_simple");
        await vi.waitFor(() => expect(f.downloads.at(-1)).toMatchObject({ state: "downloading", completedBytes: 5 }));
        expect((await f.module.presets()).download).toMatchObject({ preset: "template:image_sdxl_simple", name: "sd_xl_base_1.0.safetensors", file: 1, files: 1, completedBytes: 5 });
        expect(await f.handlers["image.stopDownload"]({ preset: "flux2-klein-4b" })).toEqual({ stopped: false });
        expect(await f.handlers["image.stopDownload"]({ preset: "template:image_sdxl_simple" })).toEqual({ stopped: true });
        await vi.waitFor(() => expect(f.downloads.at(-1)).toMatchObject({ state: "cancelled", completedBytes: 5, ended: true }));
        expect(await readFile(path.join(root, "checkpoints", "gates-local", "sd_xl_base_1.0.safetensors.part"), "utf8")).toBe("sd_xl");
        await vi.waitFor(async () => expect((await f.module.presets()).download).toBeUndefined());
        holdAfter = undefined;
        expect(await f.module.download("template:image_sdxl_simple")).toEqual({ files: ["sd_xl_base_1.0.safetensors"] });
        await vi.waitFor(() => expect(f.downloads.at(-1)).toMatchObject({ state: "done", ended: true }));
      });

      it("a Download pressed as soon as Stop has ended one starts while the list is still read again, and that read leaves the new one's lock", async () => {
        // the read after a download reads the GPU too; held here, as a slow nvidia-smi holds it
        let gate: Promise<void> = Promise.resolve(), release: (() => void) | undefined;
        const { f } = await setup("pins only", routes, { gpuStatus: async () => { await gate; throw new Error("unread"); } });
        holdAfter = 5;
        await f.module.download("template:image_sdxl_simple");
        await vi.waitFor(() => expect(f.downloads.at(-1)).toMatchObject({ state: "downloading", completedBytes: 5 }));
        gate = new Promise((resolve) => { release = resolve; });
        expect(await f.handlers["image.stopDownload"]({ preset: "template:image_sdxl_simple" })).toEqual({ stopped: true });
        await vi.waitFor(() => expect(f.downloads.at(-1)).toMatchObject({ state: "cancelled", ended: true }));
        // the row says stopped and offers Download again: the press is taken, not refused as still running
        const again = f.module.download("template:image_sdxl_simple");
        release?.();
        expect(await again).toEqual({ files: ["sd_xl_base_1.0.safetensors"] });
        await vi.waitFor(() => expect(f.downloads.at(-1)).toMatchObject({ state: "downloading", completedBytes: 5 }));
        // the first download's read has ended by now; the second still holds the lock
        await expect(f.module.download("flux2-klein-4b")).rejects.toThrow("A model download is already running; it finishes first.");
        expect(await f.handlers["image.stopDownload"]({ preset: "template:image_sdxl_simple" })).toEqual({ stopped: true });
        await vi.waitFor(() => expect(f.downloads.at(-1)).toMatchObject({ state: "cancelled", ended: true }));
      });

      it("a download's end sends every window the list read again, with no download on it", async () => {
        const { f, done } = await setup();
        const before = f.presets.length;
        await f.module.download("flux2-klein-4b");
        await done(2);
        await vi.waitFor(() => expect(f.presets).toHaveLength(before + 2));
        expect(f.presets.at(-1)?.download).toBeUndefined();
      });

      it("while any file's size is unknown, a push leaves out the setup's bytes; once every size is known they come back", async () => {
        const [a, b] = ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b.safetensors"].map((n) => `${n} v1`.length) as [number, number];
        const root = await mkdtemp(path.join(tmpdir(), "gates-image-models-")); dirs.push(root);
        let refused = false;
        const unsized: typeof fetch = async (input, init) => {
          if (!refused && init?.method === "HEAD" && String(input).includes("qwen_3_4b")) { refused = true; return new Response(null, { status: 503 }); }
          return fileServer(input, init);
        };
        const f = await fixture({ download: { ...download, fetch: unsized, records: false } });
        f.workflows({ ...routes, "/internal/folder_paths": Object.fromEntries(["checkpoints", "loras", "diffusion_models", "text_encoders", "vae"].map((k) => [k, [path.join(root, k)]])) });
        expect(await f.module.download("flux2-klein-4b")).toEqual({ files: ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b.safetensors"] });
        await vi.waitFor(() => expect(f.downloads.filter((p) => p.state === "done")).toHaveLength(2));
        const first = f.downloads.filter((p) => p.file === 1);
        expect(refused).toBe(true);
        expect(first.length).toBeGreaterThan(0);
        for (const p of first) expect([p.setupCompletedBytes, p.setupTotalBytes]).toEqual([undefined, undefined]);
        expect(f.downloads.filter((p) => p.file === 2).at(-1)).toMatchObject({ state: "done", setupCompletedBytes: a + b, setupTotalBytes: a + b });
      });

      it("files already downloaded stay where they are when the folder changes; only the next download goes to the new one", async () => {
        const { f, root, done } = await setup();
        await f.module.download("flux2-klein-4b");
        await done(2);
        const picked = await mkdtemp(path.join(tmpdir(), "gates-image-picked-")); dirs.push(picked);
        f.pickFolder(picked);
        expect(await f.module.download("template:image_sdxl_simple")).toEqual({ files: ["sd_xl_base_1.0.safetensors"] });
        await done(3);
        expect(await readFile(path.join(root, "diffusion_models", "gates-local", "flux-2-klein-4b-fp8.safetensors"), "utf8")).toBe("flux-2-klein-4b-fp8.safetensors v1");
        expect(await readFile(path.join(root, "text_encoders", "gates-local", "qwen_3_4b.safetensors"), "utf8")).toBe("qwen_3_4b.safetensors v1");
        expect(await readdir(picked)).toEqual(["checkpoints"]);
        expect(await readdir(path.join(picked, "checkpoints", "gates-local"))).toEqual(["sd_xl_base_1.0.safetensors"]);
      });

      it("a picked folder and a ComfyUI of the person's own: the app gives the line for its extra_model_paths.yaml and never writes that file", async () => {
        const { f, root, done } = await setup();
        const picked = await mkdtemp(path.join(tmpdir(), "gates-image-picked-")); dirs.push(picked);
        f.pickFolder(picked);
        expect((await f.module.presets()).disk).toMatchObject({ folder: picked, picked: true, line: expect.stringContaining(`base_path: '${picked}'`) });
        await f.module.download("template:image_sdxl_simple");
        await done(1);
        for (const dir of [root, picked, f.dataDir]) {
          expect((await readdir(dir, { recursive: true })).filter((p) => path.basename(p) === "extra_model_paths.yaml")).toEqual([]);
        }
      });
    });

    it("a send that names one runs its graph", async () => {
      const f = await fixture();
      f.workflows(routes);
      await f.module.presets();
      const job = await f.module.generate({ prompt: "a tree", choice: { preset: "saved:mine.json", width: 1024, height: 1024 } }); await f.module.wait(job.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "done", choice: { preset: "saved:mine.json" } });
      expect(f.graphs[0]!["9"]!.inputs["filename_prefix"]).toBe("mine");
    });
  });

  it("runs the chosen preset and size: Settings' choice, or the one a call names", async () => {
    const f = await fixture();
    f.choose({ preset: "moss-image", width: 1024, height: 1024 });
    const plain = await f.module.generate({ prompt: "a tree" }); await f.module.wait(plain.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: { preset: "moss-image", width: 1024, height: 1024 } });
    expect(Object.values(f.graphs[0]!).map((n) => n.class_type)).not.toContain("LoraLoader");
    expect(f.graphs[0]!["18:6"]!.inputs).toMatchObject({ width: 1024, height: 1024 });
    f.files({ flux: true });
    const named = await f.module.generate({ prompt: "a tree", choice: { preset: "flux2-klein-4b", width: 1024, height: 768 } }); await f.module.wait(named.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done" });
    expect(f.graphs[1]!["1"]).toMatchObject({ class_type: "UNETLoader", inputs: { unet_name: "flux-2-klein-4b-fp8.safetensors" } });
    expect(f.graphs[1]!["9"]!.inputs).toMatchObject({ steps: 8, width: 1024, height: 768 });
    expect(f.graphs[1]!["4"]!.inputs).toMatchObject({ text: "a tree" });
  });

  it("each thread keeps the choice it sent with, a default once it has made a picture; one with none follows Settings; a retry changes nothing", async () => {
    const f = await fixture(); f.files({ flux: true });
    // pixel art is no default: a send that names it is a pick
    const pixel = { preset: "flux2-klein-4b-pixel", width: 768, height: 768 }, klein = general16;
    const a = f.store.createThread(), b = f.store.createThread(), c = f.store.createThread();
    const send = async (params: Params<"image.generate">) => { const job = await f.module.generate(params); await f.module.wait(job.jobId); return f.events.at(-1)!; };
    // A sends pixel art: A keeps it, and the thread list hears at once (not only when the image is done)
    const first = await f.module.generate({ prompt: "a", threadId: a.id, choice: pixel });
    expect(f.changed).toEqual([a.id]);
    await f.module.wait(first.jobId);
    expect(f.store.imageChoiceOf(a.id)).toEqual(pixel);
    // the last pick anywhere is Klein (Settings); A's send that names nothing (the image tool's) still runs pixel art
    f.choose(klein);
    expect(await send({ prompt: "a again", threadId: a.id })).toMatchObject({ state: "done", choice: pixel });
    expect(f.graphs.at(-1)!["15"]).toMatchObject({ class_type: "ImageQuantize" });
    // B has none of its own: it follows Settings, and keeps what it ran
    expect(await send({ prompt: "b", threadId: b.id })).toMatchObject({ state: "done", choice: klein });
    expect(f.store.imageChoiceOf(b.id)).toEqual(klein);
    // A retry runs its card's choice and leaves the thread's alone
    f.configure({ noImage: true });
    const failed = await send({ prompt: "a fails", threadId: a.id, choice: pixel });
    expect(failed).toMatchObject({ state: "error" });
    f.configure({ noImage: false });
    await send({ prompt: "a picks Klein", threadId: a.id, choice: klein });
    expect(f.store.imageChoiceOf(a.id)).toEqual(klein);
    expect(await send({ prompt: "", threadId: a.id, retryOf: failed.jobId })).toMatchObject({ state: "done", choice: pixel });
    expect(f.store.imageChoiceOf(a.id)).toEqual(klein);
    // nothing saved anywhere and a default sent: C keeps the default once it has made a picture
    f.choose(undefined);
    expect(await send({ prompt: "c", threadId: c.id, choice: klein })).toMatchObject({ state: "done", choice: klein });
    expect(f.store.imageChoiceOf(c.id)).toEqual(klein);
  });

  it("A sends the default without a pick, then B picks: A's next send runs what A ran", async () => {
    const f = await fixture(); f.files({ flux: true });
    const moss = { preset: "moss-image", width: 1024, height: 1024 }, klein = general16;
    const a = f.store.createThread(), b = f.store.createThread();
    const send = async (params: Params<"image.generate">) => { const job = await f.module.generate(params); await f.module.wait(job.jobId); return f.events.at(-1)!; };
    // the composer sends the default it shows, with nothing picked anywhere
    expect(await send({ prompt: "a", threadId: a.id, choice: klein })).toMatchObject({ state: "done", choice: klein });
    // B picks MOSS: the picker saves B's choice and the app's last pick
    f.store.setImageChoice(b.id, moss); f.choose(moss);
    expect(await send({ prompt: "b", threadId: b.id, choice: moss })).toMatchObject({ state: "done", choice: moss });
    // A's next send, from the image tool, names nothing: still Klein
    expect(await send({ prompt: "a again", threadId: a.id })).toMatchObject({ state: "done", choice: klein });
    expect(f.store.listThreads().find((t) => t.id === a.id)?.imageChoice).toEqual(klein);
    // a retry in A of an older MOSS card makes the last picture there MOSS; A still sends Klein
    f.store.saveImageJob({ jobId: "00000000-0000-4000-8000-0000000000b1", threadId: a.id, state: "error", choice: moss }, "older");
    expect(await send({ prompt: "", threadId: a.id, retryOf: "00000000-0000-4000-8000-0000000000b1" })).toMatchObject({ state: "done", choice: moss });
    expect(await send({ prompt: "a once more", threadId: a.id })).toMatchObject({ state: "done", choice: klein });
  });

  describe("a default is kept once it has made a picture, only if the thread took nothing since (IR3-60, 80)", () => {
    const moss = { preset: "moss-image", width: 1024, height: 1024 }, klein = { preset: "flux2-klein-4b", width: 1024, height: 1024 };
    const pixel = { preset: "flux2-klein-4b-pixel", width: 768, height: 768 };

    it("a pick in A while A's first default send waits survives that send's picture", async () => {
      const f = await fixture(); f.files({ flux: true });
      const a = f.store.createThread();
      const release = await f.lease.acquire("chat");
      const job = await f.module.generate({ prompt: "a", threadId: a.id, choice: general16 });
      // the user picks MOSS in A while the first picture waits: the picker saves A's choice and Settings
      f.store.setImageChoice(a.id, moss); f.choose(moss);
      release(); await f.module.wait(job.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "done", choice: general16 });
      expect(f.store.imageChoiceOf(a.id), "A's pick kept").toEqual(moss);
    });

    it("an explicit send in A while A's first default waits keeps its pin when the default settles to other files", async () => {
      const f = await fixture(); // Z-Image's and MOSS's files only: Klein, sent, settles to Z-Image int8
      const a = f.store.createThread();
      const release = await f.lease.acquire("chat");
      const first = await f.module.generate({ prompt: "a tree", threadId: a.id, choice: klein });
      // the explicit send pins at send; its own job is called off, so the fake renders one picture
      const second = await f.module.generate({ prompt: "a tree", threadId: a.id, choice: pixel });
      f.module.cancel(second.jobId); await f.module.wait(second.jobId);
      expect(f.store.imageChoiceOf(a.id)).toEqual(pixel);
      release(); await f.module.wait(first.jobId);
      expect(f.events.find((e) => e.jobId === first.jobId && e.state === "done")).toMatchObject({ choice: { preset: "z-image-int8", width: 1024, height: 1024 } });
      expect(f.store.imageChoiceOf(a.id), "the later explicit send's pin").toEqual(pixel);
    });

    // IR3-61 is on the roadmap: a failed first default keeps nothing, so A follows the app's last pick
    it("A's default send fails, B picks: A keeps nothing, so its next send settles again", async () => {
      const f = await fixture(); f.files({ flux: true });
      const a = f.store.createThread(), b = f.store.createThread();
      f.configure({ noImage: true });
      const j = await f.module.generate({ prompt: "a", threadId: a.id, choice: klein }); await f.module.wait(j.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "error" });
      f.configure({ noImage: false });
      f.store.setImageChoice(b.id, moss); f.choose(moss);
      expect(f.store.imageChoiceOf(a.id), "A after failed default").toBeUndefined();
    });

    it("a default is not kept at send; its picture keeps what it settled to and says threads.changed once", async () => {
      const f = await fixture(); // Z-Image's and MOSS's files only: Klein, sent, settles to Z-Image int8
      const a = f.store.createThread();
      const job = await f.module.generate({ prompt: "a tree", threadId: a.id, choice: klein });
      expect(f.store.imageChoiceOf(a.id), "nothing kept at send").toBeUndefined();
      const before = f.changed.length;
      await f.module.wait(job.jobId);
      const settled = { preset: "z-image-int8", width: 1024, height: 1024 };
      expect(f.events.at(-1)).toMatchObject({ state: "done", choice: settled });
      expect(f.store.imageChoiceOf(a.id), "kept as settled").toEqual(settled);
      expect(f.changed.slice(before), "one threads.changed when the default finishes").toEqual([a.id]);
    });

    it("a failed default retried to a picture: the thread's next plain send makes one (IR3-80)", async () => {
      const f = await fixture(); // Z-Image's and MOSS's files only: Klein, sent, settles to Z-Image int8
      const a = f.store.createThread();
      f.configure({ noImage: true });
      const j = await f.module.generate({ prompt: "a tree", threadId: a.id, choice: klein }); await f.module.wait(j.jobId);
      f.configure({ noImage: false });
      const r = await f.module.generate({ prompt: "x", threadId: a.id, retryOf: j.jobId }); await f.module.wait(r.jobId);
      expect(f.events.at(-1)).toMatchObject({ jobId: r.jobId, state: "done" });
      const n = await f.module.generate({ prompt: "a tree", threadId: a.id }); await f.module.wait(n.jobId);
      expect(f.events.at(-1), "next plain send").toMatchObject({ jobId: n.jobId, state: "done" });
    });

    it("two default sends in a fresh thread before the first settles: both make a picture (IR3-80)", async () => {
      const f = await fixture();
      const a = f.store.createThread();
      const release = await f.lease.acquire("chat");
      const j1 = await f.module.generate({ prompt: "a tree", threadId: a.id, choice: klein });
      const j2 = await f.module.generate({ prompt: "a tree", threadId: a.id, choice: klein });
      release(); await f.module.wait(j1.jobId); await f.module.wait(j2.jobId);
      expect(f.events.filter((e) => e.jobId === j2.jobId).at(-1), "second send").toMatchObject({ state: "done" });
      expect(f.store.imageChoiceOf(a.id), "the first settled picture's choice").toEqual({ preset: "z-image-int8", width: 1024, height: 1024 });
    });

    it("a retry of a failed Klein the thread picked is never settled to other files: its card names the file", async () => {
      const f = await fixture(); const thread = f.store.createThread();
      f.store.setImageChoice(thread.id, klein);
      const failed = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(failed.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "error", choice: klein });
      const retry = await f.module.generate({ prompt: "ignored", threadId: thread.id, retryOf: failed.jobId }); await f.module.wait(retry.jobId);
      expect(f.events.at(-1)).toMatchObject({ jobId: retry.jobId, state: "error", errorKind: "image-model", choice: klein });
    });
  });

  it("a thread from before this build (no saved choice) sends with its last image's model, not the app's last pick", async () => {
    const f = await fixture(); f.files({ flux: true });
    const moss = { preset: "moss-image", width: 1024, height: 1024 }, klein = { preset: "flux2-klein-4b", width: 768, height: 1024 };
    const old = f.store.createThread();
    // its last image ran Klein before threads kept a choice; an older one ran MOSS
    f.store.saveImageJob({ jobId: "00000000-0000-4000-8000-0000000000a1", threadId: old.id, state: "done", choice: moss }, "older");
    f.store.saveImageJob({ jobId: "00000000-0000-4000-8000-0000000000a2", threadId: old.id, state: "done", choice: klein }, "last");
    f.choose(moss);
    expect(f.store.imageChoiceOf(old.id)).toEqual(klein);
    expect(f.store.listThreads().find((t) => t.id === old.id)?.imageChoice).toEqual(klein);
    const job = await f.module.generate({ prompt: "again", threadId: old.id }); await f.module.wait(job.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: klein });
  });

  describe("an unset choice runs the first default ComfyUI has every file for", () => {
    it("all files present: the card level's General cell, at 896x896 on 16 GB", async () => {
      const f = await fixture(); f.files({ flux: true });
      const { last } = await run(f);
      expect(last).toMatchObject({ state: "done", choice: general16 });
      expect(f.graphs[0]!["1"]).toMatchObject({ class_type: "UNETLoader" });
      expect(f.graphs[0]!["2"]).toMatchObject({ class_type: "CLIPLoader", inputs: { clip_name: "qwen_3_4b_fp4_flux2.safetensors" } });
    });

    it("Z-Image's files and no Klein: Z-Image int8 at 1024x1024, and nothing names Klein", async () => {
      const f = await fixture(); f.files({ noMoss: true });
      const { last, said } = await run(f);
      expect(last?.message).toBeUndefined();
      expect(last).toMatchObject({ state: "done", choice: { preset: "z-image-int8", width: 1024, height: 1024 } });
      expect(f.graphs[0]!["57:28"]).toMatchObject({ class_type: "UNETLoader" });
      expect(said).not.toMatch(/flux|klein/i);
    });

    it("the list holds the defaults whose files are there, and only those", async () => {
      const f = await fixture();
      f.configure({ missingModel: true }); // no diffusion model listed: neither Z-Image's nor MOSS's
      expect(await presetIds(f)).toEqual([]);
      f.configure({ missingModel: false });
      expect(await presetIds(f)).toEqual(["z-image-int8", "moss-image", ...moss16]);
      f.files({ noMoss: true });
      expect(await presetIds(f)).toEqual(["z-image-int8"]);
    });

    it("a saved pixel-art choice stays pixel art, with every default's files there too", async () => {
      const f = await fixture(); f.files({ flux: true });
      f.choose({ preset: "flux2-klein-4b-pixel", width: 768, height: 768 });
      const { last } = await run(f);
      expect(last).toMatchObject({ state: "done", choice: { preset: "flux2-klein-4b-pixel", width: 768, height: 768 } });
      expect(f.graphs[0]!["15"]).toMatchObject({ class_type: "ImageQuantize" });
      expect((await f.module.presets()).current).toMatchObject({ preset: { id: "flux2-klein-4b-pixel" } });
    });

    it("a default whose files went missing since the last read is passed over in the job, without a word", async () => {
      const f = await fixture(); f.files({ flux: true });
      expect((await f.module.presets()).current).toMatchObject({ preset: { id: general16.preset } });
      f.files({ flux: false });
      const { last, said } = await run(f);
      expect(last).toMatchObject({ state: "done", choice: { preset: "z-image-int8", width: 1024, height: 1024 } });
      expect(said).not.toMatch(/flux|klein/i);
    });

    it("the composer sends the default it shows: with nothing saved it settles the same way", async () => {
      const f = await fixture(); f.files({ flux: true });
      await f.module.presets();
      f.files({ flux: false });
      const job = await f.module.generate({ prompt: "a tree", choice: general16 }); await f.module.wait(job.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "done", choice: { preset: "z-image-int8", width: 1024, height: 1024 } });
      expect(f.events.map((e) => e.message ?? "").join(" ")).not.toMatch(/flux|klein/i);
    });

    it("a sent choice that is no default runs as sent, saved or not", async () => {
      const f = await fixture(); f.files({ flux: true });
      const job = await f.module.generate({ prompt: "a tree", choice: { preset: "flux2-klein-4b-pixel", width: 768, height: 768 } }); await f.module.wait(job.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "done", choice: { preset: "flux2-klein-4b-pixel", width: 768, height: 768 } });
    });

    it("a saved Klein whose files are gone is never swapped: its card names the file", async () => {
      const f = await fixture();
      f.choose({ preset: "flux2-klein-4b", width: 1024, height: 1024 });
      const job = await f.module.generate({ prompt: "a tree" }); await f.module.wait(job.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-model", choice: { preset: "flux2-klein-4b" } });
      expect(f.events.at(-1)?.detail).toMatch(/flux-2-klein-4b-fp8/);
    });

    it("a retry of a failed default card settles again from the files ComfyUI has now", async () => {
      const f = await fixture(); const thread = f.store.createThread();
      f.configure({ missingModel: true });
      const failed = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(failed.jobId);
      expect(f.events.at(-1)).toMatchObject({ state: "error", choice: { preset: general16.preset } });
      f.configure({ missingModel: false });
      const retry = await f.module.generate({ prompt: "ignored", threadId: thread.id, retryOf: failed.jobId }); await f.module.wait(retry.jobId);
      expect(f.events.at(-1)).toMatchObject({ jobId: retry.jobId, state: "done", choice: { preset: "z-image-int8", width: 1024, height: 1024 } });
    });
  });

  it("a retry of a thread's failed default is still the default after another thread picks a setup", async () => {
    const f = await fixture(); const a = f.store.createThread(), b = f.store.createThread();
    f.configure({ missingModel: true });
    const failed = await f.module.generate({ prompt: "a tree", threadId: a.id }); await f.module.wait(failed.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error" });
    f.configure({ missingModel: false });
    const moss = { preset: "moss-image", width: 1024, height: 1024 };
    f.choose(moss);
    const other = await f.module.generate({ prompt: "a tree", threadId: b.id }); await f.module.wait(other.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: moss });
    const retry = await f.module.generate({ prompt: "ignored", threadId: a.id, retryOf: failed.jobId }); await f.module.wait(retry.jobId);
    expect(f.events.at(-1)).toMatchObject({ jobId: retry.jobId, state: "done", choice: { preset: "z-image-int8", width: 1024, height: 1024 } });
  });

  it("refuses an unknown preset or a size it does not run at before any job, and names a missing file once", async () => {
    const f = await fixture();
    await expect(f.module.generate({ prompt: "a tree", choice: { preset: "nope", width: 768, height: 512 } })).rejects.toMatchObject({ code: "image-model" });
    await expect(f.module.generate({ prompt: "a tree", choice: { preset: "moss-image", width: 640, height: 480 } })).rejects.toMatchObject({ code: "image-model" });
    expect(f.events).toEqual([]);
    f.files({ noMoss: true });
    f.choose({ preset: "moss-image", width: 768, height: 1024 });
    const job = await f.module.generate({ prompt: "a tree" }); await f.module.wait(job.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "image-model", message: "A file the picture model needs isn't installed.", detail: expect.stringMatching(/^qwen3\.5_9b_w4a8_gptq\.safetensors belongs in .*text_encoders/) });
  });

  it("a retry runs its failed job's preset and size, whatever is chosen now", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    f.choose({ preset: "moss-image", width: 768, height: 1024 });
    f.configure({ missingModel: true });
    const failed = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(failed.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error" });
    f.configure({ missingModel: false });
    f.choose({ preset: "z-image-int8", width: 1024, height: 1024 });
    const retry = await f.module.generate({ prompt: "ignored", threadId: thread.id, retryOf: failed.jobId }); await f.module.wait(retry.jobId);
    expect(f.events.at(-1)).toMatchObject({ jobId: retry.jobId, state: "done", choice: { preset: "moss-image", width: 768, height: 1024 } });
    expect(f.graphs.at(-1)!["18:6"]!.inputs).toMatchObject({ width: 768, height: 1024 });
  });
});

it("serves only token-authorized PNGs inside images, refusing traversal and symlinks", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "gates-files-")); dirs.push(dir); await mkdir(path.join(dir, "images"));
  await writeFile(path.join(dir, "images", "job.png"), png); await writeFile(path.join(dir, "outside.png"), png);
  await symlink(path.join(dir, "outside.png"), path.join(dir, "images", "link.png"));
  const server = await startWsServer({ port: 0, token: "test-launch", allowedOrigins: [], handlers: {}, dataDir: dir }); instances.push(server);
  const base = `http://127.0.0.1:${server.port}`;
  expect((await fetch(`${base}/files/images/job.png?token=bad`)).status).toBe(401);
  const ok = await fetch(`${base}/files/images/job.png?token=test-launch`); expect(ok.status).toBe(200); expect(ok.headers.get("content-type")).toBe("image/png");
  expect(Buffer.from(await ok.arrayBuffer())).toEqual(png);
  for (const url of ["/files/images/%2e%2e%2foutside.png", "/files/images/link.png"]) expect((await fetch(`${base}${url}?token=test-launch`)).status).toBe(404);
});

const nvidia = (total: number, free = total, occupants: GpuStatus["occupants"] = []): GpuStatus => ({ vendor: "nvidia", totalBytes: total, freeBytes: free, occupants, systemMemoryAvailableBytes: 0, measuredAt: 0 });

describe("the card Image mode is judged by: each tier's row by its memory, no default under 4 GB, the CPU cell alone on the CPU", () => {
  const gib = 1024 ** 3, mib = 1024 ** 2;
  const none: GpuStatus = { vendor: "none", occupants: [], systemMemoryAvailableBytes: 0, measuredAt: 0 };

  it("is the card's memory to the nearest GB, whatever other programs hold now; 0 on the CPU; unknown when unread", () => {
    // owner ruling 2026-11-13: the measure is the card's memory, not what is free now
    const held = nvidia(16_303 * mib, 2 * gib, [
      { label: "app-chat", bytes: 2 * gib, kind: "chat-model", protected: false },
      { label: "another program", bytes: 11 * gib, kind: "other-app", protected: true },
    ]);
    expect(imageRoom(held, false)).toBe(16 * gib);
    expect(imageRoom(nvidia(8188 * mib, 0), false), "an 8 GB card reports 8188 MiB").toBe(8 * gib);
    expect(imageRoom(nvidia(12 * gib), true), "ComfyUI on the CPU").toBe(0);
    expect(imageRoom(none, undefined), "no GPU, ComfyUI not read").toBe(0);
    expect(imageRoom(none, false), "no NVIDIA GPU, but ComfyUI has another").toBeUndefined();
    expect(imageRoom({ ...none, vendor: "unreadable" }, undefined)).toBeUndefined();
    expect(imageRoom(undefined, undefined)).toBeUndefined();
  });

  it.each([
    [16, "general--r2-2a-klein-compact8", [["flux2-klein-4b", "Fast"], ["z-image-int8", "Balanced"], ["moss-image", "Best"]]],
    [8, "general--fit-8b-klein-compact8", [["flux2-klein-4b", "Fast"], ["z-image-int8", "Balanced"], ["moss-image", "Best"]]],
    [6, "general--fit-8b-klein-compact8", [["flux2-klein-4b-compact", "Fast"], ["z-image-int8", "Balanced"], ["moss-image", "Best"]]],
    [4, "general--fit-4a-klein-compact8", [["flux2-klein-4b-compact", "Fast and balanced"], ["moss-image", "Best"]]],
  ])("a %i GB card with 1 GiB free: the default is %s, and the tier rows are these", async (card, current, rows) => {
    // what is free now never moves the tier: the job's own fit check judges the moment it runs
    const f = await fixture({ gpuStatus: async () => nvidia(card * gib, gib) }); f.files({ flux: true });
    const listed = await f.module.presets();
    expect([...listed.presets, ...listed.others ?? []].filter((p) => p.tier !== undefined).map((p) => [p.id, p.tier])).toEqual(rows);
    expect(listed.current).toMatchObject({ preset: { id: current } });
    expect(listed.noGpu).toBeUndefined();
  });

  it("ComfyUI on the CPU: no tier row, the basic-PC cells, the list says it is slow, and a send with nothing picked runs the CPU General cell", async () => {
    const f = await fixture({ gpuStatus: async () => none }); f.files({ flux: true });
    f.configure({ cpu: true });
    const listed = await f.module.presets();
    expect(listed.noGpu).toBeUndefined();
    expect(listed.slow).toBe(SLOW);
    expect([...listed.presets, ...listed.others ?? []].filter((p) => p.tier !== undefined)).toEqual([]);
    // Klein's one row on the CPU is the compact setup: the full one fits no card here
    expect(listed.presets.map((p) => p.id)).toEqual(["flux2-klein-4b-compact", "z-image-int8", "moss-image", ...cellsFor("cpu").map((c) => c.id)]);
    const cpuGeneral = { preset: "general--cpu-klein-fp4-768-2", width: 768, height: 768 };
    expect(listed.current).toMatchObject({ preset: { id: cpuGeneral.preset }, width: 768, height: 768 });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: cpuGeneral });
    expect(f.graphs.at(-1)!["1"]).toMatchObject({ class_type: "UNETLoader", inputs: { weight_dtype: "fp8_e4m3fn" } });
  });

  it.each([
    ["on the processor", true, RUN_LIMIT_MS.cpu],
    ["on a card", false, RUN_LIMIT_MS.card],
  ])("a picture that runs past the limit %s: stopped at that computer's limit, the words say so, and the image engine stays up for the next picture", async (_, cpu, limit) => {
    // A first picture on a computer with no card ran one of two steps in 9 minutes and was stopped at
    // 10, with words that blamed an engine that was running all along.
    const f = await fixture({ gpuStatus: async () => cpu ? none : nvidia(16 * gib), idleMs: 3_600_000 }); f.files({ flux: true });
    f.configure({ cpu, hold: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    // the room is read once the job holds the lease: a computer with no card gets its own limit from the first picture
    await vi.advanceTimersByTimeAsync(limit - 1_000);
    expect(f.events.at(-1)?.state).toBe("running");
    await vi.advanceTimersByTimeAsync(1_200);
    await f.module.wait(jobId);
    expect(RUN_LIMIT_MS.cpu).toBeGreaterThanOrEqual(5 * 4 * 60_000); // five times the slowest picture Settings promises
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "timeout", message: ranLong(limit / 60_000) });
    expect(f.events.at(-1)?.message).toContain("the image engine");
    expect(f.calls.filter((c) => c === "/interrupt")).toHaveLength(1);
    expect(f.calls).not.toContain("stop");
    expect(f.module.current()).toMatchObject({ state: "ready" });
    // the next picture runs on the same engine
    f.configure({ hold: false });
    const next = await f.module.generate({ prompt: "a tree" });
    await f.module.wait(next.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done" });
    expect(f.calls.filter((c) => c === "start")).toHaveLength(0);
  });

  it("Stop on the processor: the card says it is stopping while the engine ends its step, Stop stays answered, and the next picture waits its turn", async () => {
    // A processor step runs for minutes and the engine checks the interrupt between steps: the cancel
    // gave up after 30 s, the status became an error and the next picture was refused.
    const f = await fixture({ gpuStatus: async () => none, idleMs: 3_600_000 }); f.files({ flux: true });
    f.configure({ cpu: true, hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    expect(f.module.cancel(jobId)).toEqual({ cancelled: true });
    await vi.advanceTimersByTimeAsync(31_000);
    expect(f.module.current().state).toBe("busy");
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "running", phase: "stopping", progress: 0.5 });
    expect(f.module.cancel(jobId)).toEqual({ cancelled: true });
    const next = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(f.events.filter((e) => e.jobId === next.jobId).map((e) => e.state)).toEqual(["queued"]);
    expect(f.module.current().state).toBe("busy");
    // the step ends and the engine lets go: the first is cancelled, the second runs
    f.configure({ stuck: false, hold: false });
    await vi.advanceTimersByTimeAsync(12_000);
    await f.module.wait(jobId); await f.module.wait(next.jobId);
    expect(f.events.filter((e) => e.jobId === jobId).at(-1)).toMatchObject({ state: "cancelled" });
    expect(f.events.filter((e) => e.jobId === next.jobId).at(-1)).toMatchObject({ state: "done" });
    expect(f.module.current().state).toBe("ready");
  });

  it("a Stop on a card past 30 s: the card still says it is stopping and the engine reads busy, until the engine lets go", async () => {
    const f = await fixture({ gpuStatus: async () => nvidia(16 * gib), idleMs: 3_600_000 }); f.files({ flux: true });
    f.configure({ hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId);
    await vi.advanceTimersByTimeAsync(30_200);
    expect(f.module.current()).toMatchObject({ state: "busy", detail: STUCK_HOLD_NOTE });
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "running", phase: "stopping", progress: 0.5 });
    expect(f.module.cancel(jobId)).toEqual({ cancelled: true });
    f.configure({ stuck: false }); await vi.advanceTimersByTimeAsync(12_000); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "cancelled" });
    expect(f.module.current().state).toBe("ready");
  });

  it.each([
    // on a card the engine (one the app did not start) is given the hold after the 30 s as well
    ["on a card", false, RUN_LIMIT_MS.card, 30_000 + STUCK_HOLD_MS],
    ["on the processor", true, RUN_LIMIT_MS.cpu, RUN_LIMIT_MS.cpu],
  ])("a picture past its limit %s whose engine has not let go says it is still stopping, never that it stopped", async (_, cpu, limit, wait) => {
    const f = await fixture({ gpuStatus: async () => cpu ? none : nvidia(16 * gib), idleMs: 3_600_000 }); f.files({ flux: true });
    f.configure({ cpu, hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    await vi.advanceTimersByTimeAsync(limit + 1_000);
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "running", phase: "stopping" });
    await vi.advanceTimersByTimeAsync(wait + 1_000); await f.module.wait(jobId);
    const said = f.events.at(-1)!;
    expect(said).toMatchObject({ state: "error", errorKind: "timeout", message: ranLong(limit / 60_000, false) });
    expect(said.message).toContain("still stopping");
    expect(said.message).not.toContain("stopped it");
    if (cpu) {
      // on the processor a try now waits for the engine instead of being refused
      f.configure({ hold: false });
      const next = await f.module.generate({ prompt: "a tree" });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(f.events.filter((e) => e.jobId === next.jobId).at(-1)?.state).not.toBe("error");
      f.configure({ stuck: false });
      await vi.advanceTimersByTimeAsync(12_000); await f.module.wait(next.jobId);
      expect(f.events.filter((e) => e.jobId === next.jobId).at(-1)).toMatchObject({ state: "done" });
    } else { f.configure({ stuck: false }); await vi.advanceTimersByTimeAsync(12_000); }
  });

  it("the processor build on disk: pictures run on the processor, with its limit and its settings, whatever card shows up later", async () => {
    // A computer set up with no card (the processor build) later shows a 3 GB card: with the engine
    // idle the room fell back to the card, "no GPU" refused every send, and the engine on disk works.
    const own = { active: false };
    let f!: Awaited<ReturnType<typeof fixture>>;
    f = await fixture({ own: {
      installed: () => true, address: () => "http://127.0.0.1:41234",
      build: () => ({ version: "1.0.0-cpu", cpu: true }),
      inspect: async () => ({ present: true, active: own.active, activeState: own.active ? "active" : "inactive", pid: own.active ? 77 : 0 }),
      start: async () => { own.active = true; f.configure({ answering: true, cpu: true }); },
      stop: async () => { own.active = false; f.configure({ answering: false }); },
      onExit: () => {},
    }, gpuStatus: async () => nvidia(3 * gib), idleMs: 3_600_000 });
    f.files({ flux: true }); f.configure({ answering: false });
    await f.module.status();
    expect(f.module.engine().room).toBe(0);
    const listed = await f.module.presets();
    expect(listed.noGpu).toBeUndefined();
    expect(listed.slow).toBe(SLOW);
    f.configure({ hold: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    const cpuGeneral = { preset: "general--cpu-klein-fp4-768-2", width: 768, height: 768 };
    expect(f.events.at(-1)).toMatchObject({ state: "running", choice: cpuGeneral });
    // past the card's limit and still running: the processor's limit applies
    await vi.advanceTimersByTimeAsync(RUN_LIMIT_MS.card + 1_000);
    expect(f.events.at(-1)?.state).toBe("running");
    f.configure({ hold: false });
    await vi.advanceTimersByTimeAsync(2_000); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: cpuGeneral });
    // nothing to measure on a card the picture does not use
    expect(f.measurements()).toBe(0);
  });

  it("a picture that waits past its turn says it never started, not that the engine was not ready", async () => {
    const f = await fixture({ gpuStatus: async () => none }); f.files({ flux: true });
    f.configure({ cpu: true }); vi.useFakeTimers();
    const release = await f.lease.acquire("chat");
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.advanceTimersByTimeAsync(1_800_001);
    await f.module.wait(jobId); release();
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "timeout", message: waitedLong(30) });
  });

  it("a pick an older build saved of a setup this build removed (SDXL Lightning) runs what nothing picked runs, from Settings or a thread, and the image tool never names it", async () => {
    const f = await fixture({ gpuStatus: async () => none }); f.files({ flux: true });
    f.configure({ cpu: true });
    const gone = { preset: "sdxl-lightning", width: 1024, height: 1024 };
    const cpuGeneral = { preset: "general--cpu-klein-fp4-768-2", width: 768, height: 768 };
    f.choose(gone);
    expect((await f.module.presets()).current).toMatchObject({ preset: { id: cpuGeneral.preset } });
    const plain = await f.module.generate({ prompt: "a red fox" }); await f.module.wait(plain.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: cpuGeneral });
    const t = f.store.createThread();
    f.store.setImageChoice(t.id, gone);
    const kept = await f.module.generate({ prompt: "a red fox", threadId: t.id }); await f.module.wait(kept.jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: cpuGeneral });
    expect(imageToolChoice({ imageGen: true, imageChoice: gone }, true)?.preset).not.toBe("sdxl-lightning");
    // a workflow ComfyUI lists is kept although its list is not read yet: only the app's own removed setups pass
    expect(imageToolChoice({ imageGen: true, imageChoice: { preset: "template:image_flux2_klein", width: 1024, height: 1024 } }, true)?.preset).toBe("template:image_flux2_klein");
  });

  it.each([
    ["a 3 GB card", nvidia(3 * gib), false],
  ])("%s: no tier row, the list says why, and a send with nothing picked is refused with that reason", async (_, gpu, cpu) => {
    const f = await fixture({ gpuStatus: async () => gpu }); f.files({ flux: true });
    f.configure({ cpu });
    const listed = await f.module.presets();
    // the card's size, not what is free: no "free" in it
    expect(listed.noGpu).toBe("Image mode needs a GPU with 4 GB.");
    expect([...listed.presets, ...listed.others ?? []].filter((p) => p.tier !== undefined)).toEqual([]);
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit", message: NO_GPU });
    expect(f.calls).not.toContain("/prompt");
  });
});

/** The compact General cell at 512x512 his warm images ran, and the pixel-art cell at 640x640 (Windows report WIN-MEM-03). */
const GENERAL_512: ImageChoice = { preset: "general--fit-8b-klein-compact8", width: 512, height: 512 };
const PIXEL_640: ImageChoice = { preset: "pixel-art--r2-1a-klein-compact8", width: 640, height: 640 };
const GIB = 1024 ** 3;

/**
 * An external ComfyUI on this computer (a Settings address) with DynamicVRAM, as WIN-MEM-03 read
 * it: /system_stats says torch holds 32 MiB of a 6 GiB card while its weights hold the rest, and
 * no process row says how much. The GPU has 5.2 GiB free while ComfyUI holds nothing; a render
 * leaves its weights in, 3,757,325,224 bytes free; /free gives them back. The real memory owner
 * decides; no Ollama answers (nothing of chat is in memory).
 */
async function externalEngine() {
  const dataDir = await mkdtemp(path.join(tmpdir(), "gates-image-"));
  dirs.push(dataDir);
  const lease = createGpuLease();
  const store = openThreadStore(path.join(dataDir, "threads.sqlite"));
  instances.push({ close: async () => store.close() });
  const events: ImageEvent[] = [];
  const order: string[] = [];
  const state = { free: 5.2 * GIB, pending: [] as unknown[], prompts: 0 };
  let socket: EventTarget | undefined;
  let module: ImageModule | undefined;
  const memory = createMemoryOwner({
    ollamaUrl: () => undefined,
    listLoaded: async () => [],
    replying: () => [],
    engine: () => module,
    readFree: async () => state.free,
    waitMs: 200, pollMs: 5,
  });
  module = createImageModule({
    dataDir, lease, store, requiredBytes: 4.5 * GIB, idleMs: 60_000, log: () => {},
    localAddresses: () => ["192.168.1.20"], lookupHost: fakeLookup,
    settings: () => ({ imageGen: true, comfyUrl: "http://mybox:8188" }),
    memory,
    readGpu: async () => { order.push("measure"); return { freeBytes: state.free, holders: "python3 (unknown)", tenants: [] }; },
    service: { inspect: async () => { throw new Error("an external ComfyUI's unit is never read"); }, start: async () => { throw new Error("never started"); }, stop: async () => { throw new Error("never stopped"); } },
    socket: () => {
      socket = new EventTarget();
      Object.defineProperty(socket, "readyState", { value: 1 });
      Object.assign(socket, { close() {} });
      return socket as WebSocket;
    },
    fetch: async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/system_stats") return Response.json({ system: { comfyui_version: "fake" }, devices: [{ name: "cuda:0", type: "cuda", vram_total: 6_442_123_264, vram_free: 3_757_325_224, torch_vram_total: 33_554_432, torch_vram_free: 0 }] });
      if (url.pathname === "/object_info") return Response.json(comfyInfo(KLEIN_COMPACT_FILES, ZIMAGE_FILES));
      if (url.pathname === "/queue") return Response.json({ queue_running: [], queue_pending: state.pending });
      if (url.pathname === "/free") { order.push("free"); state.free = 5.2 * GIB; return new Response(null, { status: 200 }); }
      if (url.pathname === "/prompt") {
        order.push("prompt");
        state.prompts += 1;
        const id = `p${state.prompts}`;
        state.free = 3_757_325_224; // the weights stay in after the render
        queueMicrotask(() => socket?.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ type: "executing", data: { prompt_id: id, node: null } }) })));
        return Response.json({ prompt_id: id });
      }
      if (url.pathname.startsWith("/history/")) {
        const id = decodeURIComponent(url.pathname.slice("/history/".length));
        return Response.json({ [id]: { outputs: { "8": { images: [{ filename: "out.png", subfolder: "", type: "output" }] } } } });
      }
      if (url.pathname === "/view") return new Response(png);
      throw new Error(`unexpected ${url.pathname}`);
    },
    push: (channel, payload) => { if (channel === "image.event") events.push(payload as ImageEvent); },
  } as ImageDeps);
  instances.push(module);
  const runOne = async (choice: ImageChoice) => {
    const { jobId } = await module!.generate({ prompt: "a tree", choice });
    await module!.wait(jobId);
    return events.filter((e) => e.jobId === jobId).at(-1)!;
  };
  /** The job ended done; a refusal's own sentence is the failure message. */
  const done = async (choice: ImageChoice) => {
    const end = await runOne(choice);
    expect(end.state, end.message).toBe("done");
  };
  return { module, memory, order, state, run: runOne, done };
}

describe("one thing in memory: the image engine (WIN-MEM-03)", () => {
  it("two more same-setup images are admitted beside an external ComfyUI's warm weights; nothing is credited, nothing refused", async () => {
    const e = await externalEngine();
    await e.done(GENERAL_512);
    // 3.5 GiB free with the weights in: the old fit credited 32 MiB and refused the next one.
    expect(e.state.free).toBe(3_757_325_224);
    // The setup the first job settled to (an unset choice settles to the default) is what is in memory.
    const first = e.memory.status().resident;
    expect(first).toMatchObject({ kind: "image" });
    const mark = e.order.length;
    await e.done(GENERAL_512);
    await e.done(GENERAL_512);
    expect(e.order.slice(mark)).toEqual(["prompt", "prompt"]);
    expect(e.memory.status().resident).toEqual(first);
  });

  it("a different setup at 640x640 frees the engine while its queue is empty, then measures", async () => {
    const e = await externalEngine();
    await e.run(GENERAL_512);
    const mark = e.order.length;
    await e.done(PIXEL_640);
    expect(e.order.slice(mark)).toEqual(["free", "measure", "prompt"]);
    expect(e.memory.status().resident).toMatchObject({ kind: "image", setup: "pixel-art--r2-1a-klein-compact8 640x640" });
  });

  it("with another client's job pending, no /free is sent: the job measures and refuses with that reason", async () => {
    const e = await externalEngine();
    await e.run(GENERAL_512);
    e.state.pending = [[0, "someone-else"]];
    const mark = e.order.length;
    const end = await e.run(PIXEL_640);
    expect(e.order.slice(mark)).toEqual(["measure"]);
    expect(end).toMatchObject({ state: "error", errorKind: "wont-fit" });
    expect(end.message).toMatch(/ComfyUI is running another job/);
  });
});

describe("what an image refusal names", () => {
  const whisper = { pid: 7, usedBytes: 2 * GIB, label: "whisper-server", role: "whisper" };

  it("never tells a person to close whisper: alone on the card it names nothing", () => {
    expect(fitSentence(15 * GIB, 14 * GIB, [whisper], [])).toBe("The image needs 15.0 GiB and 14.0 GiB is free.");
  });

  it("names the next program down when whisper holds the most", () => {
    const smaller = { pid: 9, usedBytes: GIB, label: "Discord" };
    expect(fitSentence(15 * GIB, 13 * GIB, [whisper, smaller], [])).toBe("The image needs 15.0 GiB and 13.0 GiB is free; Discord holds 1.0 GiB, close it.");
  });
});

const seedOf = (graph: Record<string, { inputs: Record<string, unknown> }>): unknown => {
  const sampler = Object.values(graph).find((node) => typeof node.inputs["seed"] === "number" || typeof node.inputs["noise_seed"] === "number");
  return sampler?.inputs["seed"] ?? sampler?.inputs["noise_seed"];
};

const ownEngine = (installed: () => boolean) => ({
  installed, address: () => "http://127.0.0.1:41234",
  inspect: async () => ({ present: installed(), active: false, activeState: "inactive", pid: 0 }),
  start: async () => {}, stop: async () => {}, onExit: () => {},
});

const engineAt = (port: number) => ({ ...ownEngine(() => true), address: () => `http://127.0.0.1:${port}` });

async function timedPicture() {
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  const times = { saved: 0 };
  const f = await fixture({
    readGpu: async () => { vi.advanceTimersByTime(30_000); return { freeBytes: 20_000, holders: "" }; },
    thumbnail: async () => { vi.advanceTimersByTime(2_000); times.saved = Date.now(); },
  });
  f.sendFrames(() => { vi.advanceTimersByTime(4_000); return [frame("progress", { value: 1, max: 1 }), frame("executing", { node: null })]; });
  const thread = f.store.createThread();
  const release = await f.lease.acquire("chat");
  const sent = Date.now();
  const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id });
  vi.advanceTimersByTime(60_000);
  release();
  await f.module.wait(jobId);
  return { f, sent, saved: times.saved, picture: f.store.pictures.list({ limit: 1 }).pictures[0] };
}

describe("what a finished picture and the image status say", () => {
  it("a send that names a seed runs that seed, and the picture keeps it", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id, seed: 4242 }); await f.module.wait(jobId);
    expect(seedOf(f.graphs[0]!)).toBe(4242);
    expect(f.store.pictures.list({ limit: 1 }).pictures[0]).toMatchObject({ jobId, seed: 4242 });
  });

  it("a send with no seed draws a new one each time from the random source", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.25);
    const first = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(first.jobId);
    random.mockReturnValue(0.5);
    const second = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(second.jobId);
    expect(f.graphs.map(seedOf)).toEqual([2 ** 30, 2 ** 31]);
  });

  it("a job that settles to other files than the button names sends every window the list read again", async () => {
    const f = await fixture(); f.files({ flux: true });
    await f.module.status();
    await f.presetsSent(1);
    expect((await f.module.presets()).presets.map((p) => p.id)).toContain("flux2-klein-4b");
    f.files({ flux: false });
    const before = f.presets.length;
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: { preset: "z-image-int8" } });
    await vi.waitFor(() => expect(f.presets).toHaveLength(before + 1));
    expect(f.presets.at(-1)?.presets.map((p) => p.id)).not.toContain("flux2-klein-4b");
  });

  it("a picture's run time is ComfyUI's time making it: the wait for the card and the freeing before it are left out", async () => {
    const { f, picture } = await timedPicture();
    expect(f.events.at(-1)).toMatchObject({ state: "done", runMs: 4_000 });
    expect(picture?.runMs).toBe(4_000);
  });

  it("a picture's sent time is when it was sent, not when its turn came", async () => {
    const { sent, picture } = await timedPicture();
    expect(picture?.queuedAt).toBe(sent);
  });

  it("a picture's done time is when its file was saved", async () => {
    const { sent, saved, picture } = await timedPicture();
    expect(saved).toBeGreaterThan(sent);
    expect(picture?.doneAt).toBe(saved);
  });

  it("a finished picture's size is the file's own, not the size the job asked for; a file that does not say keeps the job's size", async () => {
    const f = await fixture(); const thread = f.store.createThread();
    vi.mocked(pngFacts).mockResolvedValueOnce({ width: 640, height: 480, text: {} });
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id, choice: { preset: "z-image-int8", width: 1024, height: 1024 } }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done", choice: { width: 1024, height: 1024 } });
    expect(f.store.pictures.list({ limit: 1 }).pictures[0]).toMatchObject({ jobId, width: 640, height: 480 });
    vi.mocked(pngFacts).mockResolvedValueOnce(undefined);
    const unsaid = await f.module.generate({ prompt: "a tree", threadId: thread.id, choice: { preset: "z-image-int8", width: 1024, height: 768 } }); await f.module.wait(unsaid.jobId);
    expect(f.store.pictures.list({ limit: 2 }).pictures.find((p) => p.jobId === unsaid.jobId)).toMatchObject({ width: 1024, height: 768 });
  });

  it("with no address in Settings and no engine of the app's, the ComfyUI read is this computer's at 127.0.0.1:8188, under its service", async () => {
    const f = await fixture(); f.configure({ answering: false });
    expect(await f.module.status()).toMatchObject({ state: "stopped", baseUrl: "http://127.0.0.1:8188" });
    expect(f.calls).toContain("inspect");
  });

  it("the app's own engine, stopped, is marked its own; a ComfyUI at an address in Settings or behind the service is not", async () => {
    const f = await fixture({ own: ownEngine(() => true) }); f.configure({ answering: false });
    expect(await f.module.status()).toMatchObject({ state: "stopped", baseUrl: "http://127.0.0.1:41234", own: true });
    f.configure({ comfyUrl: "http://127.0.0.1:9999" });
    const addressed = await f.module.status();
    expect(addressed).toMatchObject({ state: "missing", baseUrl: "http://127.0.0.1:9999" });
    expect(addressed.own).toBeUndefined();
    const unit = await fixture(); unit.configure({ answering: false });
    const found = await unit.module.status();
    expect(found).toMatchObject({ state: "stopped", baseUrl: "http://127.0.0.1:8188" });
    expect(found.own).toBeUndefined();
  });

  it("with image generation off, nowhere is said only when there is no engine of the app's, no address, no service and nothing at the default address", async () => {
    const own = { installed: false };
    const f = await fixture({ own: ownEngine(() => own.installed) });
    f.configure({ enabled: false, answering: false, present: false });
    const nowhere = async () => (await f.module.status()).nowhere;
    expect(await nowhere()).toBe(true);
    own.installed = true;
    expect(await nowhere()).toBeUndefined();
    own.installed = false;
    f.configure({ present: true });
    expect(await nowhere()).toBeUndefined();
    f.configure({ present: false, answering: true });
    expect(await nowhere()).toBeUndefined();
    f.configure({ answering: false });
    expect(await nowhere()).toBe(true);
    f.configure({ comfyUrl: "http://127.0.0.1:9999" });
    expect(await nowhere()).toBeUndefined();
  });

  it("an image unloads the chat model only for a ComfyUI on this computer on a card with room; not on the processor, elsewhere, on a small card or before the card is read", async () => {
    const card = await fixture({ gpuStatus: async () => nvidia(16 * GIB) });
    expect((await card.module.presets()).unloadsChat).toBe(true);
    const processor = await fixture({ gpuStatus: async () => nvidia(16 * GIB) }); processor.configure({ cpu: true });
    expect(await processor.module.presets()).toMatchObject({ slow: SLOW });
    expect((await processor.module.presets()).unloadsChat).toBeUndefined();
    const remote = await fixture({ gpuStatus: async () => nvidia(16 * GIB) }); remote.configure({ comfyUrl: "http://remote-comfy:8188" });
    expect((await remote.module.presets()).unloadsChat).toBeUndefined();
    const small = await fixture({ gpuStatus: async () => nvidia(2 * GIB) });
    expect(await small.module.presets()).toMatchObject({ noGpu: NO_GPU });
    expect((await small.module.presets()).unloadsChat).toBeUndefined();
    const unread = await fixture();
    expect((await unread.module.presets()).unloadsChat).toBeUndefined();
  });
});

const iface = (address: string, family: "IPv4" | "IPv6"): os.NetworkInterfaceInfo => family === "IPv4"
  ? { address, family, netmask: "255.255.255.0", mac: "00:00:00:00:00:00", internal: false, cidr: null }
  : { address, family, netmask: "ffff:ffff:ffff:ffff::", mac: "00:00:00:00:00:00", internal: false, cidr: null, scopeid: 0 };

const sixteenGib = async () => nvidia(16 * GIB);
const twoCards = async (args: readonly string[]) => args[0]?.startsWith("--query-gpu") ? "16303, 4000, 12303\n8192, 0, 8192\n" : "2101, /usr/local/bin/whisper-server, 2150\n";

describe("what the image module keeps, reads and says", () => {
  it("the folder that holds every download place is the deepest one they share, the first itself when it holds the rest", () => {
    expect(sharedFolder(["/models/vae"])).toBe(path.resolve("/models/vae"));
    expect(sharedFolder(["/models", "/models/vae", "/models/loras/style"])).toBe(path.resolve("/models"));
    expect(sharedFolder(["/models/vae", "/models/loras"])).toBe(path.resolve("/models"));
    expect(sharedFolder(["/models", "/models-old/vae"])).toBe(path.resolve("/"));
  });

  it("a kept file list from before node classes were kept lists every setup its files allow, until ComfyUI is read again", async () => {
    const f = await fixture();
    const first = (await f.module.presets()).presets.map((p) => p.id);
    expect(first.length).toBeGreaterThan(0);
    const kept = JSON.parse(await readFile(path.join(f.dataDir, "image-files.json"), "utf8")) as { classes?: unknown };
    expect(kept.classes).toEqual(expect.any(Array));
    const old = { ...kept };
    delete old.classes;
    const dataDir = await mkdtemp(path.join(tmpdir(), "gates-image-old-")); dirs.push(dataDir);
    await writeFile(path.join(dataDir, "image-files.json"), JSON.stringify(old));
    const restarted = await fixture({ dataDir });
    restarted.configure({ answering: false });
    expect((await restarted.module.presets()).presets.map((p) => p.id)).toEqual(first);
    restarted.configure({ answering: true });
    await restarted.module.presets();
    const read = JSON.parse(await readFile(path.join(dataDir, "image-files.json"), "utf8")) as { classes?: unknown };
    expect(read.classes).toEqual(expect.any(Array));
  });

  it("the app's own engine keeps its file list at a new port after a restart; another ComfyUI at the old port does not get it", async () => {
    const f = await fixture({ own: engineAt(41001) });
    const first = await f.module.presets();
    expect(first.presets.length).toBeGreaterThan(0);
    const restarted = await fixture({ dataDir: f.dataDir, own: engineAt(41002) });
    restarted.configure({ answering: false });
    expect((await restarted.module.presets()).presets).toEqual(first.presets);
    expect(restarted.module.runnable()).toBe(true);
    const outside = await fixture({ dataDir: f.dataDir });
    outside.configure({ answering: false, comfyUrl: "http://127.0.0.1:41001" });
    expect((await outside.module.presets()).presets).toEqual([]);
  });

  it("a thumbnail that fails is written to the log, and the picture is kept", async () => {
    const lines: string[] = [];
    const f = await fixture({ log: (line) => { lines.push(line); }, thumbnail: async () => { throw new Error("encoder failed"); } });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "done" });
    expect(lines).toContain(`thumbnail for ${jobId} not made: encoder failed`);
  });

  it("with no memory owner a job measures the card as it is: no chat model is asked to leave and nothing is freed", async () => {
    const f = await fixture({ memory: undefined });
    f.ollamaLists(["app-chat"]); f.configure({ freeBytes: 5000 });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
    expect(f.measurements()).toBeGreaterThan(0);
    expect(f.ollamaPosts).toEqual([]);
    expect(f.calls).not.toContain("/free");
  });

  it("under 30 GB of system memory the MOSS cells are listed without their style; memory that cannot be read counts as enough", async () => {
    const portrait = "portraits--moss-official25";
    const small = await fixture({ gpuStatus: sixteenGib, memTotal: async () => 16 * GIB });
    expect((await small.module.presets()).presets.find((p) => p.id === portrait)).toBeDefined();
    expect((await small.module.presets()).presets.find((p) => p.id === portrait)?.style).toBeUndefined();
    const unread = await fixture({ gpuStatus: sixteenGib, memTotal: async () => { throw new Error("no meminfo"); } });
    expect((await unread.module.presets()).presets.find((p) => p.id === portrait)?.style).toBeDefined();
    const large = await fixture({ gpuStatus: sixteenGib, memTotal: async () => 64 * GIB });
    expect((await large.module.presets()).presets.find((p) => p.id === portrait)?.style).toBeDefined();
  });

  it("the app's own engine, once installed, is read in place of a test's address when Settings names none", async () => {
    const f = await fixture({ defaultUrl: "http://127.0.0.1:1", own: ownEngine(() => true) });
    f.configure({ answering: false });
    expect(await f.module.status()).toMatchObject({ state: "stopped", baseUrl: "http://127.0.0.1:41234", own: true });
  });

  it("a shorter hold set for a stuck picture is the one kept: the app stops its engine when that hold ends", async () => {
    const f = await fixture({ stuckHoldMs: 10_000 }); f.configure({ answering: false, hold: true, stuck: true }); vi.useFakeTimers();
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(f.events.some((e) => e.progress === 0.5)).toBe(true));
    f.module.cancel(jobId);
    await vi.advanceTimersByTimeAsync(30_000 + 9_000);
    expect(f.lease.status().holder).toBe("image");
    expect(f.calls).not.toContain("stop");
    await vi.advanceTimersByTimeAsync(2_000); await f.module.wait(jobId);
    expect(f.calls.filter((c) => c === "stop")).toHaveLength(1);
    expect(f.lease.status().holder).toBeNull();
  });

  it("the card's room is unknown until it is read, and unknown again for a ComfyUI on another computer", async () => {
    const f = await fixture({ gpuStatus: async () => nvidia(16 * GIB) });
    expect(f.module.engine().room).toBeUndefined();
    await f.module.status();
    expect(f.module.engine().room).toBe(16 * GIB);
    f.configure({ comfyUrl: "http://remote-comfy:8188" });
    await f.module.status();
    expect(f.module.engine().room).toBeUndefined();
  });

  it("images still waiting for their turn count as active jobs", async () => {
    const f = await fixture();
    const release = await f.lease.acquire("chat");
    const first = await f.module.generate({ prompt: "a tree" });
    const second = await f.module.generate({ prompt: "a tree" });
    expect(f.module.activeJobs?.()).toBe(2);
    release(); await f.module.wait(first.jobId); await f.module.wait(second.jobId);
    expect(f.module.activeJobs?.()).toBe(0);
  });

  it("reading the held engine value asks neither ComfyUI nor the GPU anything", async () => {
    let reads = 0;
    const f = await fixture({ gpuStatus: async () => { reads++; return nvidia(16 * GIB); } });
    await f.module.status();
    await f.presetsSent(1);
    const before = { calls: f.calls.length, reads, measured: f.measurements() };
    for (let i = 0; i < 3; i++) expect(f.module.engine()).toMatchObject({ state: "ready", room: 16 * GIB });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect({ calls: f.calls.length, reads, measured: f.measurements() }).toEqual(before);
  });

  it("a file list read at one address is not used at another, also after a restart", async () => {
    const f = await fixture();
    expect((await f.module.presets()).presets.length).toBeGreaterThan(0);
    f.configure({ comfyUrl: "http://127.0.0.1:9999", answering: false });
    const elsewhere = await f.module.presets();
    expect(elsewhere.presets).toEqual([]);
    expect(elsewhere.readAt).toBeUndefined();
    expect(f.module.engine().files).toBeUndefined();
    const restarted = await fixture({ dataDir: f.dataDir });
    restarted.configure({ comfyUrl: "http://127.0.0.1:9999", answering: false });
    expect((await restarted.module.presets()).readAt).toBeUndefined();
  });

  it("a setup can run only once a file list is read and the card has room for a default", async () => {
    const card = await fixture({ gpuStatus: async () => nvidia(16 * GIB) });
    card.configure({ answering: false });
    await card.module.status();
    expect(card.module.runnable()).toBe(false);
    card.configure({ answering: true });
    await card.module.presets();
    expect(card.module.runnable()).toBe(true);
    const small = await fixture({ gpuStatus: async () => nvidia(2 * GIB) });
    expect((await small.module.presets()).presets.length).toBeGreaterThan(0);
    expect(small.module.runnable()).toBe(false);
  });

  it("what a setup's download has left is unknown with nowhere to put it, or while a missing file's size is unknown", async () => {
    const f = await fixture(); f.configure({ answering: false });
    expect(await f.module.setupLeft("flux2-klein-4b-compact")).toBeUndefined();
    const picked = await mkdtemp(path.join(tmpdir(), "gates-image-picked-")); dirs.push(picked);
    f.pickFolder(picked);
    expect(await f.module.setupLeft("flux2-klein-4b-compact")).toBe(4_070_624_520 + 3_848_213_998 + 336_211_292);
    expect(await f.module.setupLeft("no-such-setup")).toBeUndefined();
    const unsized = await fixture({ download: { records: false } }); unsized.configure({ answering: false });
    unsized.pickFolder(picked);
    expect(await unsized.module.setupLeft("flux2-klein-4b-compact")).toBeUndefined();
  });

  it("a reclaim cancelled once the stop has begun lets that stop end: the engine is stopped and the claim given back", async () => {
    let up = false;
    let stopped: (() => void) | undefined;
    const reclaim = new AbortController();
    let f!: Awaited<ReturnType<typeof fixture>>;
    f = await fixture({ idleMs: 60_000, service: {
      inspect: async () => ({ present: true, active: up, activeState: up ? "active" : "inactive", pid: 42 }),
      start: async () => { up = true; f.configure({ answering: true }); },
      stop: () => new Promise<void>((resolve) => {
        reclaim.abort(new Error("reclaim cancelled"));
        stopped = () => { up = false; f.configure({ answering: false }); resolve(); };
      }),
    } });
    f.configure({ answering: false });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.module.current().owner).toBe("app");
    const idle = f.module.stopIdle(reclaim.signal);
    await vi.waitFor(() => expect(stopped).toBeDefined());
    stopped?.();
    await expect(idle).resolves.toBeUndefined();
    expect(f.module.current()).toMatchObject({ state: "stopped", owner: "none" });
    expect(f.module.reclaimable()).toBeUndefined();
    expect(f.lease.status().holder).toBeNull();
  });

  it("the engine the app started can be reclaimed only while no image job runs or waits, and never after close", async () => {
    const external = await fixture();
    const outside = await external.module.generate({ prompt: "a tree" }); await external.module.wait(outside.jobId);
    expect(external.module.reclaimable()).toBeUndefined();
    const fitChanged = vi.fn();
    const f = await fixture({ idleMs: 60_000, fitChanged }); f.configure({ answering: false });
    expect(f.module.reclaimable()).toBeUndefined();
    const first = await f.module.generate({ prompt: "a tree" }); await f.module.wait(first.jobId);
    expect(f.module.reclaimable()).toBe(42);
    expect(fitChanged).toHaveBeenCalledTimes(1);
    const release = await f.lease.acquire("chat");
    const waiting = await f.module.generate({ prompt: "a tree" });
    expect(f.module.reclaimable()).toBeUndefined();
    const whileBusy = fitChanged.mock.calls.length;
    release(); await f.module.wait(waiting.jobId);
    expect(whileBusy).toBe(2);
    expect(f.module.reclaimable()).toBe(42);
    expect(fitChanged).toHaveBeenCalledTimes(3);
    await f.module.close();
    expect(f.module.reclaimable()).toBeUndefined();
  });

  it("with no ComfyUI and none to start, the card, the status and Settings read the same words, which name no service or unit", async () => {
    const f = await fixture(); f.configure({ answering: false, present: false });
    expect(await f.module.status()).toMatchObject({ state: "missing", detail: IMAGES_UNSET });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", message: IMAGES_UNSET });
    expect(f.module.current()).toMatchObject({ state: "missing", detail: IMAGES_UNSET });
    expect(IMAGES_UNSET).not.toMatch(/service|systemd|systemctl|\bunit\b/i);
  });

  it("an IP address has one spelling: lowercase, without brackets or zone, a mapped IPv4 as plain IPv4; a name comes back lowercased", () => {
    expect(canonicalAddress("FE80::1%eth0")).toBe("fe80::1");
    expect(canonicalAddress("[FE80:0:0:0::1%25eth0]")).toBe("fe80::1");
    expect(canonicalAddress("2001:DB8:0:0:0:0:0:1")).toBe("2001:db8::1");
    expect(canonicalAddress("[::FFFF:192.168.1.20]")).toBe("192.168.1.20");
    expect(canonicalAddress("::ffff:c0a8:114")).toBe("192.168.1.20");
    expect(canonicalAddress("MyBox.Home.ARPA")).toBe("mybox.home.arpa");
  });

  it("this machine's addresses are read from its interfaces in that one spelling", () => {
    vi.spyOn(os, "networkInterfaces").mockReturnValue({
      lo: [iface("127.0.0.1", "IPv4"), iface("::1", "IPv6")],
      eth0: [iface("192.168.1.20", "IPv4"), iface("FE80::1", "IPv6"), iface("::FFFF:C0A8:0115", "IPv6")],
    });
    expect(localAddresses()).toEqual(["127.0.0.1", "::1", "192.168.1.20", "fe80::1", "192.168.1.21"]);
  });

  it("a window that cannot be told does not strand the picture: it is made and the card is given back", async () => {
    const f = await fixture({ push: () => { throw new Error("the window closed"); } });
    const thread = f.store.createThread();
    const { jobId } = await f.module.generate({ prompt: "a tree", threadId: thread.id }); await f.module.wait(jobId);
    expect(f.store.getThread(thread.id).messages[0]).toMatchObject({ id: jobId, imageJob: { state: "done" } });
    expect(f.lease.status().holder).toBeNull();
    expect(f.module.activeJobs?.()).toBe(0);
  });

  it("a picture's busy and ready again sends no window the presets read again", async () => {
    const f = await fixture();
    f.choose({ preset: "moss-image", width: 1024, height: 1024 });
    await f.module.status();
    await f.presetsSent(1);
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done" });
    expect(f.module.current().state).toBe("ready");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(f.presets).toHaveLength(1);
  });

  it("a kept file list that cannot be read or is not a list is no list: ComfyUI is read again", async () => {
    const first = await fixture();
    await first.module.presets();
    const kept = JSON.parse(await readFile(path.join(first.dataDir, "image-files.json"), "utf8")) as Record<string, unknown>;
    for (const text of ["{not json", JSON.stringify({ ...kept, readAt: "yesterday" })]) {
      const dataDir = await mkdtemp(path.join(tmpdir(), "gates-image-kept-")); dirs.push(dataDir);
      await writeFile(path.join(dataDir, "image-files.json"), text);
      const f = await fixture({ dataDir }); f.configure({ answering: false });
      const stopped = await f.module.presets();
      expect(stopped.presets, text).toEqual([]);
      expect(stopped.readAt, text).toBeUndefined();
      f.configure({ answering: true });
      expect((await f.module.presets()).readAt, text).toEqual(expect.any(Number));
    }
  });

  it("with image generation off, an engine whose service cannot be read is never said to be nowhere", async () => {
    const f = await fixture({ service: { inspect: async () => { throw new Error("systemctl timed out"); }, start: async () => {}, stop: async () => {} } });
    f.configure({ enabled: false, answering: false });
    expect(await f.module.status()).toMatchObject({ state: "off" });
    expect((await f.module.status()).nowhere).toBeUndefined();
  });

  it("the fit reads the largest card's free memory, never every card's together", async () => {
    const f = await fixture({ readGpu: undefined, runNvidiaSmi: twoCards, requiredBytes: 16 * GIB });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "error", errorKind: "wont-fit" });
    expect(f.module.current().detail).toContain("needs 16.0 GiB, 12.0 GiB free");
    expect(f.calls).not.toContain("/prompt");
  });

  it("the processor build frees nothing for a picture: no chat model is asked to leave and the engine is not asked to free", async () => {
    const own = { active: false };
    let f!: Awaited<ReturnType<typeof fixture>>;
    f = await fixture({ idleMs: 60_000, own: {
      installed: () => true, address: () => "http://127.0.0.1:41234",
      build: () => ({ version: "1.0.0-cpu", cpu: true }),
      inspect: async () => ({ present: true, active: own.active, activeState: own.active ? "active" : "inactive", pid: own.active ? 77 : 0 }),
      start: async () => { own.active = true; f.configure({ answering: true, cpu: true }); },
      stop: async () => { own.active = false; f.configure({ answering: false }); },
      onExit: () => {},
    } });
    f.configure({ answering: false }); f.ollamaLists(["app-chat"]);
    f.choose({ preset: "z-image-int8", width: 1024, height: 1024 });
    const { jobId } = await f.module.generate({ prompt: "a tree" }); await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ state: "done" });
    expect(f.ollamaPosts).toEqual([]);
    expect(f.calls).not.toContain("/free");
    expect(f.measurements()).toBe(0);
  });

  it("a refusal never names the app's own running engine as the one to close, though it holds the most", async () => {
    const f = await fixture({ idleMs: 60_000 }); f.configure({ answering: false });
    f.choose({ preset: "z-image-int8", width: 1024, height: 1024 });
    const first = await f.module.generate({ prompt: "a tree" }); await f.module.wait(first.jobId);
    expect(f.module.engine()).toMatchObject({ owner: "app", pid: 42 });
    f.configure({ freeBytes: 100, resident: 50_000 });
    f.choose({ preset: "moss-image", width: 1024, height: 1024 });
    const second = await f.module.generate({ prompt: "a tree" }); await f.module.wait(second.jobId);
    const said = f.events.at(-1);
    expect(said).toMatchObject({ jobId: second.jobId, state: "error", errorKind: "wont-fit" });
    expect(said?.message).not.toContain("42");
    expect(said?.message).not.toContain("close it");
  });

  it("the app's own engine that ends while it starts fails the start at once, in those words, not at the timeout", async () => {
    const own = { up: false, failed: 0 };
    const f = await fixture({ startupTimeoutMs: 2_000, own: {
      installed: () => true, address: () => "http://127.0.0.1:41234",
      inspect: async () => {
        if (!own.up) return { present: true, active: false, activeState: "inactive", pid: 0 };
        own.up = false;
        return { present: true, active: true, activeState: "active", pid: 77 };
      },
      start: async () => { own.up = true; },
      stop: async () => {}, onExit: () => {},
      failed: () => { own.failed++; return undefined; },
    } });
    f.configure({ answering: false });
    const at = Date.now();
    // an engine that cannot say where its log is drops the advice rather than point nowhere
    await expect(f.module.start()).rejects.toThrow(/^ComfyUI stopped while it was starting\.$/);
    expect(Date.now() - at).toBeLessThan(1_000);
    expect(f.module.engine().pid).toBeUndefined();
  });

  it("a picture stopped while the app's own engine starts is nobody's failure: no build is passed over", async () => {
    let finish: (() => void) | undefined;
    const own = { failed: 0 };
    const f = await fixture({ own: {
      installed: () => true, address: () => "http://127.0.0.1:41234",
      inspect: async () => ({ present: true, active: false, activeState: "inactive", pid: 0 }),
      start: () => new Promise<void>((resolve) => { finish = resolve; }),
      stop: async () => {}, onExit: () => {},
      failed: () => { own.failed++; return undefined; },
    } });
    f.configure({ answering: false });
    const { jobId } = await f.module.generate({ prompt: "a tree" });
    await vi.waitFor(() => expect(finish).toBeDefined());
    f.module.cancel(jobId);
    finish?.();
    await f.module.wait(jobId);
    expect(f.events.at(-1)).toMatchObject({ jobId, state: "cancelled" });
    expect(own.failed).toBe(0);
  });
});
