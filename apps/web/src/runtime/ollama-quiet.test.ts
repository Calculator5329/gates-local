// When the thread stays quiet about Ollama: a folder model can chat and the owner has not reached
// for Ollama. The browser journey (no-ollama.spec.ts) shoots the same states.
import { afterAll, expect, it, vi } from "vitest";
import type { ModelInfo, PullProgress, RuntimeStatus } from "@gates-local/contracts";
import { methodSamples } from "@gates-local/contracts/testing";
vi.stubGlobal("window", {});
vi.stubGlobal("matchMedia", () => ({ matches: false }));
const { ollamaQuiet } = await import("./words.tsx");
afterAll(() => { vi.unstubAllGlobals(); });

const FILE = "models/tiny-chat-Q4_K_M.gguf";
const sample = methodSamples["models.list"].result.models[0]!;
const fileModel: ModelInfo = { ...sample, name: FILE };
const down = ["missing", "stopped", "wrong-service", "error", "starting"] as const;
const quiet = (runtime: RuntimeStatus, more: { models?: ModelInfo[]; model?: string; pulls?: Record<string, PullProgress> } = {}) =>
  ollamaQuiet({ conn: { kind: "open" }, runtime, models: more.models ?? [fileModel], model: more.model ?? FILE, pulls: more.pulls ?? {} });
const pull = (state: PullProgress["state"]): Record<string, PullProgress> => ({ "qwen3:14b": { name: "qwen3:14b", state, completedBytes: 0 } });
const status = (state: RuntimeStatus["state"], modelFiles = true): RuntimeStatus => ({ state, owner: "none", baseUrl: "http://127.0.0.1:9", ...(modelFiles ? { modelFiles: true } : {}) });

it("is quiet in every Ollama-down state while a folder model can chat", () => {
  for (const state of down) expect(quiet(status(state)), state).toBe(true);
});

it("speaks when Ollama is ready, without a folder, or with a folder that holds no chat model", () => {
  expect(quiet(status("ready"))).toBe(false);
  expect(quiet(status("missing", false))).toBe(false);
  expect(quiet(status("missing"), { models: [{ ...fileModel, capabilities: ["embedding"] }] })).toBe(false);
});

it("speaks once the owner chooses an Ollama model or asks for a download, and not for a finished one", () => {
  expect(quiet(status("missing"), { model: "qwen3:14b" })).toBe(false);
  expect(quiet(status("missing"), { pulls: pull("error") })).toBe(false);
  expect(quiet(status("missing"), { pulls: pull("done") })).toBe(true);
});
