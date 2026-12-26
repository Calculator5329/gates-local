import type { ServerResponse } from "node:http";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PullProgress } from "@gates-local/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { json, startFakeServer, type FakeServer } from "../fit/fake-http.ts";
import { DOWNLOADS_FILE, keptPulls } from "./kept-pulls.ts";
import { PULL_INTERRUPTED, PULL_RETRYING, PULL_STALLED, PULL_STOPPED_MESSAGE, createPullManager, plainPullError } from "./pull.ts";
import { removeDir, tmpDir } from "./test-fakes.ts";

let server: FakeServer | undefined;
const folders: string[] = [];
afterEach(async () => {
  await server?.close();
  server = undefined;
  for (const dir of folders.splice(0)) removeDir(dir);
});
const dataFolder = () => {
  const dir = tmpDir("pulls");
  folders.push(dir);
  return dir;
};

const line = (res: ServerResponse, v: unknown) => res.write(`${JSON.stringify(v)}\n`);
const tick = () => new Promise((r) => setTimeout(r, 5));

/** Waits until `pred` holds, polling the event loop (the fake server runs in this process). */
async function until(pred: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error("condition not reached");
    await tick();
  }
}

// Owner 2026-11-13: gemma4:26b read "0.2 of 1.1 GB" while its 15.9 GB weights had not started.
const severalFiles = async (sizeOf?: (name: string) => number | undefined | Promise<number | undefined>) => {
  let t = 0;
  server = await startFakeServer({
    "POST /api/pull": async (_b, res) => {
      res.writeHead(200, { "content-type": "application/x-ndjson" });
      line(res, { status: "pulling manifest" });
      for (const [digest, total] of [["sha256:projector", 100], ["sha256:weights", 900]] as const) {
        for (let i = 1; i <= 4; i++) {
          t += 300;
          line(res, { status: "pulling", digest, total, completed: (total / 4) * i });
          await tick();
        }
      }
      line(res, { status: "success" });
      res.end();
    },
  });
  const pushes: PullProgress[] = [];
  const done: string[] = [];
  const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), onDone: (n) => void done.push(n), now: () => t, ...(sizeOf ? { sizeOf } : {}) });
  m.pull("gemma4:26b");
  await until(() => done.length === 1);
  return pushes;
};

