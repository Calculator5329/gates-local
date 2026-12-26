// The process side of a folder model: a real child, started and stopped the way the app does it.
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { processLauncher } from "./llama-process.ts";
import { removeDir, tmpDir, writeFakeLlamaServer } from "./test-fakes.ts";

let work: string;
const pids: number[] = [];
beforeEach(() => { work = tmpDir("llama-process"); });
afterEach(() => {
  for (const pid of pids.splice(0)) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  removeDir(work);
});

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const files = () => ({ stateFile: path.join(work, "llama.json"), logFile: path.join(work, "llama.log") });

it("stop ends the llama-server it started and clears its record", async () => {
  const binary = writeFakeLlamaServer(path.join(work, "bin", "llama-server"));
  const { stateFile, logFile } = files();
  const launched = await processLauncher({ stateFile, logFile })({ binary, args: ["-m", "made-up.gguf"], model: "made-up.gguf", signal: new AbortController().signal });
  const pid = launched.pid!;
  pids.push(pid);
  expect([alive(pid), launched.alive(), existsSync(stateFile)]).toEqual([true, true, true]);
  await launched.stop();
  // On Linux an ended child still has its number until Node collects it, a moment after stop returns.
  await vi.waitFor(() => expect([alive(pid), launched.alive(), existsSync(stateFile)]).toEqual([false, false, false]));
});

it.skipIf(process.platform !== "win32")("on Windows a llama-server ends with the app's server, even when that is killed (elsewhere the next start stops it by its record)", async () => {
  const binary = writeFakeLlamaServer(path.join(work, "bin", "llama-server"));
  const script = path.join(work, "server.mjs");
  writeFileSync(script, `import { processLauncher } from ${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "llama-process.ts")).href)};
const launched = await processLauncher(${JSON.stringify(files())})({ binary: ${JSON.stringify(binary)}, args: [], model: "made-up.gguf", signal: new AbortController().signal });
console.log(launched.pid);
setInterval(() => {}, 1000);
`);
  const server = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
  pids.push(server.pid!);
  const pid = Number(await new Promise<string>((resolve) => createInterface({ input: server.stdout }).once("line", resolve)));
  pids.push(pid);
  expect(alive(pid)).toBe(true);
  server.kill("SIGKILL");
  await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 5000 });
});
