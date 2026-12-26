import type { ModelMessage } from "@gates-local/harness";
import type { PsEntry, ShowResponse, TagsResponse, TensorsResponse } from "../fit/ollama.ts";
import type { TurnSettings } from "../settings/turn.ts";
import type { LoadedModel, ModelInfo } from "./types.ts";

export type RuntimeKind = "ollama" | "llama-server";

export type CapabilityCache = Map<string, { capabilities: readonly string[]; maxContext?: number }>;

// why: the runtime answered and said no; its words follow the action's name on screen
export class RuntimeRefusal extends Error {
  override readonly name = "RuntimeRefusal";
}

export type ChatWireMessage = Omit<ModelMessage, "imageTokens">;

export interface ChatRequest {
  readonly model: string;
  readonly messages: readonly ChatWireMessage[];
  readonly numCtx: number;
  readonly think?: boolean;
  readonly settings?: TurnSettings;
  readonly tools?: readonly unknown[];
  readonly signal?: AbortSignal;
}

export interface UsageFigures {
  readonly promptTokens: number | undefined;
  readonly completionTokens: number | undefined;
  // why: decode time alone, so tokens per second leaves out the load and the prompt
  readonly evalDurationMs: number | undefined;
  readonly promptEvalDurationMs: number | undefined;
  readonly durationMs: number | undefined;
}

// external: the harness reads native calls in Ollama's shape, { function: { name, arguments } }
export type ChatPart =
  | { readonly type: "part"; readonly content?: string; readonly thinking?: string; readonly calls?: readonly unknown[] }
  | { readonly type: "done"; readonly model?: string; readonly stopReason?: string; readonly usage: UsageFigures };

export type ChatWireErrorKind = "connect" | "http" | "no-body" | "line-too-long" | "bad-line" | "stream" | "read" | "ended-early";

// why: kept apart by kind so a plain turn and a tool turn each word a failure their own way
export class ChatWireError extends Error {
  override readonly name = "ChatWireError";
  readonly kind: ChatWireErrorKind;
  readonly status: number | undefined;
  readonly url: string;
  constructor(kind: ChatWireErrorKind, message: string, details: { url: string; status?: number; cause?: unknown }) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.kind = kind;
    this.url = details.url;
    this.status = details.status;
  }
}

// external: llama.cpp maps a model's file, and mapped memory already counts as available; nvidia-smi may give no memory for its process, which leaves only a ceiling.
export type HeldEntry = PsEntry & { readonly vramAtMost?: true; readonly mapped?: true };
export interface HeldModels {
  readonly models: readonly HeldEntry[];
}

export interface ModelRuntime {
  readonly kind: RuntimeKind;
  readonly baseUrl: string;
  listModels(options?: { timeoutMs?: number; cache?: CapabilityCache; stopped?: () => boolean }): Promise<ModelInfo[]>;
  listLoaded(options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<LoadedModel[]>;
  // why: fit reads GGUF terms (metadata keys, tensors), which every runtime of these files can give
  tags(signal?: AbortSignal): Promise<TagsResponse>;
  show(model: string, signal?: AbortSignal): Promise<ShowResponse>;
  tensors(model: string, signal?: AbortSignal): Promise<TensorsResponse>;
  ps(signal?: AbortSignal): Promise<HeldModels>;
  load(model: string, numCtx: number, signal: AbortSignal): Promise<void>;
  unload(model: string, signal: AbortSignal): Promise<boolean>;
  chat(request: ChatRequest): AsyncGenerator<ChatPart, void, undefined>;
  remove(model: string): Promise<void>;
  pull(model: string, signal: AbortSignal, onLine: (line: Record<string, unknown>) => "continue" | "done"): Promise<void>;
}

// why: folder model files run on a llama-server the app starts and stops itself
export interface FolderRuntime extends ModelRuntime {
  handles(model: string): boolean;
  // why: the GPU reading counts this pid's memory as a model's, not another program's
  runnerPid(): number | undefined;
  stop(): Promise<void>;
  killNow(): void;
}
