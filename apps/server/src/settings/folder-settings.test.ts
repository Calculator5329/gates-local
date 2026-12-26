import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { chatRequestBody } from "../chat/stream.ts";
import { checkedPaths } from "./paths.ts";
import { openSettingsStore } from "./store.ts";
import { turnSettings } from "./turn.ts";

const root = mkdtempSync(path.join(tmpdir(), "gl-folder-settings-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const FILE = "made-up-model-Q4_K_M.gguf";

it("keeps a model file's start flags across a reload and never sends them to a model as options", async () => {
  const dataDir = path.join(root, "data");
  const first = await openSettingsStore({ dataDir, systemOllamaAnswers: async () => true });
  first.updateModel(FILE, { flags: ["--flash-attn", "on"], temperature: 0.3 });
  const again = await openSettingsStore({ dataDir, systemOllamaAnswers: async () => true });
  expect(again.get().modelSettings?.[FILE]).toMatchObject({ flags: ["--flash-attn", "on"], temperature: 0.3 });
  const body = chatRequestBody({ model: FILE, messages: [], numCtx: 8192, settings: turnSettings(again.get(), FILE) });
  expect(JSON.stringify(body)).not.toContain("flash-attn");
  again.updateModel(FILE, { flags: null });
  expect(again.get().modelSettings?.[FILE]?.flags).toBeUndefined();
});

it("takes a real folder and a runnable program, and refuses anything else by name", () => {
  const folder = path.join(root, "models");
  mkdirSync(folder, { recursive: true });
  const program = path.join(root, process.platform === "win32" ? "llama-server.exe" : "llama-server");
  writeFileSync(program, "#!/bin/sh\n");
  chmodSync(program, 0o755);
  const plain = path.join(root, "notes.txt");
  writeFileSync(plain, "");
  expect(checkedPaths({ modelFilesFolder: folder, llamaServerPath: program })).toEqual({ modelFilesFolder: folder, llamaServerPath: program });
  expect(checkedPaths({ modelFilesFolder: null })).toEqual({ modelFilesFolder: null });
  expect(() => checkedPaths({ modelFilesFolder: plain })).toThrow("is not a folder");
  expect(() => checkedPaths({ llamaServerPath: folder })).toThrow("is not a file");
  expect(() => checkedPaths({ llamaServerPath: plain })).toThrow("is not a program");
});
