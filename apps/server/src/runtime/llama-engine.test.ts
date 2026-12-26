import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { json, startFakeServer, type FakeServer } from "../fit/fake-http.ts";
import { ChatWireError, RuntimeRefusal, type ChatPart } from "./engine.ts";
import type { RunnerVram } from "../fit/gpu.ts";
import { writeGguf } from "./gguf-fixture.ts";
import { FOLDER_FILE_REMOVE, NO_BINARY, llamaChatBody, llamaRuntime, openAiMessages, startArgs } from "./llama-engine.ts";
import type { LaunchRequest, Launched } from "./llama-process.ts";

const root = mkdtempSync(path.join(tmpdir(), "gl-llama-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const folder = path.join(root, "models");
mkdirSync(path.join(folder, "pair"), { recursive: true });
const THINKER = "made-up-thinker-Q4_K_M.gguf";
const PLAIN = "pair/made-up-plain-IQ3_S.gguf";
writeGguf(path.join(folder, THINKER), {
  "general.architecture": "fakearch",
  "general.size_label": "4B",
  "general.file_type": 15,
  "fakearch.context_length": 65536,
  "tokenizer.chat_template": "{% if tools %}{{ tools }}{% endif %}<think>",
}, [{ name: "token_embd.weight", type: 8, shape: [64, 32] }]);
writeGguf(path.join(folder, PLAIN), { "general.architecture": "fakearch", "tokenizer.chat_template": "{{ messages }}" });
writeGguf(path.join(folder, "pair", "mmproj-made-up.gguf"), { "general.architecture": "clip" });

type Script = (body: Record<string, unknown>, res: ServerResponse) => void | Promise<void>;
const sse = (res: ServerResponse, events: readonly unknown[], done = true) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const e of events) res.write(`data: ${JSON.stringify(e)}\n\n`);
  if (done) res.write("data: [DONE]\n\n");
  res.end();
};
const delta = (d: Record<string, unknown>, finish: string | null = null) => ({ choices: [{ index: 0, delta: d, finish_reason: finish }] });

// why: one fake llama-server per start, so the tests see every start, stop and request
function fakeLauncher(script: { current: Script }) {
  const starts: LaunchRequest[] = [];
  const servers: FakeServer[] = [];
  let stopped = 0;
  const launch = async (request: LaunchRequest): Promise<Launched> => {
    starts.push(request);
    const server = await startFakeServer({
      "GET /health": (_b, res) => json(res, 200, { status: "ok" }),
      "POST /v1/chat/completions": (body, res) => script.current(body as Record<string, unknown>, res),
    });
    servers.push(server);
    let alive = true;
    return {
      pid: 40_000 + starts.length,
      baseUrl: server.baseUrl,
      alive: () => alive,
      async stop() {
        alive = false;
        stopped++;
        await server.close();
      },
    };
  };
  return { launch, starts, servers, stops: () => stopped };
}

async function collect(parts: AsyncGenerator<ChatPart>): Promise<ChatPart[]> {
  const out: ChatPart[] = [];
  for await (const p of parts) out.push(p);
  return out;
}

let runtimes: { stop(): Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(runtimes.map((r) => r.stop()));
  runtimes = [];
});

function engine(script: { current: Script }, overrides: { binary?: string | undefined; flags?: readonly string[]; vram?: RunnerVram } = {}) {
  const fake = fakeLauncher(script);
  const runtime = llamaRuntime({
    folder: () => folder,
    binary: () => ("binary" in overrides ? overrides.binary : "/opt/fake/llama-server"),
    flags: () => overrides.flags ?? [],
    launch: fake.launch,
    ...(overrides.vram === undefined ? {} : { vramOf: async () => overrides.vram }),
  });
  runtimes.push(runtime);
  return { runtime, fake };
}

const thinkingReply: Script = (_body, res) => sse(res, [
  delta({ role: "assistant", content: null }),
  delta({ reasoning_content: "Let me count. " }),
  delta({ reasoning_content: "Two." }),
  delta({ content: "The answer" }),
  delta({ content: " is 2." }),
  { ...delta({}, "stop"), timings: { prompt_n: 12, prompt_ms: 30, predicted_n: 8, predicted_ms: 100 } },
  { choices: [], usage: { prompt_tokens: 12, completion_tokens: 8 } },
]);

describe("listing", () => {
  it("lists folder files with their runtime, capabilities, size and context, and no projector", async () => {
    const { runtime } = engine({ current: thinkingReply });
    const models = await runtime.listModels();
    expect(models.map((m) => m.name)).toEqual([THINKER, PLAIN]);
    expect(models[0]).toMatchObject({ runtime: "llama-server", capabilities: ["completion", "tools", "thinking"], maxContext: 65536, family: "fakearch", parameterSize: "4B", quantization: "Q4_K_M" });
    expect(models[1]?.capabilities).toEqual(["completion", "vision"]);
    expect(runtime.handles(THINKER)).toBe(true);
    expect(runtime.handles("made-up:7b")).toBe(false);
    expect((await runtime.show(THINKER)).model_info).toMatchObject({ "fakearch.context_length": 65536 });
    expect((await runtime.tensors(THINKER)).tensors).toEqual([{ name: "token_embd.weight", type: "Q8_0", shape: [64, 32] }]);
  });
});

