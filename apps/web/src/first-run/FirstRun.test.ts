// The first run rendered to static markup over a stubbed store (MP3-02): an
// Ollama that does not report capabilities gets the update line and Retry,
// never a download that would be as undescribed as what is installed.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fitWords } from "@gates-local/contracts";

const store = vi.hoisted(() => ({ state: undefined as unknown }));
vi.mock("../lib/store/store.ts", () => ({ NA: "na", useStore: (fn: (s: unknown) => unknown) => fn(store.state) }));
vi.mock("../lib/session/index.ts", () =>
  Object.fromEntries(["finishFirstRun", "firstPull", "openSettings", "pull", "cancelPull", "recheckRuntime"].map((name) => [name, () => undefined])),
);
vi.mock("../composer/focus.ts", () => ({ focusComposer: () => undefined }));
vi.mock("../settings/Settings.tsx", () => ({ DlDetail: () => null }));
vi.mock("../lib/ui/ui.tsx", () => ({ VLabel: () => null }));

const { FirstRun, installStep, installWords } = await import("./FirstRun.tsx");
const { Banner } = await import("../runtime/Banner.tsx");
const { stalledNow } = await import("../runtime/words.tsx");
const plain = (state: unknown, el: typeof FirstRun | typeof Banner) => {
  store.state = state;
  return renderToStaticMarkup(createElement(el)).replaceAll(/<[^>]*>/g, " ").replaceAll(/\s+/g, " ");
};

// Guards a bug seen on a fresh install: a download that stopped kept its last figures on screen
// with nothing to press, in the first window and the banner alike.
describe("an engine download whose figures stop moving says so and offers Retry", () => {
  const total = 1_543_547_172;
  const at = (receivedBytes: number) => ({ receivedBytes, totalBytes: total, diskBytes: 2_528_731_874 });
  const installing = (receivedBytes: number, view = "firstrun") => ({
    conn: { kind: "open" },
    runtime: { state: "installing", owner: "app", install: at(receivedBytes) },
    view,
    hydrationSettled: true,
    unavailable: {},
    pulls: {},
    queued: [],
    threadId: null,
    settings: {},
  });
  // A fresh install starts its own copy right after the download: nothing is being looked for then.
  it("the app starting its own Ollama says so, not that it is looking for one", () => {
    const [own, other] = ["app", "none"].map((owner) => plain({ ...installing(0), runtime: { state: "starting", owner } }, FirstRun));
    expect(own).toContain("Starting Ollama");
    expect(own).not.toContain("Looking for Ollama");
    expect(other).toContain("Looking for Ollama");
  });

  // council climb-025 Q15: "Looking for Ollama" gave no sense of how long it had looked
  it("looking for Ollama counts its seconds, in the first window and the banner", () => {
    const looking = { ...installing(0), runtime: { state: "starting", owner: "none", baseUrl: "http://127.0.0.1:11434" } };
    expect(plain(looking, FirstRun)).toMatch(/Looking for Ollama · 0 s/);
    expect(plain({ ...looking, view: "new" }, Banner)).toMatch(/Looking for Ollama.*· 0 s/);
  });

  // council climb-025 Q15: while the engine downloads, the screen names the next step too.
  it("while the engine downloads, the first model and its download size are named once they are known", () => {
    const next = { name: "gemma4:12b", label: "Gemma 4 12B", recommended: true, downloadBytes: 7_600_000_000, purpose: "chat", installed: false };
    const t = plain({ ...installing(300_000_000), catalog: [next] }, FirstRun);
    expect(t).toMatch(/Next: Gemma 4 12B · 7\.1\sGB download/);
    expect(t.match(/Gemma 4 12B/g)).toHaveLength(1);
    // before the catalog arrives nothing is guessed
    expect(plain(installing(300_000_000), FirstRun)).not.toContain("Next:");
  });

  it("a stall is the server's word, and only for the download; unpacking never stalls", () => {
    expect(stalledNow({ ...at(10), stalled: true })).toBe(true);
    // a stall at 0 bytes (the connection hung before the first byte) is a stall too
    expect(stalledNow({ ...at(0), stalled: true })).toBe(true);
    expect(stalledNow(at(10))).toBe(false);
    expect(stalledNow({ ...at(total), stalled: true })).toBe(false);
    expect(stalledNow(undefined)).toBe(false);
  });

  it("figures that have held for any time, with no word from the server, still say the download", () => {
    const now = vi.spyOn(Date, "now");
    try {
      for (const moment of [1_000, 61_000]) {
        now.mockReturnValue(moment);
        for (const [el, view] of [[FirstRun, "firstrun"], [Banner, "new"]] as const) {
          const t = plain(installing(300_000_000, view), el);
          expect(t, view).toContain("Downloading Ollama");
          expect(t, view).not.toContain("stalled");
        }
      }
    } finally {
      now.mockRestore();
    }
  });

  it("the first window and the banner say the download stalled and show Retry; a moving one shows neither", () => {
    for (const [el, view] of [[FirstRun, "firstrun"], [Banner, "new"]] as const) {
      const stalled = installing(300_000_000, view);
      const t = plain({ ...stalled, runtime: { ...stalled.runtime, install: { ...stalled.runtime.install, stalled: true } } }, el);
      expect(t, view).toContain("Download stalled");
      expect(t, view).toContain("Retry");
      expect(t, view).toMatch(/0\.3\sof\s1\.4\sGB/);
    }
    for (const [el, view] of [[FirstRun, "firstrun"], [Banner, "new"]] as const) {
      const t = plain(installing(400_000_000, view), el);
      expect(t, view).toContain("Downloading Ollama");
      expect(t, view).not.toContain("stalled");
      expect(t, view).not.toContain("Retry");
    }
  });
});

