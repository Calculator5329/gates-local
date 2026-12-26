import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTools } from "./tools.ts";
import { fileKind, workspaceParts, type WorkspaceLimits } from "./workspace.ts";

const made: string[] = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

/** A workspace and a folder beside it that stands for everything outside, with one file the model must never change. */
function setup(limits?: WorkspaceLimits) {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "gl-ws-")));
  made.push(base);
  const ws = path.join(base, "ws"); mkdirSync(ws);
  const outside = path.join(base, "outside"); mkdirSync(outside);
  const secret = path.join(outside, "secret.txt"); writeFileSync(secret, "keep me\n");
  const tools = createTools({ sources: [], workspace: ws, ...(limits ? { workspaceLimits: limits } : {}) });
  const run = (name: string, input: Record<string, unknown>) => tools.execute({ name, input }, new AbortController().signal);
  const refused = (name: string, input: Record<string, unknown>) => run(name, input).then(() => "ran", (e: Error) => e.message);
  const outsideUntouched = () => {
    expect(readFileSync(secret, "utf8")).toBe("keep me\n");
    expect(readdirSync(outside)).toEqual(["secret.txt"]);
  };
  return { base, ws, outside, secret, tools, run, refused, outsideUntouched };
}

const names = (deps: Parameters<typeof createTools>[0]) => createTools(deps).definitions.map(d => d.function.name);
describe("write and edit in the chat workspace", () => {
  it("are offered only with a workspace, on Windows too", () => {
    expect(names({ sources: [], platform: "linux" })).not.toContain("write");
    expect(names({ sources: [], platform: "linux", workspace: "/w" })).toEqual(expect.arrayContaining(["write", "edit", "shell"]));
    expect(names({ sources: [], platform: "win32", workspace: "C:\\w" })).toEqual(expect.arrayContaining(["write", "edit", "sql"]));
  });
  it("reads back a file it wrote by its relative or mounted name, with the same offset and search", async () => {
    const t = setup();
    await t.run("write", { path: "notes/day.txt", content: "plan\nmeet at noon" });
    expect((await t.run("read", { path: "notes/day.txt", offset: 5 })).output).toBe("meet at noon");
    expect((await t.run("read", { path: "/workspace/notes/day.txt", find: "meet" })).output).toContain("meet at noon");
    expect(await t.refused("read", { path: "/workspace/../outside/secret.txt" })).toContain("outside the workspace");
  });
  it("write makes folders on its way and fills the step's file; edit replaces the one match", async () => {
    const t = setup();
    const wrote = await t.run("write", { path: "site/index.html", content: "<p>hi</p>\n" });
    expect(wrote.file).toEqual({ path: "site/index.html", bytes: 10, kind: "html" });
    expect(readFileSync(path.join(t.ws, "site", "index.html"), "utf8")).toBe("<p>hi</p>\n");
    const edited = await t.run("edit", { path: "/workspace/site/index.html", old: "hi", new: "hello" });
    expect(edited.file).toEqual({ path: "site/index.html", bytes: 13, kind: "html" });
    expect(readFileSync(path.join(t.ws, "site", "index.html"), "utf8")).toBe("<p>hello</p>\n");
  });
  it("write refuses a name past the system's limit as too long, not as a file that could not be read", async () => {
    const t = setup();
    const name = `${"n".repeat(300)}.md`;
    expect(await t.refused("write", { path: name, content: "x" })).toBe(`${name}: the name is too long`);
    expect(readdirSync(t.ws)).toEqual([]);
  });
  it("edit takes a fenced old block whose last newline the file lacks, and refuses a missing or repeated match", async () => {
    const t = setup();
    await t.run("write", { path: "a.py", content: "x = 1\nx = 1\ny = 2" });
    await t.run("edit", { path: "a.py", old: "y = 2\n", new: "y = 3\n" });
    expect(readFileSync(path.join(t.ws, "a.py"), "utf8")).toBe("x = 1\nx = 1\ny = 3");
    expect(await t.refused("edit", { path: "a.py", old: "x = 1", new: "x = 2" })).toBe("a.py: old text found 2 times; include more lines so it is found once");
    expect(await t.refused("edit", { path: "a.py", old: "z", new: "q" })).toBe("a.py: old text not found; copy it exactly from the file");
    expect(await t.refused("edit", { path: "b.py", old: "z", new: "q" })).toBe("b.py: no such file; use write to make it");
  });
  it("refuses by its text a name Windows cannot keep, and only on Windows", () => {
    const refused = ["plan:v2.md", "what?.md", "a|b.txt", "a*b", "<x>", 'say "hi".md', "a\u0001b", "notes.", "notes ", "trail/x. ", "end./a.md", "NUL", "con", "sub/COM1", "lpt9/a.md", "AUX", "PRN", "CONIN$", "COM²"];
    for (const name of refused) {
      const part = name.split("/").find(p => !["trail", "sub", "a.md"].includes(p))!;
      expect(() => workspaceParts(name, "win32"), name).toThrow(`${name}: Windows cannot keep the name "${part}"; pick one without`);
      expect(workspaceParts(name, "linux").join("/")).toBe(name);
    }
    expect(() => workspaceParts("n".repeat(256), "win32")).toThrow(/: the name is too long$/);
    for (const name of ["aux.md", "nul.txt", "com1.log", "console.md", "COM10", ".env", "a b/c d.md", "é.md", "n".repeat(255)]) expect(workspaceParts(name, "win32").join("/")).toBe(name);
  });
  it.skipIf(process.platform !== "win32")("on Windows every name write takes is on disk under that name and another program can open it", async () => {
    const t = setup();
    const opens = (name: string) => execFileSync("cmd.exe", ["/d", "/c", "type", path.join(t.ws, name)], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    for (const name of ["plan:v2.md", "notes.", "notes ", "NUL", "what?.md"]) expect(await t.refused("write", { path: name, content: "x" }), name).toMatch(/Windows cannot keep the name/);
    expect(readdirSync(t.ws)).toEqual([]);
    for (const name of ["aux.md", "nul.txt", "plan-v2.md"]) {
      await t.run("write", { path: name, content: name });
      expect(readdirSync(t.ws)).toContain(name);
      expect(opens(name)).toBe(name);
    }
  });
  it.skipIf(process.platform === "win32")("keeps a replaced file's mode, so a script stays runnable (POSIX: Windows has no run permission)", async () => {
    const t = setup();
    writeFileSync(path.join(t.ws, "run.sh"), "echo a\n", { mode: 0o755 });
    await t.run("write", { path: "run.sh", content: "echo b\n" });
    expect(statSync(path.join(t.ws, "run.sh")).mode & 0o777).toBe(0o755);
  });
  it("names kinds from the extension", () => {
    expect(["a.md", "b.PY", "c.pdf", "d.png", "e", "f.txt"].map(fileKind)).toEqual(["markdown", "code", "pdf", "image", "other", "text"]);
  });
});

describe("write and edit never reach outside the workspace", () => {
  it("refuse .. and absolute paths by their text", async () => {
    const t = setup();
    for (const requested of ["../outside/pwned.txt", "a/../../outside/pwned.txt", path.join(t.outside, "pwned.txt"), "/etc/pwned", ".."]) {
      expect(await t.refused("write", { path: requested, content: "x" }), requested).toMatch(/outside the workspace|names the workspace/);
      expect(await t.refused("edit", { path: requested, old: "keep", new: "x" }), requested).toMatch(/outside the workspace|names the workspace/);
    }
    expect(() => workspaceParts("C:\\Users\\x", "win32")).toThrow(/outside the workspace/);
    expect(() => workspaceParts("a\\..\\..\\x", "win32")).toThrow(/outside the workspace/);
    expect(() => workspaceParts("ok\0.txt", "linux")).toThrow(/NUL/);
    t.outsideUntouched();
    expect(existsSync(path.join(t.base, "pwned.txt"))).toBe(false);
  });
  it.skipIf(process.platform === "win32")("refuse a symlink in the workspace that points outside, as a file or as a folder on the way", async () => {
    const t = setup();
    symlinkSync(t.secret, path.join(t.ws, "link.txt"));
    symlinkSync(t.outside, path.join(t.ws, "out"));
    expect(await t.refused("read", { path: "link.txt" })).toContain("is a link");
    expect(await t.refused("read", { path: "/workspace/out/secret.txt" })).toContain("is a link");
    expect(await t.refused("write", { path: "link.txt", content: "pwned" })).toBe("link.txt: is a link; write and edit never follow links");
    expect(await t.refused("edit", { path: "link.txt", old: "keep", new: "pwned" })).toBe("link.txt: is a link; write and edit never follow links");
    expect(await t.refused("write", { path: "out/new.txt", content: "pwned" })).toBe("out: is a link; write and edit never follow links");
    expect(await t.refused("edit", { path: "out/secret.txt", old: "keep", new: "pwned" })).toBe("out: is a link; write and edit never follow links");
    expect(await t.refused("write", { path: "out/deeper/new.txt", content: "pwned" })).toBe("out: is a link; write and edit never follow links");
    t.outsideUntouched();
  });
  it.skipIf(process.platform === "win32")("refuse a file with a hard link to a file outside", async () => {
    const t = setup();
    linkSync(t.secret, path.join(t.ws, "hard.txt"));
    expect(await t.refused("read", { path: "hard.txt" })).toContain("another hard link");
    expect(await t.refused("write", { path: "hard.txt", content: "pwned" })).toBe("hard.txt: has another hard link; copy it with the shell first");
    expect(await t.refused("edit", { path: "hard.txt", old: "keep", new: "pwned" })).toBe("hard.txt: has another hard link; copy it with the shell first");
    t.outsideUntouched();
  });
  it.skipIf(process.platform !== "win32")("on Windows no spelling of a path outside reaches it: devices, streams, drives, shares, a junction", async () => {
    const t = setup();
    symlinkSync(t.outside, path.join(t.ws, "junction"), "junction");
    writeFileSync(path.join(t.ws, "own.txt"), "keep");
    const drive = path.parse(t.secret).root.slice(0, 2);
    const requested = [
      "NUL", "CON", "COM1", "own.txt/NUL", "\\\\.\\NUL", "\\\\.\\PhysicalDrive0", `\\\\?\\${t.secret}`, `//?/${t.secret}`, `\\\\localhost\\${drive[0]}$${t.secret.slice(2)}`,
      `${drive}secret.txt`, t.secret, `${t.secret}:stream`, "../outside/secret.txt", "..\\outside\\secret.txt", ".. /outside/secret.txt", "..  \\outside\\secret.txt:stream",
      "junction/secret.txt", "junction/secret.txt:stream", "junction/new.txt", "own.txt:hidden",
    ];
    for (const at of requested) {
      expect(await t.refused("write", { path: at, content: "pwned" }), at).not.toBe("ran");
      expect(await t.refused("edit", { path: at, old: "keep", new: "pwned" }), at).not.toBe("ran");
    }
    t.outsideUntouched();
    expect(readdirSync(t.ws).toSorted()).toEqual(["junction", "own.txt"]);
    expect(readFileSync(path.join(t.ws, "own.txt"), "utf8")).toBe("keep");
    const streams = execFileSync("cmd.exe", ["/d", "/c", "dir", "/r", t.outside], { encoding: "utf8" });
    expect(streams).not.toContain(":$DATA");
  });
  it("refuse a write that would pass the size cap, counting what the write replaces", async () => {
    const t = setup({ bytes: 64 * 1024, entries: 5 });
    await t.run("write", { path: "a.txt", content: "a".repeat(40_000) });
    expect(await t.refused("write", { path: "b.txt", content: "b".repeat(40_000) })).toBe("b.txt: not written; the workspace would hold 79 KB, past its 64 KB cap. Remove files with the shell first.");
    expect(existsSync(path.join(t.ws, "b.txt"))).toBe(false);
    await t.run("write", { path: "a.txt", content: `${"a".repeat(59_999)}z` });
    expect(await t.refused("edit", { path: "a.txt", old: "z", new: "z".repeat(10_000) })).toMatch(/past its 64 KB cap/);
    for (const name of ["c", "d", "e", "f"]) await t.run("write", { path: name, content: "" });
    expect(await t.refused("write", { path: "g", content: "" })).toBe("g: not written; the workspace holds 5 files and folders, its cap is 5.");
  });
  // why: a name that is not UTF-8 once came back mangled from the listing, so its file went uncounted.
  it.skipIf(process.platform !== "linux")("count a file whose name is not UTF-8 against the cap, for write and for edit", async () => {
    const t = setup({ bytes: 64 * 1024, entries: 100 });
    writeFileSync(Buffer.concat([Buffer.from(`${t.ws}/bad`), Buffer.from([0xff])]), "x".repeat(50_000));
    await t.run("write", { path: "a.txt", content: "a" });
    expect(await t.refused("write", { path: "b.txt", content: "b".repeat(20_000) })).toMatch(/^b\.txt: not written; the workspace would hold \d+ KB, past its 64 KB cap/);
    expect(await t.refused("edit", { path: "a.txt", old: "a", new: "a".repeat(20_000) })).toMatch(/past its 64 KB cap/);
  });
});
