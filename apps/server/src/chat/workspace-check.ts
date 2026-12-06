import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { CHAT_MODELS } from "@gates-local/contracts";
import type { ToolStep } from "@gates-local/harness";
import type { TurnMessage } from "./types.ts";
import { streamToolTurn } from "./tools.ts";
import { workspaceDir } from "../workspace/dir.ts";
import { applyPlan, planApply } from "../workspace/apply.ts";

// why: anything in a step that names a package manager or a URL is printed for the network log.
const NETWORK = /\b(pip3?|npm|npx|curl|wget|apt|git clone)\b|https?:\/\//;
const FIRST = "Write a Python script hello.py that prints the numbers 1 to 5 squared, then run it with the shell and tell me the output.";
const SECOND = "Run hello.py again and show me its first line of source.";
const stamp = () => new Date().toISOString();

async function turn(input: { baseUrl: string; model: string; numCtx: number; dataDir: string }, messages: TurnMessage[]) {
  const steps: ToolStep[] = [];
  let reply = "";
  for await (const event of streamToolTurn({ ...input, threadId: "check", messages, sources: [], shell: { state: "ready" }, signal: AbortSignal.timeout(600_000) })) {
    if (event.type === "tool") steps.push(event.step);
    if (event.type === "done") reply = event.message.content;
    if (event.type === "error") console.log(`[${stamp()}] error ${event.code}: ${event.message}`);
  }
  for (const step of steps.filter(s => s.state !== "running")) {
    const said = `${step.summary}\n${step.detail ?? ""}`;
    console.log(`[${stamp()}] ${step.name} ${step.state}: ${said.slice(0, 400)}`);
    const hit = NETWORK.exec(said);
    if (hit) console.log(`    network: ${hit[0]} in ${step.name}`);
  }
  console.log(`[${stamp()}] reply: ${JSON.stringify(reply.slice(0, 400))}`);
  return { steps, reply };
}

// why: run by hand against a running engine; it loads a model, so it is never in `pnpm verify`.
export async function workspaceCheck(input: { baseUrl: string; model: string; numCtx: number; dataDir: string; target: string }): Promise<number> {
  console.log(`== workspace check: ${input.model} at num_ctx ${input.numCtx} against ${input.baseUrl}`);
  await mkdir(input.dataDir, { recursive: true });
  await mkdir(input.target, { recursive: true });
  const one = await turn(input, [{ role: "user", content: FIRST }]);
  const wrote = one.steps.some(s => (s.name === "write" || s.name === "edit") && s.state === "done");
  const ran = one.steps.some(s => s.name === "shell" && s.state === "done" && /\b25\b/.test(s.detail ?? ""));
  const ws = workspaceDir(input.dataDir, "check");
  const files = await readdir(ws).catch((): string[] => []);
  console.log(`[${stamp()}] workspace after the first message: ${JSON.stringify(files)}`);
  const two = await turn(input, [{ role: "user", content: FIRST }, { role: "assistant", content: one.reply }, { role: "user", content: SECOND }]);
  const kept = files.includes("hello.py") && two.steps.some(s => s.name === "shell" && s.state === "done" && /\b25\b/.test(s.detail ?? ""));
  const plan = await planApply({ workspace: ws, target: input.target, dataDir: input.dataDir });
  console.log(`[${stamp()}] Apply list: ${JSON.stringify(plan.items.map(i => ({ path: i.path, change: i.change, ...(i.why ? { why: i.why } : {}) })))}`);
  const done = await applyPlan({ workspace: ws, target: input.target, dataDir: input.dataDir }, plan.token);
  const applied = await readFile(path.join(input.target, "hello.py"), "utf8").catch(() => undefined);
  console.log(`[${stamp()}] applied ${done.written} file(s) to ${done.target}; hello.py there: ${applied !== undefined}`);
  console.log(`wrote: ${wrote}, ran with output: ${ran}, kept for the next message: ${kept}, applied: ${applied !== undefined}`);
  return wrote && ran && kept && applied !== undefined ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [baseUrl, dataDir, target, model, numCtx] = process.argv.slice(2);
  if (!baseUrl || !dataDir || !target) {
    console.error("usage: node apps/server/src/chat/workspace-check.ts <engine url> <data folder> <apply folder> [model] [num_ctx]");
    process.exit(2);
  }
  workspaceCheck({ baseUrl, dataDir: path.resolve(dataDir), target: path.resolve(target), model: model ?? CHAT_MODELS.example, numCtx: Number(numCtx ?? 16384) }).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