describe("chat", () => {
  it("streams thinking then words, ends with usage and timings, and starts the file with fixed args", async () => {
    const { runtime, fake } = engine({ current: thinkingReply }, { flags: ["--flash-attn", "on"] });
    const parts = await collect(runtime.chat({ model: THINKER, messages: [{ role: "user", content: "1+1?" }], numCtx: 16384, think: true }));
    expect(parts.filter((p) => p.type === "part").map((p) => [p.thinking ?? "", p.content ?? ""])).toEqual([
      ["Let me count. ", ""], ["Two.", ""], ["", "The answer"], ["", " is 2."],
    ]);
    const done = parts.at(-1);
    expect(done).toMatchObject({ type: "done", model: THINKER, stopReason: "stop", usage: { promptTokens: 12, completionTokens: 8, evalDurationMs: 100, promptEvalDurationMs: 30 } });
    expect(fake.starts).toHaveLength(1);
    expect(fake.starts[0]?.args).toEqual(["-m", path.join(folder, THINKER), "-c", "16384", "-np", "1", "--jinja", "--no-webui", "--flash-attn", "on"]);
    const sent = fake.servers[0]?.requests.find((r) => r.path === "/v1/chat/completions")?.body;
    expect(sent).toMatchObject({ stream: true, chat_template_kwargs: { enable_thinking: true }, messages: [{ role: "user", content: "1+1?" }] });
  });

  it("joins tool call pieces into one native call and sends the result back by id", async () => {
    const script = { current: ((_b, res) => sse(res, [
      delta({ tool_calls: [{ index: 0, id: "x", type: "function", function: { name: "search", arguments: "" } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: "{\"query\":" } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: "\"llamas\"}" } }] }),
      delta({}, "tool_calls"),
    ])) as Script };
    const { runtime, fake } = engine(script);
    const first = await collect(runtime.chat({ model: THINKER, messages: [{ role: "user", content: "find llamas" }], numCtx: 8192, tools: [{ type: "function", function: { name: "search" } }] }));
    const calls = first.find((p) => p.type === "part" && p.calls !== undefined);
    expect(calls).toEqual({ type: "part", calls: [{ function: { name: "search", arguments: { query: "llamas" } } }] });

    script.current = thinkingReply;
    await collect(runtime.chat({
      model: THINKER,
      numCtx: 8192,
      messages: [
        { role: "user", content: "find llamas" },
        { role: "assistant", content: "", tool_calls: [{ function: { name: "search", arguments: { query: "llamas" } } }] },
        { role: "tool", content: "3 results", tool_name: "search" },
      ],
    }));
    const second = fake.servers[0]?.requests.filter((r) => r.path === "/v1/chat/completions")[1]?.body as { messages: unknown[] };
    expect(second.messages.slice(1)).toEqual([
      { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "search", arguments: "{\"query\":\"llamas\"}" } }] },
      { role: "tool", content: "3 results", tool_call_id: "call_1", name: "search" },
    ]);
    expect(fake.starts).toHaveLength(1);
  });

  it("names a cut stream, a stream error and a model that is not in the folder", async () => {
    const script = { current: ((_b, res) => sse(res, [delta({ content: "half" })], false)) as Script };
    const { runtime } = engine(script);
    await expect(collect(runtime.chat({ model: THINKER, messages: [], numCtx: 8192 }))).rejects.toMatchObject({ kind: "ended-early" });
    script.current = (_b, res) => sse(res, [{ error: { message: "context full" } }]);
    await expect(collect(runtime.chat({ model: THINKER, messages: [], numCtx: 8192 }))).rejects.toMatchObject({ kind: "stream", message: "context full" });
    const missing = await collect(runtime.chat({ model: "gone.gguf", messages: [], numCtx: 8192 })).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(ChatWireError);
    expect(missing).toMatchObject({ kind: "http", status: 404 });
  });
});

