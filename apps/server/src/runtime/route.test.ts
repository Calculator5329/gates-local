import { afterEach, expect, it } from "vitest";
import { json, startFakeServer, type FakeServer } from "../fit/fake-http.ts";
import { RuntimeRefusal, type FolderRuntime } from "./engine.ts";
import { runtimeAt, useFolderRuntime } from "./route.ts";

let server: FakeServer | undefined;
afterEach(async () => {
  useFolderRuntime(undefined);
  await server?.close();
  server = undefined;
});

const FILE = "made-up-file-Q4_K_M.gguf";

const refuse = () => Promise.reject(new RuntimeRefusal("folder only"));
async function* noParts() {}

// why: a folder runtime that records which calls reach it
function fakeFolder(fail = false): FolderRuntime & { seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    kind: "llama-server",
    baseUrl: "",
    handles: (m) => m.endsWith(".gguf"),
    runnerPid: () => undefined,
    stop: async () => undefined,
    killNow: () => undefined,
    listModels: async () => (fail ? Promise.reject(new Error("folder gone")) : [{ name: FILE, digest: "file:1:x", sizeBytes: 1, modifiedAt: "x", capabilities: ["completion"], runtime: "llama-server" }]),
    listLoaded: async () => [],
    tags: async () => ({ models: [{ name: FILE, size: 1 }] }),
    ps: async () => ({ models: [] }),
    show: async (m) => { seen.push(`show ${m}`); return {}; },
    tensors: async () => ({ tensors: [] }),
    load: async (m) => { seen.push(`load ${m}`); },
    unload: async (m) => { seen.push(`unload ${m}`); return true; },
    chat: (r) => { seen.push(`chat ${r.model}`); return noParts(); },
    remove: refuse,
    pull: refuse,
  };
}

async function ollama(): Promise<FakeServer> {
  server = await startFakeServer({
    "GET /api/tags": (_b, res) => json(res, 200, { models: [{ name: "made-up:7b", size: 5, digest: "d", modified_at: "2026-11-01T00:00:00Z" }] }),
    "GET /api/ps": (_b, res) => json(res, 200, { models: [] }),
    "POST /api/show": (_b, res) => json(res, 200, { capabilities: ["completion"], model_info: {} }),
  });
  return server;
}

it("lists both runtimes and sends each model's calls to the runtime that holds it", async () => {
  const { baseUrl } = await ollama();
  const folder = fakeFolder();
  useFolderRuntime(folder);
  const runtime = runtimeAt(baseUrl);
  expect((await runtime.listModels()).map((m) => m.name)).toEqual(["made-up:7b", FILE]);
  expect((await runtime.tags()).models.map((m) => m.name)).toEqual(["made-up:7b", FILE]);
  await runtime.show(FILE);
  await runtime.show("made-up:7b");
  await runtime.load(FILE, 8192, new AbortController().signal);
  expect(folder.seen).toEqual([`show ${FILE}`, `load ${FILE}`]);
  expect(server?.requests.map((r) => r.path)).toContain("/api/show");
});

it("keeps Ollama's list when the folder cannot be read, and is plain Ollama with no folder", async () => {
  const { baseUrl } = await ollama();
  useFolderRuntime(fakeFolder(true));
  expect((await runtimeAt(baseUrl).listModels()).map((m) => m.name)).toEqual(["made-up:7b"]);
  useFolderRuntime(undefined);
  expect(runtimeAt(baseUrl).kind).toBe("ollama");
  expect((await runtimeAt(baseUrl).listModels()).map((m) => m.name)).toEqual(["made-up:7b"]);
});
