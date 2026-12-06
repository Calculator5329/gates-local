import { ChatWireError, RuntimeRefusal, type ChatPart, type FolderRuntime, type ModelRuntime } from "./engine.ts";
import { ollamaRuntime, type OllamaRuntimeOptions } from "./ollama-engine.ts";

// why: one per server, so a caller holding only Ollama's address still reaches folder models
let folder: FolderRuntime | undefined;
let ollamaUp: () => boolean = () => true;

export function useFolderRuntime(runtime: FolderRuntime | undefined): void {
  folder = runtime;
}

export function useOllamaWhen(up: (() => boolean) | undefined): void {
  ollamaUp = up ?? (() => true);
}

export const folderRuntime = (): FolderRuntime | undefined => folder;

export const NEEDS_OLLAMA = "This needs Ollama, which is not running. Model files from your folder work without it.";

const refuse = () => Promise.reject(new RuntimeRefusal(NEEDS_OLLAMA));

// why: a generator that yields nothing, so a turn on an Ollama model fails as a closed port does
async function* refusedChat(url: string): AsyncGenerator<ChatPart, void, undefined> {
  yield* [];
  throw new ChatWireError("connect", NEEDS_OLLAMA, { url });
}

// why: Ollama's side of the router while it is down: it holds nothing and refuses the rest plainly
function noOllama(baseUrl: string): ModelRuntime {
  return {
    kind: "ollama",
    baseUrl,
    listModels: async () => [],
    listLoaded: async () => [],
    tags: async () => ({ models: [] }),
    ps: async () => ({ models: [] }),
    show: refuse,
    tensors: refuse,
    load: refuse,
    unload: async () => false,
    chat: () => refusedChat(baseUrl),
    remove: refuse,
    pull: refuse,
  };
}

// why: an unreadable folder still leaves Ollama's models listed; the folder logs its own failure
const orNone = <T>(work: Promise<T[]>): Promise<T[]> => work.catch(() => []);

// why: lists join both runtimes; a call about one model goes to the runtime that holds it
export function runtimeAt(baseUrl: string, options: OllamaRuntimeOptions = {}): ModelRuntime {
  const files = folder;
  if (files === undefined) return ollamaRuntime(baseUrl, options);
  const ollama = ollamaUp() ? ollamaRuntime(baseUrl, options) : noOllama(baseUrl);
  const of = (model: string): ModelRuntime => (files.handles(model) ? files : ollama);
  return {
    kind: ollama.kind,
    baseUrl,
    listModels: async (o) => {
      const [own, folderModels] = await Promise.all([ollama.listModels(o), orNone(files.listModels(o))]);
      return [...own, ...folderModels];
    },
    listLoaded: async (o) => {
      const [own, folderModels] = await Promise.all([ollama.listLoaded(o), orNone(files.listLoaded(o))]);
      return [...own, ...folderModels];
    },
    tags: async (signal) => {
      const [own, folderModels] = await Promise.all([ollama.tags(signal), orNone(files.tags(signal).then((t) => [...t.models]))]);
      return { models: [...own.models, ...folderModels] };
    },
    ps: async (signal) => {
      const [own, folderModels] = await Promise.all([ollama.ps(signal), orNone(files.ps(signal).then((p) => [...p.models]))]);
      return { models: [...own.models, ...folderModels] };
    },
    show: (model, signal) => of(model).show(model, signal),
    tensors: (model, signal) => of(model).tensors(model, signal),
    load: (model, numCtx, signal) => of(model).load(model, numCtx, signal),
    unload: (model, signal) => of(model).unload(model, signal),
    chat: (request) => of(request.model).chat(request),
    remove: (model) => of(model).remove(model),
    pull: (model, signal, onLine) => of(model).pull(model, signal, onLine),
  };
}
