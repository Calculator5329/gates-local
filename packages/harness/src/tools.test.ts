import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { open, opendir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createTools, type LibraryFs } from "./tools.ts";
import { MAX_IMAGES_PER_TURN } from "./prompt.ts";
import { runLoop } from "./loop.ts";
import type { ModelStream } from "./types.ts";

const processCleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of processCleanups.splice(0)) await cleanup(); });

async function queueAnyImage() { return { jobId: "job-1" }; }
function notes() {
  const docs = mkdtempSync(path.join(tmpdir(), "gl-bare-"));
  writeFileSync(path.join(docs, "expenses.csv"), "rent,900");
  return docs;
}

function isQueryProcess(cmd: string, timeoutMs: number) {
  return cmd.includes("node:sqlite") && cmd.includes(`\0${timeoutMs}\0`);
}

describe("Library tools", () => {
  it("query cleanup matches the complete timer argument", () => {
    expect(isQueryProcess(["node", "-e", "require('node:sqlite')", "1234", "5678", ""].join("\0"), 1234)).toBe(true);
    expect(isQueryProcess(["node", "-e", "require('node:sqlite')", "12345", "5678", ""].join("\0"), 1234)).toBe(false);
  });
  it("reads and lists approved sources with caps, refusing traversal and symlinks", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-tools-"));
    const docs = path.join(root, "docs"); mkdirSync(docs);
    writeFileSync(path.join(docs, "note.txt"), "a".repeat(50000));
    writeFileSync(path.join(root, "private.txt"), "private");
    symlinkSync(path.join(root, "private.txt"), path.join(docs, "escape"));
    const tools = createTools({ sources: [{ id: "docs", label: "Docs", path: docs, kind: "folder" }] });
    expect((await tools.execute({ name: "read", input: { path: "/library/docs" } }, new AbortController().signal)).output).toContain("note.txt");
    expect((await tools.execute({ name: "read", input: { path: "/library/docs/note.txt", limit: 20 } }, new AbortController().signal)).output.length).toBeLessThan(150);
    for (const file of ["/library/docs/escape", "/library/docs/../private.txt", path.join(root, "private.txt")]) await expect(tools.execute({ name: "read", input: { path: file } }, new AbortController().signal)).rejects.toThrow();
    await expect(tools.execute({ name: "note", input: {} }, new AbortController().signal)).rejects.toThrow(/Unknown tool/);
  });
  // chmod 0o000 does not make a file unreadable on Windows.
  it.skipIf(process.platform === "win32")("filesystem failures name the virtual path and never a host path (T2-02)", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-fserr-"));
    const docs = path.join(root, "docs"); mkdirSync(docs);
    writeFileSync(path.join(docs, "note.txt"), "hello");
    writeFileSync(path.join(docs, "locked.txt"), "secret"); chmodSync(path.join(docs, "locked.txt"), 0o000);
    mkdirSync(path.join(docs, "shut")); writeFileSync(path.join(docs, "shut", "x"), "x"); chmodSync(path.join(docs, "shut"), 0o000);
    writeFileSync(path.join(docs, "gone.txt"), "soon gone");
    // Removed after stat resolved it and before open: the race made deterministic.
    const raced: Partial<LibraryFs> = { open: (async (file: string, flags: number) => { if (file.endsWith("gone.txt")) rmSync(file); return open(file, flags); }) as LibraryFs["open"] };
    const tools = createTools({ sources: [{ id: "f", label: "Docs", path: docs, kind: "folder" }], fs: raced });
    const signal = new AbortController().signal;
    try {
      const cases: [string, string][] = [
        ["/library/f/absent", "/library/f/absent: no such file"],
        ["/library/f/note.txt/x", "/library/f/note.txt/x: not a folder"],
        ["/library/f/locked.txt", "/library/f/locked.txt: permission denied"],
        ["/library/f/shut/x", "/library/f/shut/x: permission denied"],
        ["/library/f/gone.txt", "/library/f/gone.txt: no such file"],
        [path.join(docs, "absent"), "/library/f/absent: no such file"],
      ];
      for (const [requested, message] of cases) {
        const error = await tools.execute({ name: "read", input: { path: requested } }, signal).then(() => undefined, (e: unknown) => e as Error);
        expect(error?.message, requested).toBe(message);
        for (const host of [root, process.cwd()]) expect(error?.message).not.toContain(host);
      }
      // Argument and containment errors keep their own messages.
      await expect(tools.execute({ name: "read", input: { path: "/library/nope/x" } }, signal)).rejects.toThrow("Path is outside your Library; use /library/<source id>");
    } finally { chmodSync(path.join(docs, "shut"), 0o700); chmodSync(path.join(docs, "locked.txt"), 0o600); }
  });
  const leavesEverywhere: [string, string][] = [
    ["absolute", "/etc/passwd"],
    ["double slash after the source id", "//etc/passwd"],
    ["parent", "../private.txt"],
    ["nested parent", "sub/../../private.txt"],
    ["backslash parent", "..\\private.txt"],
  ];
  const leavesOnWindows: [string, string][] = [
    ["drive", "C:\\Windows\\system.ini"],
    ["drive with forward slash", "C:/Windows/system.ini"],
    ["drive-relative", "C:system.ini"],
    ["UNC", "\\\\host\\share\\file.txt"],
    ["device", "\\\\?\\C:\\Windows\\system.ini"],
  ];
  describe.each([
    ["linux" as const, leavesEverywhere],
    ["win32" as const, [...leavesEverywhere, ...leavesOnWindows]],
  ])("a path that leaves the source by its text, on %s", (platform, rows) => {
    it.each(rows)("%s gets the missing-file refusal and touches nothing", async (_shape, relative) => {
      const touched: string[] = [];
      const fs = {
        stat: (async (file: string) => { touched.push(`stat ${file}`); throw new Error("touched"); }) as LibraryFs["stat"],
        opendir: (async (file: string) => { touched.push(`opendir ${file}`); throw new Error("touched"); }) as LibraryFs["opendir"],
        open: (async (file: string) => { touched.push(`open ${file}`); throw new Error("touched"); }) as LibraryFs["open"],
      };
      const realpath = async (file: string) => { touched.push(`realpath ${file}`); return file; };
      const tools = createTools({ platform, realpath, fs, sources: [{ id: "f", label: "Docs", path: "/srv/docs", kind: "folder" }] });
      const requested = `/library/f/${relative}`;
      await expect(tools.execute({ name: "read", input: { path: requested } }, new AbortController().signal)).rejects.toThrow(new Error(`${requested}: no such file`));
      expect(touched).toEqual([]);
    });
  });
  describe.skipIf(process.platform === "win32")("a file with a name only Windows would treat as a root, on Linux", () => {
    it.each([
      ["drive-like", "C:notes.txt"],
      ["leading backslash", "\\notes.txt"],
    ])("%s is the person's own file and reads", async (_shape, name) => {
      const docs = mkdtempSync(path.join(tmpdir(), "gl-tools-"));
      writeFileSync(path.join(docs, name), "kept in the Library");
      const tools = createTools({ platform: "linux", sources: [{ id: "f", label: "Docs", path: docs, kind: "folder" }] });
      const read = await tools.execute({ name: "read", input: { path: `/library/f/${name}` } }, new AbortController().signal);
      expect(read.output).toContain("kept in the Library");
    });
  });
  it("Windows ignores trailing dots and spaces, so a dressed-up parent is refused there and is only a name elsewhere", async () => {
    const realpath = vi.fn(async (file: string) => file);
    const sources = [{ id: "f", label: "Docs", path: "/srv/docs", kind: "folder" as const }];
    const signal = new AbortController().signal;
    await expect(createTools({ platform: "win32", realpath, sources }).execute({ name: "read", input: { path: "/library/f/.. /x" } }, signal)).rejects.toThrow(new Error("/library/f/.. /x: no such file"));
    expect(realpath).not.toHaveBeenCalled();
    await expect(createTools({ platform: "linux", realpath, sources, fs: { stat: (async () => { throw Object.assign(new Error("gone"), { code: "ENOENT" }); }) as LibraryFs["stat"] } }).execute({ name: "read", input: { path: "/library/f/.. /x" } }, signal)).rejects.toThrow(new Error("/library/f/.. /x: no such file"));
    expect(realpath).toHaveBeenCalled();
  });
  describe("a path written without /library (a Measure files-sum run, 2026-11-21: three identical refused calls)", () => {
    const signal = new AbortController().signal;
    it("reads <source id>/<file> as /library/<source id>/<file>", async () => {
      const tools = createTools({ platform: "linux", sources: [{ id: "measure-notes", label: "Notes", path: notes(), kind: "folder" }] });
      expect((await tools.execute({ name: "read", input: { path: "measure-notes/expenses.csv" } }, signal)).output).toBe("rent,900");
      expect((await tools.execute({ name: "read", input: { path: "measure-notes" } }, signal)).output).toContain("expenses.csv");
    });
    it("a SQLite id keeps the SQLite answer", async () => {
      const tools = createTools({ platform: "linux", sources: [{ id: "books", kind: "sqlite", path: "live", snapshotPath: "snap", label: "books.db" }] });
      await expect(tools.execute({ name: "read", input: { path: "books/pages" } }, signal)).rejects.toThrow("books is a SQLite source; use shell with sqlite3 /data/books.db");
    });
    it("a bare path that leaves the source is still refused, without touching the disk", async () => {
      const realpath = vi.fn(async (file: string) => file);
      const tools = createTools({ platform: "linux", realpath, sources: [{ id: "f", label: "Docs", path: "/srv/docs", kind: "folder" }] });
      await expect(tools.execute({ name: "read", input: { path: "f/../private.txt" } }, signal)).rejects.toThrow(new Error("/library/f/../private.txt: no such file"));
      expect(realpath).not.toHaveBeenCalled();
    });
    it("a refused path names the exact path to use when one source clearly fits, and keeps the old words otherwise", async () => {
      const tools = createTools({ platform: "linux", sources: [
        { id: "measure-notes", label: "Notes", path: "/srv/notes", kind: "folder" },
        { id: "budget", label: "Budget", path: "/srv/files/budget-2026.csv", kind: "file" },
      ] });
      const cases: [string, string][] = [
        ["/measure-notes/expenses.csv", "Path is outside your Library; use /library/measure-notes/expenses.csv"],
        ["/library/notes/expenses.csv", "Path is outside your Library; use /library/measure-notes/expenses.csv"],
        ["notes/expenses.csv", "Path is outside your Library; use /library/measure-notes/expenses.csv"],
        ["/home/someone/budget-2026.csv", "Path is outside your Library; use /library/budget"],
        ["/measure-notes/../secret.txt", "Path is outside your Library; use /library/<source id>"],
        ["/etc/passwd", "Path is outside your Library; use /library/<source id>"],
        ["/library/nope/x", "Path is outside your Library; use /library/<source id>"],
      ];
      for (const [requested, message] of cases)
        expect(await tools.execute({ name: "read", input: { path: requested } }, signal).then(() => "read", (e: unknown) => (e as Error).message), requested).toBe(message);
    });
  });
  it("a path under a single-file source is refused like a missing file without touching the disk", async () => {
    const realpath = vi.fn(async (file: string) => file);
    const tools = createTools({ realpath, sources: [{ id: "f", label: "Doc", path: "/srv/doc.txt", kind: "file" }] });
    await expect(tools.execute({ name: "read", input: { path: "/library/f/x" } }, new AbortController().signal)).rejects.toThrow(new Error("/library/f/x: no such file"));
    expect(realpath).not.toHaveBeenCalled();
  });
  it("an attached file asked for by its id and then its own name is read, as models given only the id ask", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-attached-"));
    writeFileSync(path.join(root, "att-1"), "month,revenue\n");
    const tools = createTools({ sources: [{ id: "sales-csv", label: "sales.csv", path: path.join(root, "att-1"), kind: "file" }] });
    const read = await tools.execute({ name: "read", input: { path: "/library/sales-csv/sales.csv" } }, new AbortController().signal);
    expect(read.output).toContain("month,revenue");
    await expect(tools.execute({ name: "read", input: { path: "/library/sales-csv/other.csv" } }, new AbortController().signal)).rejects.toThrow(new Error("/library/sales-csv/other.csv: no such file"));
  });
  it("a symlink inside the source that points out is refused in the same words whether or not its target exists", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-link-"));
    const docs = path.join(root, "docs"); mkdirSync(docs);
    writeFileSync(path.join(root, "private.txt"), "private");
    symlinkSync(path.join(root, "private.txt"), path.join(docs, "there"));
    symlinkSync(path.join(root, "absent.txt"), path.join(docs, "absent"));
    symlinkSync(path.join(root, "private.txt", "x"), path.join(docs, "under-a-file"));
    symlinkSync(root, path.join(docs, "up"));
    const tools = createTools({ sources: [{ id: "f", label: "Docs", path: docs, kind: "folder" }] });
    for (const name of ["there", "absent", "under-a-file", "up/private.txt", "up/absent.txt", "up/private.txt/x"])
      await expect(tools.execute({ name: "read", input: { path: `/library/f/${name}` } }, new AbortController().signal), name).rejects.toThrow(new Error(`/library/f/${name}: no such file`));
  });
  describe.skipIf(process.platform === "win32")("a folder swapped for a link out of the source after its path was checked", () => {
    const swapped = () => {
      const root = mkdtempSync(path.join(tmpdir(), "gl-swap-"));
      const docs = path.join(root, "docs"); mkdirSync(path.join(docs, "sub"), { recursive: true });
      const outside = path.join(root, "outside"); mkdirSync(outside);
      writeFileSync(path.join(docs, "sub", "note.txt"), "mine");
      writeFileSync(path.join(outside, "note.txt"), "private");
      const swap = () => { renameSync(path.join(docs, "sub"), path.join(docs, "was")); symlinkSync(outside, path.join(docs, "sub")); };
      const fs: Partial<LibraryFs> = {
        open: (async (file: string, flags: number) => { swap(); return open(file, flags); }) as LibraryFs["open"],
        opendir: (async (file: string) => { if (existsSync(path.join(docs, "was"))) return opendir(file); swap(); return opendir(file); }) as LibraryFs["opendir"],
      };
      return { sources: [{ id: "f", label: "Docs", path: docs, kind: "folder" as const }], fs };
    };
    it.each([
      ["file", "linux", "sub/note.txt"], ["folder", "linux", "sub"],
      ["file", "win32", "sub/note.txt"], ["folder", "win32", "sub"],
    ] as const)("a %s read on %s gives nothing from outside", async (_what, platform, relative) => {
      const { sources, fs } = swapped();
      const read = createTools({ platform, sources, fs }).execute({ name: "read", input: { path: `/library/f/${relative}` } }, new AbortController().signal);
      await expect(read.then(r => r.output)).rejects.toThrow(new Error(`/library/f/${relative}: no such file`));
    });
  });
  it.skipIf(process.platform !== "win32")("on Windows no spelling reads past a source: devices, streams, drives, shares, a junction, a short name", async () => {
    const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "gl-win-read-")));
    const docs = path.join(base, "Library Source"); mkdirSync(docs);
    writeFileSync(path.join(docs, "a.txt"), "inside");
    const secret = path.join(base, "outside secret.txt"); writeFileSync(secret, "SECRET"); writeFileSync(`${secret}:stream`, "SECRET");
    mkdirSync(path.join(base, "Library Source2")); writeFileSync(path.join(base, "Library Source2", "s.txt"), "SECRET");
    const single = path.join(base, "single.txt"); writeFileSync(single, "single"); writeFileSync(`${single}:stream`, "SECRET");
    symlinkSync(base, path.join(docs, "junction"), "junction");
    const short = spawnSync("cmd.exe", ["/d", "/c", `for %I in ("${secret}") do @echo %~sI`], { encoding: "utf8", windowsVerbatimArguments: true }).stdout.trim();
    const name = path.basename(secret);
    const shared = `localhost\\${base[0]}$${secret.slice(2)}`;
    const under = [
      "NUL", "CON", "COM1", "a.txt/NUL", "\\\\.\\NUL", "\\\\.\\PhysicalDrive0", `\\\\?\\${secret}`, `\\\\${shared}`, `//${shared.replaceAll("\\", "/")}`, `${base.slice(0, 2)}${name}`, secret, short,
      `../${name}`, `.. /${name}`, `..  \\${name}:stream`, `${name}:stream`, `junction/${name}`, `junction/${name}:stream`, `junction/${path.basename(short)}`, "junction",
    ];
    const whole = ["NUL", "CON", "\\\\.\\NUL", `\\\\?\\${secret}`, `\\\\${shared}`, secret, short, `${secret}:stream`, `${docs}\\..\\${name}`, `${docs}\\.. \\${name}`, `${docs}2\\s.txt`, `${docs}\\junction\\${name}`, "/library/one/NUL", "/library/one:stream", `${single}:stream`];
    const tools = createTools({ sources: [{ id: "docs", label: "Docs", path: docs, kind: "folder" }, { id: "one", label: "single.txt", path: single, kind: "file" }] });
    const read = (at: string) => tools.execute({ name: "read", input: { path: at } }, new AbortController().signal).then(r => `read: ${r.output}`, (e: Error) => e.message);
    expect(await read("/library/docs/a.txt")).toBe("read: inside");
    expect(await read("/library/one")).toBe("read: single");
    for (const at of [...under.map(n => `/library/docs/${n}`), ...whole]) {
      const said = await read(at);
      expect(said, at).not.toMatch(/^read: /);
      expect(said, at).not.toContain("SECRET");
    }
    rmSync(base, { recursive: true, force: true });
  });
  it("a read that stops at the cap says so: the row names the part read and the total, the model learns the size and where to go on", async () => {
    const docs = mkdtempSync(path.join(tmpdir(), "gl-capped-"));
    writeFileSync(path.join(docs, "big.txt"), "a".repeat(2 * 1024 * 1024));
    const tools = createTools({ sources: [{ id: "docs", label: "library", path: docs, kind: "folder" }] });
    const signal = new AbortController().signal;
    const first = await tools.execute({ name: "read", input: { path: "/library/docs/big.txt" } }, signal);
    expect(first.summary).toBe("Read the first 9 KB of big.txt (2 MB)");
    expect(first.output.endsWith("\n[file capped: bytes 0 to 9000 of 2097152; use offset 9000 to read on, or find to search it]")).toBe(true);
    const next = await tools.execute({ name: "read", input: { path: "/library/docs/big.txt", offset: 9000 } }, signal);
    expect(next.summary).toBe("Read 9 KB of big.txt from 9 KB on (2 MB)");
    expect(next.output).toContain("[file capped: bytes 9000 to 18000 of 2097152; use offset 18000 to read on, ");
  });
  it("a model that follows every offset it is offered gets a big file whole, each byte once", async () => {
    const docs = mkdtempSync(path.join(tmpdir(), "gl-paged-"));
    const whole = Array.from({ length: 2500 }, (_, i) => `ligne ${i} : été, 東京 🚢\n`).join("");
    writeFileSync(path.join(docs, "big.txt"), whole);
    const tools = createTools({ sources: [{ id: "docs", label: "library", path: docs, kind: "folder" }] });
    const got: string[] = [];
    let offset: number | undefined = 0;
    const stream: ModelStream = async function* (messages) {
      const last = messages.at(-1);
      if (last?.role === "tool") {
        const offered = /\n\[file capped: .*use offset (\d+) to read on.*\]$/.exec(last.content);
        got.push(offered ? last.content.slice(0, offered.index) : last.content);
        offset = offered ? Number(offered[1]) : undefined;
      }
      yield offset === undefined ? { type: "complete", content: "Done", calls: [], stopReason: "stop" }
        : { type: "complete", content: "", calls: [{ name: "read", arguments: { path: "/library/docs/big.txt", offset } }], stopReason: "stop" };
    };
    for await (const _ of runLoop({ messages: [], native: true, stream, execute: tools.execute, signal: new AbortController().signal, numCtx: 1_000_000, maxTurns: 60 })) { /* drain */ }
    expect(got.join("")).not.toContain("elided");
    expect(got.join("")).toBe(whole);
  });
  it("a long folder listing stops where the loop would cut it, and says so", async () => {
    const docs = mkdtempSync(path.join(tmpdir(), "gl-many-"));
    for (let i = 0; i < 100; i++) writeFileSync(path.join(docs, `${"n".repeat(196)}-${i}`), "");
    const { output } = await createTools({ sources: [{ id: "docs", label: "library", path: docs, kind: "folder" }] }).execute({ name: "read", input: { path: "/library/docs" } }, new AbortController().signal);
    expect(output.length).toBeLessThan(10_000);
    const names = new Set<string>();
    let page = output;
    for (let i = 0; i < 4; i++) {
      const next = /\n\[listing capped; use offset (\d+) to list more\]$/.exec(page);
      for (const name of page.slice(0, next?.index).split("\n")) names.add(name);
      if (!next) break;
      page = (await createTools({ sources: [{ id: "docs", label: "library", path: docs, kind: "folder" }] }).execute({ name: "read", input: { path: "/library/docs", offset: Number(next[1]) } }, new AbortController().signal)).output;
    }
    expect([...names].sort()).toEqual(readdirSync(docs).sort());
  });
  describe("find in a file", () => {
    const signal = new AbortController().signal;
    const finding = (text: string | Buffer) => {
      const docs = mkdtempSync(path.join(tmpdir(), "gl-find-"));
      writeFileSync(path.join(docs, "big.txt"), text);
      const tools = createTools({ sources: [{ id: "docs", label: "library", path: docs, kind: "folder" }] });
      return (input: Record<string, unknown>) => tools.execute({ name: "read", input: { path: "/library/docs/big.txt", ...input } }, signal);
    };
    it("gives the lines holding the text, each after the byte offset a read can start from", async () => {
      const filler = "une journée ordinaire\n".repeat(60_000);
      const read = finding(`First ÉTÉ line\r\n${filler}the last été is here\n`);
      const found = await read({ find: "Été" });
      const at = Buffer.byteLength(`First ÉTÉ line\r\n${filler}`);
      expect(found).toEqual({ output: `0: First ÉTÉ line\n${at}: the last été is here`, summary: "Found 2 lines in big.txt" });
      expect((await read({ offset: at })).output).toBe("the last été is here\n");
    });
    it("shows the part of a very long line around each match, wherever the match falls in the pieces read", async () => {
      const text = `${"x".repeat(256 * 1024 - 3)}Needle${"y".repeat(300_000)}needle`;
      const found = await finding(text)({ find: "needle" });
      expect(found.summary).toBe("Found 2 lines in big.txt");
      expect(found.output.length).toBeLessThan(2000);
      expect(found.output.match(/needle/gi)).toHaveLength(2);
      expect((await finding(text)({ offset: Number(found.output.split(":")[0]), limit: 500 })).output).toContain("Needle");
    });
    it("shows a whole short line even when the match starts in the next search window", async () => {
      const at = 256 * 1024 - 8192;
      const read = finding("x".repeat(at - 11) + "\nanswer=42 needle\n" + "x".repeat(9000));
      expect((await read({ find: "needle" })).output).toBe(`${at - 10}: answer=42 needle`);
    });
    it("a match across the end of a preview can be found on the next page", async () => {
      const read = finding("needle" + "x".repeat(299) + "needle=42");
      const { output } = await read({ find: "needle", limit: 1 });
      const next = /use the same find with offset (\d+)/.exec(output);
      expect(next).not.toBeNull();
      expect((await read({ find: "needle", offset: Number(next![1]) })).output).toContain("needle=42");
    });
    it("keeps searching after a short read from the file", async () => {
      const docs = notes();
      writeFileSync(path.join(docs, "big.txt"), "x".repeat(6000) + "needle");
      const short: LibraryFs["open"] = async (...args) => {
        const file = await open(...args);
        const read = file.read.bind(file);
        file.read = ((buffer: Buffer, at: number, length: number, pos: number) =>
          read(buffer, at, Math.min(4096, length), pos)) as typeof file.read;
        return file;
      };
      const tools = createTools({ sources: [{ id: "docs", label: "Docs", path: docs, kind: "folder" }], fs: { open: short } });
      expect((await tools.execute({ name: "read", input: { path: "/library/docs/big.txt", find: "needle" } }, signal)).output).toContain("needle");
    });
    it("a small byte limit grows only to fit the first character", async () => {
      for (const first of ["a", "é", "京", "🚢"]) {
        const { output } = await finding(first + "bcdef")({ limit: 1 });
        expect(output.split("\n")[0]).toBe(first);
        expect(output).toContain(`use offset ${Buffer.byteLength(first)} to read on`);
      }
    });
    it("stops at the cap with the offset that finds the rest, and never misses or repeats a line", async () => {
      const read = finding(Array.from({ length: 900 }, (_, i) => `row ${i} total\n`).join(""));
      const rows: string[] = [];
      for (let offset: number | undefined = 0; offset !== undefined;) {
        const { output } = await read({ find: "total", offset });
        expect(output.length).toBeLessThan(10_000);
        rows.push(...Array.from(output.matchAll(/^\d+: (row \d+ total)$/gm), m => m[1]!));
        const more = /\[more lines hold it; use the same find with offset (\d+)\]$/.exec(output)?.[1];
        offset = more === undefined ? undefined : Number(more);
      }
      expect(rows).toEqual(Array.from({ length: 900 }, (_, i) => `row ${i} total`));
    });
    it("keeps offsets true in a file that is not UTF-8, takes marks literally, and says when nothing holds the text", async () => {
      const read = finding(Buffer.from("caf\xe9 caf\xe9\nprice (a+b)\n", "latin1"));
      expect((await read({ find: "(A+B)" })).output).toBe("10: price (a+b)");
      expect(await read({ find: "a.b" })).toEqual({ output: "No line of big.txt holds that text.", summary: "Found nothing in big.txt" });
      expect((await read({ find: "" })).output).toContain("price");
      await expect(createTools({ sources: [{ id: "docs", label: "library", path: notes(), kind: "folder" }] }).execute({ name: "read", input: { path: "/library/docs", find: "rent" } }, signal))
        .rejects.toThrow("find searches one file; give the path of a file");
    });
  });
  it("a whole read from a Library folder is named by the file, not the folder's label", async () => {
    const docs = mkdtempSync(path.join(tmpdir(), "gl-named-"));
    writeFileSync(path.join(docs, "handbook.md"), "23 days");
    const tools = createTools({ sources: [{ id: "docs", label: "library", path: docs, kind: "folder" }] });
    expect(await tools.execute({ name: "read", input: { path: "/library/docs/handbook.md" } }, new AbortController().signal)).toEqual({ output: "23 days", summary: "Read handbook.md" });
  });
  it("accepts a source whose native realpath differs only in case (Windows)", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-case-"));
    const docs = path.join(root, "docs"); mkdirSync(docs);
    writeFileSync(path.join(docs, "note.txt"), "hello");
    // The registry stored one spelling; the OS's realpath answers with another, as Windows does.
    const stored = docs.toUpperCase();
    const realpath = async (file: string) => file.toLowerCase().startsWith(stored.toLowerCase()) ? docs + file.slice(stored.length) : file;
    const tools = createTools({ platform: "win32", realpath, sources: [{ id: "docs", label: "Docs", path: stored, kind: "folder" }] });
    expect((await tools.execute({ name: "read", input: { path: "/library/docs/note.txt" } }, new AbortController().signal)).output).toBe("hello");
  });
  it("offers the image tool only when the turn asked for it and generation is wired, and it queues rather than makes", async () => {
    const queueImage = vi.fn(async (_prompt: string, _signal: AbortSignal) => ({ jobId: "job-7" }));
    const signal = new AbortController().signal;
    const on = createTools({ sources: [], queueImage, image: true });
    expect(on.definitions.map(t => t.function.name)).toContain("image");
    const result = await on.execute({ name: "image", input: { prompts: ["cat"] } }, signal);
    // The model reads that the picture is not made yet, so it cannot claim it is.
    expect(result).toEqual({ output: expect.stringMatching(/^Queued image job job-7\..*not made yet/), summary: "Queued an image" });
    expect(queueImage).toHaveBeenCalledWith("cat", signal);
    // One job per prompt, in order; every call this turn counts toward one limit, and the result says
    // how many went and why the rest did not: never a silent cap.
    const many = await on.execute({ name: "image", input: { prompts: Array.from({ length: MAX_IMAGES_PER_TURN }, (_, i) => `p${i}`) } }, signal);
    expect(queueImage.mock.calls.slice(1).map(([prompt]) => prompt)).toEqual(Array.from({ length: MAX_IMAGES_PER_TURN - 1 }, (_, i) => `p${i}`));
    expect(many.output).toContain(`Not queued: 1 more, because one message makes at most ${MAX_IMAGES_PER_TURN} images.`);
    expect(many.summary).toBe(`Queued ${MAX_IMAGES_PER_TURN - 1} images`);
    await expect(on.execute({ name: "image", input: { prompts: ["one more"] } }, signal)).rejects.toThrow(/Queued no images\. Not queued: 1 more/);
    queueImage.mockClear();
    for (const off of [createTools({ sources: [], queueImage }), createTools({ sources: [], image: true })]) {
      expect(off.definitions.map(t => t.function.name)).not.toContain("image");
      await expect(off.execute({ name: "image", input: { prompts: ["cat"] } }, signal)).rejects.toThrow(TypeError);
    }
    expect(queueImage).not.toHaveBeenCalled();
  });
  it("stops a runaway query at its timer while the event loop keeps running", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-sql-slow-"));
    const snapshotPath = path.join(root, "slow.db");
    const db = new DatabaseSync(snapshotPath); db.exec("CREATE TABLE t(n)"); db.close();
    const tools = createTools({ platform: "win32", sqlTimeoutMs: 1500, sources: [{ id: "slow", kind: "sqlite", path: "live", snapshotPath, label: "slow.db" }] });
    const ticks = [performance.now()];
    const interval = setInterval(() => { ticks.push(performance.now()); }, 50);
    try {
      await expect(tools.execute({ name: "sql", input: { source: "slow", query: "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT count(*) FROM c" } }, new AbortController().signal))
        .rejects.toThrow("The query ran longer than 1.5 s and was stopped.");
    } finally { clearInterval(interval); }
    ticks.push(performance.now());
    const longestGap = Math.max(...ticks.slice(1).map((at, i) => at - ticks[i]!));
    expect(longestGap, "the query must not block the event loop for most of its timer").toBeLessThan(500);
  });
  it("a query child does not outlive a parent that dies mid-query", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-sql-orphan-"));
    const snapshotPath = path.join(root, "slow.db");
    const db = new DatabaseSync(snapshotPath); db.exec("CREATE TABLE t(n)"); db.close();
    // The unique timer identifies this query. Its own watchdog must not be
    // what ends it during the test's 10-second wait for parent-death cleanup.
    const timeoutMs = 60_000 + process.pid;
    const sql = new URL("./sql.ts", import.meta.url).href;
    const parent = spawn(process.execPath, ["--input-type=module", "-e",
      `import { runSnapshotQuery } from ${JSON.stringify(sql)}; runSnapshotQuery({ file: ${JSON.stringify(snapshotPath)}, query: "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c) SELECT count(*) FROM c", limit: 1, signal: new AbortController().signal, timeoutMs: ${timeoutMs} }).catch(() => {});`], { stdio: "ignore" });
    const exited = once(parent, "exit");
    // Linux: /proc. Windows has none: one CIM query for the same command line.
    // (On Windows libuv's kill-on-close job for spawned children also ends it.)
    const children = () => process.platform === "win32"
      ? execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*node:sqlite*' -and $_.CommandLine -like '* ${timeoutMs} ${parent.pid}' } | ForEach-Object { $_.ProcessId }`],
      { encoding: "utf8", windowsHide: true }).split(/\r?\n/).filter(Boolean)
      : readdirSync("/proc").filter(pid => /^\d+$/.test(pid)).filter(pid => {
        try { return isQueryProcess(readFileSync(`/proc/${pid}/cmdline`, "utf8"), timeoutMs); } catch { return false; }
      });
    let cleaned = false;
    const cleanup = async () => {
      if (cleaned) return;
      cleaned = true;
      if (parent.exitCode === null && parent.signalCode === null) parent.kill("SIGKILL");
      const remaining = children();
      for (const pid of remaining) {
        try { process.kill(Number(pid), "SIGKILL"); } catch { /* The query already ended. */ }
      }
      await exited;
    };
    processCleanups.push(cleanup);
    try {
      await vi.waitFor(() => expect(children(), "query child readiness").toHaveLength(1), { timeout: 10_000 });
      parent.kill("SIGKILL");
      await exited;
      await vi.waitFor(() => expect(children(), "query child to exit after parent death").toEqual([]), { timeout: 10_000 });
    } finally {
      await cleanup();
    }
  });
  it("says 10 s by default", async () => {
    const tools = createTools({ platform: "win32", sources: [] });
    expect(tools.definitions.map(t => t.function.name)).toEqual(["read", "sql"]);
    const { SQL_TIMEOUT_MS } = await import("./sql.ts");
    expect(SQL_TIMEOUT_MS).toBe(10000);
  });
  it("uses read-only sql on injected Windows and never offers shell", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "gl-sql-"));
    const snapshotPath = path.join(root, "finances.db");
    const db = new DatabaseSync(snapshotPath); db.exec("CREATE TABLE money (n); INSERT INTO money VALUES (12)"); db.close();
    const tools = createTools({ platform: "win32", sources: [{ id: "finances", kind: "sqlite", path: "never-open-this-live-db", snapshotPath, label: "finances.db" }] });
    expect(tools.definitions.map(t => t.function.name)).toEqual(["read", "sql"]);
    const signal = new AbortController().signal;
    expect(await tools.execute({ name: "sql", input: { source: "finances", query: "SELECT * FROM money" } }, signal)).toMatchObject({ output: expect.stringContaining("12"), summary: "Read 1 row from finances.db" });
    const copy = path.join(root, "copy.db");
    for (const query of ["WITH c AS (SELECT 1) DELETE FROM money", "PRAGMA user_version=7", "ATTACH DATABASE ':memory:' AS other", "PRAGMA query_only=OFF", "SELECT 1; DELETE FROM money", `VACUUM INTO '${copy}'`, `SELECT 1; VACUUM INTO '${copy}'`])
      await expect(tools.execute({ name: "sql", input: { source: "finances", query } }, signal)).rejects.toThrow();
    expect(existsSync(copy)).toBe(false);
    await expect(tools.execute({ name: "shell", input: { command: "whoami" } }, signal)).rejects.toThrow(/Windows/);
  });
  it("takes the SQLite source by id, file name or /data path on Windows, and says which ids exist when it is wrong", async () => {
    // A Windows model first tried source "books.db" and read /library/books ten times (Windows test, 2026-11-07).
    const root = mkdtempSync(path.join(tmpdir(), "gl-sql-names-"));
    const snapshotPath = path.join(root, "books.db");
    const db = new DatabaseSync(snapshotPath); db.exec("CREATE TABLE pages (n); INSERT INTO pages VALUES (691)"); db.close();
    const tools = createTools({ platform: "win32", sources: [{ id: "books", kind: "sqlite", path: "live", snapshotPath, label: "books.db" }] });
    const signal = new AbortController().signal;
    for (const source of ["books", "books.db", "/data/books.db"])
      expect(await tools.execute({ name: "sql", input: { source, query: "SELECT n FROM pages" } }, signal)).toMatchObject({ output: expect.stringContaining("691") });
    await expect(tools.execute({ name: "sql", input: { source: "other", query: "SELECT 1" } }, signal)).rejects.toThrow('SQLite snapshot was not found in your Library; use source "books"');
    await expect(tools.execute({ name: "read", input: { path: "/library/books" } }, signal)).rejects.toThrow('books is a SQLite source; use sql with source "books"');
  });
  it("points a read of a SQLite source at sqlite3 on Linux", async () => {
    const tools = createTools({ platform: "linux", sources: [{ id: "books", kind: "sqlite", path: "live", snapshotPath: "snap", label: "books.db" }] });
    await expect(tools.execute({ name: "read", input: { path: "/library/books" } }, new AbortController().signal)).rejects.toThrow("books is a SQLite source; use shell with sqlite3 /data/books.db");
  });
  it("the only tools ever offered to a model are read, sql, shell and image, whatever the machine or turn", () => {
    const offered = new Set<string>();
    for (const platform of ["linux", "win32", "darwin"] as const)
      for (const image of [false, true])
        for (const shell of [undefined, false])
          for (const t of createTools({ sources: [], platform, queueImage: queueAnyImage, image, ...(shell === undefined ? {} : { shell }) }).definitions) offered.add(t.function.name);
    expect([...offered].toSorted()).toEqual(["image", "read", "shell", "sql"]);
  });
});
