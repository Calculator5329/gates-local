// why: a manual check of model files on a real GPU; `pnpm llama-check` runs it, verify never does
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { llamaLogFile, ownedLlamaFile } from "@gates-local/runtime-files/paths";
import { countRunnerPid, readGpu } from "../fit/gpu.ts";
import { estimateNeed, parseArchInfo } from "../fit/estimate.ts";
import { offCardBytesOf } from "../fit/off-card.ts";
import type { GpuSnapshot } from "../fit/types.ts";
import type { ChatRequest, FolderRuntime, UsageFigures } from "./engine.ts";
import { llamaRuntime } from "./llama-engine.ts";
import { processLauncher } from "./llama-process.ts";

const MiB = 1024 * 1024;
const SPARE_BYTES = 1024 * MiB;
// why: an unload counts as freed when the card is back within this much of where it started
const FREED_TOLERANCE_MIB = 64;
const SETTLE_MS = 10_000;
const stamp = () => new Date().toISOString();
const say = (line: string) => console.log(`[${stamp()}] ${line}`);
const mib = (bytes: number | undefined) => (bytes === undefined ? "N/A" : `${Math.round(bytes / MiB)} MiB`);

function printGpu(label: string, gpu: GpuSnapshot): void {
  say(`${label}: used ${mib(gpu.usedBytes)} of ${mib(gpu.totalBytes)}, free ${mib(gpu.freeBytes)}`);
  for (const t of gpu.tenants) console.log(`    ${String(t.pid).padStart(8)}  ${mib(t.usedBytes).padStart(9)}  ${t.role}${t.permanent ? " (permanent)" : ""}  ${t.label}`);
}

const permanentOf = (gpu: GpuSnapshot) => gpu.tenants.filter((t) => t.permanent).map((t) => `${t.pid}:${mib(t.usedBytes)}`).join(",");

type Turn = { thinking: string; content: string; calls: readonly unknown[]; usage: UsageFigures | undefined; firstThinkingMs?: number; firstContentMs?: number };

async function turn(runtime: FolderRuntime, request: ChatRequest): Promise<Turn> {
  const started = performance.now();
  const out: Turn = { thinking: "", content: "", calls: [], usage: undefined };
  for await (const part of runtime.chat(request)) {
    if (part.type === "done") { out.usage = part.usage; continue; }
    if (part.thinking) { out.firstThinkingMs ??= performance.now() - started; out.thinking += part.thinking; }
    if (part.content) { out.firstContentMs ??= performance.now() - started; out.content += part.content; }
    if (part.calls?.length) out.calls = [...out.calls, ...part.calls];
  }
  return out;
}

const tokensPerSecond = (usage: UsageFigures | undefined) =>
  usage?.completionTokens && usage.evalDurationMs ? usage.completionTokens / (usage.evalDurationMs / 1000) : undefined;

const ADD_TOOL = {
  type: "function",
  function: {
    name: "add",
    description: "Adds two whole numbers.",
    parameters: { type: "object", properties: { a: { type: "integer" }, b: { type: "integer" } }, required: ["a", "b"] },
  },
};

