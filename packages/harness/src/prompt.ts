import { existsSync } from "node:fs";

/** The image tool queues at most this many pictures in one turn; its result says how many went and why the rest did not. */
export const MAX_IMAGES_PER_TURN = 10;

/** Programs the shell description names when this machine has them; the sandbox mounts the same /usr, read-only. */
export const SHELL_PROGRAMS = ["python3", "node", "perl", "lua", "gcc", "sqlite3", "jq"] as const;
let installed: readonly string[] | undefined;
/** Read once per process: /usr/bin does not change while the app runs. */
export const installedPrograms = (): readonly string[] => installed ??= SHELL_PROGRAMS.filter(name => existsSync(`/usr/bin/${name}`));

export type ShelfList = readonly { label: string; python: readonly string[]; node: readonly string[] }[];

// why: without this, models retried pip and apt for packages that could never arrive
export function shellNoInstalls(programs: readonly string[], shelves: ShelfList = []): string {
  const python = [...new Set(shelves.flatMap(s => s.python))];
  const node = [...new Set(shelves.flatMap(s => s.node))];
  if (python.length + node.length === 0) {
    const has = programs.length === 0 ? "" : ` Available: ${programs.join(", ")}, with only the libraries already on this computer.`;
    return `Nothing can be installed: there is no network, and pip, apt and npm cannot fetch packages.${has} The person can switch on package shelves in Settings › Packages.`;
  }
  const ready = [
    ...(python.length > 0 ? [`Python: ${python.join(", ")}`] : []),
    ...(node.length > 0 ? [`Node (TypeScript runs with tsx): ${node.join(", ")}`] : []),
  ].join(". ");
  const others = programs.filter(p => !(p === "python3" && python.length > 0) && !(p === "node" && node.length > 0));
  const has = others.length === 0 ? "" : ` Also available: ${others.join(", ")}.`;
  return `There is no network. Packages ready to import, from the shelves switched on in Settings › Packages (${shelves.map(s => s.label).join(", ")}): ${ready}. pip and npm install only confirm these; nothing else can be installed.${has}`;
}

function def(name: string, description: string, properties: Record<string, unknown>, required: string[]) {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } };
}
export type ToolDefinition = ReturnType<typeof def>;
/**
 * `image` is offered only when the turn asked for it and image generation is wired; `shell` (Linux)
 * only when its sandbox probe passed on this machine (`shell: false` leaves it out). `read: false`
 * leaves read out too, for Measure's shell-only comparison; the app always offers read.
 * `workspace`: the chat has a workspace folder, so write and edit are offered and the shell runs there.
 * `programs`: what the shell description says is installed; tests pass it, the app reads /usr/bin.
 * `shelves`: the package shelves switched on; the description lists their packages.
 */
export function toolDefinitions(platform: NodeJS.Platform = process.platform, options: { image?: boolean; shell?: boolean; read?: boolean; workspace?: boolean; programs?: readonly string[]; shelves?: ShelfList } = {}): ToolDefinition[] {
  const string = { type: "string" };
  const number = { type: "integer", minimum: 1 };
  const where = options.workspace ? " in the chat's workspace, /workspace, kept between messages," : "";
  // why: a model that drew a chart with a script said it could not give the person the file
  const shown = options.workspace ? " A file a command makes or changes in /workspace is shown to the person as a file card they can open and save, so to give them a file, leave it there." : "";
  return [
    ...(options.read === false ? [] : [def("read", "List a Library folder or read a file, up to 9,000 bytes a call. offset skips bytes in a file or entries in a folder. find gives only the lines holding a text, each after its offset. Use /library/<source id>/<relative path>." + (options.workspace ? " Read your own files at /workspace/<relative path>." : ""), { path: string, limit: number, offset: { type: "integer", minimum: 0 }, find: string }, ["path"])]),
    ...(options.workspace ? [
      def("write", "Make or replace a file in the chat's workspace. path is relative to it.", { path: string, content: string }, ["path", "content"]),
      def("edit", "In a workspace file, replace the one place old appears with new.", { path: string, old: string, new: string }, ["path", "old", "new"]),
    ] : []),
    ...(platform === "win32"
      ? [def("sql", "Read rows from a SQLite snapshot. source is the SQLite source id from the Library list. No writes or PRAGMA statements.", { source: string, query: string, limit: number }, ["source", "query"])]
      : options.shell === false ? []
      : [def("shell", `Run a Linux shell command${where} with no home or file locks.${shown} ${shellNoInstalls(options.programs ?? installedPrograms(), options.shelves)} SQLite snapshots: sqlite3 /data/<source id>.db, with a dot command in quotes (sqlite3 /data/<source id>.db ".schema elements"); files: /library/<source id>.`, { command: string, timeoutMs: number }, ["command"])]),
    ...(options.image ? [def("image", `Queue images, one per prompt: write a separate, distinct prompt for each picture asked for. They are made in order after your reply ends and appear in this chat on their own. At most ${MAX_IMAGES_PER_TURN} per message.`, { prompts: { type: "array", items: string, minItems: 1 } }, ["prompts"])] : []),
  ];
}

// why: the wire's wrapper costs tokens each turn and tells a model that reads text nothing
const inPrompt = ({ function: { name, description, parameters: { additionalProperties: _wire, ...parameters } } }: ToolDefinition) => ({ name, description, parameters });

/** Estimated token count uses a conservative 3 characters/token; not a tokenizer measurement. */
export function toolBlock(definitions: readonly ToolDefinition[] = toolDefinitions()): string {
  // why: the example names a tool the model was given; without read it is the shell.
  const example = definitions.some(d => d.function.name === "read") ? '{"name":"read","arguments":{"path":"/library/id"}}' : '{"name":"shell","arguments":{"command":"ls /library/id"}}';
  const files = definitions.some(d => d.function.name === "write") ? `\n${FILE_BODY_HINT}` : "";
  return `Use tools only when needed. Call with <tool_call>${example}</tool_call>. Wait for the result before answering. Never put calls in thinking.${files}\n${JSON.stringify(definitions.map(inPrompt))}`;
}

/** How a text-mode model gives write and edit their text: fenced blocks after the call (parseTextCalls reads them). */
export const FILE_BODY_HINT = 'For write and edit, leave the text out of the JSON and put it in fenced blocks right after the call: <tool_call>{"name":"write","arguments":{"path":"a.py"}}</tool_call> then ``` on its own line, the file, and ``` again. edit takes two blocks: old, then new. Use a longer fence if the text holds ```.';
