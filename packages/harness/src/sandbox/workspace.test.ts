import { afterAll, describe, expect, it, vi } from "vitest";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { probeSandbox, runSandbox } from "./index.ts";
import { createTools } from "../tools.ts";
import { workspaceUsage, type WorkspaceLimits } from "../workspace.ts";

/**
 * The most these tests let fast writers pass a 64 MB cap by. Measured worst cases are about 2 MB
 * and 33 MB; the rest is room for a loaded test machine. The 200 ms poll this replaced went 80 to
 * 930 MB over on the same shapes.
 */
const CAP_OVERSHOOT_TEST_MiB = { smallFiles: 32, oneMegFiles: 64 } as const;
const made: string[] = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });
function setup() {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "gl-wsshell-")));
  made.push(base);
  const ws = path.join(base, "ws"); mkdirSync(ws);
  const outside = path.join(base, "outside"); mkdirSync(outside);
  const secret = path.join(outside, "secret.txt"); writeFileSync(secret, "keep me\n");
  const outsideUntouched = () => {
    expect(readFileSync(secret, "utf8")).toBe("keep me\n");
    expect(readdirSync(outside)).toEqual(["secret.txt"]);
  };
  return { ws, outside, secret, outsideUntouched };
}
const shell = (ws: string, command: string, more: { timeoutMs?: number; workspaceLimits?: WorkspaceLimits } = {}) =>
  runSandbox({ command, sources: [], workspace: ws, ...more });
// why: each command outlasts the watch's 200 ms several times, as a slow machine's start does
const slowly = (each: string) => `for i in $(seq 0 29); do ${each}; sleep 0.04; done; echo done`;
const outcome = (pending: Promise<string>) => pending.then(output => `ran: ${output}`, (e: Error) => e.message);

/** The highest task count seen in the scope of any process whose command line holds `marker`, sampled until `done` settles. */
async function peakTasks(marker: string, done: Promise<unknown>): Promise<number> {
  let peak = 0;
  let settled = false;
  void done.finally(() => { settled = true; });
  const going = () => !settled;
  while (going()) {
    for (const pid of readdirSync("/proc").filter(p => /^\d+$/.test(p))) {
      try {
        if (!readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(marker)) continue;
        const cgroup = readFileSync(`/proc/${pid}/cgroup`, "utf8").split("\n").find(l => l.startsWith("0::"))?.slice(3);
        if (cgroup?.includes("gates-shell-")) peak = Math.max(peak, Number(readFileSync(`/sys/fs/cgroup${cgroup}/pids.current`, "utf8")));
        break;
      } catch { continue; }
    }
    // why: sampling the count over time is this helper's point.
    await new Promise(r => setTimeout(r, 25));
  }
  return peak;
}

