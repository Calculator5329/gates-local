// First run while the first read is late: hooks keep their state between
// renders and effects run after each render, as on a mounted screen. The
// screen leaves its placeholders at the two-second bound and never goes back
// to them, and until the runtime has answered it claims nothing about Ollama.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const hooks = {
    state: undefined as unknown, slot: 0, slots: new Map<number, { current: unknown }>(), effect: 0, deps: new Map<number, readonly unknown[]>(), pending: [] as (() => void | (() => void))[],
    /** The next hook's kept value, by call order. */
    take: (init: () => unknown): { current: unknown } => {
      const i = hooks.slot++;
      if (!hooks.slots.has(i)) hooks.slots.set(i, { current: init() });
      return hooks.slots.get(i)!;
    },
  };
  return hooks;
});
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useRef: (init: unknown) => h.take(() => init),
    useState: (init: unknown) => {
      const s = h.take(() => (typeof init === "function" ? (init as () => unknown)() : init));
      return [s.current, (v: unknown) => { s.current = typeof v === "function" ? (v as (x: unknown) => unknown)(s.current) : v; }];
    },
    useEffect: (run: () => void | (() => void), deps: readonly unknown[]) => {
      const i = h.effect++;
      const old = h.deps.get(i);
      if (!old || deps.some((value, j) => !Object.is(value, old[j]))) h.pending.push(run);
      h.deps.set(i, deps);
    },
  };
});
vi.mock("../lib/store/store.ts", () => ({ NA: "na", useStore: (fn: (s: unknown) => unknown) => fn(h.state) }));
vi.mock("../lib/session/index.ts", () =>
  Object.fromEntries(["finishFirstRun", "firstPull", "openSettings", "pull", "cancelPull", "recheckRuntime"].map((name) => [name, () => undefined])),
);
vi.mock("../composer/focus.ts", () => ({ focusComposer: () => undefined }));
vi.mock("../settings/Settings.tsx", () => ({ DlDetail: () => null }));
vi.mock("../lib/ui/ui.tsx", () => ({ VLabel: () => null }));

const { FirstRun } = await import("./FirstRun.tsx");
const { Banner } = await import("../runtime/Banner.tsx");

