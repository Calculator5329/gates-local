import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants, existsSync, lstatSync, readFileSync, watch as watchEvents, writeFileSync } from "node:fs";
import { lstat, open, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { canonicalPathSync } from "../paths.ts";
import type { AttachedInWorkspace, LibraryEntry } from "../types.ts";
import { detachOutsideLinks, sizeWords, WORKSPACE_LIMITS, WORKSPACE_MOUNT, workspaceUsage, type WorkspaceLimits } from "../workspace.ts";
import { isSeccompArch, lockFilter, type SeccompArch } from "./seccomp.ts";
import { isOver, WorkspaceTally, type WorkspaceCount } from "./tally.ts";
import { CATALOG, catalogText, INSTALL_WRAPPER, shelfArgs, shelfEnv, shelfNotes, WRAPPER_PATH, type ShelfMounts } from "./shelves.ts";

export type { CatalogLine, ShelfLanguage, ShelfMounts } from "./shelves.ts";
export { PY_ROOT, WHEELS } from "./shelves.ts";

const BWRAP = "/usr/bin/bwrap";
const SQLITE = "/usr/bin/sqlite3";
const SYSTEMD_RUN = "/usr/bin/systemd-run";
// why: a test server points these at stand-ins, so the probe can fail on any machine.
const systemdRun = () => process.env["GATES_LOCAL_SYSTEMD_RUN"] || SYSTEMD_RUN;
const bwrap = () => process.env["GATES_LOCAL_BWRAP"] || BWRAP;
const sqlite = () => process.env["GATES_LOCAL_SQLITE"] || SQLITE;
const SQLITE_MOUNT = "/opt/gates/sqlite3";
function sqliteBind(): string[] {
  const file = sqlite();
  if (file === SQLITE || !path.isAbsolute(file)) return [];
  try {
    if (lstatSync(file).isFile()) return ["--ro-bind", file, SQLITE_MOUNT];
  } catch {}
  return [];
}
// external: Linux charges tmpfs pages to the cgroup, so every tmpfs and /dev count toward the scope's memory cap.
const TMPFS_BYTES = String(64 * 1024 * 1024);
export const SCOPE_LIMITS = { memoryMaxBytes: 512 * 1024 * 1024, tasksMax: 64 } as const;
export const SCOPE_OFF = "The shell tool needs a user systemd session to cap its memory; it is off on this machine.";
export const ARCH_OFF = "The shell tool's lock filter covers x86_64 and aarch64 only; it is off on this machine.";

// external: without OOMPolicy=continue systemd stops the whole scope on one out-of-memory kill and raises a desktop notice for it.
const cappedScopeArgs = (unit: string) => [
  "--user", "--scope", "--quiet", "--collect", `--unit=${unit}`,
  "-p", "MemoryMax=512M", "-p", "MemorySwapMax=0", "-p", `TasksMax=${SCOPE_LIMITS.tasksMax}`,
  "-p", "OOMPolicy=continue", "--",
];
const tmpfs = (dest: string) => ["--size", TMPFS_BYTES, "--tmpfs", dest];
/**
 * The lock filter makes SQLite's shared lock fail, so a plain `sqlite3 /data/x.db`
 * would refuse the snapshot. Snapshots are the app's own copies that nothing
 * changes while mounted, so this wrapper opens them with immutable=1 (no locks).
 * A live database under /library still fails to open: that is the point.
 */
export const SQLITE_WRAPPER = `#!/usr/bin/bash
args=()
for arg in "$@"; do
  case "$arg" in
    /data/*.db) args+=("file:$arg?immutable=1") ;;
    *) args+=("$arg") ;;
  esac
done
exec ${SQLITE} "\${args[@]}"
`;
const FIRST_PASSED_FD = 3;
const SECCOMP_PROGRAM_FD = FIRST_PASSED_FD;
const SQLITE_WRAPPER_FD = FIRST_PASSED_FD + 1;
const INSTALL_WRAPPER_FD = FIRST_PASSED_FD + 2;
const CATALOG_FD = FIRST_PASSED_FD + 3;
const writtenFds = (arch: SeccompArch, shelves?: ShelfMounts) => [lockFilter(arch), Buffer.from(sqlite() === SQLITE ? SQLITE_WRAPPER : SQLITE_WRAPPER.replace(SQLITE, SQLITE_MOUNT)),
  ...(shelves ? [Buffer.from(INSTALL_WRAPPER), Buffer.from(catalogText(shelves.catalog))] : [])];
// why: a failure with no byte on the marker came from the setup, never from the command.
const markerFd = (shelves?: ShelfMounts) => FIRST_PASSED_FD + (shelves ? 4 : 2);
const shelfBinds = (shelves: ShelfMounts) => [
  "--perms", "0555", "--ro-bind-data", String(INSTALL_WRAPPER_FD), WRAPPER_PATH,
  "--perms", "0444", "--ro-bind-data", String(CATALOG_FD), CATALOG,
  ...shelfArgs(shelves, WRAPPER_PATH), ...shelfEnv(shelves),
];
const baseArgs = (chdir: string) => [
  "--die-with-parent", "--new-session", "--unshare-all", "--unshare-user", "--disable-userns", "--cap-drop", "ALL",
  "--seccomp", String(SECCOMP_PROGRAM_FD),
  ...tmpfs("/"), "--ro-bind", "/usr", "/usr",
  "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib",
  ...(existsSync("/usr/lib64") ? ["--symlink", "usr/lib64", "/lib64"] : []),
  ...sqliteBind(),
  "--perms", "0555", "--ro-bind-data", String(SQLITE_WRAPPER_FD), "/opt/gates/bin/sqlite3",
  "--proc", "/proc", "--dev", "/dev", ...tmpfs("/tmp"), ...tmpfs("/data"), ...tmpfs("/library"),
  "--clearenv", "--setenv", "PATH", "/opt/gates/bin:/usr/bin", "--setenv", "HOME", "/home/absent", "--setenv", "LC_ALL", "C",
  "--chdir", chdir,
];
// why: after the source binds so the remounts cover them; /tmp and /workspace stay writable.
const FINAL_MOUNTS = ["--remount-ro", "/data", "--remount-ro", "/library", "--remount-ro", "/"];
// external: bwrap mounts every --bind nosuid, and nodev unless it is a --dev-bind.
// why: after the workspace bind, so each attached file is mounted over its empty stand-in there
const workspaceBind = (workspace: string, attached: readonly AttachedInWorkspace[]) => ["--bind", workspace, WORKSPACE_MOUNT,
  ...attached.flatMap(file => ["--ro-bind", file.path, `${WORKSPACE_MOUNT}/${file.name}`])];
const bwrapArgs = (sourceBinds: readonly string[], command: readonly string[], workspace?: string, shelves?: ShelfMounts, attached: readonly AttachedInWorkspace[] = []) => [
  ...baseArgs(workspace === undefined ? "/library" : WORKSPACE_MOUNT), ...shelves ? shelfBinds(shelves) : [], ...sourceBinds,
  ...(workspace === undefined ? [] : workspaceBind(workspace, attached)), ...FINAL_MOUNTS, "--", ...command,
];

// why: one name part with no NUL and no leading dot, short enough for any Linux filesystem
const isSafeAttachedName = (name: string) => /^[^/\0.][^/\0]*$/.test(name) && Buffer.byteLength(name) <= 255;

// decision: docs/decisions.md "Attached files are in the shell's workspace, read-only; the card note goes"
async function placeAttached(workspace: string, attached: readonly AttachedInWorkspace[], placed: AttachedInWorkspace[]): Promise<void> {
  for (const file of attached) {
    if (!isSafeAttachedName(file.name)) throw new Error("Invalid attached file name");
    let real: string | undefined;
    try { real = canonicalPathSync(file.path); } catch { real = undefined; }
    if (real !== file.path) throw new Error(`${WORKSPACE_MOUNT}/${file.name}: the attached file is no longer available; attach it again`);
    const at = path.join(workspace, file.name);
    try {
      await (await open(at, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o444)).close();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw new Error(`${WORKSPACE_MOUNT}/${file.name}: could not be prepared`, { cause: e });
      const info = await lstat(at);
      if (!info.isFile() || info.size !== 0) continue;
    }
    placed.push(file);
  }
}

async function clearAttached(workspace: string, placed: readonly AttachedInWorkspace[]): Promise<void> {
  for (const file of placed) {
    const at = path.join(workspace, file.name);
    try {
      const info = await lstat(at);
      if (info.isFile() && info.size === 0) await unlink(at);
    } catch {
      // why: a stand-in already gone needs no removal; one left is used again by the next call
      continue;
    }
  }
}

/**
 * A shell call's time limit when the model names none, and the most it may name. A script that
 * installs nothing (there is no network) and runs on a workspace of at most 512 MB fits in two
 * minutes; that leaves room for two more calls inside the turn's five-minute tool budget.
 */
export const SHELL_TIME_LIMITS = { defaultMs: 30_000, maxMs: 120_000 } as const;
/** How often a running shell call's workspace is measured against its cap. */
export const WORKSPACE_WATCH_MS = 200;

/** `word` is the few words Settings › Tools shows in place of Ready; `reason` the sentence a turn or log gives. */
export type SandboxProbe = { available: true; arch: SeccompArch; sqlite: boolean } | { available: false; word: string; reason: string; detail?: string };
/** `run`'s `fds` become fds 3, 4, ... in the child: written and closed before bwrap reads them. */
export interface SandboxHost {
  platform: NodeJS.Platform;
  arch: string;
  exists: (file: string) => boolean;
  run: (command: string, args: readonly string[], fds?: readonly Buffer[]) => Promise<{ code: number | null; output: string; error?: Error }>;
}

function spawnScoped(command: string, args: readonly string[], fds: readonly Buffer[], readFds = 0) {
  // why: readFds more pipes after the written ones stay open for the child to write.
  const passed = [...fds, ...Array<undefined>(readFds)].map(() => "pipe" as const);
  // why: bwrap --clearenv empties the sandbox's environment; this env only reaches systemd-run.
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe", ...passed], detached: true, env: scopeEnv() });
  fds.forEach((data, i) => (child.stdio[FIRST_PASSED_FD + i] as Writable).on("error", () => undefined).end(data));
  return child;
}

// why: `ulimit -f` sets the hard limit too, so the command cannot raise it again.
const fileLimit = (kib: number | undefined) => kib === undefined ? "" : `ulimit -f ${kib}; `;
const launch = (command: string, marker: number, fileKiB?: number) => ["/usr/bin/bash", "--noprofile", "--norc", "-c",
  `${fileLimit(fileKiB)}printf . >&${marker}; exec ${marker}>&-; exec /usr/bin/bash --noprofile --norc -c "$1"`, "gates-shell", command];
// external: Linux sends SIGXFSZ (25) past RLIMIT_FSIZE, which bash reports as exit 128 + 25.
const EXIT_FILE_TOO_LARGE = 153;

const virtualPath = (source: LibraryEntry) => source.kind === "sqlite" ? `/data/${source.id}.db` : `/library/${source.id}`;
const hostPathToBind = (source: LibraryEntry) => source.kind === "sqlite" ? requiredSnapshot(source) : source.path;

function unavailable(source: LibraryEntry, error?: unknown): Error {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  const what = source.kind === "folder" ? "folder" : "file";
  const why = source.kind === "sqlite"
    ? code === "ENOENT" || code === "ENOTDIR" ? "the source was removed during this reply" : "its snapshot could not be opened; refresh the source"
    : code === undefined ? `its ${what} now resolves somewhere else; reconnect it`
    : code === "ENOENT" || code === "ENOTDIR" ? `its ${what} was moved or removed`
    : code === "EACCES" || code === "EPERM" ? `its ${what} can no longer be read`
    : `its ${what} could not be opened`;
  return new Error(`${virtualPath(source)}: no longer available (${why})`);
}

function checkSources(sources: readonly LibraryEntry[]): Error | undefined {
  for (const source of sources) {
    const expected = hostPathToBind(source);
    let host: string;
    try { host = canonicalPathSync(expected); } catch (e) { return unavailable(source, e); }
    if (host !== expected) return unavailable(source);
  }
  return undefined;
}

const hostPaths = (source: LibraryEntry) => {
  if (source.kind !== "sqlite") return [source.path];
  const snapshot = requiredSnapshot(source);
  const snapshotsFolder = path.dirname(snapshot);
  const dataDir = path.dirname(snapshotsFolder);
  return [source.path, snapshot, snapshotsFolder, dataDir];
};

function setupFailure(sources: readonly LibraryEntry[], raw: string, workspace?: string): Error {
  const gone = checkSources(sources);
  if (gone) return gone;
  const named = sources.filter(source => hostPaths(source).some(host => raw.includes(host)));
  const involved = (named.length > 0 ? named : sources).map(virtualPath);
  // why: systemd-run's or bwrap's own text is kept only when it holds no host path.
  const leaks = [...sources.flatMap(hostPaths), workspace, homedir(), process.cwd()].some(host => host && raw.includes(host));
  const text = raw.trim();
  return new Error(`The shell sandbox could not start${involved.length > 0 ? ` while setting up ${involved.join(", ")}` : ""}${!leaks && text ? `: ${text}` : "."}`);
}

// external: systemd-run finds the user bus through XDG_RUNTIME_DIR, which a server started outside a login shell may lack.
function scopeEnv(): NodeJS.ProcessEnv {
  if (process.env.XDG_RUNTIME_DIR || process.env.DBUS_SESSION_BUS_ADDRESS || typeof process.getuid !== "function") return process.env;
  const runtime = `/run/user/${process.getuid()}`;
  return existsSync(`${runtime}/bus`) ? { ...process.env, XDG_RUNTIME_DIR: runtime } : process.env;
}

function killGroup(leader: number): void {
  try { process.kill(-leader, "SIGKILL"); } catch {
    // why: a group that is already gone needs no kill.
    return;
  }
}

const hostRun: SandboxHost["run"] = (command, args, fds = []) => new Promise(resolve => {
  const child = spawnScoped(command, args, fds);
  let output = "";
  const timer = setTimeout(() => killGroup(child.pid!), 10000);
  child.stdout!.on("data", d => { output += String(d); });
  child.stderr!.on("data", d => { output += String(d); });
  child.on("error", error => { clearTimeout(timer); resolve({ code: null, output, error }); });
  child.on("close", code => { clearTimeout(timer); resolve({ code, output }); });
});
const realHost: SandboxHost = { platform: process.platform, arch: process.arch, exists: existsSync, run: hostRun };

const scopeOff = (detail: string) => ({ available: false as const, word: "Needs a systemd user session", reason: SCOPE_OFF, detail });

/**
 * Checks, in order: Linux, a filter for this arch, bwrap, a working capped user scope, and a real
 * command (/usr/bin/true) run in the full sandbox. Only that last one passing makes it available.
 */
export async function probeSandboxWith(host: SandboxHost): Promise<SandboxProbe> {
  if (host.platform !== "linux") return { available: false, word: "Linux only", reason: "The shell tool runs only on Linux." };
  if (!isSeccompArch(host.arch)) return { available: false, word: "Not on this processor", reason: ARCH_OFF };
  const arch = host.arch;
  if (!host.exists(bwrap())) return { available: false, word: "Needs bubblewrap", reason: "The shell tool needs bubblewrap (/usr/bin/bwrap); it is off on this machine." };
  if (!host.exists(systemdRun())) return scopeOff(`${systemdRun()} is missing`);
  // why: the scope must exist and carry the caps, so they are read back from its own cgroup files.
  const caps = await host.run(systemdRun(), [...cappedScopeArgs(`gates-shell-probe-${randomUUID()}`), "/usr/bin/sh", "-c",
    'cg=$(cut -d: -f3 /proc/self/cgroup); cat "/sys/fs/cgroup$cg/memory.max" "/sys/fs/cgroup$cg/memory.swap.max" "/sys/fs/cgroup$cg/pids.max"']);
  const expected = `${SCOPE_LIMITS.memoryMaxBytes}\n0\n${SCOPE_LIMITS.tasksMax}`;
  if (caps.error || caps.code !== 0 || caps.output.trim() !== expected) return scopeOff((caps.error?.message ?? caps.output.trim()) || `exit ${caps.code}`);
  const result = await host.run(systemdRun(), [...cappedScopeArgs(`gates-shell-probe-${randomUUID()}`), bwrap(), ...bwrapArgs([], ["/usr/bin/true"])], writtenFds(arch));
  if (!result.error && result.code === 0) return { available: true, arch, sqlite: host.exists(sqlite()) && (sqlite() === SQLITE || sqliteBind().length > 0) };
  const message = result.output.trim() || result.error?.message || `exit ${result.code}`;
  if (/operation not permitted|permission denied|creating new namespace|no permissions to create/i.test(message)) {
    return { available: false, word: "Can't create its sandbox", reason: "The shell tool cannot create its sandbox on this machine; it is off.", detail: message };
  }
  return { available: false, word: "Sandbox check failed", reason: "The shell tool's sandbox failed its check on this machine; it is off.", detail: `bwrap probe failed: ${message}` };
}

/** How long a failed probe stands before the next use asks again (bubblewrap installed, a session started). */
export const PROBE_RETRY_MS = 30_000;

/** A probe kept for good once it passes; a failed one is asked again after PROBE_RETRY_MS. Calls during one share it. */
export function createProbe(host: SandboxHost, now: () => number = Date.now): () => Promise<SandboxProbe> {
  const once = () => probeSandboxWith(host).catch((e: unknown): SandboxProbe =>
    ({ available: false, word: "Sandbox check failed", reason: "The shell tool's sandbox failed its check on this machine; it is off.", detail: (e as Error).message }));
  let last: { at: number; probe: Promise<SandboxProbe> } | undefined;
  return () => {
    if (last === undefined) last = { at: now(), probe: once() };
    else if (now() - last.at >= PROBE_RETRY_MS) last = { at: now(), probe: last.probe.then(p => p.available ? p : once()) };
    return last.probe;
  };
}

/** The process's probe: run at first use, kept once it passes. */
export const probeSandbox = createProbe(realHost);

/** The cgroup of the scope named `unit`, read from a process's /proc cgroup file; undefined when the process is in any other cgroup. */
export function cgroupOfScope(procCgroup: string, unit: string): string | undefined {
  const cgroup = procCgroup.split("\n").find(l => l.startsWith("0::"))?.slice(3);
  return cgroup?.endsWith(`/${unit}.scope`) ? cgroup : undefined;
}

function killCgroup(unit: string, pid: number): void {
  try {
    const cgroup = cgroupOfScope(readFileSync(`/proc/${pid}/cgroup`, "utf8"), unit);
    if (cgroup) writeFileSync(`/sys/fs/cgroup${cgroup}/cgroup.kill`, "1");
  } catch {
    // why: a scope that is already gone needs no kill.
    return;
  }
}

function killScope(pid: number | undefined, unit: string): void {
  if (pid === undefined) return;
  killCgroup(unit, pid);
  killGroup(pid);
}

/**
 * `beforeLaunch` and `launcher` are for tests only: the first runs after the source check and
 * the probe, just before launch, to race them deterministically; the second stands in for
 * systemd-run, to force a setup failure.
 *
 * `workspace`: the chat's workspace folder (canonical, existing), bound read-write at
 * /workspace as the working directory. The shell may then write files no larger than the room
 * left under `workspaceLimits` (WORKSPACE_LIMITS when absent), and is stopped if the workspace
 * passes the cap, or cannot be measured, while it runs. The cap is kept by a WorkspaceTally fed
 * by file-change events, confirmed by a full recount, with a walk every WORKSPACE_WATCH_MS as the
 * backstop. It is still a soft cap: writes already under way when the scope is killed still land
 * (decisions.md gives the measured overshoot). Without it the working directory is /library and nothing but
 * /tmp is writable. The call settles only once its scope holds no process.
 *
 * `attached`: with a workspace, each file is readable at /workspace/<name>, read-only.
 */
export interface SandboxInput {
  command: string;
  sources: readonly LibraryEntry[];
  attached?: readonly AttachedInWorkspace[];
  signal?: AbortSignal;
  timeoutMs?: number;
  outputCap?: number;
  workspace?: string;
  workspaceLimits?: WorkspaceLimits;
  shelves?: ShelfMounts;
  beforeLaunch?: () => void;
  launcher?: string;
}

const ROOM_HINT = "Remove files with rm before writing more; du -sh /workspace/* shows what takes the room.";
const overCap = (limits: WorkspaceLimits, count: WorkspaceCount, countStoppedEarly = false) => {
  const atLeast = countStoppedEarly ? "more than " : "";
  return count.entries > limits.entries
    ? `the workspace holds ${atLeast}${count.entries} files and folders, past its cap of ${limits.entries}. ${ROOM_HINT}`
    : `the workspace holds ${atLeast}${sizeWords(count.bytes)}, past its cap of ${sizeWords(limits.bytes)}. ${ROOM_HINT}`;
};
// why: a walk that fails cannot show the cap was kept, so the call fails instead of passing.
const UNMEASURED = "the workspace could not be measured, so its cap could not be kept. Folders made unreadable are opened again before the next call.";

// why: a hard link leaving the workspace is detached first, so shell appends cannot reach outside.
async function prepareWorkspace(workspace: string, limits: WorkspaceLimits): Promise<number> {
  let canonical: string;
  try { canonical = canonicalPathSync(workspace); } catch { throw new Error(`${WORKSPACE_MOUNT}: could not be opened`); }
  if (canonical !== workspace) throw new Error(`${WORKSPACE_MOUNT}: the workspace folder moved; it is not used until the app sets it again.`);
  const measure = (repair: boolean) => workspaceUsage(workspace, undefined, { repair }).catch(() => { throw new Error(`${WORKSPACE_MOUNT}: could not be measured; the shell did not run.`); });
  let usage = await measure(true);
  if (usage.linkedOut.length > 0) {
    await detachOutsideLinks(workspace, usage);
    usage = await measure(false);
    if (usage.linkedOut.length > 0) throw new Error(`${WORKSPACE_MOUNT}: a file still has a hard link outside the workspace; the shell did not run.`);
  }
  return Math.max(0, Math.floor((limits.bytes - usage.bytes) / 1024));
}

const SCOPE_DRAIN_MS = 5000;
// why: a call never counts as ended while a straggler left in its scope could still write
async function drainScope(cgroup: string | undefined): Promise<void> {
  if (cgroup === undefined) return;
  const dir = `/sys/fs/cgroup${cgroup}`;
  try { writeFileSync(`${dir}/cgroup.kill`, "1"); } catch { return; }
  for (const deadline = Date.now() + SCOPE_DRAIN_MS; Date.now() < deadline;) {
    let events: string;
    try { events = readFileSync(`${dir}/cgroup.events`, "utf8"); } catch { return; }
    if (/^populated 0$/m.test(events)) return;
    // why: cgroup.events has no blocking read here; a short poll sees the last exit
    await new Promise(wake => setTimeout(wake, 10));
  }
}

const scopeOf = (pid: number | undefined, unit: string): string | undefined => {
  if (pid === undefined) return undefined;
  try { return cgroupOfScope(readFileSync(`/proc/${pid}/cgroup`, "utf8"), unit); } catch { return undefined; }
};

// why: systemd can collect an empty scope before the shell close event
function watchMemory(scope: string): () => boolean {
  const file = `/sys/fs/cgroup${scope}/memory.events`;
  let killed = false;
  const read = () => {
    if (killed) return;
    try {
      const counts = readFileSync(file, "utf8");
      killed = /^oom [1-9]/m.test(counts) && /^oom_kill [1-9]/m.test(counts);
    } catch {}
  };
  let watcher: ReturnType<typeof watchEvents> | undefined;
  try {
    watcher = watchEvents(file, { persistent: false }, read);
    watcher.on("error", () => watcher?.close());
  } catch {}
  read();
  return () => { read(); watcher?.close(); return killed; };
}

export async function runSandbox(input: SandboxInput): Promise<string> {
  input.signal?.throwIfAborted();
  for (const source of input.sources) if (!/^[\w-]+$/.test(source.id)) throw new Error("Invalid Library source id");
  const gone = checkSources(input.sources);
  if (gone) throw gone;
  const binds = input.sources.flatMap(source => ["--ro-bind", hostPathToBind(source), virtualPath(source)]);
  const probe = await probeSandbox();
  if (!probe.available) throw new Error(probe.reason);
  const { workspace } = input;
  const limits = input.workspaceLimits ?? WORKSPACE_LIMITS;
  const roomKiB = workspace === undefined ? undefined : await prepareWorkspace(workspace, limits);
  input.signal?.throwIfAborted();
  const placed: AttachedInWorkspace[] = [];
  const clear = () => workspace === undefined ? Promise.resolve() : clearAttached(workspace, placed);
  if (workspace !== undefined) await placeAttached(workspace, input.attached ?? [], placed).catch(async (e: unknown) => { await clear(); throw e; });
  const { shelves } = input;
  const marker = markerFd(shelves);
  const args = bwrapArgs(binds, launch(input.command, marker, roomKiB), workspace, shelves, placed);
  const unit = `gates-shell-${randomUUID()}`;
  // why: counted and watched before launch, so the command's first write is already heard.
  let onTallyOver: (() => void) | undefined;
  const tally = workspace === undefined ? undefined : new WorkspaceTally(workspace, limits, () => onTallyOver?.());
  const ceiling = tally?.startFromHeld() ?? limits;
  try { input.beforeLaunch?.(); } catch (e) { tally?.close(); await clear(); throw e; }
  return new Promise<string>((resolve, reject) => {
    const child = spawnScoped(input.launcher ?? systemdRun(),[...cappedScopeArgs(unit), bwrap(), ...args], writtenFds(probe.arch, shelves), 1);
    let started = false;
    // why: read once the command has started, when systemd-run has moved itself into the scope.
    let scope: string | undefined;
    const markerPipe = (child.stdio as readonly unknown[])[marker] as Readable;
    let finishMemory: (() => boolean) | undefined;
    let memoryKilled = false;
    markerPipe.once("data", () => {
      started = true;
      scope = scopeOf(child.pid, unit);
      if (scope !== undefined && running) finishMemory = watchMemory(scope);
    }).on("error", () => undefined);
    const chunks: Buffer[] = [];
    let bytes = 0;
    let failure: Error | undefined;
    let running = true;
    const stop = (error: Error) => { failure ??= error; killScope(child.pid, unit); };
    const limitMs = Math.min(SHELL_TIME_LIMITS.maxMs, Math.max(1, input.timeoutMs ?? SHELL_TIME_LIMITS.defaultMs));
    const timer = setTimeout(() => stop(new Error("Shell exceeded its time limit")), limitMs);
    const abort = () => stop(new Error("Shell cancelled"));
    input.signal?.addEventListener("abort", abort, { once: true });
    if (input.signal?.aborted) abort();
    const ended = () => !running;
    // why: the tally's running count only triggers; a full recount decides before a kill.
    onTallyOver = () => {
      if (ended() || failure !== undefined || tally === undefined) return;
      const count = tally.recount();
      if (isOver(count, ceiling)) stop(new Error(`Shell was stopped: ${overCap(limits, count)}`));
    };
    // why: the timed walk covers what the tally can miss, and a folder made unreadable.
    const watch = async (folder: string) => {
      for (;;) {
        await new Promise(wake => setTimeout(wake, WORKSPACE_WATCH_MS));
        if (ended()) return;
        let now;
        try { now = await workspaceUsage(folder, ceiling); } catch {
          if (!ended()) stop(new Error(`Shell was stopped: ${UNMEASURED}`));
          return;
        }
        if (ended()) return;
        if (now.over) { stop(new Error(`Shell was stopped: ${overCap(limits, now, true)}`)); return; }
      }
    };
    if (workspace !== undefined) void watch(workspace);
    const cap = input.outputCap ?? 100000;
    // why: settle swaps this for a message that carries the output kept up to the cap
    const overCapped = new Error("Shell exceeded its output limit");
    const data = (chunk: Buffer) => {
      const room = cap - bytes;
      bytes += chunk.length;
      if (room > 0) chunks.push(room >= chunk.length ? chunk : chunk.subarray(0, room));
      if (bytes > cap) stop(overCapped);
    };
    child.stdout!.on("data", data); child.stderr!.on("data", data);
    const cleanup = () => {
      if (!running) return;
      running = false;
      memoryKilled = finishMemory?.() ?? false;
      tally?.close();
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", abort);
    };
    child.on("error", e => { cleanup(); reject(setupFailure(input.sources, e.message, workspace)); });
    child.on("close", (code, signal) => {
      cleanup();
      void drainScope(scope).then(() => settle(code, signal));
    });
    const settle = (code: number | null, signal: NodeJS.Signals | null) => {
      let output = Buffer.concat(chunks).toString("utf8");
      if (shelves && started) {
        const notes = shelfNotes(output, shelves.catalog);
        if (notes.asks.length > 0) shelves.asked?.(notes.asks);
        output += notes.note;
      }
      if (memoryKilled && (signal === "SIGKILL" || code === 137) && !failure) {
        reject(new Error(`Shell was killed because it went over its 512 MB memory cap: ${output}`));
        return;
      }
      if (memoryKilled) output += "\n[a process went over the 512 MB memory cap and was killed]";
      if (failure === overCapped) reject(new Error(outputCapped(cap, output, workspace !== undefined)));
      else if (failure) reject(failure);
      else if (!started && (code !== 0 || signal)) reject(setupFailure(input.sources, output, workspace));
      else if (signal || code === 137) reject(new Error(`Shell was killed${signal ? ` (${signal})` : ""}; it may have gone over its 512 MB memory cap: ${output}`));
      else if (code === EXIT_FILE_TOO_LARGE && roomKiB !== undefined) reject(new Error(`Shell exited ${code}: a file reached the ${sizeWords(roomKiB * 1024)} the workspace had left under its ${sizeWords(limits.bytes)} cap: ${output}`));
      else if (code !== 0) reject(new Error(`Shell exited ${code}: ${output}`));
      else if (workspace === undefined) resolve(output);
      // why: files written faster than the watch looks are caught here, and the next call gets no room.
      else void workspaceUsage(workspace, limits).then(
        now => now.over ? reject(new Error(`Shell finished, but ${overCap(limits, now, true)}\n${output}`)) : resolve(output),
        () => reject(new Error(`Shell finished, but ${UNMEASURED}\n${output}`)));
    };
  }).finally(clear);
}

function outputCapped(cap: number, output: string, writable: boolean): string {
  const more = writable ? "pipe it through head or tail, or write it to a file in the workspace and read parts of that" : "pipe it through head, tail or grep";
  return `Shell was stopped: it printed past its output limit of ${cap} bytes. The start of it is below. To see more, ${more}.\n${output}\n[output stopped at ${cap} bytes; the command did not finish]`;
}

function requiredSnapshot(source: LibraryEntry): string {
  if (!source.snapshotPath) throw new Error("SQLite source has no snapshot");
  return source.snapshotPath;
}