describe("models.pull", () => {
  it("AU-01 downloads pass admission before queuing or making a request", () => {
    const options = { baseUrl: () => undefined, push: () => undefined, admit: () => { throw Object.assign(new Error("Gates Local is closing to update."), { code: "update-installing" }); } };
    const manager = createPullManager(options);
    try {
      expect(() => manager.pull("test-model")).toThrow("closing to update");
      expect(manager.pending()).toHaveLength(0);
    } finally { manager.stop(); }
  });
  it("streams progress at most 4 times a second with a smoothed rate, then refreshes once done", async () => {
    let t = 0;
    server = await startFakeServer({
      "POST /api/pull": async (_b, res) => {
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        line(res, { status: "pulling manifest" });
        // 20 lines, 50 ms of fake time apart: 1000 ms of downloading.
        for (let i = 1; i <= 20; i++) {
          t += 50;
          line(res, { status: "pulling aa", digest: "sha256:aa", total: 2000, completed: i * 100 });
          await until(() => m.pending()[0]?.completedBytes === i * 100);
        }
        line(res, { status: "verifying sha256 digest" });
        line(res, { status: "writing manifest" });
        line(res, { status: "success" });
        res.end();
      },
    });
    const pushes: PullProgress[] = [];
    const done: string[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), onDone: (n) => void done.push(n), now: () => t });
    // Nothing else is downloading, so it starts at once.
    expect(m.pull("qwen3.5:9b").state).toBe("downloading");
    await until(() => done.length === 1);

    const downloading = pushes.filter((p) => p.state === "downloading");
    // One "started" push plus one per 250 ms of fake time over 1000 ms.
    expect(downloading.length).toBeLessThanOrEqual(1 + 4);
    expect(downloading.length).toBeGreaterThanOrEqual(3);
    for (const p of downloading.slice(2)) expect(p.bytesPerSecond).toBeCloseTo(2000, -2);
    expect(pushes.map((p) => p.state).filter((s, i, a) => s !== a[i - 1])).toEqual(["downloading", "verifying", "done"]);
    expect(pushes.at(-1)).toEqual({ name: "qwen3.5:9b", state: "done", completedBytes: 2000, totalBytes: 2000 });
    expect(done).toEqual(["qwen3.5:9b"]);
    expect(server.requests[0]?.body).toEqual({ model: "qwen3.5:9b", stream: true });
  });

  it("shows the whole model's size from the first push, not the first file's", async () => {
    const pushes = await severalFiles(async () => 1000);
    const downloading = pushes.filter((p) => p.state === "downloading" && p.completedBytes > 0);
    expect(downloading.length).toBeGreaterThan(4);
    expect(downloading.map((p) => p.totalBytes)).toEqual(downloading.map(() => 1000));
    expect(pushes.at(-1)).toEqual({ name: "gemma4:26b", state: "done", completedBytes: 1000, totalBytes: 1000 });
  });

  it("a size known at once (the curated list) is on the very first progress", async () => {
    const pushes = await severalFiles(() => 1000);
    expect(pushes.filter((p) => p.state === "downloading" && p.totalBytes !== undefined && p.totalBytes !== 1000)).toEqual([]);
    expect(pushes.find((p) => p.completedBytes > 0)?.totalBytes).toBe(1000);
  });

  it("gives no total while the registry is still being asked, then the true one when done", async () => {
    const pushes = await severalFiles(() => new Promise<undefined>(() => undefined));
    expect(pushes.filter((p) => p.state === "downloading").map((p) => p.totalBytes)).toEqual(pushes.filter((p) => p.state === "downloading").map(() => undefined));
    expect(pushes.at(-1)).toEqual({ name: "gemma4:26b", state: "done", completedBytes: 1000, totalBytes: 1000 });
  });

  // Settings row 27 (release read 2026-11-13): offline, a private hf.co repo, a timeout or no registry
  // left the whole run without a total; 0.2.2 showed the running sum.
  for (const [how, sizeOf] of [
    ["the registry has no answer", async () => undefined],
    ["there is no registry to ask", () => undefined],
    ["the registry lookup fails", () => Promise.reject(new Error("offline"))],
  ] as const) {
    it(`when ${how}, the total is the running sum of the files Ollama has named`, async () => {
      const pushes = await severalFiles(sizeOf);
      const downloading = pushes.filter((p) => p.state === "downloading" && p.completedBytes > 0);
      expect(downloading.every((p) => p.totalBytes !== undefined), "a total on every push").toBe(true);
      expect(new Set(downloading.map((p) => p.totalBytes))).toEqual(new Set([100, 1000]));
      expect(pushes.at(-1)).toEqual({ name: "gemma4:26b", state: "done", completedBytes: 1000, totalBytes: 1000 });
    });
  }

  it("never shows less than Ollama has already listed when the known size is too small", async () => {
    const pushes = await severalFiles(() => 500);
    const totals = pushes.filter((p) => p.state === "downloading" && p.completedBytes > 0).map((p) => p.totalBytes ?? 0);
    expect(Math.min(...totals)).toBe(500);
    expect(Math.max(...totals)).toBe(1000);
    for (const p of pushes) if (p.totalBytes !== undefined) expect(p.completedBytes).toBeLessThanOrEqual(p.totalBytes);
  });

  it("runs one download at a time; the rest wait as queued and a queued one can be withdrawn", async () => {
    const release = new Map<string, () => void>();
    server = await startFakeServer({
      "POST /api/pull": async (body, res) => {
        const name = (body as { model: string }).model;
        res.writeHead(200);
        await new Promise<void>((r) => release.set(name, r));
        line(res, { status: "success" });
        res.end();
      },
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p) });
    m.pull("a");
    expect(m.pull("b").state).toBe("queued");
    m.pull("c");
    expect(m.pull("b").state).toBe("queued"); // the same job, not a second one
    await until(() => release.has("a"));
    expect(m.pending().map((p) => `${p.name}:${p.state}`)).toEqual(["a:downloading", "b:queued", "c:queued"]);
    expect(m.cancel("b")).toBe(true);
    expect(pushes.at(-1)).toMatchObject({ name: "b", state: "cancelled", message: "Download cancelled." });
    release.get("a")?.();
    await until(() => release.has("c"));
    expect(release.has("b")).toBe(false);
    release.get("c")?.();
    await until(() => m.pending().length === 0);
    expect(pushes.filter((p) => p.state === "done").map((p) => p.name)).toEqual(["a", "c"]);
    expect(m.cancel("a")).toBe(false);
  });

  it("cancel aborts the running request; pulling again starts a new request Ollama can resume", async () => {
    let aborted = 0;
    server = await startFakeServer({
      "POST /api/pull": async (_b, res, req) => {
        res.writeHead(200);
        line(res, { status: "pulling aa", digest: "sha256:aa", total: 1000, completed: 400 });
        req.socket.once("close", () => aborted++);
        await new Promise((r) => setTimeout(r, 10_000));
      },
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p) });
    m.pull("big");
    await until(() => pushes.some((p) => p.completedBytes === 400));
    expect(m.cancel("big")).toBe(true);
    await until(() => pushes.at(-1)?.state === "cancelled");
    expect(pushes.at(-1)).toEqual({ name: "big", state: "cancelled", completedBytes: 400, totalBytes: 1000, message: "Download cancelled." });
    await until(() => aborted === 1);
    m.pull("big");
    await until(() => server?.requests.length === 2);
    m.stop();
  });

  it("R-10: a runtime switch ends the running and the queued downloads as failed, each saying why", async () => {
    server = await startFakeServer({
      "POST /api/pull": async (_b, res) => {
        res.writeHead(200);
        line(res, { status: "pulling aa", digest: "sha256:aa", total: 1000, completed: 100 });
        await new Promise((r) => setTimeout(r, 10_000));
      },
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p) });
    m.pull("a");
    m.pull("b");
    await until(() => pushes.some((p) => p.name === "a" && p.completedBytes === 100));
    m.stop();
    await until(() => pushes.filter((p) => p.state === "error").length === 2);
    const last = (name: string) => pushes.filter((p) => p.name === name).at(-1);
    expect(last("a")).toMatchObject({ state: "error", message: PULL_STOPPED_MESSAGE });
    expect(last("b")).toMatchObject({ state: "error", message: "Download stopped because the runtime changed." });
    expect(m.pending()).toEqual([]);
    expect(m.listed().map((p) => p.name)).toEqual(["a", "b"]);
  });

  it("ends in error with Ollama's message in plain words", async () => {
    server = await startFakeServer({
      "POST /api/pull": (body, res) => {
        const name = (body as { model: string }).model;
        if (name === "nope:1b") return json(res, 500, { error: "pull model manifest: file does not exist" });
        res.writeHead(200);
        line(res, { status: "pulling aa", digest: "sha256:aa", total: 1000, completed: 10 });
        line(res, { error: "write /models/blobs/sha256-aa-partial: no space left on device" });
        res.end();
      },
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p) });
    m.pull("nope:1b");
    m.pull("big:70b");
    await until(() => pushes.filter((p) => p.state === "error").length === 2);
    const errors = pushes.filter((p) => p.state === "error");
    expect(errors[0]).toMatchObject({ name: "nope:1b", message: "Ollama has no model with this name. Check the name in the Ollama library." });
    expect(errors[1]?.message).toBe("Not enough disk space. Free some, then try again. The part already downloaded is kept.");
    expect(errors[1]?.completedBytes).toBe(10);
  });

  it("with no runtime, errors at once without a request", async () => {
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => undefined, push: (p) => pushes.push(p) });
    m.pull("qwen3.5:9b");
    await until(() => pushes.length > 0);
    expect(pushes).toEqual([{ name: "qwen3.5:9b", state: "error", completedBytes: 0, message: "Ollama is not running, so nothing can be downloaded." }]);
  });

  it("checking the download is one step: Ollama's verifying, writing and removing lines push it once", async () => {
    server = await startFakeServer({
      "POST /api/pull": async (_b, res) => {
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        line(res, { status: "pulling aa", digest: "sha256:aa", total: 100, completed: 100 });
        line(res, { status: "verifying sha256 digest" });
        line(res, { status: "writing manifest" });
        line(res, { status: "removing any unused layers" });
        line(res, { status: "success" });
        res.end();
      },
    });
    const pushes: PullProgress[] = [];
    const done: string[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), onDone: (n) => void done.push(n), now: () => 0 });
    m.pull("qwen3.5:9b");
    await until(() => done.length === 1);
    expect(pushes.filter((p) => p.state === "verifying")).toHaveLength(1);
    expect(pushes.at(-1)?.state).toBe("done");
  });

  it("nothing is pushed after done, even when the model's size answers late", async () => {
    let answerSize: ((n: number) => void) | undefined;
    let finishRefresh: (() => void) | undefined;
    server = await startFakeServer({
      "POST /api/pull": async (_b, res) => {
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        line(res, { status: "pulling aa", digest: "sha256:aa", total: 100, completed: 100 });
        line(res, { status: "success" });
        res.end();
      },
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({
      baseUrl: () => server?.baseUrl,
      push: (p) => pushes.push(p),
      sizeOf: () => new Promise<number>((r) => { answerSize = r; }),
      onDone: () => new Promise<void>((r) => { finishRefresh = r; }),
      now: () => 0,
    });
    m.pull("qwen3.5:9b");
    await until(() => pushes.at(-1)?.state === "done");
    const atDone = pushes.length;
    expect(answerSize).toBeDefined();
    answerSize?.(5000);
    await tick();
    finishRefresh?.();
    await tick();
    expect(pushes).toHaveLength(atDone);
  });
});

