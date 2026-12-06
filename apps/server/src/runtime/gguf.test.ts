import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ggufBytes, writeGguf } from "./gguf-fixture.ts";
import { GgufError, modelInfoOf, quantizationOf, readGgufHeader, templateCapabilities } from "./gguf.ts";

const root = mkdtempSync(path.join(tmpdir(), "gl-gguf-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const fileWith = (bytes: Buffer) => {
  const file = path.join(root, `m${n++}.gguf`);
  writeFileSync(file, bytes);
  return file;
};

describe("readGgufHeader", () => {
  it("reads typed keys, keeps short arrays, drops a long vocabulary and names tensor types", async () => {
    const vocab = Array.from({ length: 500 }, (_, i) => `tok${i}`);
    const file = path.join(root, "crafted.gguf");
    writeGguf(file, {
      "general.architecture": "testarch",
      "general.size_label": "7B",
      "general.file_type": 15,
      "testarch.context_length": 32768,
      "testarch.rope.freq_base": 0.5,
      "testarch.block_count": { u64: 28 },
      "testarch.swa": true,
      "testarch.layer_pattern": [1, 0, 1],
      "tokenizer.ggml.tokens": vocab,
      "tokenizer.chat_template": "{% if tools %}...{% endif %}<think>",
    }, [
      { name: "token_embd.weight", type: 12, shape: [4096, 1000] },
      { name: "output_norm.weight", type: 0, shape: [4096] },
      { name: "blk.0.attn_q.weight", type: 99, shape: [4096, 4096] },
    ]);
    const header = await readGgufHeader(file);
    expect(header.version).toBe(3);
    expect(header.metadata).toMatchObject({
      "general.architecture": "testarch",
      "general.size_label": "7B",
      "testarch.context_length": 32768,
      "testarch.rope.freq_base": 0.5,
      "testarch.block_count": 28,
      "testarch.swa": true,
      "testarch.layer_pattern": [1, 0, 1],
    });
    expect(header.metadata["tokenizer.ggml.tokens"]).toBeUndefined();
    expect(header.tensors).toEqual([
      { name: "token_embd.weight", type: "Q4_K", shape: [4096, 1000] },
      { name: "output_norm.weight", type: "F32", shape: [4096] },
      { name: "blk.0.attn_q.weight", type: "type-99", shape: [4096, 4096] },
    ]);
    expect(quantizationOf(header.metadata)).toBe("Q4_K_M");
    expect(Object.keys(modelInfoOf(header.metadata)).some((k) => k.startsWith("tokenizer."))).toBe(false);
  });

  it("refuses a file that is not GGUF, an unread version and a cut-off header", async () => {
    await expect(readGgufHeader(fileWith(Buffer.from("NOPE0000")))).rejects.toThrow(GgufError);
    await expect(readGgufHeader(fileWith(ggufBytes({ a: 1 }, [], 1)))).rejects.toThrow("version 1");
    const whole = ggufBytes({ "general.architecture": "testarch", "general.name": "a long enough name" });
    await expect(readGgufHeader(fileWith(whole.subarray(0, 40)))).rejects.toThrow("ends inside its header");
  });
});

describe("templateCapabilities", () => {
  it("names tools, thinking and vision from the template and a projector", () => {
    expect(templateCapabilities(undefined, false)).toEqual(["completion"]);
    expect(templateCapabilities("{% for tool in tools %}{% endfor %}{{ reasoning_content }}", true)).toEqual(["completion", "tools", "thinking", "vision"]);
    expect(templateCapabilities("{{ messages }}", false)).toEqual(["completion"]);
  });
});
