import * as S from "effect/Schema";
import { UNREPORTED_MAX_CONTEXT } from "../fit/constants.ts";
import { reportedContextLength } from "../fit/estimate.ts";
import { offCardBytesOf } from "../fit/off-card.ts";
import type { RunnerVram } from "../fit/gpu.ts";
import type { ShowResponse, TagsResponse, TensorsResponse } from "../fit/ollama.ts";
import { FitError } from "../fit/types.ts";
import { sendMark } from "../chat/send-times.ts";
import { boundedModelSettings } from "../settings/turn.ts";
import { ChatWireError, RuntimeRefusal, type ChatPart, type ChatRequest, type ChatWireMessage, type FolderRuntime, type HeldModels } from "./engine.ts";
import { chatTemplateOf, modelInfoOf, quantizationOf, readGgufHeader, templateCapabilities, type GgufHeader } from "./gguf.ts";
import type { Launched, Launcher } from "./llama-process.ts";
import { isModelFileName, listModelFiles, type HeaderReader, type ModelFile } from "./model-files.ts";
import type { LoadedModel, ModelInfo } from "./types.ts";
import { describe, postStream, streamLines } from "./wire.ts";

export interface LlamaRuntimeOptions {
  readonly folder: () => string | undefined;
  readonly binary: () => string | undefined;
  readonly flags: (model: string) => readonly string[];
  readonly launch: Launcher;
  // why: a ceiling, or no answer at all, is never taken for a measurement
  readonly vramOf?: (pid: number) => Promise<RunnerVram | undefined>;
  readonly fetch?: typeof fetch;
  readonly log?: (line: string) => void;
}

export const NO_BINARY = "Set the llama-server path in Settings, Runtime, to run model files from a folder.";
export const FOLDER_FILE_REMOVE = "This model is a file in your models folder. Delete or move the file there.";
export const FOLDER_FILE_PULL = "Model files come from your models folder; put the file there.";

// why: the same model, size and flags give the same list, so a running start is reused
export function startArgs(file: ModelFile, numCtx: number, flags: readonly string[]): string[] {
  return ["-m", file.file, ...(file.mmproj === undefined ? [] : ["--mmproj", file.mmproj]), "-c", String(numCtx), "-np", "1", "--jinja", "--no-webui", ...flags];
}

// external: llama.cpp wants an image's media type; base64 opens with the format's magic bytes
function mediaTypeOf(base64: string): string {
  if (base64.startsWith("iVBOR")) return "image/png";
  if (base64.startsWith("R0lG")) return "image/gif";
  if (base64.startsWith("UklGR")) return "image/webp";
  return "image/jpeg";
}

