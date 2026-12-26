// session.ts wired to a fake client: the order of model-list answers and
// pushes (MP2-02) and which chat follows the server's pick (MP-02). The
// module touches window at load, so each test stubs the browser globals and
// imports a fresh copy. Kept apart from session.test.ts, whose discovery
// tests need the real createClient this file mocks.
import { type CallOptions, type Channel, type ClientSync, type MethodName, type ModelInfo, type Params, type SyncMetadata, type SyncRow, methodNames, methodSync, phoneMay, pushSync, scopesOf } from "@gates-local/contracts";
import { methodSamples } from "@gates-local/contracts/testing";
import { act, createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeDocument, FakeElement, FakeIFrame } from "../../../test/fake-dom.ts";

const fake = vi.hoisted(() => ({ client: undefined as unknown }));
vi.mock("@gates-local/contracts", async (orig) => ({ ...(await orig<typeof import("@gates-local/contracts")>()), createClient: () => fake.client }));

const noop = () => undefined;
const defer = <T>() => {
  let resolve: (v: T) => void = noop;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve: (v: T) => resolve(v) };
};

const info = (name: string, picked = false): ModelInfo => ({
  name,
  digest: name,
  sizeBytes: 1,
  modifiedAt: "",
  capabilities: ["completion"],
  ...(picked ? { pick: { numCtx: 16384, verdict: "fits" as const } } : {}),
});
const QWEN = "qwen3.5:9b";
const GEMMA = "gemma4:12b";
const LLAMA = "llama3.2:3b";

const defaults: Record<string, unknown> = {
  "runtime.status": { state: "ready", owner: "external", version: "0.12.0" },
  "models.list": { runtime: { state: "ready", owner: "external", version: "0.12.0" }, models: [info(QWEN), info(GEMMA), info(LLAMA, true)] },
  "threads.list": [{ id: "A", title: "A", createdAt: 1, updatedAt: 1 }],
  "threads.get": { messages: [] },
  "turns.blocking": [],
  "reply.list": [],
  "models.load": { model: QWEN, numCtx: 16384, state: "ready" },
  "settings.get": { theme: "system", defaultNumCtx: 16384, thinking: true, imageGen: false },
};

/** A models.list or models.refresh answer from a running Ollama. */
const listed = (models: ModelInfo[], runtime: unknown = defaults["runtime.status"]) => ({ runtime, models });

class FakeSocket extends EventTarget {
  constructor() {
    super();
    queueMicrotask(() => this.dispatchEvent(new Event("open")));
  }
}

