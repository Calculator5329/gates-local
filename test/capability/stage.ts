// What every capability run stands on: the settings read from the environment, the app's own
// server on a data folder of the run's, the built window served to a headless browser, and the
// local model runtime. No machine fact is written here; each one is an environment variable.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createClient, type Client } from "@gates-local/contracts";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const VIEW = { width: 1280, height: 800 };

export interface Config {
  /** The local model runtime the app is pointed at. */
  ollamaUrl: string;
  /** The chat models, one board column each, by the runtime's own names. */
  models: readonly string[];
  /** Boards are written under here, one folder per day and commit, beside one `seed` folder. */
  outRoot: string;
  runs: number;
  /** Job ids to run; every job when empty. */
  jobs: readonly string[];
  /** A ComfyUI the person runs. Without one the app sets its own engine up, once. */
  comfyUrl: string | undefined;
  browser: string | undefined;
  /** A file held with flock while models are on the card, shared with other GPU work. */
  lockFile: string | undefined;
  /** A program on the card whose name matches this stops the run before any load. */
  stopIf: RegExp | undefined;
  webPort: number;
  /** A folder of model files and the llama-server that runs them, for models the runtime lacks. */
  modelFiles: string | undefined;
  llamaServer: string | undefined;
  replyLimitMs: number;
}

