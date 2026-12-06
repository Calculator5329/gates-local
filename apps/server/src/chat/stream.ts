import type { ChatErrorCode, ChatEvent, Message, TurnMessage } from "./types.ts";
import { fitToWindow } from "./window.ts";
import type { TurnSettings } from "../settings/turn.ts";
import { ChatWireError, type ChatRequest, type ModelRuntime, type UsageFigures } from "../runtime/engine.ts";
import { ollamaChatBody } from "../runtime/ollama-engine.ts";
import { runtimeAt } from "../runtime/route.ts";

export { STREAM_LINE_LIMIT, STREAM_LINE_TOO_LONG, usageFigures } from "../runtime/ollama-engine.ts";
export type { UsageFigures } from "../runtime/engine.ts";

export interface StreamTurnInput {
  baseUrl: string;
  model: string;
  messages: readonly TurnMessage[];
  numCtx: number;
  // external: Ollama's /api/chat takes a top-level boolean think flag
  think?: boolean;
  settings?: TurnSettings;
  signal?: AbortSignal;
  threadId?: string;
  newId?: () => string;
  now?: () => number;
  fetch?: typeof fetch;
  onUsage?: (figures: UsageFigures) => void;
}

export const turnRuntime = (input: Pick<StreamTurnInput, "baseUrl" | "fetch">): ModelRuntime => runtimeAt(input.baseUrl, input.fetch ? { fetch: input.fetch } : {});

const wireMessages = (messages: readonly TurnMessage[]): ChatRequest["messages"] => messages.map(({ role, content, images }) => ({ role, content, ...(images?.length ? { images } : {}) }));

export function chatRequestBody(input: Pick<StreamTurnInput, "model" | "messages" | "numCtx" | "think" | "settings">): Record<string, unknown> {
  return ollamaChatBody({ model: input.model, messages: wireMessages(input.messages), numCtx: input.numCtx, ...(input.think === undefined ? {} : { think: input.think }), ...(input.settings ? { settings: input.settings } : {}) });
}

const fail = (code: ChatErrorCode, message: string): ChatEvent => ({ type: "error", code, message });

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
}

function httpDetail(text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {}
  return text.slice(0, 500);
}

function failure(error: ChatWireError, signal: AbortSignal | undefined): ChatEvent {
  switch (error.kind) {
    case "connect":
      return isAbort(error.cause, signal) ? fail("cancelled", "cancelled before the reply started") : fail("connection-failed", error.message);
    case "http":
      return fail(error.status === 404 ? "model-not-found" : "http-error", `HTTP ${error.status}: ${httpDetail(error.message)}`);
    case "read":
      return isAbort(error.cause, signal) ? fail("cancelled", "cancelled mid-stream; no done event") : fail("stream-error", error.message);
    case "no-body":
    case "line-too-long":
    case "bad-line":
      return fail("malformed-stream", error.message);
    case "stream":
      return fail("stream-error", error.message);
    case "ended-early":
      return fail("stream-ended-early", error.message);
  }
}

export async function* streamTurn(input: StreamTurnInput): AsyncGenerator<ChatEvent, void, undefined> {
  if (!Number.isInteger(input.numCtx) || input.numCtx < 1) {
    yield fail("num-ctx-invalid", `num_ctx ${input.numCtx} is not a size; no request sent.`);
    return;
  }
  const windowed = fitToWindow(input.messages, input.numCtx);
  if (!windowed.ok) {
    yield fail("context-too-small", windowed.message);
    return;
  }
  const { signal } = input;
  if (signal?.aborted) {
    yield fail("cancelled", "cancelled before the request was sent");
    return;
  }

  let content = "";
  let thinking = "";
  try {
    for await (const part of turnRuntime(input).chat({
      model: input.model,
      messages: wireMessages(windowed.messages),
      numCtx: input.numCtx,
      ...(input.think === undefined ? {} : { think: input.think }),
      ...(input.settings ? { settings: input.settings } : {}),
      ...(signal ? { signal } : {}),
    })) {
      if (part.type === "part") {
        if (part.thinking) {
          thinking += part.thinking;
          yield { type: "thinking", text: part.thinking };
        }
        if (part.content) {
          content += part.content;
          yield { type: "delta", text: part.content };
        }
        continue;
      }
      input.onUsage?.(part.usage);
      const { usage } = part;
      const message: Message = {
        id: (input.newId ?? (() => crypto.randomUUID()))(),
        threadId: input.threadId ?? "",
        role: "assistant",
        content,
        ...(thinking ? { thinking } : {}),
        model: part.model ?? input.model,
        createdAt: (input.now ?? Date.now)(),
        stats: {
          ...(usage.promptTokens === undefined ? {} : { promptTokens: usage.promptTokens }),
          ...(usage.completionTokens === undefined ? {} : { completionTokens: usage.completionTokens }),
          ...(usage.durationMs === undefined ? {} : { durationMs: usage.durationMs }),
          // external: Ollama's total_duration adds load and prompt time to eval_duration
          ...(usage.evalDurationMs === undefined ? {} : { evalDurationMs: usage.evalDurationMs }),
          ...(usage.promptEvalDurationMs === undefined ? {} : { promptEvalDurationMs: usage.promptEvalDurationMs }),
          numCtx: input.numCtx,
        },
      };
      yield { type: "done", message, stopReason: part.stopReason ?? "stop" };
      return;
    }
  } catch (error) {
    if (error instanceof ChatWireError) yield failure(error, signal);
    else throw error;
  }
}