/** Boots session.ts against a client whose answers the test may hold; returns the session, the store and a push. */
async function boot(answers: Record<string, (params?: unknown) => Promise<unknown>> = {}, connections: Promise<void>[] = []) {
  const subs = new Map<string, (p: unknown, sync?: SyncMetadata) => void>();
  const calls: string[] = [];
  // Every kind numbered as the real socket server numbers it: a read takes the next number for each
  // of its scopes as it is asked, a push takes the next as it is sent. A chat's own number moves only
  // with its messages, and the chat list carries the number of each chat it names.
  const revs = new Map<string, number>();
  const take = (row: SyncRow | undefined, about?: unknown): SyncMetadata | undefined => row === undefined ? undefined : {
    epoch: "fixture",
    changes: scopesOf(row, about).map((scope) => {
      const rev = (revs.get(scope) ?? 0) + (scope.startsWith("thread:") ? 0 : 1);
      revs.set(scope, rev);
      return { scope, kind: "snapshot" as const, rev };
    }),
  };
  const withChats = (sync: SyncMetadata | undefined, chats: unknown): SyncMetadata | undefined => sync === undefined || !Array.isArray(chats) ? sync :
    { ...sync, changes: [...sync.changes, ...chats.map((t: { id: string }) => ({ scope: `thread:${t.id}` as const, kind: "snapshot" as const, rev: revs.get(`thread:${t.id}`) ?? 0 }))] };
  let negotiated: ClientSync | undefined;
  fake.client = {
    negotiate: async () => (negotiated = { epoch: "fixture" }),
    get sync() {
      return negotiated;
    },
    get closed() {
      return connections.shift() ?? new Promise(noop);
    },
    subscribe: (channel: string, handler: (p: unknown, sync?: SyncMetadata) => void) => {
      subs.set(channel, handler);
      return noop;
    },
    // As the real client: the accepted answer reaches onResult and onMetadata before the call settles.
    call: (method: MethodName, params?: unknown, options?: CallOptions) => {
      calls.push(method);
      const row = methodSync(method);
      const sync = take(row, params);
      return (answers[method]?.(params) ?? Promise.resolve(defaults[method])).then((value) => {
        const numbered = method === "threads.list" ? withChats(sync, value) : sync;
        options?.onResult?.(value as never, numbered);
        options?.onMetadata?.(numbered);
        return value;
      });
    },
    // As the real client: a reply call answers with the server's outcome, or throws what the server threw.
    reply: (method: MethodName, params?: unknown) => (fake.client as { call: (m: MethodName, p?: unknown) => Promise<unknown> }).call(method, params),
  };
  vi.stubGlobal("window", {});
  vi.stubGlobal("location", { search: "?server=ws://localhost:1", hash: "", pathname: "/" });
  vi.stubGlobal("history", { replaceState: noop });
  vi.stubGlobal("document", { querySelector: () => null, documentElement: { removeAttribute: noop, setAttribute: noop } });
  vi.stubGlobal("localStorage", { getItem: () => "1", setItem: noop });
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.resetModules();
  const session = await import("./index.ts");
  const store = await import("../store/store.ts");
  session.connect();
  await vi.waitFor(() => expect(subs.has("models.changed")).toBe(true));
  const push = (channel: Channel, payload: unknown) => subs.get(channel)?.(payload, take(pushSync(channel), payload));
  // threads.list is answered in hydration's first batch, so its threads mark that batch as applied.
  const hydrated = () => vi.waitFor(() => expect(store.getState().threads).toHaveLength(1));
  return { session, store, push, calls, hydrated };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What main.tsx seeds on the phone: every method the table denies. */
const phoneUnavailable = () => Object.fromEntries(methodNames.filter((m) => !phoneMay(m)).map((m) => [m, true] as const));

it("an empty list pushed after Ollama stopped is not read as 'no models': the last list stays", async () => {
  const { store, push, hydrated } = await boot();
  await hydrated();
  push("runtime.changed", { state: "stopped", owner: "none", baseUrl: "http://127.0.0.1:11434" });
  push("models.changed", []);
  expect(store.getState().models?.map((m) => m.name)).toEqual([QWEN, GEMMA, LLAMA]);
  push("runtime.changed", { state: "ready", owner: "external", baseUrl: "http://127.0.0.1:11434" });
  push("models.changed", []);
  expect(store.getState().models).toEqual([]);
});

it("a first list read while no Ollama answers leaves the list unknown, never empty", async () => {
  const stopped = { state: "stopped", owner: "none", baseUrl: "http://127.0.0.1:11434" };
  const { store, hydrated } = await boot({ "runtime.status": async () => stopped, "models.list": async () => ({ runtime: stopped, models: [] }) });
  await hydrated();
  expect(store.getState().models).toBeUndefined();
});

it("a first list that cannot be read is told apart from one still being read, and the next answer clears it", async () => {
  const first = defer<Promise<never>>();
  const { session, store, calls, hydrated } = await boot({ "models.list": () => first.promise, "models.refresh": async () => listed([info(QWEN, true)]) });
  await vi.waitFor(() => expect(calls).toContain("models.list"));
  expect(store.getState()).toMatchObject({ models: undefined, modelsFailed: false });
  first.resolve(Promise.reject(new Error("no answer")));
  await hydrated();
  await vi.waitFor(() => expect(store.getState()).toMatchObject({ models: undefined, modelsFailed: true }));
  await session.recheckRuntime();
  expect(store.getState().models?.map((m) => m.name)).toEqual([QWEN]);
  expect(store.getState().modelsFailed).toBe(false);
});

it("BD-CO-01 Retry on the phone shows a model installed after the first load", async () => {
  const { session, store, hydrated } = await boot({ "models.list": async () => listed([info(QWEN, true)]), "models.refresh": async () => listed([info(QWEN, true), info(GEMMA)]) });
  await hydrated();
  store.setState({ unavailable: phoneUnavailable() });
  await session.recheckRuntime();
  expect(store.getState().models?.map((m) => m.name)).toEqual([QWEN, GEMMA]);
});

it("BD-02 Retry on the phone looks again without runtime.retry, shows Ollama running and loads the list", async () => {
  const running = { state: "ready", owner: "external", version: "0.12.0" };
  const { session, store, calls, hydrated } = await boot({
    "runtime.status": async () => ({ state: "stopped", owner: "none" }),
    "runtime.discover": async () => running,
    "models.list": async () => listed([], { state: "stopped", owner: "none" }),
    "models.refresh": async () => listed([info(QWEN, true)], running),
  });
  await hydrated();
  store.setState({ unavailable: phoneUnavailable() });
  expect(store.getState().runtime?.state).toBe("stopped");
  await session.recheckRuntime();
  expect(store.getState().runtime).toEqual(running);
  expect(store.getState().models?.map((m) => m.name)).toEqual([QWEN]);
  expect(calls).not.toContain("runtime.retry");
});

it("a models.list answered after a newer models.changed push is dropped (MP2-02)", async () => {
  const list = defer<ReturnType<typeof listed>>();
  const { store, push, calls, hydrated } = await boot({ "models.list": () => list.promise });
  // the list was asked before the push was sent: its answer is the older value
  await vi.waitFor(() => expect(calls).toContain("models.list"));
  push("models.changed", [info(GEMMA, true)]);
  list.resolve(listed([info(QWEN, true)]));
  await hydrated();
  expect(store.getState().models?.map((m) => m.name)).toEqual([GEMMA]);
  expect(store.getState().model).toBe(GEMMA);
});

it("hydration answers older than a runtime change keep neither the old list nor the old runtime status (MP2-02, MP4-03)", async () => {
  const list = defer<ReturnType<typeof listed>>();
  const runtimeB = { state: "ready", owner: "external", baseUrl: "http://runtime-b", version: "0.40.4" };
  const { store, push, calls, hydrated } = await boot({ "models.list": () => list.promise, "models.refresh": async () => listed([info(GEMMA, true)], runtimeB) });
  // hydration's runtime.status answered for runtime A (0.12.0); the push is newer: runtime B
  push("runtime.changed", runtimeB);
  list.resolve(listed([info(QWEN, true)]));
  await hydrated();
  await vi.waitFor(() => expect(store.getState().models?.map((m) => m.name)).toEqual([GEMMA]));
  expect(calls).toContain("models.refresh");
  expect(store.getState().runtime).toMatchObject({ state: "ready", baseUrl: "http://runtime-b", version: "0.40.4" });
});

it("the catalog is asked again when the app's own Ollama turns ready, so first run can recommend a model", async () => {
  // First launch: the catalog is read while Ollama is still being fetched, so nothing in it is recommended.
  const sample = methodSamples["models.catalog"].result;
  const unmarked = sample.map((c) => ({ ...c, recommended: false }));
  const marked = sample.map((c, i) => ({ ...c, recommended: i === 0 }));
  let asked = 0;
  const { store, push, calls, hydrated } = await boot({
    "runtime.status": async () => ({ state: "installing", owner: "app" }),
    "models.list": async () => listed([], { state: "installing", owner: "app" }),
    "models.refresh": async () => listed([]),
    "models.catalog": async () => (asked++ === 0 ? unmarked : marked),
  });
  await hydrated();
  await vi.waitFor(() => expect(store.getState().catalog).toEqual(unmarked));
  push("runtime.changed", { state: "ready", owner: "app", baseUrl: "http://own", version: "0.40.15" });
  await vi.waitFor(() => expect(calls.filter((m) => m === "models.catalog")).toHaveLength(2));
  await vi.waitFor(() => expect(store.getState().catalog).toEqual(marked));
});

it("a catalog asked before a later models.changed never lands over the newer one", async () => {
  const sample = methodSamples["models.catalog"].result;
  const stale = sample.map((c) => ({ ...c, installed: true }));
  const fresh = sample.map((c) => ({ ...c, installed: false }));
  const answers = [defer<unknown>(), defer<unknown>()];
  let asked = 0;
  const { store, push, calls, hydrated } = await boot({ "models.catalog": () => answers[asked++]?.promise ?? Promise.resolve(fresh) });
  await hydrated();
  // hydration's catalog probe is in flight; a removal pushes a new list, which asks again
  await vi.waitFor(() => expect(calls.filter((m) => m === "models.catalog")).toHaveLength(1));
  push("models.changed", [info(LLAMA, true)]);
  await vi.waitFor(() => expect(calls.filter((m) => m === "models.catalog")).toHaveLength(2));
  answers[1]?.resolve(fresh);
  await vi.waitFor(() => expect(store.getState().catalog).toEqual(fresh));
  answers[0]?.resolve(stale);
  await new Promise((r) => setTimeout(r, 20));
  expect(store.getState().catalog).toEqual(fresh);
});

it("a thread keeps its model when the pick changes; a new chat follows the pick until the person chooses (MP-02)", async () => {
  const { session, store, push, hydrated } = await boot();
  await hydrated();
  const model = () => store.getState().model;
  expect(model()).toBe(LLAMA);
  session.openThread("A");
  push("models.changed", [info(QWEN, true), info(GEMMA), info(LLAMA)]);
  session.newThread();
  expect(model()).toBe(QWEN); // nothing chosen yet: the new, empty chat follows the pick
  session.openThread("A");
  session.pickModel(GEMMA);
  push("models.changed", [info(QWEN), info(GEMMA), info(LLAMA, true)]);
  expect(model()).toBe(GEMMA); // a recommendation never moves a thread
  session.newThread();
  expect(model()).toBe(GEMMA); // a new chat starts on the model chosen last
  // and New thread keeps that choice: a later pick does not take the new chat, nor the next one
  push("models.changed", [info(QWEN, true), info(GEMMA), info(LLAMA)]);
  expect(model()).toBe(GEMMA);
  session.newThread();
  expect(model()).toBe(GEMMA);
  session.openThread("A");
  expect(model()).toBe(GEMMA);
});

it("a new default is the latest choice: a new chat follows the pick that honours it, not an earlier pick in a thread", async () => {
  const { session, store, push, hydrated } = await boot();
  await hydrated();
  session.openThread("A");
  session.pickModel(GEMMA);
  push("settings.changed", { ...(defaults["settings.get"] as object), defaultModel: QWEN });
  push("models.changed", [info(QWEN, true), info(GEMMA), info(LLAMA)]);
  expect(store.getState().model).toBe(GEMMA); // the thread keeps its own
  session.newThread();
  expect(store.getState().model).toBe(QWEN);
});

it("sending is using: after a send in a thread restored on its saved model, a new chat starts on that model, not an older pick", async () => {
  const { session, store, calls, hydrated } = await boot({ "threads.get": async () => savedReply(GEMMA), "reply.send": () => new Promise(noop) });
  await hydrated();
  session.pickModel(QWEN); // picked in the new chat, never sent
  session.openThread("A");
  await vi.waitFor(() => expect(store.getState().model).toBe(GEMMA)); // A reopens on its saved model
  void session.send("Hello again").catch(noop);
  await vi.waitFor(() => expect(calls).toContain("reply.send"));
  session.newThread();
  expect(store.getState().model).toBe(GEMMA);
});

it("Retry and Regenerate are using: a new chat starts on the model the thread was answered again with", async () => {
  const { session, store, calls, hydrated } = await boot({ "threads.get": async () => askedAndAnswered(GEMMA), "reply.send": () => new Promise(noop) });
  await hydrated();
  session.pickModel(QWEN); // picked in the new chat, never sent
  session.openThread("A");
  await vi.waitFor(() => expect(store.getState().messages.A).toHaveLength(2));
  expect(store.getState().model).toBe(GEMMA);
  session.retry();
  await vi.waitFor(() => expect(calls).toContain("reply.send"));
  session.newThread();
  expect(store.getState().model).toBe(GEMMA);
});

it("a send cancelled at the stop-other-chats warning is not using: a new chat keeps the model chosen before it", async () => {
  const { session, store, calls, hydrated } = await boot({
    "threads.get": async () => savedReply(GEMMA),
    "turns.blocking": async () => [{ threadId: "B", title: "B", model: LLAMA }],
  });
  await hydrated();
  // the warning asks: nobody has said "don't ask again"
  vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "gates-local.stop-others-ok" ? null : "1"), setItem: noop });
  session.pickModel(QWEN);
  session.openThread("A");
  await vi.waitFor(() => expect(store.getState().model).toBe(GEMMA));
  void session.send("Hello again").catch(noop);
  await vi.waitFor(() => expect(store.getState().stopAsk).not.toBeNull());
  session.cancelStopAsk();
  session.newThread();
  expect(store.getState().model).toBe(QWEN);
  expect(calls).not.toContain("reply.send");
});

