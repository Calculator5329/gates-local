import * as S from "effect/Schema";
import { UNREPORTED_MAX_CONTEXT } from "../fit/constants.ts";
import { reportedContextLength } from "../fit/estimate.ts";
import { PsResponse as FitPs, ShowResponse, TagsResponse as FitTags, TensorsResponse, type PsResponse, type TagsResponse } from "../fit/ollama.ts";
import { FitError } from "../fit/types.ts";
import { sendMark, sendSpan } from "../chat/send-times.ts";
import { ollamaSettings } from "../settings/turn.ts";
import { ChatWireError, RuntimeRefusal, type CapabilityCache, type ChatPart, type ChatRequest, type ModelRuntime, type UsageFigures } from "./engine.ts";
import { httpGet } from "./http.ts";
import { GenerateResponse, PsResponse as ListedPs, TagsResponse as ListedTags, decode, parseJson } from "./schemas.ts";
import type { LoadedModel, ModelInfo } from "./types.ts";

// external: 5m is Ollama's own keep_alive default, so a preload stays as long as a turn's load
export const PRELOAD_KEEP_ALIVE = "5m";
// why: a cold load of a large model from disk can take minutes
const PRELOAD_TIMEOUT_MS = 10 * 60_000;
const USUAL_TIMEOUT_MS = 15_000;

// external: Ollama may send a whole reply, page and all, as one stream line
export const STREAM_LINE_LIMIT = 8 * 1024 * 1024;
export const STREAM_LINE_TOO_LONG = "Model stream line exceeded its size limit";

export class RuntimeResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuntimeResponseError";
  }
}

export const UNKNOWN_CAPABILITIES: readonly string[] = ["unknown"];
export const UNREPORTED_CAPABILITIES: readonly string[] = ["unknown", "unreported"];

export interface OllamaRuntimeOptions {
  readonly fetch?: typeof fetch;
  readonly log?: (line: string) => void;
}

// external: Ollama reports a done line's *_duration fields in nanoseconds
export const usageFigures = (done: { prompt_eval_count?: number | undefined; eval_count?: number | undefined; eval_duration?: number | undefined; prompt_eval_duration?: number | undefined; total_duration?: number | undefined }): UsageFigures => ({
  promptTokens: done.prompt_eval_count,
  completionTokens: done.eval_count,
  evalDurationMs: done.eval_duration === undefined ? undefined : done.eval_duration / 1e6,
  promptEvalDurationMs: done.prompt_eval_duration === undefined ? undefined : done.prompt_eval_duration / 1e6,
  durationMs: done.total_duration === undefined ? undefined : done.total_duration / 1e6,
});

const ChatChunk = S.Struct({
  model: S.optional(S.String),
  message: S.optional(S.Struct({ role: S.optional(S.String), content: S.optional(S.String), thinking: S.optional(S.String), tool_calls: S.optional(S.Array(S.Unknown)) })),
  done: S.optional(S.Boolean),
  done_reason: S.optional(S.String),
  total_duration: S.optional(S.Number),
  prompt_eval_duration: S.optional(S.Number),
  eval_duration: S.optional(S.Number),
  prompt_eval_count: S.optional(S.Number),
  eval_count: S.optional(S.Number),
  error: S.optional(S.String),
});
const decodeChunk = S.decodeUnknownSync(ChatChunk);

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as { cause?: unknown }).cause;
  return cause instanceof Error ? `${error.message}: ${cause.message}` : error.message;
}

export function ollamaChatBody(request: Omit<ChatRequest, "signal">): Record<string, unknown> {
  return {
    model: request.model,
    messages: request.messages,
    stream: true,
    ...(request.think === undefined ? {} : { think: request.think }),
    ...ollamaSettings(request.settings, request.numCtx),
    ...(request.tools ? { tools: request.tools } : {}),
  };
}

const withSignal = (signal: AbortSignal | undefined): RequestInit => (signal === undefined ? {} : { signal: AbortSignal.any([signal, AbortSignal.timeout(USUAL_TIMEOUT_MS)]) });

