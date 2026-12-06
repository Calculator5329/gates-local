import { runSandbox, type ShelfMounts } from "@gates-local/harness/sandbox";

export type Compile = (work: string, shownAt: string, python: { root: string; exe: string; version: string }) => Promise<void>;

const LIMITS = { bytes: 4 * 1024 ** 3, entries: 200_000 };

// why: a read-only shelf cannot keep bytecode, so without this every command recompiles numpy
export const sandboxCompile: Compile = async (work, shownAt, python) => {
  const mounts: ShelfMounts = { python, wheels: [], modules: [], bins: [], scripts: [], catalog: [], shelves: [] };
  await runSandbox({
    command: `python3 -m compileall -q -j 4 -d '${shownAt}' /workspace >/dev/null`,
    sources: [], workspace: work, workspaceLimits: LIMITS, timeoutMs: 120_000, shelves: mounts,
  });
};