const askedAndAnswered = (model: string) => ({
  messages: [
    { id: "m0", role: "user", content: "Hello", createdAt: 1 },
    { id: "m1", role: "assistant", model, content: "Saved answer", createdAt: 2 },
  ],
});

it("a new chat starts on the model chosen last while it is still loading, and reads its load from the one per-model fact", async () => {
  const { session, store, push, hydrated } = await boot();
  await hydrated();
  session.openThread("A");
  session.pickModel(GEMMA);
  push("models.load", { model: GEMMA, numCtx: 16384, state: "loading" });
  session.newThread();
  const s = store.getState();
  expect(s.model).toBe(GEMMA);
  expect(s.loads[s.model ?? ""]?.state).toBe("loading");
  push("models.load", { model: GEMMA, numCtx: 16384, state: "error", message: "Could not load gemma4:12b: out of memory" });
  expect(store.getState().loads[store.getState().model ?? ""]).toMatchObject({ state: "error" });
  session.openThread("A");
  expect(store.getState().loads[store.getState().model ?? ""]).toMatchObject({ state: "error" });
});

describe("a pick the server refuses on its own, newer reading", () => {
  const REFUSED = "gemma4:12b needs 11.2 GB at 16k; 9.8 GB is free.";
  const refusing = { "models.load": () => Promise.resolve({ model: GEMMA, numCtx: 16384, state: "error", message: REFUSED }) };

  it("says why once, in the status line under the box the pick was made from", async () => {
    const { session, store, hydrated } = await boot(refusing);
    await hydrated();
    session.pickModel(GEMMA);
    await vi.waitFor(() => expect(store.getState().notice).toBe(REFUSED));
  });

  it("leaves when the person picks another model", async () => {
    const loads = [{ model: GEMMA, numCtx: 16384, state: "error", message: REFUSED }, { model: QWEN, numCtx: 16384, state: "ready" }];
    const { session, store, hydrated } = await boot({ "models.load": () => Promise.resolve(loads.shift()) });
    await hydrated();
    session.pickModel(GEMMA);
    await vi.waitFor(() => expect(store.getState().notice).toBe(REFUSED));
    session.pickModel(QWEN);
    expect(store.getState().notice).toBeNull();
  });

  it("clears a refusal already shown when the person picks a smaller size for the same model", async () => {
    const loads = [{ model: GEMMA, numCtx: 16384, state: "error", message: REFUSED }, { model: GEMMA, numCtx: 8192, state: "ready" }];
    const { session, store, hydrated } = await boot({ "models.load": () => Promise.resolve(loads.shift()) });
    await hydrated();
    session.pickModel(GEMMA);
    await vi.waitFor(() => expect(store.getState().notice).toBe(REFUSED));
    session.setContext(8192);
    session.pickModel(GEMMA);
    expect(store.getState().notice).toBeNull();
  });

  it("ignores a late refusal after switching context on the same model", async () => {
    const answer = defer<unknown>();
    const { session, store, hydrated, calls } = await boot({ "models.load": () => answer.promise });
    await hydrated();
    session.pickModel(GEMMA);
    await vi.waitFor(() => expect(calls).toContain("models.load"));
    session.setContext(8192);
    answer.resolve({ model: GEMMA, numCtx: 16384, state: "error", message: REFUSED });
    await settle();
    expect(store.getState().notice).toBeNull();
  });

  it("does not start the old context after the check for running replies", async () => {
    const answer = defer<readonly never[]>();
    const { session, hydrated, calls } = await boot({ "turns.blocking": () => answer.promise });
    await hydrated();
    session.pickModel(GEMMA);
    await vi.waitFor(() => expect(calls).toContain("turns.blocking"));
    session.setContext(8192);
    answer.resolve([]);
    await settle();
    expect(calls).not.toContain("models.load");
  });

  it("says nothing when the person has picked another model before the answer", async () => {
    const answer = defer<unknown>();
    const { session, store, hydrated, calls } = await boot({ "models.load": () => answer.promise });
    await hydrated();
    session.pickModel(GEMMA);
    await vi.waitFor(() => expect(calls).toContain("models.load"));
    store.setState({ model: QWEN });
    answer.resolve({ model: GEMMA, numCtx: 16384, state: "error", message: REFUSED });
    await new Promise((r) => setTimeout(r, 0));
    expect(store.getState().notice).toBeNull();
  });
});

