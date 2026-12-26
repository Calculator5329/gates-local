// The sidebar footer's Settings and Models icons: what each says and shows,
// from the runtime row's words and the store's model downloads.
import { describe, expect, it } from "vitest";
import type { PullProgress } from "@gates-local/contracts";
import { finishedInBurst, modelsIcon, seenFailures, settingsIcon } from "./footer-state.ts";

const GIB = 1024 ** 3;
const name = (tag: string) => ({ "qwen3:14b": "Qwen 3 14B", "gemma4:12b": "Gemma 4 12B" })[tag] ?? tag;
const pull = (o: Partial<PullProgress> & Pick<PullProgress, "name" | "state">): PullProgress => ({ completedBytes: 0, ...o });

describe("Settings", () => {
  it("a ready runtime: the gear alone, the shortcut in its tooltip", () => {
    expect(settingsIcon(null)).toEqual({ dot: null, tip: "Settings · Ctrl ,", label: "Settings", opensRuntime: false });
  });
  // council climb-025 Q4: the tip stacked a title, a sentence and "Settings"; the sentence lives in Settings › Runtime
  it("a runtime that needs the person: an amber dot, a tip that names the state only, and the click goes to Runtime", () => {
    const i = settingsIcon({ text: "Reconnecting", dot: "run" });
    expect(i).toMatchObject({ dot: "amber", opensRuntime: true, label: "Settings · Reconnecting" });
    expect(i.tip).toBe("Reconnecting");
    expect(settingsIcon({ text: "Ollama stopped", dot: "warn" })).toMatchObject({ dot: "amber", tip: "Ollama stopped" });
  });
  it("where the row's dot was red, the gear's dot is red", () => {
    expect(settingsIcon({ text: "Port 11434 · busy", dot: "err" })).toMatchObject({ dot: "red", label: "Settings · Port 11434 · busy" });
  });
  it("escapes the row's words", () => {
    expect(settingsIcon({ text: "<x>", dot: "err" }).tip).toBe("&lt;x&gt;");
  });
});

