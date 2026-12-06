import { open, type FileHandle } from "node:fs/promises";

// external: llama.cpp's GGUF value types, numbered as its spec numbers them
export const GgufType = {
  Uint8: 0,
  Int8: 1,
  Uint16: 2,
  Int16: 3,
  Uint32: 4,
  Int32: 5,
  Float32: 6,
  Bool: 7,
  String: 8,
  Array: 9,
  Uint64: 10,
  Int64: 11,
  Float64: 12,
} as const;

// external: ggml's tensor type numbers; the names match what Ollama's verbose /api/show prints
const GGML_TYPE_NAMES: readonly (string | undefined)[] = [
  "F32", "F16", "Q4_0", "Q4_1", undefined, undefined, "Q5_0", "Q5_1", "Q8_0", "Q8_1",
  "Q2_K", "Q3_K", "Q4_K", "Q5_K", "Q6_K", "Q8_K", "IQ2_XXS", "IQ2_XS", "IQ3_XXS", "IQ1_S",
  "IQ4_NL", "IQ3_S", "IQ2_S", "IQ4_XS", "I8", "I16", "I32", "I64", "F64", "IQ1_M", "BF16",
  undefined, undefined, undefined, "TQ1_0", "TQ2_0", undefined, undefined, undefined, "MXFP4",
];

// why: the vocabulary is an array of a few hundred thousand strings that fit never reads
const KEPT_STRINGS = 64;
const KEPT_NUMBERS = 4096;
const READ_CHUNK = 1 << 20;
// why: a header past this is not a model file this reader understands
const HEADER_LIMIT = 256 << 20;

export type GgufValue = string | number | boolean | readonly (string | number | boolean)[];

export interface GgufTensor {
  readonly name: string;
  readonly type: string;
  readonly shape: readonly number[];
}

export interface GgufHeader {
  readonly version: number;
  readonly metadata: Readonly<Record<string, GgufValue>>;
  readonly tensors: readonly GgufTensor[];
}

export class GgufError extends Error {
  override readonly name = "GgufError";
}

// why: reads ahead in chunks, so a header of many small fields costs a few file reads
class Reader {
  private buffer = Buffer.alloc(0);
  private at = 0;
  private fileAt = 0;
  private done = false;
  private readonly file: FileHandle;
  constructor(file: FileHandle) {
    this.file = file;
  }

  private async need(bytes: number): Promise<void> {
    while (this.buffer.length - this.at < bytes) {
      if (this.done) throw new GgufError("the file ends inside its header");
      if (this.fileAt > HEADER_LIMIT) throw new GgufError(`the header runs past ${HEADER_LIMIT >> 20} MB`);
      const chunk = Buffer.alloc(Math.max(READ_CHUNK, bytes));
      const { bytesRead } = await this.file.read(chunk, 0, chunk.length, this.fileAt);
      this.fileAt += bytesRead;
      if (bytesRead === 0) this.done = true;
      this.buffer = Buffer.concat([this.buffer.subarray(this.at), chunk.subarray(0, bytesRead)]);
      this.at = 0;
    }
  }

  async bytes(count: number): Promise<Buffer> {
    await this.need(count);
    const out = this.buffer.subarray(this.at, this.at + count);
    this.at += count;
    return out;
  }

  async u32(): Promise<number> {
    return (await this.bytes(4)).readUInt32LE(0);
  }

  async u64(): Promise<number> {
    const big = (await this.bytes(8)).readBigUInt64LE(0);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new GgufError("a count in the header is too large");
    return Number(big);
  }

  async string(): Promise<string> {
    return (await this.bytes(await this.u64())).toString("utf8");
  }
}

async function scalar(reader: Reader, type: number): Promise<string | number | boolean> {
  switch (type) {
    case GgufType.Uint8: return (await reader.bytes(1)).readUInt8(0);
    case GgufType.Int8: return (await reader.bytes(1)).readInt8(0);
    case GgufType.Uint16: return (await reader.bytes(2)).readUInt16LE(0);
    case GgufType.Int16: return (await reader.bytes(2)).readInt16LE(0);
    case GgufType.Uint32: return reader.u32();
    case GgufType.Int32: return (await reader.bytes(4)).readInt32LE(0);
    case GgufType.Float32: return (await reader.bytes(4)).readFloatLE(0);
    case GgufType.Bool: return (await reader.bytes(1)).readUInt8(0) !== 0;
    case GgufType.String: return reader.string();
    case GgufType.Uint64: return reader.u64();
    case GgufType.Int64: return Number((await reader.bytes(8)).readBigInt64LE(0));
    case GgufType.Float64: return (await reader.bytes(8)).readDoubleLE(0);
    default: throw new GgufError(`unknown value type ${type}`);
  }
}