// Chat row 39, owner pick A (2026-11-13): the model starts loading on the first key, never at app open.
/** A client that records every models.load it is asked. */
const loadsAsked = () => {
  const asked: unknown[] = [];
  return { asked, answers: { "models.load": (p?: unknown) => { asked.push(p); return Promise.resolve(defaults["models.load"]); } } };
};

describe("the model starts loading on the first key typed", () => {
  it("opening the app loads nothing", async () => {
    const { asked, answers } = loadsAsked();
    const { hydrated } = await boot(answers);
    await hydrated();
    await settle();
    expect(asked).toEqual([]);
  });

  it("the first key asks for the thread's model once; more keys ask nothing more", async () => {
    const { asked, answers } = loadsAsked();
    const { session, store, hydrated } = await boot(answers);
    await hydrated();
    const model = store.getState().model;
    expect(model).toBeDefined();
    session.typedInComposer();
    session.typedInComposer();
    await vi.waitFor(() => expect(asked).toEqual([{ model, numCtx: store.getState().numCtx }]));
    session.typedInComposer();
    await settle();
    expect(asked).toHaveLength(1);
  });

  it("typing a picture's prompt in Image mode leaves the chat model where it is", async () => {
    const { asked, answers } = loadsAsked();
    const { session, store, hydrated } = await boot(answers);
    await hydrated();
    store.setState((s) => ({ image: true, settings: s.settings === undefined || s.settings === "na" ? s.settings : { ...s.settings, imageGen: true } }));
    session.typedInComposer();
    await settle();
    expect(asked).toEqual([]);
  });

  it("typing at 8k loads even when the same model is starting at 16k", async () => {
    const { asked, answers } = loadsAsked();
    const { session, store, push, hydrated } = await boot(answers);
    await hydrated();
    const model = store.getState().model;
    session.typedInComposer();
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    push("models.load", { model, numCtx: 16384, state: "loading" });
    session.setContext(8192);
    session.typedInComposer();
    session.typedInComposer();
    await settle();
    expect(asked).toEqual([{ model, numCtx: 16384 }, { model, numCtx: 8192 }]);
  });

  it("a model already loading is not asked again", async () => {
    const { asked, answers } = loadsAsked();
    const { session, store, push, hydrated } = await boot(answers);
    await hydrated();
    push("models.load", { model: store.getState().model, numCtx: 16384, state: "loading" });
    session.typedInComposer();
    await settle();
    expect(asked).toEqual([]);
  });
});

const savedReply = (model: string) => ({ messages: [{ id: "m1", role: "assistant", model, content: "Saved answer", createdAt: 1 }] });
const qwenPicked = listed([info(QWEN, true), info(GEMMA), info(LLAMA)]);

