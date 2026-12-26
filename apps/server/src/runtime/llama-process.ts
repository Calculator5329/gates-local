import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { readProc, stopOwned, writeRecord } from "@gates-local/runtime-files/ownership";

// why: what the engine needs from a started llama-server, so tests can hand it a fake one
export interface Launched {
  readonly pid: number | undefined;
  readonly baseUrl: string;
  stop(): Promise<void>;
  alive(): boolean;
}

export interface LaunchRequest {
  readonly binary: string;
  readonly args: readonly string[];
  readonly model: string;
  readonly signal: AbortSignal;
}

export type Launcher = (request: LaunchRequest) => Promise<Launched>;

export class LaunchError extends Error {
  override readonly name = "LaunchError";
}

const HOST = "127.0.0.1";
const onWindows = process.platform === "win32";
// why: a cold start reads the whole file from disk, which takes minutes for a large model
const START_TIMEOUT_MS = 10 * 60_000;
const HEALTH_EVERY_MS = 250;

export function freePort(host = HOST): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      server.close(() => (typeof address === "object" && address !== null ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

function tail(file: string, chars: number): string {
  try {
    return readFileSync(file, "utf8").slice(-chars).trim();
  } catch {
    return "";
  }
}

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
});

// why: the record is written before the health wait, so a crash mid-start leaves it findable
export function processLauncher(options: { stateFile: string; logFile: string; port?: number; startTimeoutMs?: number; fetch?: typeof fetch; log?: (line: string) => void }): Launcher {
  const fetcher = options.fetch ?? fetch;
  const log = options.log ?? (() => undefined);
  return async ({ binary, args, model, signal }) => {
    const port = options.port ?? (await freePort());
    const baseUrl = `http://${HOST}:${port}`;
    mkdirSync(path.dirname(options.logFile), { recursive: true });
    const out = openSync(options.logFile, "a");
    const argv = [...args, "--host", HOST, "--port", String(port)];
    // external: on Windows only a child that is not detached ends with this process, whatever ends it.
    const child = spawn(binary, argv, { detached: !onWindows, windowsHide: true, stdio: ["ignore", out, out] });
    closeSync(out);
    let exited: string | undefined;
    child.on("error", (e) => { exited = e.message; });
    child.on("exit", (code, sig) => { exited = `exited with ${sig ?? `code ${code}`}`; });
    const ended = new Promise<void>((resolve) => { child.once("exit", () => resolve()); child.once("error", () => resolve()); });
    child.unref();
    const pid = child.pid;
    const identity = pid === undefined ? undefined : readProc(pid);
    if (pid !== undefined && identity !== undefined) {
      writeRecord(options.stateFile, { pid, startTime: identity.startTime, command: identity.command, baseUrl, binary, startedAt: Date.now(), model });
    }
    log(`llama-server ${model}: started pid ${pid ?? "none"} on ${baseUrl}`);
    const launched: Launched = {
      pid,
      baseUrl,
      alive: () => exited === undefined,
      async stop() {
        // external: Windows has no signals or groups; stopOwned stops nothing there, so the handle does.
        if (onWindows && exited === undefined) {
          child.kill();
          await ended;
        }
        const result = await stopOwned(options.stateFile);
        if (!result.stopped && result.reason === "no-record" && exited === undefined && pid !== undefined) {
          // why: no record means the start never wrote one; this child is ours by handle
          try { process.kill(-pid, "SIGKILL"); } catch {}
        }
        log(`llama-server ${model}: stopped (${result.stopped ? `pid ${result.pid}` : result.reason})`);
      },
    };
    const deadline = Date.now() + (options.startTimeoutMs ?? START_TIMEOUT_MS);
    for (;;) {
      if (exited !== undefined) {
        await launched.stop();
        throw new LaunchError(`llama-server ${exited}. ${tail(options.logFile, 400)}`);
      }
      if (signal.aborted) {
        await launched.stop();
        throw signal.reason instanceof Error ? signal.reason : new LaunchError("the start was cancelled");
      }
      if (Date.now() > deadline) {
        await launched.stop();
        throw new LaunchError(`llama-server did not answer within ${Math.round((options.startTimeoutMs ?? START_TIMEOUT_MS) / 1000)} s`);
      }
      try {
        const health = await fetcher(`${baseUrl}/health`, { signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]) });
        await health.body?.cancel();
        if (health.ok) return launched;
      } catch {}
      await pause(HEALTH_EVERY_MS, signal);
    }
  };
}

// why: a llama-server left by an earlier run is stopped only when the record still names it exactly
export async function stopLeftover(stateFile: string, log: (line: string) => void = () => undefined): Promise<void> {
  const result = await stopOwned(stateFile);
  if (result.stopped) log(`llama-server from an earlier run stopped (pid ${result.pid})`);
  else if (result.reason === "not-ours") log(`llama-server record no longer matches its process, left running: ${result.detail}`);
}