// why: undefined for an array too long to keep; it is still read through to reach the next key
async function value(reader: Reader, type: number): Promise<GgufValue | undefined> {
  if (type !== GgufType.Array) return scalar(reader, type);
  const itemType = await reader.u32();
  const count = await reader.u64();
  if (itemType === GgufType.Array) throw new GgufError("nested arrays are not read");
  const keep = count <= (itemType === GgufType.String ? KEPT_STRINGS : KEPT_NUMBERS);
  const items: (string | number | boolean)[] = [];
  for (let i = 0; i < count; i++) {
    const item = await scalar(reader, itemType);
    if (keep) items.push(item);
  }
  return keep ? items : undefined;
}

export async function readGgufHeader(file: string): Promise<GgufHeader> {
  const handle = await open(file, "r");
  try {
    const reader = new Reader(handle);
    const magic = (await reader.bytes(4)).toString("latin1");
    if (magic !== "GGUF") throw new GgufError("not a GGUF file");
    const version = await reader.u32();
    if (version < 2 || version > 3) throw new GgufError(`GGUF version ${version} is not read`);
    const tensorCount = await reader.u64();
    const keyCount = await reader.u64();
    const metadata: Record<string, GgufValue> = {};
    for (let i = 0; i < keyCount; i++) {
      const key = await reader.string();
      const read = await value(reader, await reader.u32());
      if (read !== undefined) metadata[key] = read;
    }
    const tensors: GgufTensor[] = [];
    for (let i = 0; i < tensorCount; i++) {
      const name = await reader.string();
      const dims = await reader.u32();
      const shape: number[] = [];
      for (let d = 0; d < dims; d++) shape.push(await reader.u64());
      const typeNumber = await reader.u32();
      await reader.u64();
      tensors.push({ name, type: GGML_TYPE_NAMES[typeNumber] ?? `type-${typeNumber}`, shape });
    }
    return { version, metadata, tensors };
  } finally {
    await handle.close();
  }
}

// external: GGUF's general.file_type numbers (llama_ftype), named as Ollama names a quantization
const FILE_TYPES: Readonly<Record<number, string>> = {
  0: "F32", 1: "F16", 2: "Q4_0", 3: "Q4_1", 7: "Q8_0", 8: "Q5_0", 9: "Q5_1", 10: "Q2_K", 11: "Q3_K_S",
  12: "Q3_K_M", 13: "Q3_K_L", 14: "Q4_K_S", 15: "Q4_K_M", 16: "Q5_K_S", 17: "Q5_K_M", 18: "Q6_K",
  19: "IQ2_XXS", 20: "IQ2_XS", 21: "Q2_K_S", 22: "IQ3_XS", 23: "IQ3_XXS", 24: "IQ1_S", 25: "IQ4_NL",
  26: "IQ3_S", 27: "IQ3_M", 28: "IQ2_S", 29: "IQ2_M", 30: "IQ4_XS", 31: "IQ1_M", 32: "BF16",
  36: "TQ1_0", 37: "TQ2_0", 38: "MXFP4",
};

export const quantizationOf = (metadata: GgufHeader["metadata"]): string | undefined => {
  const fileType = metadata["general.file_type"];
  return typeof fileType === "number" ? FILE_TYPES[fileType] : undefined;
};

export const chatTemplateOf = (metadata: GgufHeader["metadata"]): string | undefined => {
  const template = metadata["tokenizer.chat_template"];
  return typeof template === "string" ? template : undefined;
};

// external: Ollama reads these words from the template; a folder model's template is in its file
export function templateCapabilities(template: string | undefined, vision: boolean): string[] {
  const capabilities = ["completion"];
  if (template !== undefined && /\btools\b/.test(template)) capabilities.push("tools");
  if (template !== undefined && /<think>|enable_thinking|reasoning_content|\bthinking\b/.test(template)) capabilities.push("thinking");
  if (vision) capabilities.push("vision");
  return capabilities;
}

// external: Ollama's show leaves out the large tokenizer keys; fit needs only the model's own
export function modelInfoOf(metadata: GgufHeader["metadata"]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(metadata).filter(([key]) => !key.startsWith("tokenizer.")));
}