describe("a thread restored from storage takes the model of its latest saved reply (MP4-04)", () => {
  it("opens on that model and records it as the thread's", async () => {
    const { session, store, hydrated } = await boot({ "models.list": async () => qwenPicked, "threads.get": async () => savedReply(GEMMA) });
    await hydrated();
    expect(store.getState().model).toBe(QWEN);
    session.openThread("S");
    await vi.waitFor(() => expect(store.getState().model).toBe(GEMMA));
    expect(store.getState().threadModels["S"]).toBe(GEMMA);
  });

  it("reopening a thread puts back the model last used in it before its history answers", async () => {
    const history = defer<unknown>();
    const { session, store, hydrated } = await boot({ "models.list": async () => qwenPicked, "threads.get": () => history.promise });
    await hydrated();
    store.setState({ threadModels: { S: GEMMA } });
    expect(store.getState().model).toBe(QWEN);
    session.openThread("S");
    expect(store.getState().model).toBe(GEMMA);
  });

  it("an unsent pick made in the thread before its history loads wins", async () => {
    const history = defer<unknown>();
    const { session, store, hydrated } = await boot({ "models.list": async () => qwenPicked, "threads.get": () => history.promise });
    await hydrated();
    session.openThread("S");
    session.pickModel(QWEN);
    history.resolve(savedReply(GEMMA));
    await vi.waitFor(() => expect(store.getState().messages["S"]).toBeDefined());
    expect(store.getState().model).toBe(QWEN);
    expect(store.getState().threadModels["S"]).toBe(QWEN);
  });

  it("a saved model no longer installed is not taken or recorded", async () => {
    const { session, store, hydrated } = await boot({ "models.list": async () => qwenPicked, "threads.get": async () => savedReply("gone:1b") });
    await hydrated();
    session.openThread("S");
    await vi.waitFor(() => expect(store.getState().messages["S"]).toBeDefined());
    expect(store.getState().model).toBe(QWEN);
    expect(store.getState().threadModels["S"]).not.toBe("gone:1b");
  });
});

it("a thread deleted here or in another window leaves no threadModels entry (MP4-05)", async () => {
  const answers: Record<string, () => Promise<unknown>> = {};
  const { session, store, push, hydrated } = await boot(answers);
  await hydrated();
  session.openThread("A");
  session.pickModel(GEMMA);
  session.openThread("B");
  session.pickModel(QWEN);
  expect(Object.keys(store.getState().threadModels).toSorted()).toEqual(["A", "B"]);
  await session.deleteThread("A");
  expect(Object.keys(store.getState().threadModels)).toEqual(["B"]);
  // another window deleted B: its row comes with no chat
  push("threads.changed", { threadId: "B", thread: null });
  await vi.waitFor(() => expect(store.getState().threadModels).toEqual({}));
});

const thread = (id: string) => ({ id, title: id, createdAt: 1, updatedAt: 1 });
const settle = () => new Promise((r) => setTimeout(r, 20));
const failing = async () => {
  throw new Error("discovery pending");
};

// Legacy connection (this fake orders only the models kind): the hydrate's list read is applied with
// its batch, and a row pushed while it was out waits behind it. The ordered case is in ordering-threads.test.ts.
describe("a threads.list answer older than a pushed row never undoes the row (MP5-01)", () => {
  it("a list read before a pushed row that lacks the thread neither drops it nor its unsent pick", async () => {
    const old = defer<unknown>();
    const answers: Record<string, () => Promise<unknown>> = { "threads.list": () => old.promise };
    const { session, store, push, hydrated } = await boot(answers);
    await settle();
    push("threads.changed", { threadId: "S", thread: thread("S") });
    old.resolve([]);
    await hydrated();
    expect(store.getState().threads.map((t) => t.id)).toEqual(["S"]);
    session.openThread("S");
    session.pickModel(QWEN);
    // a row about another chat leaves S and its pick
    push("threads.changed", { threadId: "T", thread: thread("T") });
    await settle();
    expect(store.getState().threads.map((t) => t.id).toSorted()).toEqual(["S", "T"]);
    expect(store.getState().threadModels["S"]).toBe(QWEN);
    // the saved history (a Gemma reply) loads again: the unsent pick still wins
    answers["threads.get"] = async () => savedReply(GEMMA);
    session.reloadThread("S");
    await vi.waitFor(() => expect(store.getState().messages["S"]?.[0]?.model).toBe(GEMMA));
    session.openThread("S");
    expect(store.getState().model).toBe(QWEN);
  });

  it("a list asked before a local delete does not bring the thread back", async () => {
    const old = defer<unknown>();
    const answers: Record<string, () => Promise<unknown>> = { "threads.list": () => old.promise };
    const { session, store, push, calls } = await boot(answers);
    await settle();
    await session.deleteThread("A");
    // the server's row for the deletion, sent to every window
    push("threads.changed", { threadId: "A", thread: null });
    old.resolve([thread("A")]);
    // the first batch has applied once the second one's reads go out
    await vi.waitFor(() => expect(calls).toContain("update.status"));
    await settle();
    expect(store.getState().threads).toEqual([]);
  });
});

describe("a saved model is restored once a model list arrives after the history (MP5-02)", () => {

  it("restores it when the first list lands", async () => {
    const { session, store, push, hydrated } = await boot({ "models.list": failing, "threads.get": async () => savedReply(GEMMA) });
    await hydrated();
    session.openThread("S");
    await vi.waitFor(() => expect(store.getState().messages["S"]).toBeDefined());
    push("models.changed", qwenPicked.models);
    expect(store.getState().model).toBe(GEMMA);
    expect(store.getState().threadModels["S"]).toBe(GEMMA);
  });

  it("an in-session pick made before the list lands still wins", async () => {
    const { session, store, push, hydrated } = await boot({ "models.list": failing, "threads.get": async () => savedReply(GEMMA) });
    await hydrated();
    session.openThread("S");
    await vi.waitFor(() => expect(store.getState().messages["S"]).toBeDefined());
    session.pickModel(LLAMA);
    push("models.changed", qwenPicked.models);
    expect(store.getState().model).toBe(LLAMA);
    expect(store.getState().threadModels["S"]).toBe(LLAMA);
  });

  it("a fallback the person never chose is not recorded as the thread's", async () => {
    const { session, store, push, hydrated } = await boot({ "models.list": failing, "threads.get": async () => savedReply("gone:1b") });
    await hydrated();
    session.openThread("S");
    await vi.waitFor(() => expect(store.getState().messages["S"]).toBeDefined());
    push("models.changed", qwenPicked.models);
    expect(store.getState().model).toBe(QWEN);
    expect(store.getState().threadModels["S"]).toBeUndefined();
  });
});

