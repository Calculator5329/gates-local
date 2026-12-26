// The desktop app dying under its server: the pipes the server logs to are gone, and it still cleans up.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { afterEach, expect, it } from "vitest";

const cleanups: Array<() => unknown> = [];
afterEach(async () => { for (const clean of cleanups.splice(0).toReversed()) await clean(); });

it("with nobody left to read its log, the server still finishes its clean-up", async () => {
  const base = path.join(os.homedir(), ".cache", "gates-local-tests");
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(path.join(base, "orphan-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const child = spawn(process.execPath, [path.join(import.meta.dirname, "main.ts"), "--port", "0", "--data-dir", dir], {
    env: {
      PATH: process.env["PATH"], HOME: dir, GATES_LOCAL_SERVER_TOKEN: "a".repeat(64), GATES_LOCAL_RUNTIME: "discover-only",
      GATES_LOCAL_OLLAMA_URL: "http://127.0.0.1:1", GATES_LOCAL_COMFY_URL: "http://127.0.0.1:1",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
  cleanups.push(async () => { if (child.exitCode === null && child.signalCode === null) { child.kill("SIGKILL"); await exited; } });
  await new Promise<void>((resolve) => createInterface({ input: child.stdout }).once("line", () => resolve()));
  child.stdout.destroy();
  child.stderr.destroy();
  child.stdin.end();
  // 0 is the last line of the shutdown; a server its own log line killed exits 1 with the runtime still up
  expect(await exited).toBe(0);
});
