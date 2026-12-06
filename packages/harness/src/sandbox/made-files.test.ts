import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { probeSandbox } from "./index.ts";
import { createTools } from "../tools.ts";
import { MADE_FILES_SHOWN } from "../made-files.ts";

const made: string[] = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });
function setup() {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "gl-madefiles-")));
  made.push(base);
  const ws = path.join(base, "ws"); mkdirSync(ws);
  const outside = path.join(base, "outside"); mkdirSync(outside);
  writeFileSync(path.join(outside, "secret.png"), "keep me\n");
  return { ws, outside };
}
const run = (ws: string, command: string) =>
  createTools({ sources: [], workspace: ws }).execute({ name: "shell", input: { command } }, new AbortController().signal);
const paths = (result: { files?: readonly { path: string }[] }) => (result.files ?? []).map(f => f.path);

const probe = await probeSandbox();
const mustRun = process.platform === "linux" && process.env["GATES_LOCAL_REQUIRE_HOST_TOOLS"] === "1";
const bwrapAbsent = !mustRun && (process.platform !== "linux" || (!probe.available && /bubblewrap|cannot create its sandbox/.test(probe.reason)));
describe.skipIf(bwrapAbsent)("files a shell command leaves in the workspace", () => {
  // why: a model copied a note about the cards from the result into its reply; the description says it instead
  it("a command that writes one file yields one card, and the result carries only the command's output", async () => {
    const t = setup();
    const result = await run(t.ws, "printf 'png' > chart.png; echo made");
    expect(result.files).toEqual([{ path: "chart.png", bytes: 3, kind: "image" }]);
    expect(result.moreFiles).toBeUndefined();
    expect(result.output).toBe("made\n");
  });

  it("a changed file yields a card and an untouched one does not", async () => {
    const t = setup();
    writeFileSync(path.join(t.ws, "data.csv"), "a,b\n");
    writeFileSync(path.join(t.ws, "keep.txt"), "same\n");
    const result = await run(t.ws, "echo 1,2 >> data.csv; cat keep.txt > /dev/null");
    expect(paths(result)).toEqual(["data.csv"]);
  });

  it("a symlink pointing outside the workspace yields no card and reads nothing outside", async () => {
    const t = setup();
    const result = await run(t.ws, `ln -s ${JSON.stringify(path.join(t.outside, "secret.png"))} link.png; ln -s ${JSON.stringify(t.outside)} out`);
    expect(paths(result)).toEqual([]);
    expect(result.output).not.toContain("secret");
  });

  it("a command that writes many files is capped, with the count of the rest", async () => {
    const t = setup();
    const result = await run(t.ws, "mkdir -p site/pages; for i in $(seq 1 40); do echo $i > site/pages/p$i.html; done; echo x > index.html");
    expect(result.files).toHaveLength(MADE_FILES_SHOWN);
    expect(result.moreFiles).toBe(41 - MADE_FILES_SHOWN);
    // why: the top-level output comes before the build's many pages
    expect(result.files?.[0]?.path).toBe("index.html");
  });

  it("a file inside a dependency, cache or dot folder yields none", async () => {
    const t = setup();
    const result = await run(t.ws, "mkdir -p node_modules/x __pycache__ .venv/lib .cache sub/node_modules; for d in node_modules/x __pycache__ .venv/lib .cache sub/node_modules; do echo 1 > $d/f.js; done; echo 1 > .env");
    expect(paths(result)).toEqual([]);
  });

  it("a name that is not valid UTF-8 does not break the step", async () => {
    const t = setup();
    const result = await run(t.ws, "printf x > \"$(printf 'bad\\377.txt')\"; echo ok > good.txt");
    expect(paths(result)).toEqual(["good.txt"]);
  });
});