it("a saved model that is installed but now only embeds is not restored (MP5-03)", async () => {
  const embedding: ModelInfo = { ...info(GEMMA), capabilities: ["embedding"] };
  const { session, store, hydrated } = await boot({ "models.list": async () => listed([info(QWEN, true), embedding]), "threads.get": async () => savedReply(GEMMA) });
  await hydrated();
  session.openThread("S");
  await vi.waitFor(() => expect(store.getState().messages["S"]).toBeDefined());
  expect(store.getState().model).toBe(QWEN);
  expect(store.getState().threadModels["S"]).toBeUndefined();
});

describe("a catalog that has not landed yet (W1-02)", () => {
  const sample = methodSamples["models.catalog"].result;

  it("takes an older answer when the newer question failed", async () => {
    const first = defer<unknown>();
    let asked = 0;
    const { store, push, calls, hydrated } = await boot({ "models.catalog": () => (asked++ === 0 ? first.promise : Promise.reject(new Error("no answer"))) });
    await hydrated();
    await vi.waitFor(() => expect(calls.filter((m) => m === "models.catalog")).toHaveLength(1));
    push("models.changed", [info(LLAMA, true)]);
    await vi.waitFor(() => expect(calls.filter((m) => m === "models.catalog")).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 0));
    first.resolve(sample);
    await vi.waitFor(() => expect(store.getState().catalog).toEqual(sample));
  });

  it("asks again on the next model refresh when none ever arrived", async () => {
    let asked = 0;
    const { session, store, calls, hydrated } = await boot({ "models.refresh": async () => listed([info(LLAMA, true)]), "models.catalog": () => (asked++ === 0 ? Promise.reject(new Error("no answer")) : Promise.resolve(sample)) });
    await hydrated();
    await vi.waitFor(() => expect(calls.filter((m) => m === "models.catalog")).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    await session.refreshModels();
    await vi.waitFor(() => expect(store.getState().catalog).toEqual(sample));
  });
});

const settled = () => new Promise((r) => setTimeout(r, 20));

describe("Thinking at the start", () => {
  const noGpuAnswer = { "gpu.status": async () => ({ vendor: "none" }) };

  it("starts off on a computer with no supported GPU", async () => {
    const { store, calls, hydrated } = await boot(noGpuAnswer);
    await hydrated();
    await vi.waitFor(() => expect(calls).toContain("gpu.status"));
    await vi.waitFor(() => expect(store.getState().think).toBe(false));
  });

  it("stays on with a GPU", async () => {
    const { store, calls, hydrated } = await boot({ "gpu.status": async () => ({ vendor: "nvidia" }) });
    await hydrated();
    await vi.waitFor(() => expect(calls).toContain("gpu.status"));
    await settled();
    expect(store.getState().think).toBe(true);
  });

  it("stays on while the GPU cannot be read", async () => {
    const { store, calls, hydrated } = await boot({ "gpu.status": () => Promise.reject(new Error("no answer")) });
    await hydrated();
    await vi.waitFor(() => expect(calls).toContain("gpu.status"));
    await settled();
    expect(store.getState().think).toBe(true);
  });

  it.each([
    { answer: "nvidia", pushed: "none", think: false },
    { answer: "none", pushed: "nvidia", think: true },
  ])("a GPU push held behind a $answer answer ($pushed) decides it (R-02)", async ({ answer, pushed, think }) => {
    const catalog = defer<unknown>();
    const { store, push, calls, hydrated } = await boot({ "gpu.status": async () => ({ vendor: answer }), "models.catalog": () => catalog.promise });
    await hydrated();
    await vi.waitFor(() => expect(calls).toContain("models.catalog"));
    await settled();
    push("gpu.changed", { vendor: pushed });
    catalog.resolve(methodSamples["models.catalog"].result);
    await vi.waitFor(() => expect(store.getState().gpu).toEqual({ vendor: pushed }));
    await settled();
    expect(store.getState().think).toBe(think);
  });

  it("keeps the person's choice across a reconnect", async () => {
    const dropped = defer<void>();
    const { store, calls, hydrated } = await boot(noGpuAnswer, [dropped.promise]);
    await hydrated();
    await vi.waitFor(() => expect(store.getState().think).toBe(false));
    store.setState({ think: true });
    dropped.resolve();
    await vi.waitFor(() => expect(calls.filter((m) => m === "gpu.status")).toHaveLength(2), { timeout: 3000 });
    await settled();
    expect(store.getState().think).toBe(true);
  });

  // The saved setting says on; the person turned it off for this page, and a reconnect reads settings again.
  it("keeps a choice that differs from the saved setting across a reconnect", async () => {
    const dropped = defer<void>();
    const { store, calls, hydrated } = await boot({ "gpu.status": async () => ({ vendor: "nvidia" }) }, [dropped.promise]);
    await hydrated();
    await vi.waitFor(() => expect(calls).toContain("gpu.status"));
    await settled();
    expect(store.getState().think).toBe(true);
    store.setState({ think: false });
    dropped.resolve();
    await vi.waitFor(() => expect(calls.filter((m) => m === "settings.get")).toHaveLength(2), { timeout: 3000 });
    await settled();
    expect(store.getState().think).toBe(false);
  });
});