describe("the app's own Ollama installing says its size and progress (FIRST-USE-08)", () => {
  const total = 1_543_547_172;
  const disk = 2_528_731_874;
  it("how far and the time left, with the disk it takes, then unpacking", () => {
    expect(installWords(undefined)).toBeUndefined();
    expect(installWords({ receivedBytes: 0, totalBytes: total, diskBytes: disk })).toMatch(/^0\.0\sof\s1\.4\sGB · 2\.4\sGB\son\sdisk$/);
    expect(installWords({ receivedBytes: 2 ** 29, totalBytes: total, bytesPerSecond: 10e6, diskBytes: disk })).toMatch(/^0\.5\sof\s1\.4\sGB · about\s\d+\smin\sleft · 2\.4\sGB\son\sdisk$/);
    expect(installWords({ receivedBytes: total, totalBytes: total, diskBytes: disk })).toMatch(/^1\.4\sGB\sdownloaded · 2\.4\sGB\son\sdisk$/);
    // a release nobody measured says no disk figure rather than a guessed one
    expect(installWords({ receivedBytes: 0, totalBytes: total })).toMatch(/^0\.0\sof\s1\.4\sGB$/);
  });
  // A bug seen on a phone: the banner wrapped "2.1 GB / on disk" in the middle of the figure.
  it("a figure and its unit never break apart: lines break only between the figures", () => {
    for (const i of [
      { receivedBytes: 2 ** 29, totalBytes: total, bytesPerSecond: 10e6, diskBytes: disk },
      { receivedBytes: 2 ** 29, totalBytes: total, bytesPerSecond: 1e9, diskBytes: disk },
      { receivedBytes: total, totalBytes: total, diskBytes: disk },
    ]) {
      const parts = installWords(i)?.split(" · ") ?? [];
      expect(parts.length).toBeGreaterThan(1);
      for (const p of parts) expect(p, "only no-break spaces inside a figure").not.toContain(" ");
    }
  });
  it("names Ollama once, on the status line, with the step", () => {
    expect(installStep({ receivedBytes: 0, totalBytes: total })).toBe("Downloading Ollama");
    expect(installStep({ receivedBytes: total, totalBytes: total })).toBe("Unpacking Ollama");
  });
});