describe("Models", () => {
  it("nothing happening: the chip and its name", () => {
    expect(modelsIcon([], name)).toEqual({ state: "idle", progress: null, failed: false, tip: "Models", label: "Models" });
  });
  // council climb-025 Q4: the tip joined a sentence per download with <br>; it is a name and a short status
  it("one download: the ring and a tooltip that is the model's name and its percent", () => {
    const i = modelsIcon([pull({ name: "qwen3:14b", state: "downloading", completedBytes: 5.7 * GIB, totalBytes: 9.3 * GIB })], name);
    expect(i.state).toBe("downloading");
    expect(i.progress).toBeCloseTo(5.7 / 9.3);
    expect(i.tip).toBe("<b>Qwen 3 14B</b> · 61%");
    expect(i.label).toBe("Models · Qwen 3 14B · 61%");
    expect(i.tip, "no sizes").not.toContain(" GB");
    expect(i.label, "no sizes").not.toContain(" GB");
  });
  it("several at once: the ring shows the total and the tip counts them, never one line each", () => {
    const i = modelsIcon([
      pull({ name: "qwen3:14b", state: "downloading", completedBytes: 1 * GIB, totalBytes: 9 * GIB }),
      pull({ name: "gemma4:12b", state: "downloading", completedBytes: 3 * GIB, totalBytes: 7 * GIB }),
    ], name);
    expect(i.progress).toBeCloseTo(4 / 16);
    expect(i.tip).toBe("<b>Models</b> · 2 downloading");
    expect(i.label).toBe("Models · 2 downloading");
  });
  it("queued, starting and verifying have one honest word; no size yet is a turning ring", () => {
    expect(modelsIcon([pull({ name: "qwen3:14b", state: "queued" })], name)).toMatchObject({ state: "downloading", progress: null, tip: "<b>Qwen 3 14B</b> · Waiting" });
    expect(modelsIcon([pull({ name: "qwen3:14b", state: "downloading" })], name).tip).toBe("<b>Qwen 3 14B</b> · Starting");
    expect(modelsIcon([pull({ name: "qwen3:14b", state: "verifying", completedBytes: 9, totalBytes: 9 })], name)).toMatchObject({ progress: 1, tip: "<b>Qwen 3 14B</b> · Checking" });
  });
  // council climb-025 Q4: the tip is a short status; the reason is on the download's row in Settings
  it("a failed download: red with a dot, which model and a short status", () => {
    const i = modelsIcon([pull({ name: "qwen3:14b", state: "error", message: "pull model manifest: <file does not exist>" })], name);
    expect(i).toMatchObject({ state: "failed", failed: true, progress: null });
    expect(i.tip).toBe("<b>Qwen 3 14B</b> · Download failed");
    expect(i.label).toBe("Models · Qwen 3 14B · Download failed");
  });
  it("a download with no data coming says Stalled, not a percent that stands still", () => {
    expect(modelsIcon([pull({ name: "qwen3:14b", state: "downloading", completedBytes: 1, totalBytes: 2, message: "Stalled, waiting for data" })], name).tip).toBe("<b>Qwen 3 14B</b> · Stalled");
  });
  it("a failure seen in Models stays seen when the server lists it again, until that download is tried again", () => {
    const failure = () => pull({ name: "qwen3:14b", state: "error", message: "no space" });
    expect(seenFailures(new Set(), [failure()], false)).toEqual(new Set());
    const seen = seenFailures(new Set(), [failure()], true);
    expect(seen).toEqual(new Set(["qwen3:14b"]));
    expect(seenFailures(seen, [failure()], false)).toEqual(seen);
    const tried = seenFailures(seen, [pull({ name: "qwen3:14b", state: "queued" })], false);
    expect(seenFailures(tried, [failure()], false)).toEqual(new Set());
  });
  it("a failure beside a running download keeps the ring and adds the dot and its line", () => {
    const i = modelsIcon([
      pull({ name: "qwen3:14b", state: "error" }),
      pull({ name: "gemma4:12b", state: "downloading", completedBytes: 1, totalBytes: 2 }),
    ], name);
    expect(i).toMatchObject({ state: "downloading", failed: true, progress: 0.5 });
    expect(i.tip).toBe("<b>Models</b> · 1 downloading · 1 failed");
  });
  it("the ring never goes backwards in one burst: a download that finished stays in the total until none runs", () => {
    const a = pull({ name: "qwen3:14b", state: "downloading", completedBytes: 8 * GIB, totalBytes: 9 * GIB });
    const b = pull({ name: "gemma4:12b", state: "downloading", completedBytes: 1 * GIB, totalBytes: 7 * GIB });
    let kept = finishedInBurst([], [a, b]);
    const before = modelsIcon([a, b], name, kept).progress ?? 0;
    // a finishes, then settles out of the store when the model list refreshes
    const aDone = { ...a, state: "done" as const, completedBytes: 9 * GIB };
    kept = finishedInBurst(kept, [aDone, b]);
    const atDone = modelsIcon([aDone, b], name, kept).progress ?? 0;
    kept = finishedInBurst(kept, [b]);
    const settled = modelsIcon([b], name, kept);
    expect(atDone).toBeGreaterThanOrEqual(before);
    expect(settled.progress).toBeCloseTo(10 / 16);
    expect(settled.tip).toBe("<b>Gemma 4 12B</b> · 14%");
    // the burst ends when nothing runs: the next download starts its own total
    expect(finishedInBurst(kept, [])).toEqual([]);
    expect(finishedInBurst(kept, [{ ...b, state: "done" }])).toEqual([]);
  });
  it("a cancelled download leaves the burst", () => {
    const b = pull({ name: "gemma4:12b", state: "downloading", completedBytes: 1, totalBytes: 2 });
    expect(finishedInBurst([], [pull({ name: "qwen3:14b", state: "cancelled", totalBytes: 4 }), b])).toEqual([]);
  });
  it("done and cancelled downloads say nothing", () => {
    expect(modelsIcon([pull({ name: "qwen3:14b", state: "done" }), pull({ name: "gemma4:12b", state: "cancelled" })], name).state).toBe("idle");
  });
});