describe("the phone's image pick, which cannot write Settings (IR3-62, IR3-63)", () => {
  const pixelPreset = methodSamples["image.presets"].result.presets[0]!;
  const mossPreset = { id: "moss-image", name: "MOSS-Image", family: "moss", measured: false, sizes: [{ width: 1024, height: 1024, bytes: 4_294_967_296 }] };
  const presets = { presets: [pixelPreset, mossPreset], readAt: 1, current: { preset: pixelPreset, width: 1024, height: 1024 } };
  const moss = { preset: "moss-image", width: 1024, height: 1024 };
  const imageAnswers = {
    "settings.get": async () => ({ ...(defaults["settings.get"] as object), imageGen: true }),
    "image.presets": async () => presets,
    "image.status": async () => methodSamples["image.status"].result,
  };
  const onPhone = async (answers: Record<string, (params?: unknown) => Promise<unknown>> = {}) => {
    const booted = await boot({ ...imageAnswers, ...answers });
    await booted.hydrated();
    await vi.waitFor(() => expect(booted.store.getState().imagePresets).toEqual(presets));
    booted.store.setState({ unavailable: phoneUnavailable() });
    return booted;
  };

  it("a pick in a new chat is that chat's alone: no Settings write, and its first send carries it", async () => {
    const { session, store, calls } = await onPhone();
    expect(await session.pickImage(moss)).toBeNull();
    expect(store.getState().imagePick).toEqual(moss);
    expect(calls).not.toContain("settings.update");
    expect(calls).not.toContain("threads.setImageChoice");
  });

  it("a pick in an open chat is saved in that thread only", async () => {
    const { session, store, calls } = await onPhone({ "threads.setImageChoice": async () => ({ ...methodSamples["threads.setImageChoice"].result, id: "A" }) });
    session.openThread("A");
    expect(await session.pickImage(moss)).toBeNull();
    expect(calls).toContain("threads.setImageChoice");
    expect(calls).not.toContain("settings.update");
    expect(store.getState().imagePick).toBeUndefined();
  });

  it("a new chat's first Image send carries the pick, then the next new chat starts from Settings again", async () => {
    const sent = defer<unknown>();
    const draws: unknown[] = [];
    let asked: Params<"reply.send"> | undefined;
    const { session, store, push } = await onPhone({
      "threads.create": async () => methodSamples["threads.create"].result,
      "reply.send": (params) => { asked = params as Params<"reply.send">; draws.push(asked.draw); return sent.promise; },
    });
    store.setState({ image: true });
    await session.pickImage(moss);
    void session.send("a lighthouse").catch(noop);
    await vi.waitFor(() => expect(draws).toEqual([moss]));
    const [userMessage] = methodSamples["threads.get"].result.messages;
    const id = asked!.id;
    sent.resolve({ answer: "done", reply: { id, threadId: asked!.threadId, rev: 1, messageId: asked!.messageId, text: asked!.text, at: 1, draw: moss, stage: "starting", attempt: 1, startedAt: 1 } });
    await settled();
    expect(store.getState().imagePick, "the pick stays until the server saved the send that carries it").toEqual(moss);
    // the turn's start, on its record with the saved question (chat row 32): the thread now keeps the pick
    const threadId = methodSamples["threads.create"].result.id;
    const question = { ...userMessage!, threadId };
    push("reply.changed", { kind: "is", reply: { id, threadId, rev: 2, stage: "drawing", questionId: question.id, preset: moss.preset, startedAt: 1, jobs: [] }, saved: [question] });
    await vi.waitFor(() => expect(store.getState().imagePick).toBeUndefined());
    session.newThread();
    expect(store.getState().imagePick).toBeUndefined();
  });

  it("a refused first send leaves the pick for the next try", async () => {
    const { session, store, calls } = await onPhone({
      "threads.create": async () => methodSamples["threads.create"].result,
      "reply.send": async () => { throw new Error("refused"); },
    });
    store.setState({ image: true });
    await session.pickImage(moss);
    void session.send("a lighthouse").catch(noop);
    await vi.waitFor(() => expect(calls).toContain("reply.send"));
    await settled();
    expect(store.getState().imagePick).toEqual(moss);
  });
});

const inMemory = (model: string) => ({ resident: { kind: "chat", model, numCtx: 16384, since: 1 } });

// Owner, 2026-11-13: "whatever model is in memory is the one that's defaulting on the model picker bar thing."
describe("the model button starts on the chat model in memory", () => {
  const imageInMemory = { resident: { kind: "image", setup: "z-image-int8 1024x1024", since: 1 } };

  it("a new chat at open shows the model in memory, not the server's pick", async () => {
    const { store, hydrated } = await boot({ "memory.status": async () => inMemory(GEMMA) });
    await hydrated();
    expect(store.getState().model).toBe(GEMMA);
  });

  it("a load that ends while the box is empty moves the button; one that ends while the person types does not", async () => {
    const { session, store, push, hydrated } = await boot({ "memory.status": async () => inMemory(GEMMA) });
    await hydrated();
    push("memory.changed", inMemory(QWEN));
    expect(store.getState().model).toBe(QWEN);
    const drafts = await import("../store/drafts.ts");
    drafts.replaceDraft(null, { text: "Hel" }, true);
    push("memory.changed", inMemory(GEMMA));
    expect(store.getState().model, "never under the person's hand").toBe(QWEN);
    drafts.clearDraft(null);
    store.setState({ pop: { id: "picker", kb: false } });
    push("memory.changed", inMemory(LLAMA));
    expect(store.getState().model, "never while the list is open").toBe(QWEN);
    store.setState({ pop: null });
    push("memory.changed", imageInMemory);
    expect(store.getState().model, "an image setup in memory leaves the chat model").toBe(QWEN);
    session.newThread();
    expect(store.getState().model, "a new chat with only an image in memory keeps the chat button").toBe(QWEN);
  });

  it("a pick in the new chat or a thread's own model stays when memory changes", async () => {
    const { session, store, push, hydrated } = await boot({ "memory.status": async () => inMemory(GEMMA), "threads.get": async () => savedReply(QWEN) });
    await hydrated();
    session.pickModel(LLAMA);
    push("memory.changed", inMemory(GEMMA));
    expect(store.getState().model).toBe(LLAMA);
    session.openThread("A");
    await vi.waitFor(() => expect(store.getState().model).toBe(QWEN));
    push("memory.changed", inMemory(GEMMA));
    expect(store.getState().model).toBe(QWEN);
    session.newThread();
    expect(store.getState().model, "a new chat opens on what is in memory again").toBe(GEMMA);
  });

  it("with nothing in memory a new chat keeps today's default", async () => {
    const { store, hydrated } = await boot({ "memory.status": async () => ({}) });
    await hydrated();
    expect(store.getState().model).toBe(LLAMA);
  });
});

it("Unload asks for only the chosen model and reports when it stayed", async () => {
  const free = vi.fn().mockResolvedValueOnce({ left: [] }).mockResolvedValueOnce({ left: [QWEN] });
  const { session, hydrated } = await boot({ "memory.free": free });
  await hydrated();
  expect(await session.unloadModel(QWEN)).toBe("Couldn't unload the model.");
  expect(free).toHaveBeenCalledWith({ free: [{ kind: "model", name: QWEN, bytes: 0 }] });
  expect(await session.unloadModel(QWEN)).toBeNull();
});

