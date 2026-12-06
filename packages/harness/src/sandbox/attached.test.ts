import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { probeSandbox } from "./index.ts";
import { createTools } from "../tools.ts";
import type { LibraryEntry } from "../types.ts";

const made: string[] = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });
// why: an attachment's stored copy is named by an id, never by the name the person gave it
function setup(files: Record<string, string>) {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "gl-attached-")));
  made.push(base);
  const ws = path.join(base, "ws"); mkdirSync(ws);
  const store = path.join(base, "files"); mkdirSync(store);
  const sources: LibraryEntry[] = Object.entries(files).map(([name, body], i) => {
    const copy = path.join(store, `att-${i}`);
    writeFileSync(copy, body);
    return { id: `file-${i}`, kind: "file", label: name, path: copy, attached: { name, path: copy } };
  });
  return { ws, sources, copy: (i: number) => readFileSync(sources[i]!.path, "utf8") };
}
const tools = (t: { ws: string; sources: LibraryEntry[] }) => createTools({ sources: t.sources, workspace: t.ws });
const shell = (t: { ws: string; sources: LibraryEntry[] }, command: string) =>
  tools(t).execute({ name: "shell", input: { command } }, new AbortController().signal);
const outcome = (pending: Promise<{ output: string }>) => pending.then(r => `ran: ${r.output}`, (e: Error) => e.message);

const probe = await probeSandbox();
const mustRun = process.platform === "linux" && process.env["GATES_LOCAL_REQUIRE_HOST_TOOLS"] === "1";
const bwrapAbsent = !mustRun && (process.platform !== "linux" || (!probe.available && /bubblewrap|cannot create its sandbox/.test(probe.reason)));
describe.skipIf(bwrapAbsent)("a file attached to the chat, in the shell's workspace", () => {
  it("a shell command reads an attached file by its own name", async () => {
    const t = setup({ "sales.csv": "month,revenue\nJan,1200\n" });
    const result = await shell(t, "cat sales.csv; python3 -c \"print(open('/workspace/sales.csv').read().count('Jan'))\"");
    expect(result.output).toBe("month,revenue\nJan,1200\n1\n");
  });

  it("a write to that name does not alter the attachment, and says why", async () => {
    const t = setup({ "sales.csv": "month,revenue\n" });
    expect(await outcome(shell(t, "echo changed > sales.csv"))).toMatch(/Read-only file system/);
    expect(await outcome(shell(t, "rm -f sales.csv; mv /tmp/x sales.csv 2>/dev/null; echo gone > sales.csv"))).toMatch(/Read-only file system|busy/);
    await expect(tools(t).execute({ name: "write", input: { path: "sales.csv", content: "changed" } }, new AbortController().signal)).rejects.toThrow(/attached.*read-only/);
    await expect(tools(t).execute({ name: "edit", input: { path: "/workspace/sales.csv", old: "month", new: "x" } }, new AbortController().signal)).rejects.toThrow(/attached.*read-only/);
    expect(t.copy(0)).toBe("month,revenue\n");
    expect(readdirSync(t.ws)).toEqual([]);
  });

  it("an untouched attachment yields no card, and leaves nothing in the workspace", async () => {
    const t = setup({ "sales.csv": "month,revenue\n" });
    const result = await shell(t, "wc -l sales.csv > count.txt");
    expect((result.files ?? []).map(f => f.path)).toEqual(["count.txt"]);
    expect(readdirSync(t.ws)).toEqual(["count.txt"]);
    expect(result.output).toBe("");
  });

  it("two attachments with one name both stay reachable, under the names the app gave them", async () => {
    const t = setup({ "sales.csv": "first\n", "sales-2.csv": "second\n" });
    expect((await shell(t, "cat sales.csv sales-2.csv")).output).toBe("first\nsecond\n");
  });
});
