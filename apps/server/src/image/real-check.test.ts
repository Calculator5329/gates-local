import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { runFolder } from "./real-check.ts";

it("each run of the check gets a new folder of its own", async () => {
  const base = path.join(await mkdtemp(path.join(tmpdir(), "gates-real-check-")), "not-made-yet");
  try {
    const runs = [await runFolder(base), await runFolder(base)];
    expect(new Set(runs).size).toBe(2);
    expect((await readdir(base)).map((name) => path.join(base, name)).toSorted()).toEqual(runs.toSorted());
  } finally { await rm(path.dirname(base), { recursive: true, force: true }); }
});