export async function llamaRealCheck(input: { folder: string; binary: string; model?: string; numCtx: number; dataDir: string; port?: number; flags?: readonly string[] }): Promise<number> {
  const failures: string[] = [];
  const check = (ok: boolean, what: string) => { say(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
  const flags = input.flags ?? [];
  if (flags.length > 0) say(`start flags: ${flags.join(" ")}`);
  const before = await readGpu();
  printGpu("before", before);
  const runtime = llamaRuntime({
    folder: () => input.folder,
    binary: () => input.binary,
    flags: () => flags,
    launch: processLauncher({ stateFile: ownedLlamaFile(input.dataDir), logFile: llamaLogFile(input.dataDir), port: input.port, log: say }),
    vramOf: async (pid) => (await readGpu()).tenants.find((t) => t.pid === pid)?.usedBytes,
    log: say,
  });
  countRunnerPid(() => runtime.runnerPid());
  try {
    const listed = await runtime.listModels();
    for (const m of listed) say(`listed ${m.name} ${mib(m.sizeBytes)} [${m.capabilities.join(" ")}] runtime ${m.runtime}`);
    const model = listed.find((m) => input.model === undefined || m.name === input.model);
    check(model !== undefined && model.runtime === "llama-server", "a folder model is listed, marked llama-server");
    if (model === undefined) return 1;
    // why: a per-layer table stays in system memory, so a file larger than the card can still fit on it
    const offCard = offCardBytesOf(await runtime.tensors(model.name)) ?? 0;
    const onCard = model.sizeBytes - offCard;
    if (offCard > 0) say(`per-layer table ${mib(offCard)} stays off the card; ${mib(onCard)} of the file goes on it`);
    // external: llama.cpp's --fit, on unless turned off, keeps its own margin free on the card
    const spare = /^(-fit|--fit)$/.test(flags[flags.indexOf("off") - 1] ?? "") ? SPARE_BYTES : 0;
    if (before.freeBytes < onCard + spare) {
      say(`free ${mib(before.freeBytes)} is less than the file's ${mib(onCard)} on the card${spare ? " plus 1 GB spare" : ""}; nothing loaded.`);
      return 1;
    }

    const loadStarted = performance.now();
    await runtime.load(model.name, input.numCtx, AbortSignal.timeout(600_000));
    say(`loaded ${model.name} at ${input.numCtx} context in ${((performance.now() - loadStarted) / 1000).toFixed(1)} s, pid ${runtime.runnerPid()}`);
    const loaded = await readGpu();
    printGpu("loaded", loaded);
    const runner = loaded.tenants.find((t) => t.pid === runtime.runnerPid());
    check(runner?.role === "ollama", "the app's llama-server counts as the model runner, not another program");

    const question = "A farmer has 17 rows of 23 trees and loses 9 trees. How many are left? Think it through.";
    const reply = await turn(runtime, { model: model.name, numCtx: input.numCtx, think: true, messages: [{ role: "user", content: question }] });
    say(`thinking ${reply.thinking.length} chars (first at ${reply.firstThinkingMs?.toFixed(0)} ms): ${JSON.stringify(reply.thinking.slice(0, 160))}`);
    say(`reply (first at ${reply.firstContentMs?.toFixed(0)} ms): ${JSON.stringify(reply.content.slice(0, 200))}`);
    say(`usage ${JSON.stringify(reply.usage)}; ${tokensPerSecond(reply.usage)?.toFixed(1) ?? "N/A"} tokens per second`);
    check(reply.thinking.length > 0 && reply.content.length > 0, "the reply streams thinking, then an answer");
    check(reply.content.includes("382"), "the answer is right (382)");
    check(tokensPerSecond(reply.usage) !== undefined, "tokens per second is read from the reply");
    // why: lazily read tensors can grow the runner while it replies, so the card is read again here
    const replying = await readGpu();
    const need = estimateNeed(model.name, input.numCtx, onCard, parseArchInfo(model.name, (await runtime.show(model.name)).model_info));
    say(`after the reply: used ${mib(replying.usedBytes)}, runner ${mib(replying.tenants.find((t) => t.pid === runtime.runnerPid())?.usedBytes)}; the app's estimate ${mib(need.totalBytes)} (weights ${mib(need.weightsBytes)}, cache ${mib(need.kvCacheBytes)}, overhead ${mib(need.overheadBytes)})`);

    const ask = { role: "user" as const, content: "Use the add tool to add 2 and 3, then tell me the result." };
    const first = await turn(runtime, { model: model.name, numCtx: input.numCtx, think: false, tools: [ADD_TOOL], messages: [ask] });
    say(`tool turn: calls ${JSON.stringify(first.calls)} text ${JSON.stringify(first.content.slice(0, 120))}`);
    const call = first.calls[0] as { function?: { name?: string; arguments?: { a?: number; b?: number } } } | undefined;
    check(call?.function?.name === "add", "the model calls the add tool natively");
    const sum = (call?.function?.arguments?.a ?? 0) + (call?.function?.arguments?.b ?? 0);
    const second = await turn(runtime, {
      model: model.name,
      numCtx: input.numCtx,
      think: false,
      tools: [ADD_TOOL],
      messages: [ask, { role: "assistant", content: first.content, tool_calls: [{ function: { name: "add", arguments: call?.function?.arguments ?? {} } }] }, { role: "tool", content: String(sum), tool_name: "add" }],
    });
    say(`after the result: ${JSON.stringify(second.content.slice(0, 200))}`);
    check(second.content.includes("5"), "the tool result comes back and the model answers with it");

    const unloaded = await runtime.unload(model.name, AbortSignal.timeout(60_000));
    say(`unload: ${unloaded ? "stopped" : "not loaded"}`);
    const stopped = performance.now();
    let after = await readGpu();
    say(`right after the stop: used ${mib(after.usedBytes)}`);
    // why: the driver hands a stopped process's memory back over a moment, not at its exit
    while (after.usedBytes - before.usedBytes > FREED_TOLERANCE_MIB * MiB && performance.now() - stopped < SETTLE_MS) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      after = await readGpu();
    }
    say(`memory settled ${((performance.now() - stopped) / 1000).toFixed(2)} s after the stop`);
    printGpu("after", after);
    say(`card used: before ${mib(before.usedBytes)}, loaded ${mib(loaded.usedBytes)}, after ${mib(after.usedBytes)}; runner held ${mib(runner?.usedBytes)}`);
    check(Math.abs(after.usedBytes - before.usedBytes) <= FREED_TOLERANCE_MIB * MiB, `unload frees the memory (within ${FREED_TOLERANCE_MIB} MiB of before)`);
    check(permanentOf(before) === permanentOf(after), `permanent tenants unchanged (${permanentOf(after) || "none"})`);
  } finally {
    await runtime.stop();
  }
  say(failures.length === 0 ? "all checks passed" : `${failures.length} failed: ${failures.join("; ")}`);
  return failures.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // why: everything after `--` goes to llama-server, as a model's saved Start flags do
  const args = process.argv.slice(2);
  const dash = args.indexOf("--");
  const flags = dash === -1 ? [] : args.slice(dash + 1);
  const [folder, binary, model, numCtx] = dash === -1 ? args : args.slice(0, dash);
  if (folder === undefined || binary === undefined) {
    console.error("usage: llama-real-check.ts <models folder> <llama-server path> [model file name] [num_ctx] [-- start flags]");
    process.exit(2);
  }
  const dataDir = process.env.GATES_LOCAL_DATA_DIR ?? mkdtempSync(path.join(tmpdir(), "gl-llama-check-"));
  const port = process.env.LLAMA_CHECK_PORT === undefined ? undefined : Number(process.env.LLAMA_CHECK_PORT);
  llamaRealCheck({ folder, binary, model, numCtx: Number(numCtx ?? 8192), dataDir, port, flags }).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