// external: OpenAI tool results answer a call by id; the harness keeps Ollama's order-only pairing, so ids are made here
export function openAiMessages(messages: readonly ChatWireMessage[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const waiting: string[] = [];
  let made = 0;
  for (const m of messages) {
    if (m.role === "assistant" && m.tool_calls?.length) {
      const calls = m.tool_calls.map((call) => ({ id: `call_${++made}`, type: "function", function: { name: call.function.name, arguments: JSON.stringify(call.function.arguments) } }));
      waiting.push(...calls.map((c) => c.id));
      out.push({ role: "assistant", content: m.content, tool_calls: calls });
    } else if (m.role === "tool") {
      out.push({ role: "tool", content: m.content, tool_call_id: waiting.shift() ?? `call_${++made}`, ...(m.tool_name === undefined ? {} : { name: m.tool_name }) });
    } else if (m.images?.length) {
      out.push({ role: m.role, content: [{ type: "text", text: m.content }, ...m.images.map((image) => ({ type: "image_url", image_url: { url: `data:${mediaTypeOf(image)};base64,${image}` } }))] });
    } else out.push({ role: m.role, content: m.content });
  }
  return out;
}

// external: llama-server takes OpenAI's names plus llama.cpp's own top_k, repeat_penalty and n_predict
export function llamaChatBody(request: Omit<ChatRequest, "signal">): Record<string, unknown> {
  const { temperature, top_p, top_k, repeat_penalty, seed, num_predict } = boundedModelSettings(request.settings ?? {});
  const sampling = Object.fromEntries(Object.entries({ temperature, top_p, top_k, repeat_penalty, seed }).filter(([, v]) => v !== undefined));
  return {
    model: request.model,
    messages: openAiMessages(request.messages),
    stream: true,
    stream_options: { include_usage: true },
    ...sampling,
    ...(num_predict === undefined || num_predict === -1 ? {} : num_predict === -2 ? { n_predict: -2 } : { max_tokens: num_predict }),
    ...(request.tools ? { tools: request.tools } : {}),
    ...(request.think === undefined ? {} : { chat_template_kwargs: { enable_thinking: request.think } }),
  };
}

const ToolCallPiece = S.Struct({ index: S.optional(S.Number), function: S.optional(S.Struct({ name: S.optional(S.NullOr(S.String)), arguments: S.optional(S.NullOr(S.String)) })) });
const CompletionChunk = S.Struct({
  model: S.optional(S.String),
  choices: S.optional(S.Array(S.Struct({
    delta: S.optional(S.Struct({ content: S.optional(S.NullOr(S.String)), reasoning_content: S.optional(S.NullOr(S.String)), tool_calls: S.optional(S.Array(ToolCallPiece)) })),
    finish_reason: S.optional(S.NullOr(S.String)),
  }))),
  usage: S.optional(S.NullOr(S.Struct({ prompt_tokens: S.optional(S.Number), completion_tokens: S.optional(S.Number) }))),
  timings: S.optional(S.Struct({ prompt_n: S.optional(S.Number), prompt_ms: S.optional(S.Number), predicted_n: S.optional(S.Number), predicted_ms: S.optional(S.Number) })),
  error: S.optional(S.Unknown),
});
const decodeCompletion = S.decodeUnknownSync(CompletionChunk);
type Completion = typeof CompletionChunk.Type;

const errorWords = (error: unknown): string => {
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") return error.message;
  return JSON.stringify(error);
};

function parsedArguments(text: string, log: (line: string) => void): Record<string, unknown> {
  if (text.trim() === "") return {};
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {}
  log(`llama-server tool call arguments were not a JSON object (${text.length} characters)`);
  return {};
}

function wireError(error: unknown, url: string): ChatWireError {
  if (error instanceof ChatWireError) return error;
  if (error instanceof FitError && error.code === "model-not-found") return new ChatWireError("http", JSON.stringify({ error: error.message }), { url, status: 404 });
  return new ChatWireError("connect", describe(error), { url, cause: error });
}

type Running = { readonly model: string; readonly numCtx: number; readonly key: string; readonly file: ModelFile; readonly launched: Launched };

export function llamaRuntime(options: LlamaRuntimeOptions): FolderRuntime {
  const fetcher = options.fetch ?? fetch;
  const log = options.log ?? (() => undefined);
  const headers = new Map<string, { stamp: string; header: Promise<GgufHeader> }>();
  let running: Running | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let replies = 0;
  // why: a start or reply bumps the generation, so a queued idle unload stands down
  let idle: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  const wake = (): void => {
    generation++;
    if (idle !== undefined) clearTimeout(idle);
    idle = undefined;
  };

  // why: starts and stops run one at a time, so two turns never race two processes onto the card
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };

  const files = async (): Promise<ModelFile[]> => {
    const folder = options.folder();
    return folder === undefined ? [] : listModelFiles(folder, headerOf);
  };
  const fileOf = async (model: string): Promise<ModelFile> => {
    const found = (await files()).find((f) => f.name === model);
    if (found === undefined) throw new FitError("model-not-found", `${model} is not in the models folder`);
    return found;
  };
  const headerOf: HeaderReader = (file) => {
    const stamp = `${file.sizeBytes}:${file.modifiedAt}`;
    const known = headers.get(file.file);
    if (known?.stamp === stamp) return known.header;
    const header = readGgufHeader(file.file);
    headers.set(file.file, { stamp, header });
    header.catch(() => headers.delete(file.file));
    return header;
  };
  const live = (): Running | undefined => (running?.launched.alive() === true ? running : undefined);

  const stopNow = async (): Promise<void> => {
    wake();
    const was = running;
    running = undefined;
    if (was !== undefined) await was.launched.stop();
  };

  // external: Keep loaded is Ollama's keep_alive in seconds: 0 unloads as the last reply ends, N after N idle
  // seconds, and -1 or no setting keeps the model until something else stops it
  const rest = (keepAlive: number | undefined, now: Running): void => {
    if (keepAlive === undefined || keepAlive < 0 || replies > 0) return;
    wake();
    const at = generation;
    idle = setTimeout(() => {
      idle = undefined;
      void serial(async () => {
        if (at !== generation || replies > 0 || running !== now) return;
        log(`llama-server ${now.model}: unloaded after ${keepAlive} s idle (Keep loaded)`);
        await stopNow();
      }).catch((error: unknown) => log(`llama-server ${now.model}: idle unload failed: ${describe(error)}`));
    }, keepAlive * 1000);
    idle.unref?.();
  };

  const ensure = (model: string, numCtx: number, signal: AbortSignal): Promise<Running> => {
    wake();
    return serial(async () => {
      const binary = options.binary();
      if (binary === undefined) throw new RuntimeRefusal(NO_BINARY);
      const file = await fileOf(model);
      const args = startArgs(file, numCtx, options.flags(model));
      const key = JSON.stringify([binary, args]);
      const now = live();
      if (now?.key === key) return now;
      if (now !== undefined && replies > 0) throw new RuntimeRefusal(`${now.model} is still replying; the next model starts when it is done.`);
      await stopNow();
      signal.throwIfAborted();
      const launched = await options.launch({ binary, args, model, signal });
      running = { model, numCtx, key, file, launched };
      return running;
    });
  };

  const listModels = async (): Promise<ModelInfo[]> => {
    const listed: ModelInfo[] = [];
    for (const file of await files()) {
      let header: GgufHeader;
      try {
        header = await headerOf(file);
      } catch (error) {
        log(`model file ${file.name} skipped: ${describe(error)}`);
        continue;
      }
      const meta = header.metadata;
      const family = meta["general.architecture"];
      const size = meta["general.size_label"];
      const quantization = quantizationOf(meta);
      listed.push({
        name: file.name,
        digest: `file:${file.sizeBytes}:${file.modifiedAt}`,
        sizeBytes: file.sizeBytes,
        modifiedAt: file.modifiedAt,
        capabilities: templateCapabilities(chatTemplateOf(meta), file.mmproj !== undefined),
        maxContext: reportedContextLength(meta) ?? UNREPORTED_MAX_CONTEXT,
        runtime: "llama-server",
        ...(typeof family === "string" ? { family } : {}),
        ...(typeof size === "string" ? { parameterSize: size } : {}),
        ...(quantization === undefined ? {} : { quantization }),
      });
    }
    return listed;
  };

  // external: Ollama leaves the tables it maps from disk for the processor out of a copy's size, and
  // llama-server keeps gemma4's per-layer table there too; counted in, it would read as spilled
  const copyBytes = async (now: Running): Promise<number> => {
    const offCard = await headerOf(now.file).then(offCardBytesOf, () => undefined);
    return Math.max(0, now.file.sizeBytes - (offCard ?? 0));
  };

  const heldBy = async (now: Running): Promise<{ size: number; size_vram: number; vramAtMost?: true }> => {
    const pid = now.launched.pid;
    const [size, read] = await Promise.all([copyBytes(now), pid === undefined ? undefined : options.vramOf?.(pid).catch(() => undefined)]);
    if (typeof read === "number") return { size, size_vram: read };
    return { size, size_vram: Math.min(size, read?.atMost ?? size), vramAtMost: true };
  };

  const listLoaded = async (): Promise<LoadedModel[]> => {
    const now = live();
    if (now === undefined) return [];
    const held = await heldBy(now);
    return [{ name: now.model, sizeBytes: held.size, sizeVramBytes: held.size_vram, contextLength: now.numCtx }];
  };

  const tags = async (): Promise<TagsResponse> => ({ models: (await files()).map((f) => ({ name: f.name, model: f.name, size: f.sizeBytes, digest: `file:${f.sizeBytes}:${f.modifiedAt}` })) });

  const show = async (model: string): Promise<ShowResponse> => {
    const file = await fileOf(model);
    const header = await headerOf(file).catch((error: unknown) => {
      throw new FitError("runtime-bad-response", `${model}: the file's header could not be read (${describe(error)})`);
    });
    return { model_info: modelInfoOf(header.metadata), capabilities: templateCapabilities(chatTemplateOf(header.metadata), file.mmproj !== undefined) };
  };

  const tensors = async (model: string): Promise<TensorsResponse> => ({ tensors: [...(await headerOf(await fileOf(model))).tensors] });

  const ps = async (): Promise<HeldModels> => {
    const now = live();
    if (now === undefined) return { models: [] };
    return { models: [{ name: now.model, model: now.model, ...(await heldBy(now)), context_length: now.numCtx, mapped: true }] };
  };

  async function* chat(req: ChatRequest): AsyncGenerator<ChatPart, void, undefined> {
    const started = Date.now();
    sendMark("model-request");
    let now: Running;
    try {
      now = await ensure(req.model, req.numCtx, req.signal ?? new AbortController().signal);
    } catch (error) {
      throw wireError(error, `llama-server ${req.model}`);
    }
    replies++;
    try {
      yield* reply(req, now, started);
    } finally {
      replies--;
      rest(boundedModelSettings(req.settings ?? {}).keep_alive, now);
    }
  }

  async function* reply(req: ChatRequest, now: Running, started: number): AsyncGenerator<ChatPart, void, undefined> {
    const url = new URL("/v1/chat/completions", now.launched.baseUrl);
    const where = { url: url.href };
    const body = await postStream(fetcher, url, llamaChatBody(req), req.signal);
    const calls = new Map<number, { name: string; args: string }>();
    let finish: string | undefined;
    let usage: Completion["usage"];
    let timings: Completion["timings"];
    const finished = (): ChatPart[] => {
      const parts: ChatPart[] = [];
      if (calls.size > 0) parts.push({ type: "part", calls: [...calls.values()].map((c) => ({ function: { name: c.name, arguments: parsedArguments(c.args, log) } })) });
      parts.push({
        type: "done",
        model: req.model,
        stopReason: finish === "length" ? "length" : "stop",
        usage: {
          promptTokens: usage?.prompt_tokens ?? timings?.prompt_n,
          completionTokens: usage?.completion_tokens ?? timings?.predicted_n,
          evalDurationMs: timings?.predicted_ms,
          promptEvalDurationMs: timings?.prompt_ms,
          durationMs: Date.now() - started,
        },
      });
      return parts;
    };
    for await (const line of streamLines(body, where)) {
      // external: llama.cpp streams server-sent events; data lines carry it, [DONE] ends it
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") {
        yield* finished();
        return;
      }
      let chunk: Completion;
      try {
        chunk = decodeCompletion(JSON.parse(data));
      } catch (error) {
        throw new ChatWireError("bad-line", `${describe(error)} in line ${JSON.stringify(data.slice(0, 200))}`, { ...where, cause: error });
      }
      if (chunk.error !== undefined) throw new ChatWireError("stream", errorWords(chunk.error), where);
      if (chunk.usage) usage = chunk.usage;
      if (chunk.timings) timings = chunk.timings;
      const choice = chunk.choices?.[0];
      const content = choice?.delta?.content ?? undefined;
      const thinking = choice?.delta?.reasoning_content ?? undefined;
      if (content || thinking) yield { type: "part", ...(content ? { content } : {}), ...(thinking ? { thinking } : {}) };
      for (const piece of choice?.delta?.tool_calls ?? []) {
        const index = piece.index ?? calls.size;
        const call = calls.get(index) ?? { name: "", args: "" };
        calls.set(index, { name: call.name + (piece.function?.name ?? ""), args: call.args + (piece.function?.arguments ?? "") });
      }
      if (choice?.finish_reason) finish = choice.finish_reason;
    }
    if (finish === undefined) throw new ChatWireError("ended-early", "the stream closed without a finish reason", where);
    yield* finished();
  }

  return {
    kind: "llama-server",
    get baseUrl() {
      return live()?.launched.baseUrl ?? "";
    },
    handles: isModelFileName,
    runnerPid: () => live()?.launched.pid,
    listModels: () => listModels(),
    listLoaded: () => listLoaded(),
    tags: () => tags(),
    show: (model) => show(model),
    tensors: (model) => tensors(model),
    ps: () => ps(),
    async load(model, numCtx, signal) {
      await ensure(model, numCtx, signal);
    },
    unload: (model) => serial(async () => {
      if (live()?.model !== model) return false;
      await stopNow();
      return true;
    }),
    chat,
    remove: () => Promise.reject(new RuntimeRefusal(FOLDER_FILE_REMOVE)),
    pull: () => Promise.reject(new RuntimeRefusal(FOLDER_FILE_PULL)),
    stop: () => serial(stopNow),
    killNow() {
      const pid = live()?.launched.pid;
      running = undefined;
      // why: the app is exiting and cannot wait; this child is ours by handle, so its group goes with it
      if (pid !== undefined) try { process.kill(-pid, "SIGKILL"); } catch {}
    },
  };
}