const probe = await probeSandbox();
const mustRun = process.platform === "linux" && process.env["GATES_LOCAL_REQUIRE_HOST_TOOLS"] === "1";
const bwrapAbsent = !mustRun && (process.platform !== "linux" || (!probe.available && /bubblewrap|cannot create its sandbox/.test(probe.reason)));
describe.skipIf(bwrapAbsent)("the shell in a chat workspace", () => {
  it("works in /workspace, read-write with nosuid and nodev, and keeps its files for the next call", async () => {
    const t = setup();
    const out = await shell(t.ws, "pwd; echo hi > made.txt; grep ' /workspace ' /proc/self/mountinfo");
    expect(out.split("\n")[0]).toBe("/workspace");
    const options = out.split("\n")[1]!.split(" ")[5]!.split(",");
    expect(options).toEqual(expect.arrayContaining(["rw", "nosuid", "nodev"]));
    expect(await shell(t.ws, "cat made.txt")).toBe("hi\n");
    expect(readFileSync(path.join(t.ws, "made.txt"), "utf8")).toBe("hi\n");
  });
  it("a symlink in the workspace that points outside leads nowhere", async () => {
    const t = setup();
    symlinkSync(t.outside, path.join(t.ws, "out"));
    symlinkSync(t.secret, path.join(t.ws, "link.txt"));
    const out = await shell(t.ws, "echo pwned > out/new.txt; echo pwned > link.txt; cat link.txt out/secret.txt; echo done");
    expect(out).toMatch(/done\n$/);
    expect(out).not.toContain("keep me");
    t.outsideUntouched();
  });
  it("a file with a hard link to a file outside gets its own copy before the shell runs", async () => {
    const t = setup();
    linkSync(t.secret, path.join(t.ws, "hard.txt"));
    await shell(t.ws, "echo pwned >> hard.txt");
    t.outsideUntouched();
    expect(readFileSync(path.join(t.ws, "hard.txt"), "utf8")).toBe("keep me\npwned\n");
  });
  it("two workspace names for one outside file both get their own copy before the shell runs", async () => {
    const t = setup();
    linkSync(t.secret, path.join(t.ws, "a.txt"));
    linkSync(t.secret, path.join(t.ws, "b.txt"));
    await shell(t.ws, "echo pwned >> a.txt; echo pwned >> b.txt");
    t.outsideUntouched();
    expect(statSync(t.secret).nlink).toBe(1);
    expect(readFileSync(path.join(t.ws, "b.txt"), "utf8")).toBe("keep me\npwned\n");
  });
  it("a workspace the watch cannot measure stops the shell and the call says so; the next call measures again", async () => {
    const t = setup();
    const started = Date.now();
    expect(await outcome(shell(t.ws, "mkdir hide; chmod 000 hide; sleep 5; echo done"))).toMatch(/^Shell was stopped: the workspace could not be measured/);
    expect(Date.now() - started).toBeLessThan(2500);
    // why: the watch may look before a short command has ended; either way the call says what is true
    expect(await outcome(shell(t.ws, "mkdir -p late; chmod 000 late; echo quick"))).toMatch(/^Shell (?:finished, but|was stopped:) the workspace could not be measured/);
    expect(await shell(t.ws, "echo again")).toBe("again\n");
  });
  it("write, edit and shell calls run one at a time, so a write sent during a shell call lands after it", async () => {
    const t = setup();
    const tools = createTools({ sources: [], workspace: t.ws });
    const signal = new AbortController().signal;
    const running = tools.execute({ name: "shell", input: { command: "sleep 0.5; echo shell > f.txt" } }, signal);
    const writing = tools.execute({ name: "write", input: { path: "f.txt", content: "write\n" } }, signal);
    await Promise.all([running, writing]);
    expect(readFileSync(path.join(t.ws, "f.txt"), "utf8")).toBe("write\n");
  });
  it("one file can grow only to the room the workspace has left", async () => {
    const t = setup();
    const limits = { bytes: 4 * 1024 * 1024, entries: 100 };
    expect(await outcome(shell(t.ws, "head -c 20M /dev/zero > big", { workspaceLimits: limits }))).toMatch(/^Shell exited 153: a file reached the 4 MB the workspace had left under its 4 MB cap/);
    expect(statSync(path.join(t.ws, "big")).size).toBeLessThanOrEqual(limits.bytes);
  });
  it("many files filling past the cap stop the shell while it runs; after that only removing works", async () => {
    const t = setup();
    const limits = { bytes: 4 * 1024 * 1024, entries: 1000 };
    const started = Date.now();
    const filling = "for i in $(seq 1 60); do head -c 512K /dev/zero > f$i; sleep 0.05; done";
    expect(await outcome(shell(t.ws, filling, { workspaceLimits: limits }))).toMatch(/^Shell was stopped: the workspace holds (more than )?\d+ MB, past its cap of 4 MB\. Remove files with rm before writing more/);
    expect(Date.now() - started).toBeLessThan(2500);
    const after = await workspaceUsage(t.ws);
    expect(after.bytes).toBeLessThan(limits.bytes + 3 * 1024 * 1024);
    // why: over the cap, the size limit or the watch may refuse first (the watch wins under load); both refuse the write
    expect(await outcome(shell(t.ws, "head -c 1K /dev/zero > more", { workspaceLimits: limits }))).toMatch(/^(Shell exited 153: a file reached the 0 KB|Shell was stopped: the workspace holds .* past its cap)/);
    const tools = createTools({ sources: [], workspace: t.ws, workspaceLimits: limits });
    await expect(tools.execute({ name: "write", input: { path: "note.md", content: "x" } }, new AbortController().signal)).rejects.toThrow(/past its 4 MB cap/);
    expect(await shell(t.ws, "rm f*; echo cleared", { workspaceLimits: limits })).toBe("cleared\n");
    expect((await tools.execute({ name: "write", input: { path: "note.md", content: "x" } }, new AbortController().signal)).file?.path).toBe("note.md");
  });
  it.each([["size", { bytes: 1024, entries: 1000 }], ["file count", { bytes: 1024 * 1024, entries: 5 }]])("a workspace over its cap in %s is cleared by an rm that takes its time, and still cannot grow", async (_, workspaceLimits) => {
    const t = setup();
    for (let i = 0; i < 30; i++) writeFileSync(path.join(t.ws, `f${i}`), "x".repeat(4096));
    expect(await outcome(shell(t.ws, slowly("mkdir n$i"), { workspaceLimits }))).toMatch(/^Shell was stopped: the workspace holds .* past its cap of/);
    expect(await outcome(shell(t.ws, slowly("rm -rf f$i n$i"), { workspaceLimits }))).toBe("ran: done\n");
  });
  it("files whose names are not UTF-8 count against the cap", async () => {
    const t = setup();
    const limits = { bytes: 4 * 1024 * 1024, entries: 1000 };
    const filling = "for i in $(seq 1 60); do head -c 512K /dev/zero > \"$(printf 'f\\377')$i\"; sleep 0.05; done";
    expect(await outcome(shell(t.ws, filling, { workspaceLimits: limits }))).toMatch(/^Shell was stopped: the workspace holds (more than )?\d+ MB, past its cap of 4 MB/);
    expect((await workspaceUsage(t.ws)).bytes).toBeLessThan(limits.bytes + 3 * 1024 * 1024);
  });
  // why: a per-file size limit misses these two; with a 200 ms poll each passed a 64 MB cap by 80 to 930 MB.
  const MiB = 1024 * 1024;
  const fastFill = async (command: string) => {
    const t = setup();
    const limits = { bytes: 64 * MiB, entries: 100_000 };
    expect(await outcome(shell(t.ws, command, { workspaceLimits: limits }))).toMatch(/^Shell was stopped: the workspace holds (more than )?\d+ MB, past its cap of 64 MB\. Remove files with rm/);
    return (await workspaceUsage(t.ws)).bytes - limits.bytes;
  };
  it("four writers making small files as fast as they can stop close to the cap", async () => {
    const small = "for j in 1 2 3 4; do (i=0; while :; do head -c 65536 /dev/zero > f$j-$i || exit 1; i=$((i+1)); done) & done; wait";
    expect(await fastFill(small)).toBeLessThan(CAP_OVERSHOOT_TEST_MiB.smallFiles * MiB);
  });
  it("four writers making 1 MB files as fast as they can stop close to the cap", async () => {
    const large = "for j in 1 2 3 4; do (i=0; while :; do head -c 1048576 /dev/zero > f$j-$i || exit 1; i=$((i+1)); done) & done; wait";
    expect(await fastFill(large)).toBeLessThan(CAP_OVERSHOOT_TEST_MiB.oneMegFiles * MiB);
  });
  it("a fork bomb stays under the task cap, dies at the time limit and leaves nothing running", async () => {
    const t = setup();
    const marker = `bomb${Date.now() % 100000}`;
    // why: the trailing sleep keeps the sandbox alive; its exit would end the bomb before it grows.
    const run = outcome(shell(t.ws, `${marker}(){ ${marker}|${marker}& }; ${marker}; sleep 60`, { timeoutMs: 3000 }));
    const peak = await peakTasks(marker, run);
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(64);
    expect(await run).toBe("Shell exceeded its time limit");
    await vi.waitFor(() => expect(readdirSync("/proc").filter(p => {
      try { return /^\d+$/.test(p) && readFileSync(`/proc/${p}/cmdline`, "utf8").includes(marker); } catch { return false; }
    })).toEqual([]), { timeout: 20_000 });
    expect(await shell(t.ws, "echo still here")).toBe("still here\n");
    expect(existsSync(t.ws)).toBe(true);
  }, 30_000);
});
