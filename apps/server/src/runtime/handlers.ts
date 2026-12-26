import { suggestedList } from "@gates-local/contracts";
import type { FitDeps } from "../fit/fit.ts";
import { chatList } from "./chat-list.ts";
import type { SettingsReader } from "../settings/store.ts";
import type { Handlers } from "../ws/server.ts";
import { buildCatalog, estimateTyped } from "./catalog.ts";
import type { RegistryLookup } from "./registry-size.ts";
import { ModelActionError, type ModelLoader } from "./load.ts";
import type { ModelCatalog } from "./models.ts";
import { pullKey, type PullManager } from "./pull.ts";
import { RuntimeRefusal } from "./engine.ts";
import { runtimeAt } from "./route.ts";

export interface RuntimeHandlerDeps {
  readonly baseUrl: () => string | undefined;
  readonly catalog: ModelCatalog;
  readonly settings: Pick<SettingsReader, "get">;
  readonly pulls: PullManager;
  readonly loader: ModelLoader;
  readonly fit?: Omit<FitDeps, "baseUrl">;
  readonly lookup?: (name: string, signal: AbortSignal) => Promise<RegistryLookup>;
  readonly log?: (line: string) => void;
}

async function deleteModel(baseUrl: string, name: string): Promise<void> {
  try {
    await runtimeAt(baseUrl).remove(name);
  } catch (e) {
    if (e instanceof RuntimeRefusal) throw new ModelActionError("remove-failed", `Could not remove ${name}: ${e.message}`);
    throw e;
  }
}

export function createRuntimeHandlers(deps: RuntimeHandlerDeps) {
  const installed = async () => deps.catalog.current() ?? (await deps.catalog.refresh()).models;
  const ready = () => {
    const baseUrl = deps.baseUrl();
    if (baseUrl === undefined) throw new ModelActionError("runtime-not-ready", "Ollama is not running.");
    return baseUrl;
  };

  return {
    "models.catalog": () =>
      buildCatalog({
        baseUrl: deps.baseUrl,
        installed,
        settings: deps.settings,
        ...(deps.fit ? { fit: deps.fit } : {}),
        ...(deps.log ? { log: deps.log } : {}),
      }),
    "models.suggested": () => suggestedList(chatList()),
    "models.estimate": ({ name, numCtx }) =>
      estimateTyped({ ...(deps.lookup ? { lookup: deps.lookup } : {}), ...(deps.fit ? { fit: deps.fit } : {}) }, name, numCtx, AbortSignal.timeout(10_000)),
    "models.pulls": () => {
      // why: a model that got installed another way has no failed download to show
      for (const m of deps.catalog.current() ?? []) deps.pulls.forget(m.name, m.digest);
      return deps.pulls.listed();
    },
    "models.pull": ({ name }) => {
      ready();
      const tag = pullKey(name);
      const previous = deps.catalog.current()?.find(m => pullKey(m.name) === tag);
      return deps.pulls.pull(name, previous?.digest);
    },
    "models.cancelPull": ({ name }) => ({ cancelled: deps.pulls.cancel(name) }),
    "models.remove": async ({ name }) => {
      const baseUrl = ready();
      const done = deps.loader.beginRemove(name);
      try {
        await deleteModel(baseUrl, name);
      } finally {
        done();
      }
      await deps.catalog.refresh({ force: true });
      return { name };
    },
    "models.load": ({ model, numCtx, pick }) => deps.loader.load(model, numCtx, pick === true ? {} : { typed: true }),
  } satisfies Partial<Handlers>;
}