/** A pull that sends `sent` bytes of 1000 and then does what `then` says; the calls are counted. */
const partWay = async (sent: readonly number[], then: (res: ServerResponse, call: number) => void | Promise<void>) => {
  let calls = 0;
  server = await startFakeServer({
    "POST /api/pull": async (_b, res) => {
      const call = calls++;
      res.writeHead(200, { "content-type": "application/x-ndjson" });
      const completed = sent[call] ?? sent.at(-1) ?? 0;
      if (completed > 0) line(res, { status: "pulling aa", digest: "sha256:aa", total: 1000, completed });
      await then(res, call);
    },
  });
  return () => calls;
};
const hang = () => new Promise<void>((r) => setTimeout(r, 10_000));
const NETWORK_GONE = { error: 'max retries exceeded: Get "https://registry.ollama.ai/v2/": dial tcp: lookup registry.ollama.ai: no such host' };

describe("a download that ended before it was done", () => {
  it("is listed with its reason until it is asked for again or dismissed", async () => {
    await partWay([400], (res) => { line(res, { error: "write /m/blobs/sha256-aa-partial: no space left on device" }); res.end(); });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p) });
    m.pull("big");
    await until(() => m.listed()[0]?.state === "error");
    expect(m.listed()).toEqual([{ name: "big", state: "error", completedBytes: 400, totalBytes: 1000, message: expect.stringContaining("Not enough disk space") }]);
    expect(m.pending(), "nothing is running, so an update has nothing to wait for").toEqual([]);
    m.pull("big");
    expect(m.listed().map((p) => p.state)).toEqual(["downloading"]);
    await until(() => m.listed()[0]?.state === "error");
    expect(m.cancel("big")).toBe(true);
    expect(m.listed()).toEqual([]);
    expect(pushes.at(-1)).toMatchObject({ name: "big", state: "cancelled" });
  });

  it("closing the app keeps it for the next start as interrupted; one the person cancelled is not kept", async () => {
    await partWay([400], hang);
    const dataDir = dataFolder();
    const open = () => createPullManager({ baseUrl: () => server?.baseUrl, push: () => undefined, kept: keptPulls(dataDir) });
    const m = open();
    m.pull("big");
    m.pull("next");
    m.pull("unwanted");
    m.cancel("unwanted");
    await until(() => m.pending()[0]?.completedBytes === 400);
    m.stop("closing");
    const again = open();
    expect(again.pending()).toEqual([]);
    expect(again.listed()).toEqual([
      { name: "big", state: "error", completedBytes: 400, totalBytes: 1000, message: PULL_INTERRUPTED },
      { name: "next", state: "error", completedBytes: 0, message: PULL_INTERRUPTED },
    ]);
    expect(again.cancel("big")).toBe(true);
    expect(again.cancel("next")).toBe(true);
    expect(open().listed()).toEqual([]);
  });

  it("a failed update survives a restart until a different model replaces the original", async () => {
    const dataDir = dataFolder();
    const open = () => createPullManager({ baseUrl: () => undefined, push: () => undefined, kept: keptPulls(dataDir) });
    const first = open();
    first.pull("BIG", "previous");
    await until(() => first.listed()[0]?.state === "error");
    const next = open();
    next.forget("big:latest", "previous");
    expect(next.listed()).toEqual([{ name: "BIG", state: "error", completedBytes: 0, message: "Ollama is not running, so nothing can be downloaded." }]);
    next.forget("big:latest", "replacement");
    expect(open().listed()).toEqual([]);
  });

  it("a crash with no goodbye still leaves it named on the next start", async () => {
    await partWay([400], hang);
    const dataDir = dataFolder();
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: () => undefined, kept: keptPulls(dataDir) });
    m.pull("big");
    await until(() => m.pending()[0]?.completedBytes === 400);
    const next = createPullManager({ baseUrl: () => undefined, push: () => undefined, kept: keptPulls(dataDir) });
    expect(next.listed()).toMatchObject([{ name: "big", state: "error", message: PULL_INTERRUPTED, completedBytes: 400, totalBytes: 1000 }]);
    m.stop();
  });

  it("a downloads file the app cannot read is moved aside, never written over", () => {
    const dataDir = dataFolder();
    const file = path.join(dataDir, DOWNLOADS_FILE);
    writeFileSync(file, "{ not json");
    expect(keptPulls(dataDir).read()).toEqual([]);
    expect(existsSync(file)).toBe(false);
    const aside = readdirSync(dataDir).find((f) => f.startsWith(`${DOWNLOADS_FILE}.unreadable-`));
    expect(readFileSync(path.join(dataDir, aside ?? "none"), "utf8")).toBe("{ not json");
  });
});

