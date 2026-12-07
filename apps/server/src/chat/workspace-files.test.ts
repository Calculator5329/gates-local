import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { createToolQueue } from "@gates-local/harness";
import { describe, expect, it, vi } from "vitest";
import { openWorkspaceFile, servedType, serveWorkspaceFile, workspaceDir, workspaceTurns } from "./workspace-files.ts";

async function workspace() {
  const dataDir = await mkdtemp(path.join(tmpdir(), "gl-workspace-"));
  const dir = workspaceDir(dataDir, "thread-1");
  await mkdir(path.join(dir, "out"), { recursive: true });
  await writeFile(path.join(dir, "out", "report.md"), "# Report\n");
  const outside = path.join(dataDir, "secret.txt");
  await writeFile(outside, "not yours");
  return { dataDir, dir, outside };
}

async function read(dataDir: string, threadId: string, relative: string): Promise<string | undefined> {
  const handle = await openWorkspaceFile(dataDir, threadId, relative);
  if (handle === undefined) return undefined;
  try { return await handle.readFile("utf8"); } finally { await handle.close(); }
}

const WINDOW = "http://127.0.0.1:5187";
const ALLOWED = { "Access-Control-Allow-Origin": WINDOW, Vary: "Origin" };
interface Answer { readonly status: number; readonly headers: Readonly<Record<string, unknown>> }

/**
 * A chat with a running reply and its call queue; `ask` is the window's request for one of its
 * files, and `sent` runs the moment the answer's body has gone, before the read has finished.
 */
async function runningReply() {
  const { dataDir } = await workspace();
  const queue = createToolQueue();
  const state = { deleting: false };
  const order: string[] = [];
  const turn = workspaceTurns({ calls: (threadId) => threadId === "thread-1" ? queue : undefined, deleting: () => state.deleting });
  const ask = async (relative = "out/report.md", sent?: () => void): Promise<Answer> => {
    const answer = { status: 0, headers: {}, headersSent: false };
    const res = {
      get headersSent() { return answer.headersSent; },
      writeHead(code: number, headers: Record<string, unknown> = {}) { Object.assign(answer, { status: code, headers, headersSent: true }); return res; },
      end() { order.push(`answered ${answer.status}`); sent?.(); return res; },
    };
    const req = { method: "GET", url: `/files/workspaces/thread-1/${relative}`, headers: { origin: WINDOW } };
    await serveWorkspaceFile(req as unknown as IncomingMessage, res as unknown as ServerResponse, dataDir, turn);
    return answer;
  };
  return { queue, state, order, ask };
}

describe("workspace files", () => {
  it("opens a plain file inside the chat's folder and nothing that leaves it", async () => {
    const { dataDir, dir, outside } = await workspace();
    expect(await read(dataDir, "thread-1", "out/report.md")).toBe("# Report\n");

    await symlink(outside, path.join(dir, "link.txt"));
    await symlink(path.dirname(outside), path.join(dir, "up"));
    expect(await read(dataDir, "thread-1", "link.txt")).toBeUndefined();
    expect(await read(dataDir, "thread-1", "up/secret.txt")).toBeUndefined();
    expect(await read(dataDir, "thread-1", "../../secret.txt")).toBeUndefined();
    expect(await read(dataDir, "thread-1", "/etc/hostname")).toBeUndefined();
    expect(await read(dataDir, "../thread-1", "out/report.md")).toBeUndefined();
    expect(await read(dataDir, "thread-1", "out")).toBeUndefined();
    expect(await read(dataDir, "thread-2", "out/report.md")).toBeUndefined();
  });

  it("refuses a workspace folder that is itself a symlink", async () => {
    const { dataDir, dir } = await workspace();
    await symlink(dir, workspaceDir(dataDir, "thread-2"));
    expect(await read(dataDir, "thread-2", "out/report.md")).toBeUndefined();
  });

  it("hands a file out between a running reply's workspace calls, and never during one", async () => {
    const { queue, state, order, ask: answer } = await runningReply();
    const ask = async () => (await answer()).status;
    // the reply runs and no call is under way: the finished file goes out
    expect(await ask()).toBe(200);
    // a write under way: refused, and nothing is read
    const write: { done?: () => void } = {};
    const writing = queue.run(() => new Promise<void>((done) => { write.done = done; }));
    expect(await ask()).toBe(409);
    await vi.waitFor(() => expect(write.done).toBeDefined());
    write.done?.();
    await writing;
    expect(await ask()).toBe(200);
    // a call that starts while a file is going out waits for the read to end
    order.length = 0;
    const goingOut = ask();
    await queue.run(async () => { order.push("call ran"); });
    expect(order).toEqual(["answered 200", "call ran"]);
    expect(await goingOut).toBe(200);
    // a chat being deleted hands out nothing
    state.deleting = true;
    expect(await ask()).toBe(409);
  });

  it("answers two reads asked for at the same moment", async () => {
    const { ask } = await runningReply();
    expect((await Promise.all([ask(), ask()])).map((a) => a.status)).toEqual([200, 200]);
  });

  it("answers a read that arrives the instant another read's bytes went out, while that read still holds the file", async () => {
    const { ask } = await runningReply();
    let next: Promise<Answer> | undefined;
    expect((await ask("out/report.md", () => { next ??= ask(); })).status).toBe(200);
    expect((await next)?.status).toBe(200);
  });

  it("still refuses a read once a call waits, even behind a read", async () => {
    const { queue, ask } = await runningReply();
    const write: { done?: () => void } = {};
    let writing: Promise<void> | undefined;
    let after: Promise<Answer> | undefined;
    await ask("out/report.md", () => {
      writing ??= queue.run(() => new Promise<void>((done) => { write.done = done; }));
      after ??= ask();
    });
    expect((await after)?.status).toBe(409);
    await vi.waitFor(() => expect(write.done).toBeDefined());
    write.done?.();
    await writing;
  });

  it("answers a missing file with the cross-origin header the file goes out with", async () => {
    const { ask } = await runningReply();
    expect((await ask()).headers).toMatchObject(ALLOWED);
    const gone = await ask("out/missing.md");
    expect(gone.status).toBe(404);
    expect(gone.headers).toMatchObject(ALLOWED);
  });

  it("refuses a read during a call with that header too, so the window can tell busy from gone", async () => {
    const { queue, ask } = await runningReply();
    const write: { done?: () => void } = {};
    const writing = queue.run(() => new Promise<void>((done) => { write.done = done; }));
    const busy = await ask();
    expect(busy.status).toBe(409);
    expect(busy.headers).toMatchObject(ALLOWED);
    await vi.waitFor(() => expect(write.done).toBeDefined());
    write.done?.();
    await writing;
  });

  it("serves HTML and SVG as plain text, so they never run as a page", () => {
    expect(servedType("chart.html")).toBe("text/plain; charset=utf-8");
    expect(servedType("logo.svg")).toBe("text/plain; charset=utf-8");
    expect(servedType("photo.PNG")).toBe("image/png");
    expect(servedType("paper.pdf")).toBe("application/pdf");
  });
});
