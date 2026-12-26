import { mkdirSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { shortOfRoom } from "./pull-space.ts";
import { removeDir, tmpDir } from "./test-fakes.ts";

const GB = 1024 ** 3;
const digest = (c: string) => `sha256:${c.repeat(64)}`;
const blob = (c: string) => `sha256-${c.repeat(64)}`;
const manifest = { layers: [{ digest: digest("a"), size: 3 * GB }, { digest: digest("b"), size: 2 * GB }], config: { digest: digest("c"), size: 0 } };
const registry = (answer: () => Response): typeof fetch => async () => answer();

let models: string;
const asked: string[] = [];
beforeEach(() => { models = tmpDir("space"); asked.length = 0; });
afterEach(() => { removeDir(models); });
const check = (free: number | undefined, over: Partial<Parameters<typeof shortOfRoom>[0]> = {}) => shortOfRoom({
  name: "big:1", modelsDir: models, signal: new AbortController().signal,
  fetch: registry(() => Response.json(manifest)),
  freeBytes: async (dir) => { asked.push(dir); if (free === undefined) throw new Error("unreachable"); return free; },
  ...over,
});

it("says what is needed and what is free only when the rest of the model does not fit", async () => {
  expect(await check(4 * GB)).toBe("Needs 5.0 GB free; 4.0 GB is free on this drive.");
  expect(await check(5 * GB)).toBeUndefined();
});

it("counts what is already on the drive: a whole file, and only the part of an unfinished one that was written", async () => {
  mkdirSync(path.join(models, "blobs"));
  const whole = path.join(models, "blobs", blob("a"));
  writeFileSync(whole, "");
  truncateSync(whole, 3 * GB);
  expect(await check(2 * GB), "2 GB is left to fetch").toBeUndefined();
  const partial = path.join(models, "blobs", `${blob("b")}-partial`);
  writeFileSync(partial, "");
  truncateSync(partial, 2 * GB);
  expect(await check(1 * GB), "Ollama makes the unfinished file full length before it is written").toBe("Needs 2.0 GB free; 1.0 GB is free on this drive.");
});

it("asks the drive that holds the files, not one a folder is reached through", async () => {
  const elsewhere = path.join(models, "elsewhere");
  mkdirSync(elsewhere);
  symlinkSync(elsewhere, path.join(models, "blobs"));
  await check(9 * GB);
  expect(asked).toEqual([path.join(models, "blobs")]);
});

it.each([
  ["the size cannot be read", { fetch: registry(() => new Response("", { status: 500 })) }],
  ["the models folder is not there", { modelsDir: "/nowhere/at/all" }],
  ["the drive never answers", { freeBytes: () => new Promise<number>(() => undefined), timeoutMs: 20 }],
] as const)("lets the download start when %s", async (_what, over) => {
  expect(await check(1, over)).toBeUndefined();
});

it("lets the download start when the drive's free space cannot be read", async () => {
  expect(await check(undefined)).toBeUndefined();
});
