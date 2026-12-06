import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { probeSandbox, runSandbox } from "./index.ts";
import type { ShelfMounts } from "./shelves.ts";

const made: string[] = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

// A shelf on disk the way the app's store lays it out: a runtime folder whose python execs the
// machine's, and one wheel folder holding an importable package.
function shelf() {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "gl-shelves-")));
  made.push(base);
  const runtime = path.join(base, "python");
  mkdirSync(path.join(runtime, "bin"), { recursive: true });
  writeFileSync(path.join(runtime, "bin", "python3.13"), "#!/usr/bin/bash\nexec /usr/bin/python3 \"$@\"\n", { mode: 0o755 });
  const wheel = path.join(base, "wheels", "demo-1.0");
  mkdirSync(path.join(wheel, "demo"), { recursive: true });
  writeFileSync(path.join(wheel, "demo", "__init__.py"), "VALUE = 7\n");
  const ws = path.join(base, "ws");
  mkdirSync(ws);
  const mounts: ShelfMounts = {
    python: { root: runtime, exe: "bin/python3.13", version: "3.13.0" },
    wheels: [{ name: "demo", dir: wheel }], modules: [], bins: [], scripts: [],
    catalog: [{ language: "python", name: "demo", on: true, shelf: "Starter" }],
    shelves: [{ label: "Starter", python: ["demo"], node: [] }],
  };
  return { wheel, ws, mounts };
}

const probe = await probeSandbox();
const mustRun = process.platform === "linux" && process.env["GATES_LOCAL_REQUIRE_HOST_TOOLS"] === "1";
const absent = !mustRun && (process.platform !== "linux" || !existsSync("/usr/bin/python3")
  || (!probe.available && /bubblewrap|cannot create its sandbox/.test(probe.reason)));

describe.skipIf(absent)("the shell with a shelf switched on", () => {
  it("imports from the shelf with the app's python", async () => {
    const { ws, mounts } = shelf();
    const out = await runSandbox({ command: "command -v python3; python3 -c 'import demo; print(demo.VALUE)'", sources: [], workspace: ws, shelves: mounts });
    expect(out).toContain("/opt/gates/bin/python3");
    expect(out).toContain("7");
  });

  it("cannot write a shelf, and the files behind it stay as they were", async () => {
    const { wheel, ws, mounts } = shelf();
    const out = await runSandbox({
      command: "echo 'VALUE = 0' > /opt/gates/py/demo/demo/__init__.py; echo edit=$?; touch /opt/gates/py/demo/new; echo add=$?; rm -rf /opt/gates/py/demo/demo; echo rm=$?",
      sources: [], workspace: ws, shelves: mounts,
    });
    expect(out).toContain("Read-only file system");
    expect(out).not.toMatch(/(edit|add|rm)=0/);
    expect(readFileSync(path.join(wheel, "demo", "__init__.py"), "utf8")).toBe("VALUE = 7\n");
    expect(readdirSync(wheel)).toEqual(["demo"]);
  });

  it("forgets a throwaway write before the next command", async () => {
    const { ws, mounts } = shelf();
    expect(await runSandbox({ command: "echo scratch > /tmp/scratch; cat /tmp/scratch", sources: [], workspace: ws, shelves: mounts })).toContain("scratch");
    const next = await runSandbox({ command: "cat /tmp/scratch; echo rc=$?", sources: [], workspace: ws, shelves: mounts });
    expect(next).toContain("No such file");
    expect(next).toContain("rc=1");
  });

  it("cannot reach the network", async () => {
    const { ws, mounts } = shelf();
    const out = await runSandbox({
      command: `python3 -c 'import socket; socket.create_connection(("1.1.1.1", 80), 3); print("OPEN" * 2)'; echo rc=$?`,
      sources: [], workspace: ws, shelves: mounts,
    });
    expect(out).toContain("Network is unreachable");
    expect(out).not.toContain("OPENOPEN");
    expect(out).toContain("rc=1");
  });
});