function decodeFit<Sch extends S.ConstraintDecoder<unknown>>(schema: Sch, path: string, value: unknown): Sch["Type"] {
  try {
    return S.decodeUnknownSync(schema)(value);
  } catch (error) {
    throw new FitError("runtime-bad-response", `${path} did not match the expected shape: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function getDecoded<T>(baseUrl: string, route: string, timeoutMs: number, parse: (v: unknown) => { ok: true; value: T } | { ok: false; message: string }, signal?: AbortSignal): Promise<T> {
  const url = new URL(route, baseUrl).href;
  const r = await httpGet(url, timeoutMs, signal);
  if (r.kind !== "response") throw new RuntimeResponseError(`GET ${url} failed: ${r.kind === "error" ? r.code : r.kind}`);
  if (r.status !== 200) throw new RuntimeResponseError(`GET ${url} gave HTTP ${r.status}`);
  const json = parseJson(r.body);
  if (!json.ok) throw new RuntimeResponseError(`GET ${url} did not return JSON`);
  const d = parse(json.value);
  if (!d.ok) throw new RuntimeResponseError(`GET ${url} returned an unexpected shape: ${d.message}`);
  return d.value;
}

const post = (body: unknown, signal: AbortSignal | undefined): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...withSignal(signal) });

// why: holds no state, so a module makes one per call from the address it was given
export function ollamaRuntime(baseUrl: string, options: OllamaRuntimeOptions = {}): ModelRuntime {
  const fetcher = options.fetch ?? fetch;
  const log = options.log ?? (() => undefined);

  const requestNow = async (path: string, init: RequestInit | undefined): Promise<unknown> => {
    const url = new URL(path, baseUrl);
    let response: Response;
    try {
      response = await fetcher(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(USUAL_TIMEOUT_MS) });
    } catch (error) {
      throw new FitError("runtime-unreachable", `${url.href}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const text = await response.text();
    if (response.status === 404) throw new FitError("model-not-found", `${url.pathname} 404: ${text.slice(0, 200)}`);
    if (!response.ok) throw new FitError("runtime-bad-response", `${url.pathname} HTTP ${response.status}: ${text.slice(0, 200)}`);
    try {
      return JSON.parse(text);
    } catch {
      throw new FitError("runtime-bad-response", `${url.pathname} returned non-JSON: ${text.slice(0, 200)}`);
    }
  };
  const request = (path: string, init: RequestInit | undefined) => sendSpan(path.replace("/api/", ""), () => requestNow(path, init));

  const show = async (model: string, signal?: AbortSignal) => decodeFit(ShowResponse, "/api/show", await request("/api/show", post({ model }, signal)));

  type Described = { capabilities: readonly string[]; maxContext?: number };
  const described = async (m: ModelInfo, timeoutMs: number, cache: CapabilityCache | undefined): Promise<Described> => {
    const known = cache?.get(m.digest);
    if (known) return known;
    try {
      const facts = await show(m.name, AbortSignal.timeout(timeoutMs));
      const maxContext = reportedContextLength(facts.model_info) ?? UNREPORTED_MAX_CONTEXT;
      if (facts.capabilities === undefined) return { capabilities: UNREPORTED_CAPABILITIES, maxContext };
      const found = { capabilities: facts.capabilities, maxContext };
      cache?.set(m.digest, found);
      return found;
    } catch {
      return { capabilities: UNKNOWN_CAPABILITIES };
    }
  };

  async function* chat(req: ChatRequest): AsyncGenerator<ChatPart, void, undefined> {
    const url = new URL("/api/chat", baseUrl);
    const where = { url: url.href };
    const { signal } = req;
    let response: Response;
    sendMark("model-request");
    try {
      response = await fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(ollamaChatBody(req)),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      throw new ChatWireError("connect", `${url.href}: ${describe(error)}`, { ...where, cause: error });
    }
    if (!response.ok) {
      let text = "";
      // why: a body that cannot be read leaves the HTTP status to report the error
      try {
        text = await response.text();
      } catch {}
      throw new ChatWireError("http", text, { ...where, status: response.status });
    }
    if (!response.body) throw new ChatWireError("no-body", "HTTP 200 with no body", where);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        let chunk: Awaited<ReturnType<typeof reader.read>>;
        try {
          chunk = await reader.read();
        } catch (error) {
          throw new ChatWireError("read", `stream broke: ${describe(error)}`, { ...where, cause: error });
        }
        if (chunk.done) buffer += decoder.decode();
        else buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = chunk.done ? "" : (lines.pop() ?? "");
        if (buffer.length > STREAM_LINE_LIMIT || lines.some((raw) => raw.length > STREAM_LINE_LIMIT)) throw new ChatWireError("line-too-long", STREAM_LINE_TOO_LONG, where);
        for (const raw of lines) {
          const line = raw.trim();
          if (line === "") continue;
          let parsed: typeof ChatChunk.Type;
          try {
            parsed = decodeChunk(JSON.parse(line));
          } catch (error) {
            throw new ChatWireError("bad-line", `${describe(error)} in line ${JSON.stringify(line.slice(0, 200))}`, { ...where, cause: error });
          }
          if (parsed.error !== undefined) throw new ChatWireError("stream", parsed.error, where);
          const { content, thinking, tool_calls: calls } = parsed.message ?? {};
          if (content || thinking || calls?.length) yield { type: "part", ...(content ? { content } : {}), ...(thinking ? { thinking } : {}), ...(calls?.length ? { calls } : {}) };
          if (parsed.done === true) {
            yield { type: "done", ...(parsed.model === undefined ? {} : { model: parsed.model }), ...(parsed.done_reason === undefined ? {} : { stopReason: parsed.done_reason }), usage: usageFigures(parsed) };
            return;
          }
        }
        if (chunk.done) throw new ChatWireError("ended-early", "the stream closed without a done line", where);
      }
    } finally {
      // external: in Node, a stream reader's cancel() on an ended body does nothing
      await reader.cancel().catch(() => undefined);
    }
  }

  return {
    kind: "ollama",
    baseUrl,
    async listModels({ timeoutMs = 5000, cache, stopped } = {}) {
      const tags = await getDecoded(baseUrl, "/api/tags", timeoutMs, (v) => decode(ListedTags, v));
      const models = tags.models
        .map((m): ModelInfo => {
          const info: ModelInfo = { name: m.name, digest: m.digest, sizeBytes: m.size, modifiedAt: m.modified_at, capabilities: [] };
          if (m.details?.family) info.family = m.details.family;
          if (m.details?.parameter_size) info.parameterSize = m.details.parameter_size;
          if (m.details?.quantization_level) info.quantization = m.details.quantization_level;
          return info;
        })
        .toSorted((a, b) => a.name.localeCompare(b.name));
      if (stopped?.() === true) return models;
      const facts = await Promise.all(models.map((m) => described(m, timeoutMs, cache)));
      return models.map((m, i) => ({ ...m, capabilities: facts[i]?.capabilities ?? [], ...(facts[i]?.maxContext === undefined ? {} : { maxContext: facts[i].maxContext }) }));
    },
    async listLoaded({ timeoutMs = 5000, signal } = {}) {
      const ps = await getDecoded(baseUrl, "/api/ps", timeoutMs, (v) => decode(ListedPs, v), signal);
      return ps.models.map((m): LoadedModel => {
        const l: LoadedModel = { name: m.name, sizeBytes: m.size, sizeVramBytes: m.size_vram };
        if (m.expires_at) l.expiresAt = m.expires_at;
        if (m.context_length !== undefined) l.contextLength = m.context_length;
        return l;
      });
    },
    async tags(signal): Promise<TagsResponse> {
      return decodeFit(FitTags, "/api/tags", await request("/api/tags", withSignal(signal)));
    },
    show,
    async tensors(model, signal) {
      // external: Ollama's verbose /api/show carries the whole vocabulary beside the tensor list
      return decodeFit(TensorsResponse, "/api/show", await request("/api/show", post({ model, verbose: true }, signal)));
    },
    async ps(signal): Promise<PsResponse> {
      return decodeFit(FitPs, "/api/ps", await request("/api/ps", withSignal(signal)));
    },
    async load(model, numCtx, signal) {
      const res = await fetcher(new URL("/api/generate", baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, prompt: "", stream: false, keep_alive: PRELOAD_KEEP_ALIVE, options: { num_ctx: numCtx } }),
        signal: AbortSignal.any([AbortSignal.timeout(PRELOAD_TIMEOUT_MS), signal]),
      });
      const text = await res.text();
      const json = parseJson(text);
      const body = json.ok ? decode(GenerateResponse, json.value) : undefined;
      const error = body?.ok ? body.value.error : undefined;
      if (error !== undefined) throw new Error(error);
      if (!res.ok) throw new Error(text.trim() || `HTTP ${res.status}`);
      if (!body?.ok || body.value.done !== true) throw new Error("Ollama answered without saying the model finished loading.");
    },
    // external: Ollama unloads a model asked with keep_alive 0 once no request uses it.
    async unload(model, signal) {
      try {
        const res = await fetcher(new URL("/api/generate", baseUrl), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model, keep_alive: 0 }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(USUAL_TIMEOUT_MS)]),
        });
        await res.arrayBuffer();
        if (!res.ok) log(`unloading ${model}: Ollama HTTP ${res.status}`);
        return res.ok;
      } catch (e) {
        signal.throwIfAborted();
        log(`unloading ${model} failed: ${(e as Error).message}`);
        return false;
      }
    },
    chat,
    async remove(model) {
      const res = await fetcher(new URL("/api/delete", baseUrl), {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return;
      const text = await res.text().catch(() => "");
      const parsed = parseJson(text);
      const error = parsed.ok ? (parsed.value as { error?: unknown } | null)?.error : undefined;
      throw new RuntimeRefusal(typeof error === "string" ? error : text || `HTTP ${res.status}`);
    },
    async pull(model, signal, onLine) {
      const res = await fetcher(new URL("/api/pull", baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, stream: true }),
        signal,
      });
      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => "");
        const parsed = parseJson(text);
        const error = parsed.ok ? (parsed.value as { error?: unknown } | null)?.error : undefined;
        throw new RuntimeRefusal((typeof error === "string" ? error : text) || `HTTP ${res.status}`);
      }
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const text = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (text === "") continue;
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            continue;
          }
          if (typeof parsed === "object" && parsed !== null && onLine(parsed as Record<string, unknown>) === "done") return;
        }
      }
      const tail = buffer.trim();
      if (tail !== "") {
        const parsed = JSON.parse(tail) as unknown;
        if (typeof parsed === "object" && parsed !== null && onLine(parsed as Record<string, unknown>) === "done") return;
      }
      throw new RuntimeRefusal("the download stream ended before Ollama said it was done");
    },
  };
}