const list = (text: string | undefined) => (text ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");

export function readConfig(env: NodeJS.ProcessEnv): Config {
  if (env["GATES_CAPABILITY"] !== "1") throw new Error("Set GATES_CAPABILITY=1: this loads real models onto this machine's card.");
  const need = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Set ${name}.`);
    return value;
  };
  const models = list(need("GATES_CAPABILITY_MODELS"));
  const stopIf = env["GATES_CAPABILITY_STOP_IF"];
  return {
    ollamaUrl: new URL(need("GATES_CAPABILITY_OLLAMA_URL")).origin,
    models,
    outRoot: path.resolve(need("GATES_CAPABILITY_OUT")),
    runs: Number(env["GATES_CAPABILITY_RUNS"] ?? 3),
    jobs: list(env["GATES_CAPABILITY_JOBS"]),
    comfyUrl: env["GATES_CAPABILITY_COMFY_URL"] || undefined,
    browser: env["GATES_LOCAL_CHROMIUM"] || undefined,
    lockFile: env["GATES_CAPABILITY_LOCK"] || undefined,
    stopIf: stopIf ? new RegExp(stopIf, "i") : undefined,
    webPort: Number(env["GATES_CAPABILITY_WEB_PORT"] ?? 5296),
    modelFiles: env["GATES_CAPABILITY_MODEL_FILES"] || undefined,
    llamaServer: env["GATES_CAPABILITY_LLAMA_SERVER"] || undefined,
    replyLimitMs: Number(env["GATES_CAPABILITY_REPLY_MINUTES"] ?? 10) * 60_000,
  };
}

const began = Date.now();
export const say = (line: string) => console.log(`[${((Date.now() - began) / 1000).toFixed(1)}s] ${line}`);
export const round1 = (ms: number) => Math.round(ms / 100) / 10;
export const slug = (s: string) => s.replace(/[^a-zA-Z0-9.-]+/g, "-").replace(/^-|-$/g, "");

const children: ChildProcess[] = [];
export function stopChildren(): void {
  for (const child of children.toReversed()) { child.stdin?.end(); child.kill("SIGTERM"); }
}

/** Thrown inside an `until` check to say the wait is over: the thing waited for has failed. */
export class Stop extends Error {}

export async function until(what: string, ms: number, check: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + ms;
  for (;;) {
    // a check that throws anything but Stop is one that is not true yet
    try { if (await check()) return; } catch (error) { if (error instanceof Stop) throw error; }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await delay(500);
  }
}

/** The programs on the card now, by name. Empty where there is no nvidia-smi to ask. */
export function cardPrograms(): string[] {
  try {
    return execFileSync("nvidia-smi", ["--query-compute-apps=name", "--format=csv,noheader"], { encoding: "utf8" })
      .split("\n").map((l) => l.trim()).filter((l) => l !== "").map((l) => path.basename(l.split(" ")[0] ?? l));
  } catch { return []; }
}

/** Refuses to go on while a program the person named (a game, say) is on the card. */
export function cardCheck(config: Config): string[] {
  const programs = cardPrograms();
  const busy = config.stopIf === undefined ? undefined : programs.find((p) => config.stopIf?.test(p));
  if (busy !== undefined) throw new Error(`${busy} is on the card; no model is loaded while it runs`);
  return programs;
}

/** Holds the lock file until the returned function is called or this process ends. */
export async function takeLock(config: Config): Promise<() => void> {
  if (config.lockFile === undefined) return () => {};
  // The held command says "locked", then reads its input until this process closes it or dies.
  const holder = spawn("flock", [config.lockFile, "sh", "-c", "echo locked; exec cat"], { stdio: ["pipe", "pipe", "ignore"] });
  children.push(holder);
  await new Promise<void>((resolve, reject) => {
    let seen = "";
    holder.stdout?.on("data", (d: Buffer) => { seen += d.toString(); if (seen.includes("locked")) resolve(); });
    holder.on("exit", (code) => reject(new Error(`flock ended early (${code})`)));
  });
  return () => { holder.stdin?.end(); };
}

interface Loaded { name: string }
export async function loadedModels(config: Config): Promise<string[]> {
  const got: unknown = await (await fetch(`${config.ollamaUrl}/api/ps`)).json();
  const models = typeof got === "object" && got !== null && "models" in got && Array.isArray(got.models) ? got.models : [];
  return models.filter((m): m is Loaded => typeof m === "object" && m !== null && "name" in m && typeof m.name === "string").map((m) => m.name);
}

/** Asks the runtime to let go of every model it holds but `keep`: one model on the card at a time. */
export async function unloadAll(config: Config, keep?: string): Promise<void> {
  const others = async () => (await loadedModels(config)).filter((m) => m !== keep);
  for (const model of await others().catch(() => [])) {
    await fetch(`${config.ollamaUrl}/api/generate`, { method: "POST", body: JSON.stringify({ model, keep_alive: 0 }) }).catch(() => {});
  }
  await until("the models to leave the card", 60_000, async () => (await others()).length === 0).catch((e: unknown) => say(String(e)));
}

export interface App { client: Client; socketUrl: string; dataDir: string; log: string[]; stop: () => Promise<void> }

/** The app's real server (the production entry) on `dataDir`, talking to the real runtime. */
export async function startServer(config: Config, dataDir: string, extra: Record<string, string> = {}): Promise<App> {
  mkdirSync(dataDir, { recursive: true });
  const token = randomUUID();
  const env = { ...process.env };
  // The run's own settings only: nothing of a fake or of another copy of the app is inherited.
  for (const key of Object.keys(env)) if (key.startsWith("GATES_LOCAL_")) delete env[key];
  Object.assign(env, {
    GATES_LOCAL_SERVER_TOKEN: token, GATES_LOCAL_OLLAMA_URL: config.ollamaUrl, GATES_LOCAL_RUNTIME: "discover-only",
    GATES_LOCAL_ALLOWED_ORIGINS: webOrigin(config), XDG_DATA_HOME: path.join(dataDir, "xdg"),
    ...(config.comfyUrl === undefined ? {} : { GATES_LOCAL_COMFY_URL: config.comfyUrl }), ...extra,
  });
  const server = spawn(process.execPath, ["apps/server/src/main.ts", "--port", "0", "--data-dir", dataDir], { cwd: ROOT, env, stdio: ["pipe", "pipe", "pipe"] });
  children.push(server);
  const log: string[] = [];
  server.stderr?.on("data", (d: Buffer) => { for (const l of d.toString().split("\n")) if (l.trim()) log.push(l); });
  const port = await new Promise<number>((resolve, reject) => {
    const lines = createInterface({ input: server.stdout! });
    const timer = setTimeout(() => reject(new Error(`the server was not ready in 30 s: ${log.join("\n")}`)), 30_000);
    server.once("exit", (code) => { clearTimeout(timer); reject(new Error(`the server ended (${code}): ${log.join("\n")}`)); });
    lines.on("line", (line) => {
      try {
        const v: unknown = JSON.parse(line);
        if (typeof v === "object" && v !== null && "ready" in v && "port" in v && typeof v.port === "number") { clearTimeout(timer); resolve(v.port); }
      } catch { /* a log line, not the ready line */ }
    });
  });
  const socketUrl = `ws://127.0.0.1:${port}/?token=${token}`;
  const client = createClient(new WebSocket(socketUrl));
  await client.negotiate();
  const stop = async () => {
    client.close();
    if (server.exitCode !== null || server.signalCode !== null) return;
    const ended = new Promise((r) => server.once("exit", r));
    server.kill("SIGTERM");
    await Promise.race([ended, delay(15_000)]);
  };
  return { client, socketUrl, dataDir, log, stop };
}

/**
 * The settings that make the app list a folder of model files and run them on a llama-server,
 * when the environment names both. Without them the app only knows the runtime's own models.
 */
export const fileSettings = (config: Config) =>
  config.modelFiles !== undefined && config.llamaServer !== undefined ? { modelFilesFolder: config.modelFiles, llamaServerPath: config.llamaServer } : {};

/**
 * The app's model list once it has settled: right after a start it is still empty, and with a
 * folder of model files set, the folder's files and the runtime's own models join it at different
 * moments. Waits at most twenty seconds, for the model asked about when one is named.
 *
 * Every look asks the app to read again (`models.refresh`, the call behind the window's own
 * Retry). `models.list` answers from the app's last read, and a read made before the app had
 * found the runtime holds the folder's files alone until something asks for another.
 */
export async function modelList(app: App, config: Config, wanted?: string) {
  const wantsFiles = config.modelFiles !== undefined && config.llamaServer !== undefined;
  const settled = (models: readonly { name: string; runtime?: string }[]) =>
    wanted !== undefined ? models.some((m) => m.name === wanted) : models.length > 0 && (!wantsFiles || models.some((m) => m.runtime === "llama-server"));
  const asked = Date.now();
  let known = await app.client.call("models.refresh", {});
  const late = !settled(known.models);
  for (let i = 0; i < 40 && !settled(known.models); i++) { await delay(500); known = await app.client.call("models.refresh", {}); }
  // said in the log each time, so a set shows how often the app's first read lacked a model
  if (late && wanted !== undefined && settled(known.models)) say(`${wanted} joined the app's list ${round1(Date.now() - asked)} s after the first read`);
  return known.models;
}

export const webOrigin = (config: Config) => `http://127.0.0.1:${config.webPort}`;

/**
 * Runs in every frame before the page's own scripts, so the app opens on the chat, not on first
 * run. A page the app draws in a sandboxed frame has no storage, and there it does nothing.
 */
export const skipFirstRun = () => {
  try { localStorage.setItem("gates-local.first-run-done", "1"); } catch { /* a sandboxed frame */ }
};

/** Builds the window unless the caller already has (GL_E2E_PREBUILT=1), then serves it. */
export async function startWeb(config: Config): Promise<void> {
  const web = path.join(ROOT, "apps", "web");
  if (process.env["GL_E2E_PREBUILT"] !== "1" || !existsSync(path.join(web, "dist", "index.html"))) {
    say("building the window");
    execFileSync("pnpm", ["--filter", "@gates-local/web", "build"], { cwd: ROOT, stdio: "ignore" });
  }
  // Vite itself, not through pnpm: stopping pnpm leaves its child listening.
  const preview = spawn(process.execPath, [path.join(web, "node_modules", "vite", "bin", "vite.js"), "preview", "--host", "127.0.0.1", "--port", String(config.webPort), "--strictPort"], { cwd: web, stdio: "ignore" });
  children.push(preview);
  await until("the window to be served", 60_000, async () => (await fetch(webOrigin(config))).ok);
}

/** A copy of a seed folder to start a run from; a copy-on-write one where the disk can. */
export function copySeed(seed: string, to: string): void {
  mkdirSync(path.dirname(to), { recursive: true });
  execFileSync("cp", ["-a", "--reflink=auto", seed, to]);
}

export interface Shelf { shelf: string; language: "python" | "node" }

/** One download of the package shelves the jobs use, kept beside the boards. */
export async function seedShelves(config: Config, dataDir: string, shelves: readonly Shelf[]): Promise<void> {
  const done = path.join(dataDir, "..", "seeded.json");
  if (existsSync(done)) return;
  say("switching the package shelves on (one download)");
  const app = await startServer(config, dataDir);
  try {
    for (const s of shelves) await app.client.call("packages.set", { ...s, on: true });
    await until("the shelves", 30 * 60_000, async () => {
      const cells = (await app.client.call("packages.status", {})).cells.filter((c) => shelves.some((s) => s.shelf === c.shelf && s.language === c.language));
      if (cells.some((c) => c.state === "failed")) throw new Stop(`a package shelf did not download: ${cells.map((c) => c.message ?? c.state).join("; ")}`);
      return cells.every((c) => c.state === "on");
    });
    writeFileSync(done, JSON.stringify({ shelves }, null, 2));
  } finally { await app.stop(); }
}

/**
 * The picture engine, once: with no ComfyUI address given, the app's own Set up images (its
 * engine and one setup) runs in the seed folder, behind the switch that offers it.
 */
export const OFFER_ENGINE = { GATES_LOCAL_OFFER_ENGINE: "1" };
export async function seedPictures(config: Config, dataDir: string): Promise<void> {
  const done = path.join(dataDir, "..", "seeded.json");
  if (existsSync(done)) return;
  const app = await startServer(config, dataDir, config.comfyUrl === undefined ? OFFER_ENGINE : {});
  try {
    await app.client.call("settings.update", { imageGen: true });
    if (config.comfyUrl === undefined) {
      const info = await app.client.call("image.setupInfo", {});
      if (info.why !== undefined) throw new Error(`pictures cannot be set up here: ${info.why}`);
      say(`setting pictures up (one download): engine ${gb(info.engine?.bytes)}, ${info.model?.name ?? "setup"} ${gb(info.model?.bytes)}`);
      await app.client.call("image.setup", {});
      let shown = "";
      await until("picture setup", 3 * 60 * 60_000, async () => {
        const at = (await app.client.call("image.setupInfo", {})).progress;
        const line = at === undefined ? "" : `${at.step} ${gb(at.completedBytes)} of ${gb(at.totalBytes)}`;
        if (line !== shown && at?.step !== shown.split(" ")[0]) say(`picture setup: ${line}`);
        shown = line;
        if (at?.step === "error") throw new Stop(at.message ?? "picture setup failed");
        return at?.step === "done";
      });
    }
    writeFileSync(done, JSON.stringify({ comfyUrl: config.comfyUrl !== undefined }, null, 2));
  } finally { await app.stop(); }
}

const gb = (bytes: number | undefined) => (bytes === undefined ? "?" : `${(bytes / 1e9).toFixed(1)} GB`);

/** The card in plain words, as the app itself reads it: a name and its memory in GB. */
export function cardWords(gpu: { name?: string | undefined; totalBytes?: number | undefined }): string {
  if (gpu.name === undefined) return "no graphics card read";
  const name = gpu.name.replace(/^NVIDIA\s+/i, "").replace(/^GeForce\s+/i, "");
  return gpu.totalBytes === undefined ? name : `${name}, ${Math.round(gpu.totalBytes / 1024 ** 3)} GB`;
}
