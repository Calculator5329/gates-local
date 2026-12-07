import { constants } from "node:fs";
import { lstat, open, realpath, type FileHandle } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { FileRef, fileKindOf } from "@gates-local/contracts";
import type { ToolQueue } from "@gates-local/harness";
import * as S from "effect/Schema";
import { workspaceDir } from "../workspace/dir.ts";

export { workspaceDir };

export const WORKSPACE_FILE_MAX_BYTES = 50 * 1024 * 1024;
const THREAD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ROUTE = /^\/files\/workspaces\/([^/]+)\/(.+)$/;
const isWorkspacePath = S.is(FileRef.fields.path);

const IMAGE_TYPES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

// why: only images and PDFs go out as themselves; HTML and the rest are plain text, never a page
export function servedType(name: string): string {
  const kind = fileKindOf(name);
  if (kind === "pdf") return "application/pdf";
  if (kind === "image") return IMAGE_TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "application/octet-stream";
  return "text/plain; charset=utf-8";
}

export const isWorkspaceFileRequest = (req: IncomingMessage): boolean => ROUTE.test(new URL(req.url ?? "/", "http://loopback").pathname);

// why: no part of the path, the folder included, may be a symlink, so a read never leaves it
export async function openWorkspaceFile(dataDir: string, threadId: string, relative: string): Promise<FileHandle | undefined> {
  if (!THREAD_ID.test(threadId) || !isWorkspacePath(relative)) return undefined;
  const root = workspaceDir(await realpath(dataDir), threadId);
  if (await realpath(root).catch(() => undefined) !== root) return undefined;
  let at = root;
  for (const part of relative.split("/")) {
    at = path.join(at, part);
    const info = await lstat(at).catch(() => undefined);
    if (info === undefined || info.isSymbolicLink()) return undefined;
  }
  if (await realpath(at) !== at || !at.startsWith(root + path.sep)) return undefined;
  const handle = await open(at, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  const info = await handle.stat();
  if (!info.isFile() || info.size > WORKSPACE_FILE_MAX_BYTES) { await handle.close(); return undefined; }
  return handle;
}

// why: a read of a chat's file takes a turn; undefined is a refusal, and nothing was read
export type WorkspaceTurn = <T>(threadId: string, read: () => Promise<T>) => Promise<T> | undefined;

export interface WorkspaceTurnDeps {
  // why: the running reply's write, edit and shell calls go through this queue one at a time
  readonly calls: (threadId: string) => Pick<ToolQueue, "run" | "pending"> | undefined;
  readonly deleting: (threadId: string) => boolean;
}

// decision: docs/decisions.md "Files in and out of a chat": a file goes out between a reply's calls
export const workspaceTurns = ({ calls, deleting }: WorkspaceTurnDeps): WorkspaceTurn => {
  // why: a read in the queue is no call, so a read asked for beside it lines up and is not refused
  const reads = new WeakMap<object, number>();
  return (threadId, read) => {
    if (deleting(threadId)) return undefined;
    const queue = calls(threadId);
    if (queue === undefined) return read();
    const queued = reads.get(queue) ?? 0;
    if (queue.pending() > queued) return undefined;
    reads.set(queue, queued + 1);
    // why: joining the queue makes a call that starts during the read wait for the read to end
    const sent = queue.run(read);
    const left = () => { reads.set(queue, (reads.get(queue) ?? 1) - 1); };
    void sent.then(left, left);
    return sent;
  };
};

// why: the sandbox CSP keeps a browser from ever running these bytes as a page on our origin
export async function serveWorkspaceFile(req: IncomingMessage, res: ServerResponse, dataDir: string, turn?: WorkspaceTurn): Promise<void> {
  const match = ROUTE.exec(new URL(req.url ?? "/", "http://loopback").pathname);
  const origin = req.headers.origin;
  // why: every answer carries it, so the window reads a busy or missing answer as that, not a failure
  const allowed = typeof origin === "string" ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
  const gone = () => { if (!res.headersSent) res.writeHead(404, { ...allowed, "Content-Length": 0, "Cache-Control": "no-store" }).end(); };
  if (req.method !== "GET" || match === null) return gone();
  let threadId: string, relative: string;
  try { [threadId, relative] = [decodeURIComponent(match[1] ?? ""), match[2]!.split("/").map(decodeURIComponent).join("/")]; } catch { return gone(); }
  const send = async () => {
    const handle = await openWorkspaceFile(dataDir, threadId, relative).catch(() => undefined);
    if (handle === undefined) return gone();
    try {
      const bytes = await handle.readFile();
      res.writeHead(200, {
        ...allowed,
        "Content-Type": servedType(relative),
        "Content-Length": bytes.length,
        // why: an HTML or SVG file opened at this address is shown as text and runs nothing
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      }).end(bytes);
    } finally { await handle.close(); }
  };
  const sent = turn === undefined ? send() : turn(threadId, send);
  // why: Preview and Save never read a file the reply's running call may be writing or moving
  if (sent === undefined) { res.writeHead(409, { ...allowed, "Content-Length": 0, "Cache-Control": "no-store" }).end(); return; }
  await sent;
}
