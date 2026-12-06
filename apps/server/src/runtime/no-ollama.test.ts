// A folder of model files with a llama-server set chats whatever Ollama's
// state: not installed, installed but not running, or set to an address
// nothing answers. Fakes only: a fake llama-server binary, a GGUF fixture,
// closed local ports for Ollama, and the GPU watcher stopped at once.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installedBinary } from "@gates-local/runtime-files/paths";
import { writeGguf } from "./gguf-fixture.ts";
import { listLoaded } from "./models.ts";
import { NEEDS_OLLAMA } from "./route.ts";
import { createModelServices, type ModelServices } from "./services.ts";
import { freePort, removeDir, tmpDir, writeFakeBinary } from "./test-fakes.ts";

const VERSION = "9.9.9-no-ollama";
const manifest = { version: VERSION, url: "http://127.0.0.1:1/never", sha256: "0".repeat(64), sizeBytes: 1, format: "tar.zst", verified: true, source: "test" } as const;
const FILE = "made-up-Q4_K_M.gguf";

let work: string;
const open: ModelServices[] = [];
beforeEach(() => {
  work = tmpDir("no-ollama");
});
afterEach(async () => {
  for (const s of open.splice(0)) await s.close({ stopRuntime: true });
  removeDir(work);
});

/** A llama-server that only answers /health on the port it is given; SIGTERM ends it. */
const fakeLlamaServer = () => `#!${process.execPath}
const http = require("node:http");
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
http.createServer((req, res) => { res.writeHead(req.url === "/health" ? 200 : 404); res.end("{}"); }).listen(port, "127.0.0.1");
process.on("SIGTERM", () => process.exit(0));
`;

// why: every case starts the same way: a closed Ollama address, a folder with one model, a llama-server
async function withFolder(dataDir: string) {
  const home = path.join(work, "home");
  const pushed: unknown[] = [];
  const s = await createModelServices({
    dataDir,
    push: (channel, value) => {
      if (channel === "models.pull") pushed.push(value);
    },
    runtime: { home, env: { PATH: "", HOME: home }, systemModelsDirs: [], allowInstall: false, probeTimeoutMs: 500, manifest, appPort: await freePort(), externalBaseUrl: `http://127.0.0.1:${await freePort()}` },
    fit: { runNvidiaSmi: async (args) => (args[0]?.startsWith("--query-gpu") ? "16303, 1303, 15000\n" : ""), readMeminfo: async () => "MemAvailable: 30000000 kB\n" },
    log: () => undefined,
  });
  s.gpu.stop();
  open.push(s);
  const folder = path.join(work, "model-files");
  mkdirSync(folder, { recursive: true });
  writeGguf(path.join(folder, FILE), { "general.architecture": "fakearch", "fakearch.context_length": 32768, "tokenizer.chat_template": "{{ messages }}" });
  s.settings.update({ modelFilesFolder: folder, llamaServerPath: writeFakeBinary(path.join(work, "bin", "llama-server"), fakeLlamaServer()) });
  return Object.assign(s, { pushed });
}

// why: the same journey for each absent case: list, load, unload, and downloads say they need Ollama
async function folderModelRuns(s: Awaited<ReturnType<typeof withFolder>>) {
  expect(s.runtime.status(), "Ollama is not ready, the folder still counts").toMatchObject({ modelFiles: true });
  expect(s.runtime.status().state).not.toBe("ready");
  const listed = await s.catalog.refresh({ force: true });
  expect(listed.models.map((m) => m.name)).toEqual([FILE]);

  expect(await s.loader.load(FILE, 8192)).toMatchObject({ state: "ready" });
  const url = s.runtime.baseUrl();
  expect(url, "folder models need an address to route by").toBeDefined();
  expect((await listLoaded(url!)).map((m) => m.name)).toEqual([FILE]);

  expect(await s.handlers["memory.free"]!({ free: [{ kind: "model", name: FILE, bytes: 1 }] }, { clientId: 1 })).toEqual({ left: [FILE] });
  expect(await listLoaded(url!)).toEqual([]);
}

it("Ollama not installed: the folder model lists, loads and unloads", async () => {
  const s = await withFolder(path.join(work, "data"));
  expect(await s.runtime.ensure()).toMatchObject({ state: "missing", modelFiles: true });
  await folderModelRuns(s);
});

it("Ollama installed but not running: the folder model lists, loads and unloads", async () => {
  const dataDir = path.join(work, "data");
  writeFakeBinary(installedBinary(dataDir, VERSION));
  const s = await withFolder(dataDir);
  expect(await s.runtime.discover()).toMatchObject({ state: "stopped", modelFiles: true });
  await folderModelRuns(s);
});

it("Ollama set to an address nothing answers: the folder model lists, loads and unloads", async () => {
  const s = await withFolder(path.join(work, "data"));
  await s.runtime.setMode("system");
  expect(s.runtime.status()).toMatchObject({ state: "missing", modelFiles: true });
  await folderModelRuns(s);
});

it("while Ollama is down a download says it needs Ollama, and so does loading an Ollama model", async () => {
  const s = await withFolder(path.join(work, "data"));
  await s.runtime.setMode("system");
  s.pulls.pull("qwen3.5:9b");
  await vi.waitFor(() => expect(s.pushed.at(-1)).toMatchObject({ state: "error", message: expect.stringContaining("Ollama is not running") as unknown }));
  expect(await s.loader.load("qwen3.5:9b", 8192)).toMatchObject({ state: "error", message: expect.stringContaining(NEEDS_OLLAMA) as unknown });
});