describe("a download with no data coming", () => {
  it("says it is stalled instead of a speed, once, and goes back to a speed when data comes", async () => {
    const sent = { step: 0 };
    server = await startFakeServer({
      "POST /api/pull": async (_b, res) => {
        res.writeHead(200);
        const at = (completed: number) => line(res, { status: "pulling aa", digest: "sha256:aa", total: 1000, completed });
        for (const n of [100, 200, 300]) { at(n); await new Promise((r) => setTimeout(r, 10)); }
        while (sent.step === 0) { at(300); await tick(); }
        for (let n = 310; sent.step === 1; n++) { at(n); await new Promise((r) => setTimeout(r, 10)); }
        res.end();
      },
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), intervalMs: 5, stallMs: 80 });
    m.pull("big");
    await until(() => pushes.at(-1)?.message !== undefined && pushes.at(-1)?.completedBytes === 300);
    expect(pushes.at(-1)).toEqual({ name: "big", state: "downloading", completedBytes: 300, totalBytes: 1000, message: PULL_STALLED });
    const stalledAt = pushes.length;
    for (let i = 0; i < 10; i++) await tick();
    expect(pushes, "the same count again is not news").toHaveLength(stalledAt);
    sent.step = 1;
    await until(() => pushes.at(-1)?.bytesPerSecond !== undefined);
    expect(pushes.at(-1)?.message).toBeUndefined();
    sent.step = 2;
    m.stop();
  });

  it("the part already on disk is not counted as speed when a download carries on", async () => {
    let t = 0;
    server = await startFakeServer({
      "POST /api/pull": async (_b, res) => {
        res.writeHead(200);
        for (const completed of [9_000_000, 9_000_100, 9_000_200]) {
          t += 1000;
          line(res, { status: "pulling aa", digest: "sha256:aa", total: 10_000_000, completed });
          await tick();
        }
        line(res, { status: "success" });
        res.end();
      },
    });
    const pushes: PullProgress[] = [];
    createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), now: () => t }).pull("big");
    await until(() => pushes.at(-1)?.state === "done");
    expect(Math.max(...pushes.map((p) => p.bytesPerSecond ?? 0))).toBe(100);
  });
});

