import { constants, existsSync } from "node:fs";
import { lstat, open, opendir, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { canonicalPath, containsPath, EITHER_SEPARATOR, isWindowsParent, leavesByText, samePath, shownFsError, sourceUnavailable, type Realpath } from "./paths.ts";
import { runSandbox, SHELL_TIME_LIMITS, type ShelfMounts } from "./sandbox/index.ts";
import { editWorkspaceFile, sizeWords, WORKSPACE_LIMITS, workspaceFileForRead, writeWorkspaceFile, type WorkspaceLimits, type WorkspaceTarget } from "./workspace.ts";
import { runSnapshotQuery } from "./sql.ts";
import { FIND_MAX_CHARS, findLines, wholeCharacters } from "./find.ts";
import { OUTPUT_LIMIT } from "./loop.ts";
import { madeFiles, snapshotWorkspace } from "./made-files.ts";
import { MAX_IMAGES_PER_TURN, toolDefinitions } from "./prompt.ts";
import type { LibraryEntry, ToolCall, ToolResult } from "./types.ts";

/**
 * `queueImage` queues an image job and returns its id at once. The job needs the GPU alone
 * and the turn holds a shared claim until it ends, so the tool never waits for the picture:
 * it lands in the thread as its own message after the reply.
 * `image`: the turn asked for images (`chat.send` `image: true`). The image tool exists only
 * with this and `queueImage`.
 * `shell: false`: the sandbox probe failed on this machine, so the shell tool is neither
 * offered nor run. `read: false`: the same for read; only Measure's shell-only comparison sets it.
 * `workspace`: the chat's workspace folder, existing and canonical. With it, write and edit are
 * offered (on every platform, in-process) and the shell runs there; `workspaceLimits` stands
 * in for WORKSPACE_LIMITS in tests.
 * `toolQueue`: write, edit and shell calls run through it one at a time. The reply's runner
 * passes its own and waits on `idle()` before the reply counts as ended; without one the tools
 * keep a queue of their own.
 * `realpath` and `fs` are for tests to inject (a realpath, and the read tool's filesystem
 * calls to race them); the app uses the native realpath from paths.ts and node:fs/promises.
 * `shelves`: the package shelves switched on now. The description lists them as the tools are
 * made; each shell call reads them again, so a shelf switched off mid-reply is gone from it.
 */
export interface ToolsDeps {
  sources: readonly LibraryEntry[];
  platform?: NodeJS.Platform;
  queueImage?: (prompt: string, signal: AbortSignal) => Promise<{ jobId: string }>;
  image?: boolean;
  shell?: boolean;
  read?: boolean;
  workspace?: string;
  workspaceLimits?: WorkspaceLimits;
  toolQueue?: ToolQueue;
  realpath?: Realpath;
  fs?: Partial<LibraryFs>;
  sqlTimeoutMs?: number;
  defaultReadBytes?: number;
  shelves?: () => ShelfMounts | undefined;
}
export interface LibraryFs { stat: typeof stat; opendir: typeof opendir; open: typeof open; }
const text = (input: Record<string, unknown>, key: string) => {
  const value = input[key];
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${key} must be a non-empty string`);
  return value;
};
const texts = (input: Record<string, unknown>, key: string) => {
  const value = input[key];
  if (!Array.isArray(value) || value.length === 0 || !value.every((v) => typeof v === "string" && v.trim() !== "")) throw new TypeError(`${key} must be a list of non-empty strings`);
  return value as string[];
};
const integer = (input: Record<string, unknown>, key: string, fallback: number, max: number, min = 1) => {
  const value = input[key] ?? fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min) throw new TypeError(`${key} must be an integer >= ${min}`);
  return Math.min(max, value);
};

export function createTools(deps: ToolsDeps) {
  const platform = deps.platform ?? process.platform;
  const queueImage = deps.image === true ? deps.queueImage : undefined;
  let imagesQueuedThisTurn = 0;
  const attached = deps.sources.flatMap(s => s.attached ? [s.attached] : []);
  const workspace: WorkspaceTarget | undefined = deps.workspace === undefined ? undefined
    : { root: deps.workspace, platform, limits: deps.workspaceLimits ?? WORKSPACE_LIMITS, attached: new Set(attached.map(a => a.name)) };
  const files = (): WorkspaceTarget => {
    if (!workspace) throw new TypeError("This chat has no workspace; write and edit are off");
    return workspace;
  };
  const queue = deps.toolQueue ?? createToolQueue();
  // why: a call queued behind one that was cancelled never starts.
  const inTurn = <T>(signal: AbortSignal, work: () => Promise<T>) => queue.run(() => { signal.throwIfAborted(); return work(); });
  const shelves = platform === "win32" ? undefined : deps.shelves?.()?.shelves;
  return {
    definitions: toolDefinitions(platform, { image: queueImage !== undefined, workspace: workspace !== undefined, ...(deps.shell === false ? { shell: false } : {}), ...(deps.read === false ? { read: false } : {}), ...(shelves ? { shelves } : {}) }),
    async execute(call: ToolCall, signal: AbortSignal): Promise<ToolResult> {
      signal.throwIfAborted();
      switch (call.name) {
        case "read": {
          if (deps.read === false) throw new TypeError("read is not offered here; use shell");
          const read = () => readPath(deps.sources, call.input, signal, deps.realpath ?? canonicalPath, platform, { stat, opendir, open, ...deps.fs }, workspace, deps.defaultReadBytes);
          return workspace ? inTurn(signal, read) : read();
        }
        case "write": {
          const ws = files();
          return inTurn(signal, () => writeWorkspaceFile(ws, call.input));
        }
        case "edit": {
          const ws = files();
          return inTurn(signal, () => editWorkspaceFile(ws, call.input));
        }
        case "shell": {
          if (platform === "win32") throw new TypeError("Shell is unavailable on Windows; use sql or read");
          if (deps.shell === false) throw new TypeError("Run commands is off on this machine; use read");
          const command = text(call.input, "command");
          const timeoutMs = integer(call.input, "timeoutMs", SHELL_TIME_LIMITS.defaultMs, SHELL_TIME_LIMITS.maxMs);
          const sandbox = () => runSandbox({
            command, sources: deps.sources, signal, timeoutMs, shelves: deps.shelves?.(),
            ...(workspace ? { workspace: workspace.root, workspaceLimits: workspace.limits, attached } : {}),
          });
          if (!workspace) return { output: await inTurn(signal, sandbox), summary: "Searched your library" };
          return inTurn(signal, async () => {
            const before = await snapshotWorkspace(workspace.root);
            const output = await sandbox();
            const made = madeFiles(before, await snapshotWorkspace(workspace.root));
            // why: a note here about the cards was copied into replies; the description says it
            return {
              output, summary: "Ran a command",
              ...(made.files.length > 0 ? { files: made.files } : {}), ...(made.more > 0 ? { moreFiles: made.more } : {}),
            };
          });
        }
        case "sql": {
          if (platform !== "win32") throw new TypeError("Use shell and sqlite3 on Linux");
          return querySnapshot(deps.sources, call.input, signal, deps.sqlTimeoutMs);
        }
        case "image": {
          if (!queueImage) throw new TypeError("The image tool is not on for this turn");
          const prompts = texts(call.input, "prompts");
          const roomLeftThisTurn = Math.max(0, MAX_IMAGES_PER_TURN - imagesQueuedThisTurn);
          const jobs: string[] = [];
          let failed: string | undefined;
          for (const prompt of prompts.slice(0, roomLeftThisTurn)) {
            try { jobs.push((await queueImage(prompt, signal)).jobId); }
            catch (error) {
              if (jobs.length === 0 || signal.aborted) throw error;
              // why: the first refusal stops the rest; the ones already queued stay and are said.
              failed = (error as Error).message;
              break;
            }
            imagesQueuedThisTurn++;
            signal.throwIfAborted();
          }
          const left = prompts.length - jobs.length;
          const queued = jobs.length === 1
            ? `Queued image job ${jobs[0]}. The image is not made yet. It starts after this reply ends and appears in this chat on its own; the job card shows its outcome.`
            : jobs.length > 1 ? `Queued ${jobs.length} image jobs: ${jobs.join(", ")}. The images are not made yet. They run in order after this reply ends and appear in this chat on their own; each job card shows its outcome.`
            : "Queued no images.";
          const why = failed === undefined ? `one message makes at most ${MAX_IMAGES_PER_TURN} images` : `the next one was refused: ${failed}`;
          const rest = left === 0 ? "" : ` Not queued: ${left} more, because ${why}. Tell the person how many are coming and why the rest are not.`;
          if (jobs.length === 0) throw new Error(`${queued}${rest}`);
          return { output: `${queued}${rest}`, summary: jobs.length === 1 ? "Queued an image" : `Queued ${jobs.length} images` };
        }
        default: throw new TypeError(`Unknown tool: ${call.name}`);
      }
    },
  };
}

/**
 * Runs workspace calls one at a time. The loop stops waiting for a call it cancelled, so the
 * queue, not the loop, is what keeps the next call (and the reply's end, through `idle`) behind
 * one that is still stopping.
 */
export interface ToolQueue {
  run<T>(work: () => Promise<T>): Promise<T>;
  idle(): Promise<void>;
  // why: calls and file reads queued or running, counted, so a read tells a read from a call
  pending(): number;
}

export function createToolQueue(): ToolQueue {
  let tail: Promise<void> = Promise.resolve();
  let inFlight = 0;
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      inFlight++;
      const next = tail.then(work);
      tail = next.then(() => { inFlight--; }, () => { inFlight--; });
      return next;
    },
    idle: () => tail,
    pending: () => inFlight,
  };
}

// why: a small model told only the convention repeats its call, so name the path when one fits
function outsideLibrary(requested: string, sources: readonly LibraryEntry[], platform: NodeJS.Platform): Error {
  const kept = sources.filter(s => s.kind !== "sqlite");
  const name = (s: LibraryEntry) => (platform === "win32" ? path.win32 : path.posix).basename(s.path);
  const parts = requested.split(EITHER_SEPARATOR).filter(p => p !== "" && p !== ".");
  let fix: string | undefined;
  const fitsPart = (p: string) => kept.filter(s => s.id === p || (s.kind === "folder" && name(s) === p));
  const at = parts.findIndex(p => fitsPart(p).length > 0);
  if (at >= 0) {
    const [only, ...more] = fitsPart(parts[at] ?? "");
    const rest = parts.slice(at + 1);
    if (only && more.length === 0 && !rest.some(isWindowsParent) && (only.kind === "folder" || rest.length === 0))
      fix = ["/library", only.id, ...rest].join("/");
  } else {
    const [only, ...more] = kept.filter(s => s.kind === "file" && name(s) === parts.at(-1));
    if (only && more.length === 0) fix = `/library/${only.id}`;
  }
  return new Error(`Path is outside your Library; use ${fix ?? "/library/<source id>"}`);
}

// why: with room for the capped line, so the loop never cuts the middle out of a read
export const READ_CAP = OUTPUT_LIMIT - 1000;
const LONGEST_CHARACTER = 4;

function findOption(input: Record<string, unknown>): string | undefined {
  // why: models fill an option they do not need with an empty string
  if (input.find === undefined || input.find === "") return undefined;
  const find = text(input, "find");
  if (find.length > FIND_MAX_CHARS) throw new TypeError(`find must be at most ${FIND_MAX_CHARS} characters`);
  return find;
}

// external: a Linux descriptor names the opened folder even if its old name is replaced
const heldPath = (file: FileHandle) => `/proc/self/fd/${file.fd}`;

async function openFrom(root: string, file: string, platform: NodeJS.Platform, fs: LibraryFs) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0) | (constants.O_NOCTTY ?? 0);
  if (platform !== "linux" || file === root) return fs.open(file, flags);
  const parts = path.relative(root, file).split(path.sep);
  const leaf = parts.pop()!;
  let folder = await open(root, flags | constants.O_DIRECTORY);
  try {
    for (const part of parts) {
      const parent = folder;
      folder = await open(path.join(heldPath(parent), part), flags | constants.O_DIRECTORY);
      await parent.close();
    }
    return await fs.open(path.join(heldPath(folder), leaf), flags);
  } finally { await folder.close(); }
}

async function readPath(sources: readonly LibraryEntry[], input: Record<string, unknown>, signal: AbortSignal, realpath: Realpath, platform: NodeJS.Platform, fs: LibraryFs, workspace?: WorkspaceTarget, defaultReadBytes = READ_CAP): Promise<ToolResult> {
  const contains = (parent: string, candidate: string) => containsPath(parent, candidate, platform);
  const given = text(input, "path");
  // why: an attached file is also at /workspace/<name> for the shell, and models read it there too
  const attachedAt = /^\/workspace\/([^/]+)$/.exec(given)?.[1];
  const attachedHere = attachedAt === undefined ? undefined : sources.find(s => s.attached?.name === attachedAt);
  const requested = attachedHere ? `/library/${attachedHere.id}` : given;
  // why: small models write "<source id>/<file>" and mean that source's file
  const bare = requested.match(/^([^/\\]+)(?:\/(.*))?$/);
  const virtual = requested.match(/^\/?library\/([^/]+)(?:\/(.*))?$/) ?? (bare && sources.some(s => s.id === bare[1]) ? bare : null);
  let source: LibraryEntry | undefined;
  let candidate: string;
  if (virtual) {
    source = sources.find(s => s.id === virtual[1] && s.kind !== "sqlite");
    if (!source && sources.some(s => s.id === virtual[1] && s.kind === "sqlite"))
      throw new Error(`${virtual[1]} is a SQLite source; ${platform === "win32" ? `use sql with source "${virtual[1]}"` : `use shell with sqlite3 /data/${virtual[1]}.db`}`);
    if (!source) throw outsideLibrary(requested, sources, platform);
    // why: given an attached file's id, models still add its name, as /library/<id>/<name>
    const relative = source.kind === "file" && virtual[2] === source.label ? "" : virtual[2] ?? "";
    // external: Windows reaches out to a UNC path's host the moment the disk is asked about it.
    const refused = shownFsError(`/library/${source.id}${relative === "" ? "" : `/${relative}`}`, { code: "ENOENT" });
    if (leavesByText(relative, platform) || (source.kind === "file" && relative !== "")) throw refused;
    candidate = path.resolve(source.path, relative);
    if (source.kind === "file" ? !samePath(source.path, candidate, platform) : !contains(source.path, candidate)) throw refused;
  } else if (workspace && (requested.startsWith("/workspace/") || !path.isAbsolute(requested))) {
    const { shown, target, before } = await workspaceFileForRead(workspace, requested);
    const checked = <T>(pending: Promise<T>) => pending.catch((e: unknown) => { throw shownFsError(shown, e); });
    signal.throwIfAborted();
    const file = await checked(openFrom(workspace.root, target, platform, fs));
    try {
      const info = await checked(file.stat());
      const opened = await checked(realpath(platform === "linux" ? heldPath(file) : target));
      if (!info.isFile() || info.nlink !== 1 || info.dev !== before.dev || info.ino !== before.ino || !samePath(target, opened, platform)) {
        throw new Error(`${shown}: changed while it was read; try again`);
      }
      return await readContents(file, info.size, shown, input, signal, checked, defaultReadBytes);
    } finally { await checked(file.close()); }
  } else {
    candidate = path.resolve(requested);
    source = sources.find(s => s.kind !== "sqlite" && (s.kind === "folder" ? contains(s.path, candidate) : samePath(s.path, candidate, platform)));
    if (!source) throw outsideLibrary(requested, sources, platform);
  }
  const root = await realpath(source.path).catch((e: unknown) => { throw sourceUnavailable(source, e); });
  if (!samePath(root, source.path, platform)) throw new Error("Library source path changed; reconnect this source before using it");
  const relative = path.relative(source.path, candidate).split(path.sep).join("/");
  const shown = `/library/${source.id}${relative === "" ? "" : `/${relative}`}`;
  // external: Node's own error message carries the host path.
  const fsCall = <T>(pending: Promise<T>): Promise<T> => pending.catch((e: unknown) => { throw shownFsError(shown, e); });
  const missing = shownFsError(shown, { code: "ENOENT" });
  const canonical = await realpath(candidate).catch(async (error: unknown) => {
    // why: an error beyond a link would tell the model what exists outside its Library
    let at = root;
    for (const part of relative.split("/")) {
      at = path.join(at, part);
      if (await lstat(at).then(s => s.isSymbolicLink(), () => false)) throw missing;
    }
    throw shownFsError(shown, error);
  });
  if (source.kind === "file" ? !samePath(canonical, root, platform) : !contains(root, canonical)) throw missing;
  signal.throwIfAborted();
  const before = await fsCall(fs.stat(canonical));
  const checkPath = async () => {
    if (!samePath(await fsCall(realpath(canonical)), canonical, platform)) throw missing;
    const now = await fsCall(fs.stat(canonical));
    if (before.dev !== now.dev || before.ino !== now.ino) throw missing;
  };
  const openChecked = async () => {
    const file = await openFrom(root, canonical, platform, fs).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ELOOP" || error.code === "ENOTDIR") throw missing;
      throw shownFsError(shown, error);
    });
    try {
      const info = await fsCall(file.stat());
      if (info.dev !== before.dev || info.ino !== before.ino) throw missing;
      if (platform === "linux" && await fsCall(canonicalPath(heldPath(file))) !== canonical) throw missing;
      await checkPath();
      return { file, info };
    } catch (error) { await fsCall(file.close()); throw error; }
  };
  if (before.isDirectory()) {
    if (findOption(input) !== undefined) throw new Error("find searches one file; give the path of a file");
    const limit = integer(input, "limit", 200, 1000);
    const offset = integer(input, "offset", 0, Number.MAX_SAFE_INTEGER, 0);
    let skipped = 0;
    // external: Node's readdir allocates the whole listing of a very large folder; opendir reads it entry by entry.
    const names: string[] = [];
    let capped = false;
    let bytes = 0;
    const held = platform === "linux" ? await openChecked() : undefined;
    const dir = await fsCall(fs.opendir(held ? heldPath(held.file) : canonical)).catch(async (error: unknown) => {
      if (held) await fsCall(held.file.close());
      throw error;
    });
    try {
      if (!held) await checkPath();
      for (let next = await fsCall(dir.read()); next; next = await fsCall(dir.read())) {
        signal.throwIfAborted();
        if (skipped++ < offset) continue;
        const name = `${next.name}${next.isDirectory() ? "/" : ""}`;
        bytes += name.length + 1;
        if (names.length >= limit || bytes > READ_CAP) { capped = true; break; }
        names.push(name);
      }
    } finally { await fsCall(dir.close()).finally(() => held && fsCall(held.file.close())); }
    return { output: names.join("\n") + (capped ? `\n[listing capped; use offset ${offset + names.length} to list more]` : ""), summary: "Listed a library folder" };
  }
  if (!before.isFile()) throw new Error("Only regular files and folders can be read");
  // why: an attachment's stored name is an id, so a file source goes by its label
  const name = source.kind === "file" ? source.label : path.posix.basename(relative);
  const { file, info } = await openChecked();
  try { return await readContents(file, info.size, name, input, signal, fsCall, defaultReadBytes); }
  finally { await fsCall(file.close()); }
}

async function readContents(file: FileHandle, size: number, name: string, input: Record<string, unknown>, signal: AbortSignal, fsCall: <T>(pending: Promise<T>) => Promise<T>, defaultReadBytes: number): Promise<ToolResult> {
  const offset = integer(input, "offset", 0, Number.MAX_SAFE_INTEGER, 0);
  const find = findOption(input);
  const readAt = async (buffer: Buffer, at: number) => {
    let total = 0;
    const wanted = Math.min(buffer.length, size - at);
    while (total < wanted) {
      signal.throwIfAborted();
      const { bytesRead } = await fsCall(file.read(buffer, total, wanted - total, at + total));
      if (!bytesRead) break;
      total += bytesRead;
    }
    signal.throwIfAborted();
    return total;
  };
  if (find !== undefined) {
    const maxLines = integer(input, "limit", READ_CAP, READ_CAP);
    const { lines, searchOnFrom: more } = await findLines({ read: readAt, size, find, from: offset, maxLines, maxChars: READ_CAP });
    if (lines.length === 0) return { output: `No line of ${name} holds that text${offset > 0 ? ` from byte ${offset} on` : ""}.`, summary: `Found nothing in ${name}` };
    return {
      output: lines.join("\n") + (more === undefined ? "" : `\n[more lines hold it; use the same find with offset ${more}]`),
      summary: `Found ${lines.length}${more === undefined ? "" : "+"} ${lines.length === 1 && more === undefined ? "line" : "lines"} in ${name}`,
    };
  }
  const limit = integer(input, "limit", size > READ_CAP ? defaultReadBytes : READ_CAP, READ_CAP);
  const buffer = Buffer.alloc(Math.max(LONGEST_CHARACTER, limit));
  const bytes = buffer.subarray(0, await readAt(buffer, offset));
  // why: allow one complete character even if the model asked for a single byte
  let shownBytes: Buffer = bytes.subarray(0, limit);
  if (offset + shownBytes.length < size) {
    shownBytes = wholeCharacters(shownBytes);
    for (let n = limit + 1; !shownBytes.length && n <= bytes.length; n++) shownBytes = wholeCharacters(bytes.subarray(0, n));
  }
  const end = offset + shownBytes.length;
  const capped = end < size;
  return {
    output: shownBytes.toString("utf8") + (capped ? `\n[file capped: bytes ${offset} to ${end} of ${size}; use offset ${end} to read on, or find to search it]` : ""),
    summary: readSummary(name, offset, shownBytes.length, size, capped),
  };
}

function readSummary(name: string, offset: number, bytesRead: number, total: number, capped: boolean): string {
  if (offset > 0) return `Read ${sizeWords(bytesRead)} of ${name} from ${sizeWords(offset)} on (${sizeWords(total)})`;
  return capped ? `Read the first ${sizeWords(bytesRead)} of ${name} (${sizeWords(total)})` : `Read ${name}`;
}

const QUOTED_OR_COMMENT = /'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?\*\//g;

async function querySnapshot(sources: readonly LibraryEntry[], input: Record<string, unknown>, signal: AbortSignal, timeoutMs?: number): Promise<ToolResult> {
  // why: models also pass the file name or the shell path ("books.db", "/data/books.db").
  const id = text(input, "source").replace(/^\/?data\//, "").replace(/\.db$/i, "");
  const sqlite = sources.filter(s => s.kind === "sqlite");
  const source = sqlite.find(s => s.id === id);
  if (!source?.snapshotPath) throw new Error(`SQLite snapshot was not found in your Library; ${sqlite.length ? `use source ${sqlite.map(s => `"${s.id}"`).join(" or ")}` : "no SQLite source is connected"}`);
  const query = text(input, "query");
  // external: SQLite's VACUUM INTO makes a zero-byte file at any path before it fails, even on a read-only handle with query_only on.
  const syntax = query.replace(QUOTED_OR_COMMENT, " ").trim();
  if (!/^(SELECT|WITH)\b/i.test(syntax) || /;\s*\S/.test(syntax)) throw new TypeError("sql accepts one SELECT or WITH query; no PRAGMA, ATTACH or VACUUM");
  const limit = integer(input, "limit", 100, 1000);
  const file = source.snapshotPath;
  // external: SQLite's own error for a missing file says only "unable to open".
  const removed = () => sourceUnavailable(source, Object.assign(new Error("snapshot removed"), { code: "ENOENT" }));
  if (!existsSync(file)) throw removed();
  let rows: unknown[];
  try { rows = await runSnapshotQuery({ file, query, limit, signal, ...(timeoutMs === undefined ? {} : { timeoutMs }) }); }
  catch (e) { throw existsSync(file) ? e : removed(); }
  return { output: JSON.stringify(rows), summary: `Read ${rows.length} ${rows.length === 1 ? "row" : "rows"} from ${source.label}` };
}
