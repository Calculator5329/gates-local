import { constants } from "node:fs";
import { lstat, open, realpath, type FileHandle } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { FileRef, fileKindOf } from "@gates-local/contracts";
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

// why: the sandbox CSP keeps a browser from ever running these bytes as a page on our origin
export async function serveWorkspaceFile(req: IncomingMessage, res: ServerResponse, dataDir: string, busy?: (threadId: string) => boolean): Promise<void> {
  const match = ROUTE.exec(new URL(req.url ?? "/", "http://loopback").pathname);
  const gone = () => { if (!res.headersSent) res.writeHead(404, { "Content-Length": 0, "Cache-Control": "no-store" }).end(); };
  if (req.method !== "GET" || match === null) return gone();
  let threadId: string, relative: string;
  try { [threadId, relative] = [decodeURIComponent(match[1] ?? ""), match[2]!.split("/").map(decodeURIComponent).join("/")]; } catch { return gone(); }
  // why: Preview and Save never read a file the chat's running reply may be writing
  if (busy?.(threadId) === true) { res.writeHead(409, { "Content-Length": 0, "Cache-Control": "no-store" }).end(); return; }
  const handle = await openWorkspaceFile(dataDir, threadId, relative).catch(() => undefined);
  if (handle === undefined) return gone();
  try {
    const bytes = await handle.readFile();
    const origin = req.headers.origin;
    res.writeHead(200, {
      ...(typeof origin === "string" ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
      "Content-Type": servedType(relative),
      "Content-Length": bytes.length,
      // why: an HTML or SVG file opened at this address is shown as text and runs nothing
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    }).end(bytes);
  } finally { await handle.close(); }
}