const gemma = { name: "gemma4:12b", label: "Gemma", recommended: true, downloadBytes: 100, purpose: "chat", installed: false };
const text = (state: unknown) => {
  store.state = state;
  return renderToStaticMarkup(createElement(FirstRun))
    .replaceAll(/<[^>]*>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll(/\s+/g, " ");
};
const raw = (state: unknown) => {
  store.state = state;
  return renderToStaticMarkup(createElement(FirstRun));
};
const oldOllama = (catalog: unknown[], version?: string) => ({
  conn: { kind: "open" },
  runtime: { state: "ready", owner: "external", ...(version === undefined ? {} : { version }) },
  models: [{ name: "qwen3.5:9b", digest: "q", sizeBytes: 1, modifiedAt: "", capabilities: ["unknown", "unreported"] }],
  catalog,
  numCtx: 16384,
  pulls: {},
  unavailable: {},
  fitTable: undefined,
  settings: {},
});
/** A fit table of these rows, from one reading. */
const tableOf = (rows: readonly object[]) => ({
  reading: { boot: "b", seq: 1, measuredAt: 0 },
  memory: { kind: "gpu", freeBytes: 0, usableBytes: 0 },
  rows: rows.map((r) => ({ stops: [], ...r })),
});
/** A row as the server sends it: the verdict and its words, made where it judged (a refusal is 2.0 GB short). */
const row = (model: string, verdict: "fits" | "spills" | "refuse", cpu = false) => {
  const r = { model, numCtx: 16384, verdict, needVramBytes: 8 * 2 ** 30, freeVramBytes: 6 * 2 ** 30, spillRamBytes: 2 ** 30, source: "estimate" } as const;
  return { ...r, words: fitWords(r, "card", cpu) };
};

describe("first run on a phone, where downloads and installs belong to the computer", () => {
  const phone = { ...oldOllama([]), models: [], unavailable: { "models.pull": true } };

  it("titles the screen for what is true and keeps the way to get a model", () => {
    const t = text(phone);
    expect(t).toContain("No model installed yet");
    expect(t).not.toContain("Download your first model");
    expect(t).toContain("Gates Local can't download models from here. On the computer, download one in Gates Local, then press Retry.");
    expect(t, "no terminal command").not.toContain("ollama pull");
    expect(t).toContain("Retry");
  });

  it("does not call a computer-only install missing from this build", () => {
    const t = text({ ...phone, runtime: { state: "missing", owner: "none" }, unavailable: { "models.pull": true, "runtime.retry": true } });
    expect(t).not.toContain("not available in this build");
    expect(t).toContain("On the computer, install Ollama from ollama.com, then press Retry.");
    expect(t.split("ollama.com").length - 1, "the step is said once").toBe(1);
  });

  it("says an Ollama error needs the computer, and keeps the reason", () => {
    const failed = { state: "error", owner: "app", detail: "The download's checksum did not match." } as const;
    const t = text({ ...phone, runtime: failed, unavailable: { "models.pull": true, "runtime.retry": true } });
    expect(t).toContain("The download's checksum did not match.");
    expect(t).toContain("Gates Local can't fix this from here. On the computer, press Retry in Gates Local.");
    expect(text({ ...phone, runtime: failed, unavailable: {} })).not.toContain("can't fix this from here");
  });

  it("says no Ollama without a build detail the person cannot act on (FIRST-USE-09)", () => {
    const t = text({ ...phone, runtime: { state: "missing", owner: "none" }, unavailable: {} });
    expect(t).not.toContain("not available in this build");
    expect(t).not.toContain("No Ollama found");
    expect(t.match(/isn't installed/g)).toHaveLength(1);
    expect(t).toContain("Install Ollama from ollama.com, then press Retry.");
  });
});

const gone = (state: string, unavailable: object = {}) => ({ ...oldOllama([]), models: undefined, runtime: { state, owner: "none", baseUrl: "http://127.0.0.1:11434" }, unavailable, settings: { runtimeMode: "system" } });

describe("a way in when Ollama is not there", () => {
  const FOLDER = "a folder of model files";

  it("names a folder of model files as the other way to start, on the computer only", () => {
    for (const state of ["missing", "stopped", "error"]) {
      expect(text(gone(state)), state).toContain(FOLDER);
      expect(raw(gone(state)), state).toContain('data-testid="first-run.model-files"');
      expect(text(gone(state, { "runtime.retry": true })), `${state} on a phone`).not.toContain(FOLDER);
    }
  });

  it("with no Ollama installed, the button installs the app's own", () => {
    expect(raw(gone("missing"))).toMatch(/data-testid="first-run.cta.go"[^>]*>(<[^>]+>)*Use Gates Local&#x27;s Ollama/);
    const noCopy = { ...gone("missing"), runtime: { state: "missing", owner: "none", noAppCopy: true } };
    expect(raw(noCopy)).toMatch(/data-testid="first-run.cta.go"[^>]*>(<[^>]+>)*Retry/);
  });
});

describe("no listed model runs on this computer", () => {
  const state = { ...oldOllama([{ ...gemma, recommended: false, fit: row(gemma.name, "refuse") }], "0.40.15"), models: [], gpu: { vendor: "none" }, fitTable: tableOf([row(gemma.name, "refuse", true)]) };

  it("says so and opens the model list: no terminal command", () => {
    const t = text(state);
    expect(t).toContain("This computer has too little memory for the suggested models");
    expect(t).toContain("Choose a model");
    expect(t).not.toMatch(/ollama pull|download one with Ollama/);
  });
});

it("a first model that runs only at a smaller context is offered with the verdict at that size", () => {
  const at8 = { ...row(gemma.name, "spills", true), numCtx: 8192 };
  const state = { ...oldOllama([{ ...gemma, fit: at8 }], "0.40.15"), models: [], gpu: { vendor: "none" }, fitTable: tableOf([at8, row(gemma.name, "refuse", true)]) };
  const t = text(state);
  expect(t).toContain("Download and start");
  expect(t).toMatch(/Context 8k/);
  expect(t).not.toContain("Needs 2.0 GB more.");
});

describe("first run with an Ollama that does not say which models can chat (MP3-02)", () => {
  for (const [name, catalog] of [
    ["no catalog entry", []],
    ["a recommended download", [gemma]],
  ] as const) {
    it(`shows the update line and Retry, and no download, with ${name}`, () => {
      const t = text(oldOllama([...catalog], "0.1.32"));
      expect(t).not.toContain("ollama pull");
      expect(t).not.toContain("Download and start");
      expect(t).toContain("Retry");
      expect(t).toContain("This Ollama doesn't say which models can chat. Updating Ollama fixes this.");
      expect(t).not.toContain("0.1.32");
    });
  }

  it("words the line the same when the runtime gave no version", () => {
    expect(text(oldOllama([gemma]))).toContain("This Ollama doesn't say which models can chat. Updating Ollama fixes this.");
  });
});

const cpuOnly = (verdict: "fits" | "spills" | "refuse") => ({
  ...oldOllama([]),
  runtime: { state: "ready", owner: "external", version: "0.40.15" },
  models: [{ name: "qwen3.5:4b", digest: "q", sizeBytes: 1, modifiedAt: "", capabilities: ["completion"], pick: { numCtx: 16384, verdict } }],
  gpu: { vendor: "none" },
  fitTable: tableOf([row("qwen3.5:4b", verdict, true)]),
});

describe("first run on a computer with no supported GPU", () => {
  for (const verdict of ["fits", "spills", "refuse"] as const) {
    it(`never promises a GPU when the pick ${verdict}`, () => {
      const t = text(cpuOnly(verdict));
      expect(t).not.toMatch(/your GPU|GPU fit/);
      if (verdict === "refuse") expect(t).toContain("Needs 2.0 GB more.");
      // the card's verdict says system memory once; the server's label only where the card would say GPU (FIRST-USE-15)
      if (verdict === "spills") expect(t).not.toContain("Should run in system memory");
      if (verdict === "fits") expect(t).toContain("Should run in system memory.");
      // the tooltip is an attribute, which text() strips (W1-03)
      expect(raw(cpuOnly(verdict))).not.toContain("fits your GPU");
    });
  }
});

it("SR-03: a recommended download that spills says so by its verdict alone, with no tooltip on Recommended", () => {
  const fit = { model: gemma.name, numCtx: 16384, verdict: "spills", needVramBytes: 2 ** 30, freeVramBytes: 0, spillRamBytes: 2 ** 30, source: "estimate", measuredAt: 0 };
  const state = { ...oldOllama([{ ...gemma, fit }]), models: [], gpu: { vendor: "nvidia" }, fitTable: tableOf([fit]) };
  expect(text(state)).toContain("Download your first model");
  expect(text(state)).not.toContain("Your best fit uses system memory, so it is slower.");
  expect(raw(state)).not.toContain("data-tip");
  // the size is what the person decides on; the model's blurb is not
  expect(text(state)).toContain("GB download");
  expect(text(state)).not.toContain(" chat · ");
  expect(raw(state)).not.toContain("runs on your GPU with room");
});

it("SR-07: a selected model's refusal names that model when another installed model fits", () => {
  const selected = cpuOnly("refuse");
  const model = selected.models[0]!;
  const state = {
    ...selected,
    model: model.name,
    gpu: { vendor: "nvidia" },
    models: [model, { ...model, name: gemma.name, pick: { numCtx: 16384, verdict: "fits" } }],
    catalog: [{ ...gemma, name: model.name, label: "Qwen 3.5 4B", installed: true }],
    fitTable: tableOf([row(model.name, "refuse"), row(gemma.name, "fits")]),
  };
  const t = text(state);
  // the card names the model; the sentence is the server's number for the refusal
  expect(t).toContain("Qwen 3.5 4B");
  expect(t).toContain("Choose another model");
  expect(t).toContain("Needs 2.0 GB more.");
  expect(t).not.toMatch(/None of your models|Download a smaller/);
  expect(t).toContain("Choose a model");
});

for (const have of [false, true]) {
  it(`SR-03: first run says the table's refusal, not ${have ? "the installed pick" : "the catalog's own estimate"}`, () => {
    const name = "qwen3.5:9b";
    const promised = { ...gemma, name, label: "Qwen 3.5 9B", installed: have, fit: row(name, "fits") };
    const state = {
      ...oldOllama([promised], "0.40.15"),
      models: have ? [{ name, digest: "q", sizeBytes: 1, modifiedAt: "", capabilities: ["completion"], pick: { numCtx: 16384, verdict: "fits" } }] : [],
      gpu: { vendor: "nvidia" },
      fitTable: tableOf([row(name, "fits")]),
    };
    expect(text(state)).toContain(have ? "Ready to chat" : "Download your first model");
    // the next table refuses it: the verdict changes in place, the catalog and the pick no longer count
    const t = text({ ...state, fitTable: { ...tableOf([row(name, "refuse")]), reading: { boot: "b", seq: 2, measuredAt: 0 } } });
    expect(t).not.toContain("Ready to chat");
    expect(t).toContain(have ? "Choose another model" : "Download your first model");
    expect(t).toContain("Needs 2.0 GB more.");
  });
}

// The server makes a verdict's words where it judges (FitReport.words); the first window prints them as sent, as the model row does.
for (const have of [false, true]) {
  it(`first run prints the server's fit words as sent, ${have ? "for the installed pick" : "for the offered download"}`, () => {
    const name = "qwen3.5:9b";
    const sent = (verdict: "refuse" | "fits", cpu: boolean) => ({ ...row(name, verdict, cpu), words: { ...fitWords(row(name, verdict, cpu), "card", cpu), detail: "needs 9.9 GB more, as sent", label: "Runs as sent" } });
    const at = (verdict: "refuse" | "fits", cpu: boolean) => text({
      ...oldOllama([{ ...gemma, name, label: "Qwen 3.5 9B", installed: have }], "0.40.15"),
      models: have ? [{ name, digest: "q", sizeBytes: 1, modifiedAt: "", capabilities: ["completion"], pick: { numCtx: 16384, verdict } }] : [],
      gpu: { vendor: cpu ? "none" : "nvidia" },
      fitTable: tableOf([sent(verdict, cpu)]),
    });
    const refused = at("refuse", false);
    expect(refused).toContain("Needs 9.9 GB more, as sent.");
    expect(refused, "no fit sentence of the client's own").not.toMatch(/doesn't fit at|Not enough memory at this context|smaller context may fit/);
    const cpu = at("fits", true);
    expect(cpu).toContain("Runs as sent.");
    expect(cpu, "no fit sentence of the client's own").not.toContain("no supported GPU, so models run in system memory");
  });
}

it("SR-03: the first download offered is a recommended one the table does not refuse, whatever the catalog estimated", () => {
    const first = { ...gemma, name: "big:1", label: "Big One", fit: row("big:1", "fits") };
    const second = { ...gemma, name: "small:1", label: "Small One", fit: row("small:1", "refuse") };
    const state = { ...oldOllama([first, second], "0.40.15"), models: [], gpu: { vendor: "nvidia" }, fitTable: tableOf([row("big:1", "refuse"), row("small:1", "fits")]) };
    const t = text(state);
    expect(t).toContain("Small One");
    expect(t).not.toContain("Big One");
});

it("PL-03: a model the table has no reading for says Couldn't check in the title and the card, never Checking or Ready", () => {
  const name = "qwen3.5:9b";
  const state = {
    ...oldOllama([{ ...gemma, name, label: "Qwen 3.5 9B", installed: true }], "0.40.15"),
    models: [{ name, digest: "q", sizeBytes: 1, modifiedAt: "", capabilities: ["completion"], pick: { numCtx: 16384, verdict: "fits" } }],
    gpu: { vendor: "nvidia" },
    fitTable: tableOf([row("other:1", "fits")]),
  };
  const t = text(state);
  expect(t).toContain("Couldn't check memory");
  expect(t).toContain("Couldn't check");
  expect(t, "no Checking memory over Couldn't check").not.toContain("Checking");
  expect(t).not.toContain("Ready to chat");
  expect(raw(state)).toContain('class="dot warn"');
});

// council climb-025 Q16: the first window's busy port had only Retry, under a name no other place used
it("F5: a busy port has the banner's words and its Use Gates Local's Ollama, with Retry beside it", () => {
  const wrong = { state: "wrong-service", owner: "external", baseUrl: "http://localhost:11434" };
  const state = { ...oldOllama([]), models: [], runtime: wrong, settings: { runtimeMode: "system" } };
  const t = text(state);
  expect(t).toContain("Another program is where Ollama should be");
  expect(t).not.toMatch(/Ollama isn't answering|Something else holds|is busy/);
  expect(raw(state)).toMatch(/data-testid="first-run.cta.go"[^>]*>(<[^>]+>)*Use Gates Local&#x27;s Ollama/);
  expect(t).toContain("Retry");
  // no own copy to switch to: Retry is the step
  const noCopy = text({ ...state, runtime: { ...wrong, noAppCopy: true } });
  expect(noCopy).not.toContain("Use Gates Local's Ollama");
  expect(noCopy).toContain("Retry");
});

// council climb-025 Q12: Details said "Estimated" beside a need the last load measured, and "a 11 GB GPU"
it("first run's Details says whether the need was measured or estimated, with the card's article", () => {
  const ready = { ...cpuOnly("fits"), gpu: { vendor: "nvidia" } };
  const at = (source: "measured" | "estimate", gib: number) => text({ ...ready, fitTable: tableOf([{ ...row("qwen3.5:4b", "fits"), source, freeVramBytes: gib * 2 ** 30 }]) });
  expect(at("measured", 16)).toMatch(/GPU memory Measured 8\.0\sGB of a 16\sGB GPU/);
  expect(at("estimate", 11)).toMatch(/GPU memory Estimated 8\.0\sGB of an 11\sGB GPU/);
});

const file = (name: string) => ({ name, digest: name, sizeBytes: 1, modifiedAt: "", capabilities: ["completion"], runtime: "llama-server" });
it("the status line counts Ollama's chat models and the folder's model files apart", () => {
  const both = { ...cpuOnly("fits"), gpu: { vendor: "nvidia" }, models: [...cpuOnly("fits").models, file("a-Q4_K_M.gguf"), file("b-Q8_0.gguf")] };
  expect(text(both)).toContain("Ollama · 1 chat model · 2 model files");
  const filesOnly = { ...both, models: both.models.slice(1) };
  expect(text(filesOnly)).toContain("Model files · 2 chat models");
});

it("Ready to chat is the title, the status line and the card: no sentence under it, no blurb, no footer", () => {
  const state = {
    ...cpuOnly("fits"),
    gpu: { vendor: "nvidia" },
    catalog: [{ ...gemma, name: "qwen3.5:4b", label: "Qwen 3.5 4B", installed: true, purpose: "Careful longer answers" }],
  };
  const t = text(state);
  expect(t).toContain("Ready to chat");
  expect(t).toContain("Ollama · 1 chat model");
  expect(t).toContain("Qwen 3.5 4B");
  expect(t).not.toContain("Switch models in any chat");
  expect(t).not.toContain("Careful longer answers");
  expect(t).not.toContain("Nothing leaves your own network");
  expect(raw(state)).not.toMatch(/class="(sub|fr-sub|fr-foot)"/);
});