it("a reconnect clears a missed ready notice but keeps a load still reported by the server", async () => {
  const dropped = defer<void>();
  let reads = 0;
  const { store, push, hydrated } = await boot({
    "memory.status": async () => reads++ === 0 ? {} : { handoff: { to: { kind: "chat", model: GEMMA }, stage: "loading" } },
  }, [dropped.promise]);
  await hydrated();
  for (const model of [QWEN, GEMMA]) push("models.load", { model, numCtx: 16384, state: "loading" });
  expect(store.getState().loadSince[QWEN]).toBeDefined();
  dropped.resolve();
  await vi.waitFor(() => expect(store.getState().memory?.handoff?.stage).toBe("loading"), { timeout: 3000 });
  const { loads, loadSince } = store.getState();
  expect(loads[QWEN]).toBeUndefined();
  expect(loadSince[QWEN]).toBeUndefined();
  expect(loads[GEMMA]?.state).toBe("loading");
  expect(loadSince[GEMMA]).toBeDefined();
});

it("a reconnect while Ollama does not answer keeps the list shown before it", async () => {
  const stopped = { state: "stopped", owner: "none", baseUrl: "http://127.0.0.1:11434" };
  const dropped = defer<void>();
  let reads = 0;
  const { store, calls, hydrated } = await boot({
    "runtime.status": async () => (reads === 0 ? defaults["runtime.status"] : stopped),
    "models.list": async () => (reads++ === 0 ? defaults["models.list"] : listed([], stopped)),
  }, [dropped.promise]);
  await hydrated();
  expect(store.getState().models?.map((m) => m.name)).toEqual([QWEN, GEMMA, LLAMA]);
  dropped.resolve();
  await vi.waitFor(() => expect(calls.filter((m) => m === "models.list")).toHaveLength(2), { timeout: 3000 });
  await vi.waitFor(() => expect(store.getState().runtime?.state).toBe("stopped"));
  await settled();
  expect(store.getState().models?.map((m) => m.name)).toEqual([QWEN, GEMMA, LLAMA]);
});

const findAll = (from: FakeElement, pred: (el: FakeElement) => boolean): FakeElement[] =>
  from.childNodes.flatMap((c) => (c instanceof FakeElement ? [...(pred(c) ? [c] : []), ...findAll(c, pred)] : []));
const reactProps = (el: FakeElement): Record<string, unknown> => {
  const key = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  return key === undefined ? {} : (el as unknown as Record<string, Record<string, unknown>>)[key] ?? {};
};

const thinking = (name: string): ModelInfo => ({ ...info(name, name === LLAMA), capabilities: ["completion", "thinking"] });

it("with no GPU Thinking starts off, and the composer's Thinking button still turns it on, and it stays on", async () => {
  const { store, push, calls, hydrated } = await boot({
    "gpu.status": async () => ({ vendor: "none" }),
    "models.list": async () => listed([thinking(QWEN), thinking(GEMMA), thinking(LLAMA)]),
  });
  await hydrated();
  await vi.waitFor(() => expect(calls).toContain("gpu.status"));
  await vi.waitFor(() => expect(store.getState().think).toBe(false));
  const doc = new FakeDocument();
  const win = { document: doc, HTMLIFrameElement: FakeIFrame, matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }), addEventListener: noop, removeEventListener: noop };
  doc.defaultView = win;
  Object.assign(doc, { addEventListener: noop, removeEventListener: noop });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("matchMedia", win.matchMedia);
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" });
  vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(0), 0));
  Object.assign(FakeElement.prototype, { value: "", selectionStart: 0, selectionEnd: 0, setSelectionRange: noop });
  const { createRoot } = await import("react-dom/client");
  const { Composer } = await import("../../composer/Composer.tsx");
  const root = createRoot(doc.body.appendChild(doc.createElement("div")) as unknown as Element);
  try {
    await act(async () => { root.render(createElement(Composer)); });
    const button = () => findAll(doc.body, (el) => el.getAttribute("data-testid") === "chat.composer.thinking")[0];
    const pill = button();
    if (pill === undefined) throw new Error("no Thinking button");
    expect(pill.getAttribute("aria-pressed")).toBe("false");
    expect(pill.getAttribute("aria-disabled")).toBeNull();
    await act(async () => { (reactProps(pill)["onClick"] as () => void)(); });
    expect(store.getState().think).toBe(true);
    expect(button()?.getAttribute("aria-pressed")).toBe("true");
    push("gpu.changed", { vendor: "none", measuredAt: 2 });
    push("settings.changed", defaults["settings.get"]);
    await act(async () => { await settled(); });
    expect(store.getState().think, "the choice sticks").toBe(true);
  } finally {
    await act(async () => { root.unmount(); });
  }
});

it("a new chat starts on the model used last, with the one app-wide context size chosen with it", async () => {
  const { session, store, hydrated } = await boot();
  await hydrated();
  expect(store.getState().numCtx).toBe(16384);
  session.openThread("A");
  session.pickModel(GEMMA);
  session.setContext(8192);
  session.newThread();
  expect(store.getState().model).toBe(GEMMA);
  expect(store.getState().numCtx).toBe(8192);
});

it("what is in memory is unknown until something says, and a memory.changed push alone says it", async () => {
  const { store, push, calls, hydrated } = await boot({ "memory.status": () => Promise.reject(new Error("no answer")) });
  await hydrated();
  await vi.waitFor(() => expect(calls).toContain("gpu.status"));
  await settled();
  expect(store.getState().memory).toBeUndefined();
  push("memory.changed", inMemory(QWEN));
  expect(store.getState().memory).toEqual(inMemory(QWEN));
});

// A held row saved before the cap can carry more holders than memory.free takes.
it("Free it sends at most FREE_AT_ONCE holders, the largest first", async () => {
  const sent: unknown[] = [];
  const { session } = await boot({ "memory.free": (p) => { sent.push(p); return Promise.resolve({ left: [] }); } });
  const holders = Array.from({ length: 20 }, (_, i) => ({ kind: "model" as const, name: `m${i}`, bytes: i + 1 }));
  expect(await session.freeMemory(holders)).toBeNull();
  expect(sent).toEqual([{ free: holders.toReversed().slice(0, 16) }]);
});
