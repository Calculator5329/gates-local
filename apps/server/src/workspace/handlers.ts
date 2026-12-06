import type { Handlers } from "../ws/server.ts";
import { AppError } from "../app/errors.ts";
import { applyPlan, planApply } from "./apply.ts";
import { workspaceDir } from "./dir.ts";
import type { WorkspaceLeases } from "./lease.ts";

function refused(e: unknown): never {
  if (e instanceof AppError) throw e;
  throw new AppError("workspace", e instanceof Error ? e.message : "Apply could not read the folders.");
}

// why: a new reply or a deletion waits for Apply's lease, so neither races the copy
export function createWorkspaceHandlers(deps: { dataDir: string; busy: (threadId: string) => boolean; leases: WorkspaceLeases }) {
  const places = (threadId: string, target: string) => {
    if (deps.busy(threadId)) throw new AppError("workspace", "Wait for the reply to finish, then apply.");
    return { workspace: workspaceDir(deps.dataDir, threadId), target, dataDir: deps.dataDir };
  };
  return {
    "workspace.plan": ({ threadId, target }) => deps.leases.hold(threadId, () => planApply(places(threadId, target))).catch(refused),
    "workspace.apply": ({ threadId, target, token }) => deps.leases.hold(threadId, () => applyPlan(places(threadId, target), token)).catch(refused),
  } satisfies Partial<Handlers>;
}
