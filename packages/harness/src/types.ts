/**
 * `attached`: a file the person attached to the chat. The shell sees `path` (the stored copy,
 * canonical) read-only at /workspace/`name`, a single safe file name the app chose, and write
 * and edit refuse that name.
 */
export interface LibraryEntry {
  id: string;
  kind: "folder" | "file" | "sqlite";
  label: string;
  path: string;
  snapshotPath?: string;
  attached?: AttachedInWorkspace;
}
export interface AttachedInWorkspace { name: string; path: string }
export interface ToolCall { name: string; input: Record<string, unknown>; }
/** A file in the chat's workspace: `path` relative to it with forward slashes, `bytes` its size. */
export interface FileRef {
  path: string;
  bytes: number;
  kind: "html" | "markdown" | "text" | "code" | "image" | "pdf" | "other";
}
/**
 * `file`: the workspace file a successful write or edit left. `files`: the ones a shell command
 * made or changed, at most MADE_FILES_SHOWN, with `moreFiles` counting the rest. The loop puts
 * them on the step.
 */
export interface ToolResult { output: string; summary: string; file?: FileRef; files?: readonly FileRef[]; moreFiles?: number; }
/**
 * `stopped`, with state "error": the turn's cancel cut the call short, it did not fail.
 * `links` is server-owned provenance, taken from the tool's successful output only.
 * `file` is set on a done write or edit step; `files` and `moreFiles` on a done shell step.
 */
export interface ToolStep {
  callId: string;
  name: string;
  state: "running" | "done" | "error";
  stopped?: true;
  summary: string;
  detail?: string;
  durationMs?: number;
  links?: readonly string[];
  file?: FileRef;
  files?: readonly FileRef[];
  moreFiles?: number;
}
export interface ModelMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  images?: readonly string[];
  imageTokens?: readonly number[];
  tool_name?: string;
  tool_calls?: readonly { function: { name: string; arguments: Record<string, unknown> } }[];
}
/** Ollama's counts and times for the last model call; evalDurationMs is decode only. */
export type TurnStats = { promptTokens?: number; completionTokens?: number; durationMs?: number; evalDurationMs?: number; promptEvalDurationMs?: number };

export type ModelEvent =
  | { type: "delta" | "thinking"; text: string }
  | { type: "complete"; content: string; calls: readonly unknown[]; stopReason: string; thinking?: string; stats?: TurnStats };
export type LoopEvent = Exclude<ModelEvent, { type: "complete" }>
  | { type: "tool"; step: ToolStep }
  | { type: "complete"; content: string; thinking?: string; stopReason: string; tools: ToolStep[]; stats?: TurnStats };
/**
 * `tools: false` is the final-answer request after a budget ran out: send no tool definitions.
 * `signal` covers this one request (the turn's cancel, the tool-phase deadline, the stall guard):
 * pass it to the HTTP request so an abort closes the connection.
 */
export type ModelStream = (messages: readonly ModelMessage[], options?: { tools: boolean; signal?: AbortSignal }) => AsyncIterable<ModelEvent>;