describe("one process at a time", () => {
  it("reuses the start for the same args, restarts for a new size, and swaps models by stopping first", async () => {
    const { runtime, fake } = engine({ current: thinkingReply }, { vram: 3e9 });
    const signal = new AbortController().signal;
    await runtime.load(THINKER, 8192, signal);
    await runtime.load(THINKER, 8192, signal);
    expect(fake.starts).toHaveLength(1);
    expect(await runtime.listLoaded()).toEqual([{ name: THINKER, sizeBytes: expect.any(Number), sizeVramBytes: 3e9, contextLength: 8192 }]);
    expect(runtime.runnerPid()).toBe(40_001);
    await runtime.load(THINKER, 16384, signal);
    expect([fake.starts.length, fake.stops()]).toEqual([2, 1]);
    await runtime.load(PLAIN, 8192, signal);
    expect([fake.starts.length, fake.stops()]).toEqual([3, 2]);
    expect(fake.starts[2]?.args.slice(0, 4)).toEqual(["-m", path.join(folder, PLAIN), "--mmproj", path.join(folder, "pair", "mmproj-made-up.gguf")]);
    expect((await runtime.ps()).models.map((m) => m.name)).toEqual([PLAIN]);
  });

  it("a copy nobody measured holds at most its file and what the card has in use, and says it is a ceiling", async () => {
    const fileBytes = statSync(path.join(folder, THINKER)).size;
    const psWith = async (vram?: RunnerVram) => {
      const { runtime } = engine({ current: thinkingReply }, vram === undefined ? {} : { vram });
      await runtime.load(THINKER, 8192, new AbortController().signal);
      const [entry] = (await runtime.ps()).models;
      expect((await runtime.listLoaded())[0]?.sizeVramBytes).toBe(entry?.size_vram);
      return [entry?.size_vram, entry?.vramAtMost];
    };
    expect(await psWith({ atMost: 100 })).toEqual([100, true]);
    expect(await psWith({ atMost: 9e9 })).toEqual([fileBytes, true]);
    expect(await psWith()).toEqual([fileBytes, true]);
    expect(await psWith(0)).toEqual([0, undefined]);
    expect(await psWith(3e9)).toEqual([3e9, undefined]);
  });

  it("refuses to swap models while the running one is still replying", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow: Script = async (_b, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify(delta({ content: "slow" }))}\n\n`);
      await held;
      res.write(`data: ${JSON.stringify(delta({}, "stop"))}\n\ndata: [DONE]\n\n`);
      res.end();
    };
    const { runtime, fake } = engine({ current: slow });
    const reply = runtime.chat({ model: THINKER, messages: [], numCtx: 8192 });
    expect((await reply.next()).value).toMatchObject({ content: "slow" });
    await expect(runtime.load(PLAIN, 8192, new AbortController().signal)).rejects.toBeInstanceOf(RuntimeRefusal);
    release();
    await collect(reply);
    await runtime.load(PLAIN, 8192, new AbortController().signal);
    expect(fake.starts.map((s) => s.model)).toEqual([THINKER, PLAIN]);
  });

  it("unloads only the model it runs, and stops nothing it did not start", async () => {
    const { runtime, fake } = engine({ current: thinkingReply });
    const signal = new AbortController().signal;
    expect(await runtime.unload(THINKER, signal)).toBe(false);
    await runtime.load(THINKER, 8192, signal);
    expect(await runtime.unload(PLAIN, signal)).toBe(false);
    expect(await runtime.unload(THINKER, signal)).toBe(true);
    expect([fake.stops(), await runtime.listLoaded(), runtime.runnerPid()]).toEqual([1, [], undefined]);
  });

  it("unloads when the reply ends at Keep loaded 0", async () => {
    const { runtime, fake } = engine({ current: thinkingReply });
    await collect(runtime.chat({ model: THINKER, messages: [], numCtx: 8192, settings: { keep_alive: 0 } }));
    await vi.waitFor(() => expect(fake.stops()).toBe(1));
    expect(await runtime.listLoaded()).toEqual([]);
  });

  it("unloads after Keep loaded idle seconds, a new reply restarts the wait, and no setting keeps it loaded", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { runtime, fake } = engine({ current: thinkingReply });
      const reply = (settings?: { keep_alive: number }) => collect(runtime.chat({ model: THINKER, messages: [], numCtx: 8192, ...(settings ? { settings } : {}) }));
      await reply({ keep_alive: 30 });
      await vi.advanceTimersByTimeAsync(20_000);
      await reply({ keep_alive: 30 });
      await vi.advanceTimersByTimeAsync(20_000);
      expect([fake.starts.length, fake.stops()]).toEqual([1, 0]);
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.waitFor(() => expect(fake.stops()).toBe(1));
      await reply();
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect([fake.starts.length, fake.stops()]).toEqual([2, 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for the binary path before it starts anything, and sends removes and downloads to the folder", async () => {
    const { runtime, fake } = engine({ current: thinkingReply }, { binary: undefined });
    await expect(runtime.load(THINKER, 8192, new AbortController().signal)).rejects.toThrow(NO_BINARY);
    await expect(runtime.remove(THINKER)).rejects.toThrow(FOLDER_FILE_REMOVE);
    expect(fake.starts).toHaveLength(0);
  });
});

describe("request shape", () => {
  it("maps reply settings to llama-server names and leaves the reply length open at -1", () => {
    const body = llamaChatBody({ model: THINKER, messages: [], numCtx: 8192, settings: { temperature: 0.4, top_k: 20, num_predict: 256 } });
    expect(body).toMatchObject({ temperature: 0.4, top_k: 20, max_tokens: 256 });
    expect(llamaChatBody({ model: THINKER, messages: [], numCtx: 8192, settings: { num_predict: -1 } })).not.toHaveProperty("max_tokens");
    expect(startArgs({ name: "x.gguf", file: "/m/x.gguf", sizeBytes: 1, modifiedAt: "" }, 4096, [])).toContain("--jinja");
  });

  it("sends images as data URLs with their media type", () => {
    const [message] = openAiMessages([{ role: "user", content: "what is this", images: ["iVBORw0KGgo="] }]);
    expect(message).toEqual({ role: "user", content: [{ type: "text", text: "what is this" }, { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } }] });
  });
});