/** What the screen shows, and whether it is its placeholders. */
const show = (state: object, el: typeof FirstRun | typeof Banner = FirstRun) => {
  h.state = state;
  // a set-state during render renders again, as React does
  let html = "";
  for (let pass = 0; pass < 3; pass++) {
    h.slot = 0;
    h.effect = 0;
    html = renderToStaticMarkup(createElement(el));
  }
  for (const run of h.pending.splice(0)) run();
  const words = html.replaceAll(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll(/\s+/g, " ").trim();
  return { skel: html.includes("data-skel"), words, html };
};

const boot = { conn: { kind: "open" }, runtime: undefined, hydrationSettled: false, bootWaited: false, models: undefined, catalog: undefined, gpu: undefined, numCtx: 16384, pulls: {}, unavailable: {}, fitTable: undefined, settings: {} };
/** The server's fit table holding `model` at 16k with this verdict. */
const tableWith = (model: string, verdict: string) => ({
  reading: { boot: "b", seq: 1, measuredAt: 0 },
  memory: { kind: "gpu", freeBytes: 0, usableBytes: 0 },
  rows: [{ model, numCtx: 16384, verdict, needVramBytes: 1, freeVramBytes: 2, spillRamBytes: 0, source: "estimate", stops: [] }],
});

beforeEach(() => {
  h.slots.clear(); h.deps.clear(); h.pending = [];
});

const qwen = { name: "qwen3.5:9b", label: "Qwen 3.5 9B", recommended: true, downloadBytes: 6 * 1024 ** 3, purpose: "chat", installed: false };
const installed = [{ name: "qwen3.5:9b", digest: "q", sizeBytes: 1, modifiedAt: "", capabilities: ["completion"], pick: { numCtx: 16384, verdict: "fits" } }];
const late = { ...boot, bootWaited: true, hydrationSettled: true, runtime: { state: "ready", owner: "external" } };

it("a first read at 2.5 s: placeholders at 1 s, neutral words at 2.2 s, the found screen after the read, never placeholders again", () => {
  vi.useFakeTimers();
  try {
    const at1 = show(boot);
    expect(at1.skel, "1 s: placeholders").toBe(true);

    const at22 = show({ ...boot, bootWaited: true });
    expect(at22.skel, "2.2 s: off the placeholders").toBe(false);
    expect(at22.words, "2.2 s: one neutral word").toContain("Connecting…");
    expect(at22.words, "2.2 s: no search that has not started").not.toMatch(/Ollama|Starting up/);

    // the runtime and models land; the catalog and memory check have not answered
    const after = show({ ...late, models: installed });
    expect(after.skel, "after the read: never back to placeholders").toBe(false);
    expect(after.words, "the words hold until the screen's own words are in hand").toBe("Gates Local Connecting…");
    // the whole-wait passes: the found screen, its memory check still running
    vi.advanceTimersByTime(1000);
    const found = show({ ...late, models: installed });
    expect(found.skel).toBe(false);
    expect(found.words).toContain("Ollama · 1 chat model");
    expect(found.words).toContain("Checking memory");
    expect(found.words, "no table yet: never Ready").not.toContain("Ready to chat");
    expect(found.html, "still checking: the dot runs, it is not green").toContain('class="dot run"');
    // the table lands with this model's row: the verdict, in place
    const read = show({ ...late, models: installed, fitTable: tableWith("qwen3.5:9b", "fits") });
    expect(read.words).toContain("Ready to chat");
    expect(read.words).not.toContain("Checking");
  } finally {
    vi.useRealTimers();
  }
});

// A table built before the runtime was up has no rows, so it does not answer whether the model runs here.
const emptyTable = { ...tableWith("qwen3.5:9b", "fits"), rows: [] };
const updated = "The NVIDIA driver was updated and needs a restart, so Gates Local cannot read GPU memory (nvidia-smi: Driver/library version mismatch). Restart the computer.";
const unreadableTable = { ...emptyTable, memory: { kind: "unreadable", detail: updated } };
it("an empty table is no answer: Connecting holds to the bound, then the title and the card both say Checking, and the next table replaces them in place", () => {
  vi.useFakeTimers();
  try {
    show(boot);
    show({ ...boot, bootWaited: true });
    const catalog = [{ ...qwen, installed: true }];
    const held = show({ ...late, models: installed, catalog, fitTable: emptyTable });
    expect(held.words, "such a table does not end the wait").toBe("Gates Local Connecting…");
    vi.advanceTimersByTime(1000);
    const found = show({ ...late, models: installed, catalog, fitTable: emptyTable });
    expect(found.skel).toBe(false);
    expect(found.words).toContain("Checking memory");
    expect(found.words).toContain("Checking…");
    expect(found.words, "the card never disagrees with the title").not.toContain("Couldn't check");
    expect(found.words).not.toContain("Ready to chat");
    expect(found.html, "the dot says it is still checking").toContain('class="dot run"');
    const read = show({ ...late, models: installed, catalog, fitTable: { ...tableWith("qwen3.5:9b", "fits"), reading: { boot: "b", seq: 2, measuredAt: 0 } } });
    expect(read.skel, "never back to placeholders").toBe(false);
    expect(read.words).toContain("Ready to chat");
    expect(read.words).not.toContain("Checking");
    expect(read.html).toContain('class="dot ok"');
  } finally {
    vi.useRealTimers();
  }
});

it("a GPU that cannot be read is an answer: the found screen says so at once, what to do, and Retry; the next table replaces it", () => {
  show(boot);
  show({ ...boot, bootWaited: true });
  const catalog = [{ ...qwen, installed: true }];
  const found = show({ ...late, models: installed, catalog, fitTable: unreadableTable });
  expect(found.words, "never a check with no end").not.toMatch(/Checking|Connecting/);
  expect(found.words).toContain("Couldn't check memory");
  expect(found.words).toContain("The graphics driver was updated. Restart the computer.");
  expect(found.words, "the tool's own words stay in the details").not.toContain("nvidia-smi");
  expect(found.words).toMatch(/Retry.*Start chatting/);
  expect(found.html).toContain('class="dot warn"');
  const read = show({ ...late, models: installed, catalog, fitTable: tableWith("qwen3.5:9b", "fits") });
  expect(read.words).toContain("Ready to chat");
  expect(read.words).not.toContain("Retry");
});

it("with no models and a GPU that cannot be read, the download is offered at once with a button that works", () => {
  show(boot);
  show({ ...boot, bootWaited: true });
  const s = show({ ...late, models: [], catalog: [qwen], fitTable: unreadableTable });
  expect(s.words).toContain("Download your first model");
  expect(s.words).toContain("Download and start");
  expect(s.words).toContain("Couldn't check");
  expect(s.words).toContain("Restart the computer.");
});

it("the offered first model stays when the memory check lands late and refuses it: only its verdict changes", () => {
  vi.useFakeTimers();
  try {
    show(boot);
    show({ ...boot, bootWaited: true });
    const small = { ...qwen, name: "small:1", label: "Small One", rank: 1 };
    const state = { ...late, models: [], catalog: [{ ...qwen, rank: 0 }, small] };
    show(state);
    vi.advanceTimersByTime(1000);
    expect(show(state).words).toContain("Qwen 3.5 9B");
    const table = tableWith("qwen3.5:9b", "refuse");
    const after = show({ ...state, fitTable: { ...table, rows: [...table.rows.map((r) => ({ ...r, words: { detail: "needs 2 GB more", k: "no" } })), { ...table.rows[0]!, model: "small:1", verdict: "fits" }] } });
    expect(after.words).toContain("Qwen 3.5 9B");
    expect(after.words).not.toContain("Small One");
    expect(after.words).toContain("Needs 2 GB more.");
  } finally {
    vi.useRealTimers();
  }
});

it("a list read before Ollama answered is not an answer: no dead end shows while the next one comes", () => {
  show(boot);
  show({ ...boot, bootWaited: true });
  const early = { ...qwen, recommended: false };
  expect(show({ ...late, models: [], catalog: [early], fitTable: tableWith("qwen3.5:9b", "fits") }).words).toBe("Gates Local Connecting…");
});

it("Connecting that lasts ten seconds says so and offers Reload window; before that it is one word", () => {
  vi.useFakeTimers();
  try {
    show(boot);
    const waiting = { ...boot, bootWaited: true };
    show(waiting);
    vi.advanceTimersByTime(9_900);
    expect(show(waiting).words).toBe("Gates Local Connecting…");
    vi.advanceTimersByTime(100);
    const stuck = show(waiting);
    expect(stuck.words).toContain("Still connecting");
    expect(stuck.words).toContain("close Gates Local and open it again");
    expect(stuck.words).toContain("Reload window");
    const phone = show({ ...waiting, unavailable: { "runtime.retry": true } });
    expect(phone.words).toContain("Check that Gates Local is open on the computer.");
    expect(phone.words).toContain("Reload window");
  } finally {
    vi.useRealTimers();
  }
});

it("a chat window the server never answers says nothing for ten seconds, then the same with Reload window", () => {
  vi.useFakeTimers();
  try {
    const waiting = { ...boot, bootWaited: true, view: "new", models: undefined };
    show(waiting, Banner);
    vi.advanceTimersByTime(9_900);
    expect(show(waiting, Banner).words).toBe("");
    vi.advanceTimersByTime(100);
    const stuck = show(waiting, Banner);
    expect(stuck.words).toContain("Still connecting");
    expect(stuck.words).toContain("Reload window");
  } finally {
    vi.useRealTimers();
  }
});

it("the app's server gone during first run says Connecting, not that it looks for Ollama", () => {
  const s = show({ ...late, conn: { kind: "down", since: 0 }, models: [] });
  expect(s.words).toBe("Gates Local Connecting…");
});

it("an Ollama that answers but lists no models in ten seconds gets a Retry", () => {
  vi.useFakeTimers();
  try {
    const state = { ...late, models: undefined };
    show(state);
    expect(show(state).words).not.toContain("Retry");
    vi.advanceTimersByTime(10_000);
    const stuck = show(state);
    expect(stuck.words).toContain("Couldn't list your models");
    expect(stuck.words).toContain("Retry");
  } finally {
    vi.useRealTimers();
  }
});

it("a late first read with no models never shows the ollama pull sentence before the catalog: Connecting, then the download card", () => {
  vi.useFakeTimers();
  try {
    show(boot);
    expect(show({ ...boot, bootWaited: true }).words).toContain("Connecting…");
    // the first batch: runtime and no models, no catalog yet
    const first = show({ ...late, models: [] });
    expect(first.words).not.toContain("ollama pull");
    expect(first.words).toBe("Gates Local Connecting…");
    // the catalog lands; the memory check runs past the whole-wait
    const steps = [show({ ...late, models: [], catalog: [qwen] })];
    vi.advanceTimersByTime(1000);
    steps.push(show({ ...late, models: [], catalog: [qwen] }));
    for (const s of steps) expect(s.words).not.toContain("ollama pull");
    expect(steps.at(-1)!.words).toContain("Download your first model");
    expect(steps.at(-1)!.words).toContain("Qwen 3.5 9B");
  } finally {
    vi.useRealTimers();
  }
});

it("a late first read on the found path never shows the raw tag as the card's name first", () => {
  vi.useFakeTimers();
  try {
    show(boot);
    show({ ...boot, bootWaited: true });
    // a label the tag alone could not give, so a name made from the tag shows as a difference
    const catalog = [{ ...qwen, installed: true, label: "Qwen Chat" }];
    const seen = [show({ ...late, models: installed }), show({ ...late, models: installed, catalog })];
    vi.advanceTimersByTime(1000);
    seen.push(show({ ...late, models: installed, catalog }));
    const named = seen.filter((s) => !s.words.includes("Connecting…"));
    expect(named.length, "the found screen shows").toBeGreaterThan(0);
    for (const s of named) expect(s.words, "the catalog's name, never one made from the tag").toContain("Qwen Chat");
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the Ollama sentences for a runtime that has answered starting", () => {
  const s = show({ ...boot, bootWaited: true, hydrationSettled: true, runtime: { state: "starting", owner: "external" } });
  expect(s.words).toContain("Looking for Ollama");
  expect(s.words).not.toContain("Connecting…");
});

it("a build that cannot download says how to get a model at once, with no catalog read and no wait", () => {
  show(boot);
  show({ ...boot, bootWaited: true });
  const s = show({ ...late, models: [], unavailable: { "models.pull": true } });
  expect(s.words).toContain("No model installed yet");
  expect(s.words).not.toContain("Connecting…");
});
