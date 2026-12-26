import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PullProgress } from "@gates-local/contracts";
import { installedBinary } from "@gates-local/runtime-files/paths";
import { json, startFakeServer, type FakeServer } from "../fit/fake-http.ts";
import { PULL_INTERRUPTED } from "./pull.ts";
import { createModelServices, type ModelServices } from "./services.ts";
import { freePort, removeDir, tmpDir, writeFakeBinary } from "./test-fakes.ts";

const VERSION = "9.9.9-downloads";
const manifest = { version: VERSION, url: "http://127.0.0.1:1/never", sha256: "0".repeat(64), sizeBytes: 1, format: "tar.zst", verified: true, source: "test" } as const;

let work: string;
const open: ModelServices[] = [];
const servers: FakeServer[] = [];
beforeEach(() => { work = tmpDir("downloads"); });
afterEach(async () => {
  for (const s of open.splice(0)) await s.close({ stopRuntime: true });
  for (const s of servers.splice(0)) await s.close();
  removeDir(work);
});

async function start(pushes: PullProgress[], externalBaseUrl: string, modelRegistry?: string): Promise<ModelServices> {
  const s = await createModelServices({
    dataDir: path.join(work, "data"),
    push: (channel, value) => { if (channel === "models.pull") pushes.push(value as PullProgress); },
    runtime: { home: path.join(work, "home"), env: { PATH: "" }, systemModelsDirs: [], allowInstall: false, probeTimeoutMs: 500, manifest, appPort: await freePort(), externalBaseUrl },
    fit: { runNvidiaSmi: async () => "", readMeminfo: async () => "MemAvailable: 30000000 kB\n" },
    ...(modelRegistry === undefined ? {} : { modelRegistry }),
    log: () => undefined,
  });
  s.gpu.stop();
  open.push(s);
  return s;
}

it("the app's own Ollama is not asked for a model its drive has no room for", async () => {
  const registry = await startFakeServer({
    "GET /v2/library/vast/manifests/1b": (_b, res) => json(res, 200, { layers: [{ digest: `sha256:${"a".repeat(64)}`, size: 2 ** 52 }] }),
  });
  servers.push(registry);
  writeFakeBinary(installedBinary(path.join(work, "data"), VERSION));
  const pushes: PullProgress[] = [];
  const s = await start(pushes, `http://127.0.0.1:${await freePort()}`, registry.baseUrl);
  expect(await s.runtime.ensure()).toMatchObject({ state: "ready", owner: "app" });
  s.pulls.pull("vast:1b");
  await vi.waitFor(() => expect(pushes.at(-1)?.state).toBe("error"));
  expect(pushes.at(-1)?.message).toMatch(/^Needs 4194304\.0 GB free; .* GB is free on this drive\.$/);
});

it("a download running when the app closes is listed as interrupted on the next start, and none starts by itself", async () => {
  const ollama = await startFakeServer({
    "GET /": (_b, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end("Ollama is running"); },
    "GET /api/version": (_b, res) => json(res, 200, { version: "0.0.9-fake" }),
    "GET /api/tags": (_b, res) => json(res, 200, { models: [] }),
    "GET /api/ps": (_b, res) => json(res, 200, { models: [] }),
    "POST /api/pull": async (_b, res) => {
      res.writeHead(200);
      res.write(`${JSON.stringify({ status: "pulling aa", digest: "sha256:aa", total: 1000, completed: 400 })}\n`);
      await new Promise((r) => setTimeout(r, 30_000));
    },
  });
  servers.push(ollama);
  const pushes: PullProgress[] = [];
  const first = await start(pushes, ollama.baseUrl);
  expect(await first.runtime.ensure()).toMatchObject({ state: "ready" });
  first.pulls.pull("small:1b");
  await vi.waitFor(() => expect(first.pulls.pending()[0]?.completedBytes).toBe(400));
  open.splice(open.indexOf(first), 1);
  await first.close({ stopRuntime: true });

  const second = await start([], ollama.baseUrl);
  expect(await second.runtime.ensure()).toMatchObject({ state: "ready" });
  expect(await second.handlers["models.pulls"]?.({}, { clientId: 1 })).toEqual([{ name: "small:1b", state: "error", completedBytes: 400, totalBytes: 1000, message: PULL_INTERRUPTED }]);
  expect(ollama.requests.filter((r) => r.path === "/api/pull")).toHaveLength(1);
});
