// With a folder of model files set, the window reads the list before Ollama has answered. Fakes only:
// an Ollama whose version answer the test holds, a GGUF fixture and a stand-in llama-server.
import { EventEmitter, once } from "node:events";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { json, startFakeServer } from "../fit/fake-http.ts";
import { writeGguf } from "./gguf-fixture.ts";
import { createModelServices } from "./services.ts";
import { freePort, removeDir, tmpDir, writeFakeBinary } from "./test-fakes.ts";

const FILE = "made-up-Q4_K_M.gguf";
const OWN = "own:1b";

it("a list read before Ollama answers holds the folder's files, and the next read holds Ollama's models too", async () => {
  const work = tmpDir("first-list");
  const gate = new EventEmitter();
  let held: Promise<unknown> = Promise.resolve();
  const ollama = await startFakeServer({
    "GET /": (_body, res) => { res.end("Ollama is running"); },
    "GET /api/version": async (_body, res) => { await held; json(res, 200, { version: "0.12.0" }); },
    "GET /api/tags": (_body, res) => json(res, 200, { models: [{ name: OWN, model: OWN, size: 1e9, digest: "a", modified_at: "2026-01-01T00:00:00Z", details: {} }] }),
    "POST /api/show": (_body, res) => json(res, 200, { capabilities: ["completion"], model_info: {}, details: {} }),
    "GET /api/ps": (_body, res) => json(res, 200, { models: [] }),
  });
  const home = path.join(work, "home");
  const folder = path.join(work, "model-files");
  mkdirSync(folder, { recursive: true });
  writeGguf(path.join(folder, FILE), { "general.architecture": "fakearch", "fakearch.context_length": 32768, "tokenizer.chat_template": "{{ messages }}" });
  const s = await createModelServices({
    dataDir: path.join(work, "data"),
    push: () => undefined,
    runtime: { home, env: { PATH: "", HOME: home }, systemModelsDirs: [], allowInstall: false, probeTimeoutMs: 10_000, appPort: await freePort(), externalBaseUrl: ollama.baseUrl },
    fit: { runNvidiaSmi: async (args) => (args[0]?.startsWith("--query-gpu") ? "16303, 1303, 15000\n" : ""), readMeminfo: async () => "MemAvailable: 30000000 kB\n" },
  });
  s.gpu.stop();
  const names = async () => (await s.catalog.refresh()).models.map((m) => m.name);
  try {
    s.settings.update({ modelFilesFolder: folder, llamaServerPath: writeFakeBinary(path.join(work, "bin", "llama-server")) });
    held = once(gate, "open");
    const up = s.runtime.ensure();
    expect(await names()).toEqual([FILE]);
    gate.emit("open");
    expect((await up).state).toBe("ready");
    expect(await names()).toEqual([OWN, FILE]);
  } finally {
    gate.emit("open");
    await s.close({ stopRuntime: true });
    await ollama.close();
    removeDir(work);
  }
});
