import type { RuntimeMode, RuntimeStatus } from "@gates-local/contracts";
import { SCAN_TIMEOUT_MS, portOpen, probe } from "./probe.ts";
import type { OllamaRuntime } from "./runtime.ts";
import type { Listener } from "./types.ts";

export interface RuntimeSwitch extends Pick<OllamaRuntime, "status" | "baseUrl" | "onChange" | "ensure" | "discover" | "startedByThisProcess" | "killNow"> {
  mode(): RuntimeMode;
  setMode(mode: RuntimeMode): Promise<RuntimeStatus>;
  stopIfStartedHere(): Promise<void>;
  lookIfDown(): Promise<RuntimeStatus>;
  filesChanged(): void;
  ollamaUrl(): string | undefined;
}

export interface RuntimeSwitchOptions {
  readonly initialMode: RuntimeMode;
  readonly make: (mode: RuntimeMode) => OllamaRuntime;
  readonly beforeSwitch?: () => void | Promise<void>;
  readonly afterSwitch?: () => void;
  readonly log?: (line: string) => void;
  readonly faultForTest?: "stop-any-runtime";
  readonly modelFiles?: () => boolean;
  readonly watchMs?: number;
}

const WATCH_MS = 3000;

export function createRuntimeSwitch(options: RuntimeSwitchOptions): RuntimeSwitch {
  const listeners = new Set<Listener<RuntimeStatus>>();
  let mode = options.initialMode;
  let inner = options.make(mode);
  let lastSent: string | undefined;
  const files = () => options.modelFiles?.() === true;
  const withFiles = (s: RuntimeStatus): RuntimeStatus => (files() ? { ...s, modelFiles: true } : s);
  const send = (status: RuntimeStatus) => {
    const s = withFiles(status);
    const key = JSON.stringify(s);
    if (key === lastSent) return;
    lastSent = key;
    for (const l of listeners) l(s);
  };
  let switching = false;
  let refused: RuntimeStatus | undefined;
  const forward = (s: RuntimeStatus) => {
    refused = undefined;
    if (switching && s.state === "ready") return;
    send(s);
  };
  let off = inner.onChange(forward);
  let chain: Promise<unknown> = Promise.resolve();
  let looking: Promise<RuntimeStatus> | undefined;
  let waiting = 0;
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    waiting++;
    const run = chain.then(fn);
    chain = run.catch(() => undefined).then(() => { waiting--; });
    return run;
  };
  let bringing: OllamaRuntime | undefined;
  const bring = async (rt: OllamaRuntime): Promise<RuntimeStatus> => {
    bringing = rt;
    try {
      return await rt.ensure();
    } finally {
      bringing = undefined;
    }
  };

  const lookAgain = async () => {
    const { state, baseUrl } = inner.status();
    // why: a copy started here tells of its own end, and the app's own comes back only with Retry
    if (state === "ready" ? inner.startedByThisProcess() : mode !== "system") return;
    const changed = async (): Promise<boolean> => {
      switch (state) {
        case "ready":
          return (await portOpen(baseUrl)) === false;
        case "stopped":
        case "missing":
          return (await portOpen(baseUrl)) === true;
        case "wrong-service":
          // why: an open port is no news here, and a busy Ollama that never answered may answer now
          return (await probe(baseUrl, SCAN_TIMEOUT_MS)).kind !== "wrong-service";
        case "starting":
        case "installing":
        case "error":
          return false;
      }
    };
    if (await changed()) await inner.discover();
  };
  let watch: ReturnType<typeof setInterval> | undefined;
  const watchOn = () => {
    // external: an Ollama the app did not start sends no word when it ends or comes back
    watch ??= setInterval(() => {
      if (waiting === 0) serial(lookAgain).catch((e: unknown) => options.log?.(`looking for Ollama again failed: ${(e as Error).message}`));
    }, options.watchMs ?? WATCH_MS);
    watch.unref();
  };
  const watchOff = () => {
    clearInterval(watch);
    watch = undefined;
  };

  const stopIfStartedHere = async (rt: OllamaRuntime) => {
    if (!rt.startedByThisProcess() && options.faultForTest !== "stop-any-runtime") return;
    const r = await rt.stop();
    if (!r.stopped) options.log?.(`stopping the app's own Ollama: ${r.reason}`);
  };

  return {
    status: () => withFiles(refused ?? inner.status()),
    ollamaUrl: () => (switching ? undefined : inner.baseUrl()),
    // why: folder models need an address to route by while Ollama is down; route.ts skips Ollama then
    baseUrl: () => (switching ? undefined : (inner.baseUrl() ?? (files() ? inner.status().baseUrl : undefined))),
    filesChanged: () => send(refused ?? inner.status()),
    ensure() {
      // why: Retry during a start is for that start, which begins a stalled download again
      if (bringing !== undefined) return bringing.ensure().then(withFiles);
      return serial(async () => {
        const s = await bring(inner);
        if (refused === undefined) return withFiles(s);
        refused = undefined;
        send(inner.status());
        return withFiles(inner.status());
      });
    },
    discover: () => serial(async () => withFiles(await inner.discover())),
    startedByThisProcess: () => inner.startedByThisProcess(),
    killNow: () => inner.killNow(),
    mode: () => mode,
    onChange(listener) {
      listeners.add(listener);
      watchOn();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) watchOff();
      };
    },
    setMode(next) {
      return serial(async () => {
        if (next === mode) return withFiles(inner.status());
        switching = true;
        refused = undefined;
        try {
          try {
            await options.beforeSwitch?.();
          } catch (e) {
            refused = { ...inner.status(), state: "error", detail: `Switching to the ${next} runtime failed: ${(e as Error).message}. Still on the ${mode} runtime.` };
            throw e;
          }
          const old = inner;
          off();
          await stopIfStartedHere(old);
          mode = next;
          inner = options.make(next);
          off = inner.onChange(forward);
          return withFiles(await bring(inner));
        } finally {
          switching = false;
          options.afterSwitch?.();
          send(refused ?? inner.status());
        }
      });
    },
    stopIfStartedHere: () => serial(() => stopIfStartedHere(inner)),
    lookIfDown() {
      looking ??= serial(async () => {
        const now = refused ?? inner.status();
        if (now.state !== "ready" && now.state !== "error") await inner.discover();
        return withFiles(refused ?? inner.status());
      }).finally(() => {
        looking = undefined;
      });
      return looking;
    },
  };
}