describe("the network going away mid-download", () => {
  it("a silent stream is retried, but checking the file can take longer than the data timeout", async () => {
    let finish: (() => void) | undefined;
    const calls = await partWay([400, 1000], (res, call) => {
      if (call === 0) return;
      line(res, { status: "verifying sha256 digest" });
      finish = () => { line(res, { status: "success" }); res.end(); };
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: p => pushes.push(p), stallMs: 10, idleMs: 100, retryDelaysMs: [1] });
    try {
      m.pull("big");
      await until(() => pushes.at(-1)?.state === "verifying");
      await new Promise(resolve => setTimeout(resolve, 150));
      expect(pushes.at(-1)?.state).toBe("verifying");
      finish?.();
      await until(() => pushes.at(-1)?.state === "done");
      expect(calls()).toBe(2);
      expect(pushes.some(p => p.message === PULL_RETRYING)).toBe(true);
    } finally {
      m.stop();
    }
  });

  it("tries again on its own, saying so, and carries on when it comes back", async () => {
    const calls = await partWay([400, 0, 700], (res, call) => {
      line(res, call < 2 ? NETWORK_GONE : { status: "success" });
      res.end();
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), retryDelaysMs: [5, 5] });
    m.pull("big");
    await until(() => pushes.at(-1)?.state === "done");
    expect(calls()).toBe(3);
    expect(pushes.filter((p) => p.state === "error")).toEqual([]);
    expect(pushes).toContainEqual({ name: "big", state: "downloading", completedBytes: 400, totalBytes: 1000, message: PULL_RETRYING });
  });

  it("gives up after its tries bring nothing new, and new data gives it all of them back", async () => {
    const calls = await partWay([100, 100, 200, 200], (res) => { line(res, NETWORK_GONE); res.end(); });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), retryDelaysMs: [1, 1] });
    m.pull("big");
    await until(() => pushes.at(-1)?.state === "error");
    expect(calls(), "two tries bring nothing after 200 bytes").toBe(5);
    expect(pushes.at(-1)?.message).toBe("Couldn't reach the download server. Check the network, then try again. The part already downloaded is kept.");
  });

  it("another download can finish during a network retry wait, with the first still cancellable", async () => {
    const calls = await partWay([400, 1000], (res, call) => {
      line(res, call === 0 ? NETWORK_GONE : { status: "success" });
      res.end();
    });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: p => pushes.push(p), retryDelaysMs: [60_000] });
    try {
      m.pull("big");
      m.pull("next");
      await until(() => pushes.some(p => p.name === "next" && p.state === "done"));
      expect(m.pending()).toEqual([{ name: "big", state: "downloading", completedBytes: 400, totalBytes: 1000, message: PULL_RETRYING }]);
      expect(m.pull("big").completedBytes).toBe(400);
      expect(m.cancel("big")).toBe(true);
      expect(m.pending()).toEqual([]);
      expect(calls()).toBe(2);
    } finally { m.stop(); }
  });

  it("a retry takes its turn after the next transfer and still finishes", async () => {
    const calls = await partWay([400, 1000, 900], (res, call) => {
      line(res, call === 0 ? NETWORK_GONE : { status: "success" });
      res.end();
    });
    const done: string[] = [];
    const m = createPullManager({
      baseUrl: () => server?.baseUrl, retryDelaysMs: [1],
      push: p => { if (p.state === "done") done.push(p.name); },
    });
    try {
      m.pull("big");
      m.pull("next");
      await until(() => done.length === 2);
      expect(done).toEqual(["next", "big"]);
      expect(calls()).toBe(3);
    } finally { m.stop(); }
  });

  it("cancel ends the wait without cancelling a later transfer", async () => {
    const calls = await partWay([400], (res) => { line(res, NETWORK_GONE); res.end(); });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), retryDelaysMs: [60_000] });
    m.pull("big");
    m.pull("next");
    await until(() => pushes.some(p => p.name === "big" && p.message === PULL_RETRYING));
    expect(m.cancel("big")).toBe(true);
    await until(() => calls() === 2);
    expect(m.pending().map((p) => p.name)).toEqual(["next"]);
    m.stop();
  });

  it("Ollama itself going is named as Ollama, not the network, and is not tried again", async () => {
    const calls = await partWay([400], async (res) => { await tick(); res.destroy(); });
    const pushes: PullProgress[] = [];
    const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), retryDelaysMs: [1] });
    m.pull("cut");
    await until(() => pushes.at(-1)?.state === "error");
    expect(pushes.at(-1)?.message).toBe("Ollama stopped answering. Try again once it is running.");
    expect(calls()).toBe(1);
    await server?.close();
    m.pull("refused");
    await until(() => pushes.at(-1)?.name === "refused" && pushes.at(-1)?.state === "error");
    expect(pushes.at(-1)?.message).toBe("Ollama stopped answering. Try again once it is running.");
  });
});

