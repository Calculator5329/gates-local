import type * as ChildProcess from "node:child_process";

const running = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

let boots = 0;

/** The computer starts again, as it does after a power cut: Windows then gives a later boot time. */
export function restartWindows(): void { boots++; }

/**
 * `node:child_process` for a test on Windows, with the two questions the updater asks PowerShell (when a process
 * started, when the computer did) answered here: each real answer takes about a second, and no test restarts the
 * computer. `identity.test.ts` asks the real ones. Elsewhere nothing asks, and everything is the real module.
 */
export function withWindowsAnswers(real: typeof ChildProcess): typeof ChildProcess {
  const execFileSync = ((command: string, args: readonly string[], options?: ChildProcess.ExecFileSyncOptions) => {
    if (command !== "powershell.exe") return real.execFileSync(command, args, options);
    const asked = args.at(-1) ?? "";
    if (asked.includes("LastBootUpTime")) return `${134_000_000_000_000_000n + BigInt(boots)}`;
    const pid = /^\(Get-Process -Id (\d+)\)\.StartTime/.exec(asked)?.[1];
    if (pid === undefined) throw new Error(`no answer here for: ${asked}`);
    return running(Number(pid)) ? `started ${pid}` : "";
  }) as typeof real.execFileSync;
  return { ...real, execFileSync, default: { ...real, execFileSync } } as typeof ChildProcess;
}
