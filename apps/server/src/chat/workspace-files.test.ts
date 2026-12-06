import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openWorkspaceFile, servedType, workspaceDir } from "./workspace-files.ts";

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

  it("serves HTML and SVG as plain text, so they never run as a page", () => {
    expect(servedType("chart.html")).toBe("text/plain; charset=utf-8");
    expect(servedType("logo.svg")).toBe("text/plain; charset=utf-8");
    expect(servedType("photo.PNG")).toBe("image/png");
    expect(servedType("paper.pdf")).toBe("application/pdf");
  });
});