it("a model the drive has no room for is refused with the numbers, and nothing is asked of Ollama", async () => {
  const calls = await partWay([400], hang);
  const pushes: PullProgress[] = [];
  const m = createPullManager({ baseUrl: () => server?.baseUrl, push: (p) => pushes.push(p), shortOfRoom: async (name) => (name === "big" ? "Needs 16.0 GB free; 5.0 GB is free on this drive." : undefined) });
  m.pull("big");
  await until(() => pushes.at(-1)?.state === "error");
  expect(pushes.at(-1)).toEqual({ name: "big", state: "error", completedBytes: 0, message: "Needs 16.0 GB free; 5.0 GB is free on this drive." });
  expect(calls()).toBe(0);
  m.pull("small");
  await until(() => calls() === 1);
  m.stop();
});

describe("plainPullError", () => {
  it.each([
    ["pull model manifest: Get \"https://registry.ollama.ai/v2/\": dial tcp 1.2.3.4:443: i/o timeout", "Couldn't reach the download server. Check the network, then try again."],
    ["max retries exceeded: unexpected EOF", "Couldn't reach the download server. Check the network, then try again."],
    ["read tcp 10.0.0.2:5->1.2.3.4:443: read: connection reset by peer", "Couldn't reach the download server. Check the network, then try again."],
    ["context deadline exceeded", "Couldn't reach the download server. Check the network, then try again."],
    ["pull model manifest: 503: upstream", "Couldn't reach the download server. Check the network, then try again."],
    ["pull model manifest: 412: The model you are attempting to pull requires a newer version of Ollama.", "This model needs a newer Ollama."],
    ["open /m/blobs/sha256-aa-partial: permission denied", "Ollama can't write to its models folder."],
    ["digest mismatch, file must be downloaded again: want sha256:a, got sha256:b", "The download was damaged. Try again."],
    [" something odd ", "Download failed: something odd"],
  ])("%s", (raw, words) => { expect(plainPullError(raw)).toBe(words); });
});
