import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { listModelFiles } from "./model-files.ts";

const root = mkdtempSync(path.join(tmpdir(), "gl-model-files-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const put = (rel: string, bytes: number) => {
  const file = path.join(root, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, Buffer.alloc(bytes));
};

it("lists model files two levels deep, with projectors, split totals and forward-slash names", async () => {
  put("tiny-chat-Q8_0.gguf", 10);
  put("vision/seer-IQ3_S.gguf", 20);
  put("vision/mmproj-seer-F16.gguf", 5);
  put("split/big-00001-of-00002.gguf", 30);
  put("split/big-00002-of-00002.gguf", 40);
  put("a/b/c/too-deep.gguf", 1);
  put(".hidden/secret.gguf", 1);
  put("notes.txt", 1);
  const listed = await listModelFiles(root);
  expect(listed.map((m) => [m.name, m.sizeBytes, m.mmproj === undefined ? undefined : path.basename(m.mmproj)])).toEqual([
    ["split/big-00001-of-00002.gguf", 70, undefined],
    ["tiny-chat-Q8_0.gguf", 10, undefined],
    ["vision/seer-IQ3_S.gguf", 20, "mmproj-seer-F16.gguf"],
  ]);
  expect(listed.every((m) => !Number.isNaN(Date.parse(m.modifiedAt)))).toBe(true);
});

it("lists nothing for a folder that is not there", async () => {
  expect(await listModelFiles(path.join(root, "missing"))).toEqual([]);
});
