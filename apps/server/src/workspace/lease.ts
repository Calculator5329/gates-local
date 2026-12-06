import { AppError } from "../app/errors.ts";

export interface WorkspaceLeases {
  hold<T>(threadId: string, work: () => Promise<T>): Promise<T>;
  held(threadId: string): Promise<void> | undefined;
}

// why: Apply holds a chat's workspace from its first read to its last write; a second is refused
export function createWorkspaceLeases(): WorkspaceLeases {
  const holds = new Map<string, Promise<void>>();
  return {
    async hold(threadId, work) {
      if (holds.has(threadId)) throw new AppError("workspace", "Apply is already copying this chat's files.");
      let release!: () => void;
      holds.set(threadId, new Promise<void>((resolve) => { release = resolve; }));
      try { return await work(); } finally {
        holds.delete(threadId);
        release();
      }
    },
    held: (threadId) => holds.get(threadId),
  };
}

// why: loops, so the caller's next synchronous step always runs with no hold on the chat
export async function untilFree(leases: WorkspaceLeases, threadId: string): Promise<void> {
  for (let hold = leases.held(threadId); hold !== undefined; hold = leases.held(threadId)) await hold;
}
