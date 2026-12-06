import { mkdir, realpath, rename } from "node:fs/promises";
import path from "node:path";

// why: a thread id becomes one folder name, so anything that could leave the folder is refused.
const THREAD_ID = /^[A-Za-z0-9][\w-]{0,127}$/;

export function workspaceDir(dataDir: string, threadId: string): string {
  if (!THREAD_ID.test(threadId)) throw new Error("This chat's id cannot name a workspace folder.");
  return path.join(dataDir, "workspaces", threadId);
}

// why: a link put where the folder belongs would send the model's writes elsewhere; refuse it.
export async function openWorkspace(dataDir: string, threadId: string): Promise<string> {
  const dir = workspaceDir(dataDir, threadId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const expected = path.join(await realpath(dataDir), "workspaces", threadId);
  const real = await realpath(dir);
  if (real !== expected) throw new Error("This chat's workspace folder is not where it should be; it is not used.");
  return real;
}

export async function archiveWorkspace(dataDir: string, threadId: string, now = new Date()): Promise<string | undefined> {
  const dir = workspaceDir(dataDir, threadId);
  const shelf = path.join(dataDir, "archive", "workspaces");
  await mkdir(shelf, { recursive: true, mode: 0o700 });
  const to = path.join(shelf, `${threadId}-${now.toISOString().replaceAll(":", "-")}`);
  try { await rename(dir, to); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
  return to;
}
