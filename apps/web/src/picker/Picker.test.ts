import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { fitWords, withNow, type FitRow } from "@gates-local/contracts";

const mock = vi.hoisted(() => ({ state: undefined as unknown }));
vi.mock("../lib/store/store.ts", () => ({ NA: "na", chatReady: () => true, useStore: (fn: (s: unknown) => unknown) => fn(mock.state), getState: () => mock.state, setState: () => undefined, streamingHere: () => false }));
vi.mock("../lib/session/index.ts", () => Object.fromEntries(["pickModel", "pull", "openSettings", "setContext", "firstPull", "sendsBeforeReady", "recheckRuntime"].map(name => [name, () => undefined])));
const { Picker, ContextMemory } = await import("./Picker.tsx");

/** The picker for one installed model; `tabled`: the first fit table has arrived. */
function markup(tabled = true, over: Record<string, unknown> = {}) {
  const tag = "milo-e4b-v4:latest", gib = 1024 ** 3;
  const raw = { model: tag, numCtx: 16384, freeVramBytes: 12.06 * gib, needVramBytes: 6.87 * gib, spillRamBytes: 0, verdict: "fits", source: "estimate", stops: [], ...over } as FitRow;
  // the words the server sends: the row's right now, the card's with a refusal now folded in
  const row = { ...raw, words: fitWords(raw, "now", false), ...(raw.card ? { card: { ...raw.card, words: withNow(fitWords({ ...raw, ...raw.card }, "card", false), raw) } } : {}) };
  mock.state = {
    pop: { id: "picker", kb: true, ready: true }, unavailable: {}, numCtx: 16384, model: tag,
    models: [{ name: tag, digest: "test", sizeBytes: 5.37 * gib, modifiedAt: "", capabilities: ["completion", "thinking"], maxContext: 131072 }],
    catalog: [{ name: tag, label: "milo-e4b-v4", purpose: "Installed by you", installed: true, downloadBytes: 5.37 * gib, recommended: false }],
    fitTable: tabled ? { reading: { boot: "b", seq: 1, measuredAt: 0 }, memory: { kind: "gpu", freeBytes: 12.06 * gib, usableBytes: 12.06 * gib }, rows: [row] } : undefined,
    pulls: {}, loads: {}, gpu: { vendor: "nvidia", freeVramBytes: 12.06 * gib }, settings: {},
  };
  return renderToStaticMarkup(createElement(Picker));
}
/** The memory figure under the context bar. */
const caption = (html: string) => /class="pk-cost-caption"><span>([^<]*)</.exec(html)?.[1];
/** What stands where the rows would be. */
function empty(over: Record<string, unknown>) {
  markup();
  mock.state = { ...(mock.state as object), models: undefined, modelsFailed: false, conn: { kind: "open" }, runtime: { state: "ready" }, ...over };
  return (/<div class="pk-empty">([\s\S]*?)<\/div>/.exec(renderToStaticMarkup(createElement(Picker)))?.[1] ?? "").replaceAll("&#x27;", "'");
}
describe("approved model picker", () => {
  it("before the first table every fit value is a skeleton, with no Fits, tint or settled tooltip", () => {
    const html = markup(false);
    const context = html.match(/<button[^>]*data-ctx="16384"[\s\S]*?<\/button>/)?.[0];
    expect(context).toBeDefined();
    expect(context).toMatch(/class="pk-cost"><span class="skel fit-skel" data-skel="" aria-hidden="true"/);
    expect(context).toContain('aria-busy="true"');
    expect(context).not.toContain("Fits");
    expect(html).toContain("fit-skel");
    expect(html).not.toContain('class="pk-v gpu"');
    expect(html).not.toMatch(/fits on (?:the )?GPU/);
  });
  it("shows a CPU cost without a fictional GPU scale", () => {
    const v = { basis: "now" as const, k: "spill" as const, label: "", mark: "", short: "System memory", chip: "system memory", word: "Uses system memory", detail: "", amt: 7 * 1024 ** 3, need: 7 * 1024 ** 3, avail: 0, measured: false };
    const html = renderToStaticMarkup(createElement(ContextMemory, { v, cpu: true }));
    expect(html).toContain("System memory");
    expect(html).not.toContain('class="pk-cost-track"');
  });
  it("keeps a CPU refusal explicit", () => {
    const v = { basis: "now" as const, k: "no" as const, label: "", mark: "", short: "Too big", chip: "not enough memory", word: "Not enough memory", detail: "", amt: 2 * 1024 ** 3, need: 7 * 1024 ** 3, avail: 0, measured: false };
    const refused = renderToStaticMarkup(createElement(ContextMemory, { v, cpu: true }));
    expect(refused).toContain("Too big");
  });
  it("does not count a loaded model's own GPU allocation as overflow against the remaining free memory", () => {
    const gib = 1024 ** 3;
    const v = { basis: "now" as const, k: "gpu" as const, label: "", mark: "", short: "Fits", chip: "on GPU", word: "Runs on GPU", detail: "", amt: 0, need: 7 * gib, avail: 2 * gib, measured: true };
    const html = renderToStaticMarkup(createElement(ContextMemory, { v, cpu: false }));
    expect(html).not.toContain('class="pk-cost-over"');
    expect(html).toContain("measured; Fits");
  });
  // Audit T03: a memory guess is marked as one; a reading from a real load is plain.
  it("marks an estimated memory need with ~ and leaves a measured one plain", () => {
    const gib = 1024 ** 3;
    const v = { basis: "now" as const, k: "gpu" as const, label: "", mark: "", short: "Fits", chip: "on GPU", word: "Runs on GPU", detail: "", amt: 0, need: 7 * gib, avail: 9 * gib, measured: false };
    expect(caption(renderToStaticMarkup(createElement(ContextMemory, { v, cpu: false })))).toMatch(/^~7\.0\sGB$/u);
    expect(caption(renderToStaticMarkup(createElement(ContextMemory, { v: { ...v, measured: true }, cpu: false })))).toMatch(/^7\.0\sGB$/u);
  });
  // Council climb-025 Q12: the picker said "~22.4 GB" where Models said "~22 / 16 GB", and "Fits" where its tip said "Slower now".
  it("says a need at the Models row's precision: one decimal under 10 GB, whole above", () => {
    const gib = 1024 ** 3;
    const v = { basis: "now" as const, k: "spill" as const, label: "", mark: "", short: "Slower", chip: "system memory", word: "", detail: "", amt: 0, need: 22.4 * gib, avail: 9 * gib, measured: false };
    expect(caption(renderToStaticMarkup(createElement(ContextMemory, { v, cpu: false })))).toMatch(/^~22\sGB$/u);
  });
  it("a context the card holds but other programs slow down now says Slower now, the verdict its tip, Models and Settings give", () => {
    const gib = 1024 ** 3;
    const v = { basis: "card" as const, k: "gpu" as const, label: "", mark: "", short: "Fits", chip: "on GPU", word: "Runs on GPU", detail: "", amt: 0, need: 7 * gib, avail: 9 * gib, measured: false };
    const html = renderToStaticMarkup(createElement(ContextMemory, { v, cpu: false, slow: { short: "Slower now · Whisper in the way", way: "Whisper in the way", sentence: "Fits this card with Whisper (2.0 GB) off it." } }));
    const word = /<small>(.*?)<\/small>/.exec(html)?.[1]?.replace(/<[^>]+>/g, "");
    expect(word).toBe("Slower now");
    expect(html).not.toContain(">Fits<");
    expect(html).toContain('data-tip="Whisper in the way"');
  });
  // Council climb-025 Q16: "Couldn't read installed models." left nothing to press.
  const RETRY = /<button[^>]*data-testid="models\.picker\.retry"[^>]*>Retry<\/button>/;
  it("an installed list it could not read offers Retry beside the words", () => {
    const html = empty({ modelsFailed: true });
    expect(html).toContain("Couldn't read installed models.");
    expect(html).toMatch(RETRY);
  });
  it("a first read still running says so, with no failure and nothing to press", () => {
    expect(empty({})).toBe("Checking which models are installed…");
    expect(empty({ runtime: undefined })).toBe("Checking which models are installed…");
    expect(empty({ runtime: { state: "starting", owner: "app" } })).toBe("Starting Ollama…");
  });
  it("with Ollama stopped it names that, whatever the read before it did", () => {
    const html = empty({ runtime: { state: "stopped", owner: "none" }, modelsFailed: true });
    expect(html).toContain("Ollama isn't running.");
    expect(html).toMatch(RETRY);
  });
  it("with nothing installed it says so, not that nothing matches", () => {
    expect(empty({ models: [] })).toBe("No models yet.");
    expect(empty({ models: [{ name: "embed:1b", digest: "e", sizeBytes: 1, modifiedAt: "", capabilities: ["embedding"] }] })).toBe("No installed model can chat.");
  });
  it("a list it could not read again keeps its rows and says so once under them", () => {
    markup();
    mock.state = { ...(mock.state as object), modelsFailed: true };
    const html = renderToStaticMarkup(createElement(Picker));
    expect(html).toContain('data-m="milo-e4b-v4:latest"');
    expect(html.match(/This list may be out of date\./g)).toHaveLength(1);
    expect(html).toMatch(/data-testid="models\.picker\.retry-old"[^>]*>Retry</);
    expect(html).not.toContain("read installed models");
  });
  it("offers Show more only when more models are installed than the list shows (owner 2026-11-21)", () => {
    expect(markup()).not.toContain("models.picker.more");
    const one = mock.state as { models: { name: string }[]; catalog: { name: string; label: string }[] };
    const tags = Array.from({ length: 7 }, (_, i) => `model-${i}:latest`);
    mock.state = { ...one, models: tags.map(name => ({ ...one.models[0], name })), catalog: tags.map(name => ({ ...one.catalog[0], name, label: name })) };
    expect(renderToStaticMarkup(createElement(Picker))).toMatch(/data-testid="models\.picker\.more"[^>]*>Show more</);
  });
  it("offers a Context length column and an actual Download models control", () => {
    const html = markup();
    // the size group is named for its model; the wide header itself is just "Context length"
    expect(html).toMatch(/role="radiogroup" aria-label="Context length for [^"]+"/);
    expect(/<header class="pk-context-head">.*?<\/header>/.exec(html)?.[0]).not.toContain("<small");
    expect(html).toContain("Download models");
  });
  it("keeps the need cell's own class apart from its verdict class, so the cell keeps its width and its colour", () => {
    const html = markup();
    const row = html.slice(html.indexOf('data-m="milo-e4b-v4:latest"'));
    const classes = /class="(pk-v[^"]*)">/.exec(row)?.[1]?.split(" ");
    // "pk-vgpu" is no class the stylesheet knows: the cell loses its column width, and a
    // model that spills or does not fit loses its amber or red.
    expect(classes?.[0]).toBe("pk-v");
    expect(classes?.length).toBe(2);
  });
  // WIN-MEM-07 (docs/evidence/windows-low-memory-bug-report.md): the context column said "Fits" for a
  // row nobody could tell apart, and the selected model's refusal showed nowhere in the list.
  it("names the model the context column's numbers are for, its mark and name, once", () => {
    const html = markup();
    const head = /<header class="pk-context-head">.*?<\/header>/.exec(html)?.[0] ?? "";
    expect(head).toContain('data-testid="models.picker.context-for"');
    // this maker has no mark, so the name stands alone, as in its row; the browser journey checks a marked one
    expect(head).not.toContain("?");
    expect(head).toContain(">Milo E4B v4</span>");
    expect(head.match(/Milo E4B v4/g)?.length).toBe(2); // the name, and its tip when cut (data-tipt)
  });
  it("an installed model that cannot run now says so in its row and its sizes, with the send's verdict, though the card would hold it", () => {
    const gib = 1024 ** 3;
    const refusedNow = { verdict: "refuse", freeVramBytes: 4 * gib, spillRamBytes: 0, shortfallBytes: 1.5 * gib, card: { verdict: "spills", freeVramBytes: 9.9 * gib, spillRamBytes: 1.2 * gib } };
    const html = markup(true, refusedNow);
    const row = html.slice(html.indexOf('data-m="milo-e4b-v4:latest"'));
    const need = /<span data-testid="models.picker.need" class="([^"]*)">(.*?)<\/span>/.exec(row);
    expect(need?.[1]).toBe("pk-v no now");
    expect(need?.[2]).toContain("#i-xc");
    expect(need?.[2]).toMatch(/~6\.9\sGB$/u);
    expect(row).toContain("not enough memory now");
    const size = html.match(/<button[^>]*data-ctx="16384"[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(size).toContain("Not now");
    expect(size).toContain('class="pk-cost no"');
    // the card's own verdict stays the pick's: the model can still be chosen, and its refusal then offers what runs
    expect(row).not.toMatch(/^[^>]*class="pk-r[^"]*\bdis\b/);
  });
  it("shows a clean name and estimated memory need instead of disk size as its row metric", () => {
    const html = markup();
    expect(html).toContain("Milo E4B v4");
    const row = html.slice(html.indexOf('data-m="milo-e4b-v4:latest"'));
    const metric = /class="pk-v[^"]*">([^<]+)/.exec(row)?.[1];
    // the row's need is an estimate (source "estimate"), so it carries the ~ (audit T03)
    expect(metric).toMatch(/^~6\.9(?:&#160;| | )GB$/);
  });
});
