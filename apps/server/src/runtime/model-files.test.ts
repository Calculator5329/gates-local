import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, expect, it, onTestFinished } from "vitest";
import { writeGguf } from "./gguf-fixture.ts";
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

it("a projector goes to the model it is named or made for, and to no other in the folder", async () => {
  const flat = mkdtempSync(path.join(tmpdir(), "gl-model-pairs-"));
  onTestFinished(() => rmSync(flat, { recursive: true, force: true }));
  const pairsIn = async (folder: string, files: Readonly<Record<string, Parameters<typeof writeGguf>[1]>>) => {
    mkdirSync(path.join(flat, folder));
    for (const [name, metadata] of Object.entries(files)) writeGguf(path.join(flat, folder, name), metadata);
    const listed = (await listModelFiles(path.join(flat, folder))).filter((m) => m.mmproj !== undefined);
    return Object.fromEntries(listed.map((m) => [m.name, path.basename(m.mmproj ?? "")]));
  };
  const seer = { "general.architecture": "gemma3", "general.name": "Seer 12b It", "gemma3.embedding_length": 3840 };
  const talker = { "general.architecture": "qwen3", "general.name": "Talker 8B", "qwen3.embedding_length": 4096 };
  const forSeer = { "general.architecture": "clip", "general.type": "mmproj", "general.name": "Seer 12b It", "clip.vision.projection_dim": 3840 };

  expect(await pairsIn("by-name", { "seer-12b-it-Q4_K_M.gguf": {}, "seer-12b-it-Q8_0.gguf": {}, "talker-8b-Q4_K_M.gguf": {}, "mmproj-seer-12b-it-F16.gguf": {} }))
    .toEqual({ "seer-12b-it-Q4_K_M.gguf": "mmproj-seer-12b-it-F16.gguf", "seer-12b-it-Q8_0.gguf": "mmproj-seer-12b-it-F16.gguf" });
  expect(await pairsIn("by-metadata", { "seer-12b-it-Q4_K_M.gguf": seer, "talker-8b-Q4_K_M.gguf": talker, "mmproj-F16.gguf": forSeer }))
    .toEqual({ "seer-12b-it-Q4_K_M.gguf": "mmproj-F16.gguf" });
  // a tune of the model it was made for: the name starts the same and the widths agree
  expect(await pairsIn("a-tune", { "seer-12b-it-freed-Q4_K_M.gguf": { ...seer, "general.name": "Freed" }, "talker-8b-Q4_K_M.gguf": talker, "mmproj-seer-12b-it-F16.gguf": forSeer }))
    .toEqual({ "seer-12b-it-freed-Q4_K_M.gguf": "mmproj-seer-12b-it-F16.gguf" });
  // two sizes of one family: "seer" starts both names, and only one is as wide as the projector
  expect(await pairsIn("two-sizes", { "seer-4b-Q4_K_M.gguf": { ...seer, "general.name": "S4", "gemma3.embedding_length": 2560 }, "seer-12b-Q4_K_M.gguf": { ...seer, "general.name": "S12" }, "mmproj-seer-F16.gguf": { ...forSeer, "general.name": "S" } }))
    .toEqual({ "seer-12b-Q4_K_M.gguf": "mmproj-seer-F16.gguf" });
  expect(await pairsIn("unsure", { "seer-12b-it-Q4_K_M.gguf": {}, "talker-8b-Q4_K_M.gguf": {}, "mmproj-model-f16.gguf": {} })).toEqual({});
  // alone with a projector: its own, unless the widths prove it belongs to a model no longer here
  expect(await pairsIn("alone", { "talker-8b-Q4_K_M.gguf": talker, "mmproj-model-f16.gguf": {} })).toEqual({ "talker-8b-Q4_K_M.gguf": "mmproj-model-f16.gguf" });
  // an old converter's projector: its projection_dim is not the model's width, so it proves nothing
  expect(await pairsIn("old", { "talker-8b-Q4_K_M.gguf": talker, "mmproj-model-f16.gguf": { "general.architecture": "clip", "clip.vision.projection_dim": 768 } })).toEqual({ "talker-8b-Q4_K_M.gguf": "mmproj-model-f16.gguf" });
  expect(await pairsIn("left-behind", { "talker-8b-Q4_K_M.gguf": talker, "mmproj-F16.gguf": forSeer })).toEqual({});
});

it("follows links: a linked model file and a linked folder list like real ones, a broken link lists nothing", async () => {
  // why: beside the shared folder, so the listing of it above stays the same in any order
  const away = mkdtempSync(path.join(tmpdir(), "gl-model-links-"));
  onTestFinished(() => rmSync(away, { recursive: true, force: true }));
  mkdirSync(path.join(away, "elsewhere/shelf"), { recursive: true });
  writeFileSync(path.join(away, "elsewhere/kept-Q4_K_M.gguf"), Buffer.alloc(12));
  writeFileSync(path.join(away, "elsewhere/shelf/far-Q8_0.gguf"), Buffer.alloc(7));
  const linked = path.join(away, "linked");
  mkdirSync(linked);
  symlinkSync(path.join(away, "elsewhere/kept-Q4_K_M.gguf"), path.join(linked, "kept-Q4_K_M.gguf"));
  symlinkSync(path.join(away, "elsewhere/shelf"), path.join(linked, "shelf"));
  symlinkSync(path.join(away, "elsewhere/gone.gguf"), path.join(linked, "gone.gguf"));
  expect((await listModelFiles(linked)).map((m) => [m.name, m.sizeBytes])).toEqual([
    ["kept-Q4_K_M.gguf", 12],
    ["shelf/far-Q8_0.gguf", 7],
  ]);
});

it("lists nothing for a folder that is not there", async () => {
  expect(await listModelFiles(path.join(root, "missing"))).toEqual([]);
});
