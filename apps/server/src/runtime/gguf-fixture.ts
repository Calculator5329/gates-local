import { writeFileSync } from "node:fs";
import { GgufType } from "./gguf.ts";

type FixtureValue = string | number | boolean | readonly string[] | readonly number[] | { readonly u64: number };

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const str = (s: string) => { const bytes = Buffer.from(s, "utf8"); return Buffer.concat([u64(bytes.length), bytes]); };

function typed(value: FixtureValue): Buffer {
  if (typeof value === "string") return Buffer.concat([u32(GgufType.String), str(value)]);
  if (typeof value === "boolean") return Buffer.concat([u32(GgufType.Bool), Buffer.from([value ? 1 : 0])]);
  if (typeof value === "number") {
    if (Number.isInteger(value)) return Buffer.concat([u32(GgufType.Uint32), u32(value)]);
    const f = Buffer.alloc(4);
    f.writeFloatLE(value);
    return Buffer.concat([u32(GgufType.Float32), f]);
  }
  if ("u64" in value) return Buffer.concat([u32(GgufType.Uint64), u64(value.u64)]);
  const items: readonly (string | number)[] = value;
  const strings = items.every((item) => typeof item === "string");
  const body = items.map((item) => (typeof item === "string" ? str(item) : u32(item)));
  return Buffer.concat([u32(GgufType.Array), u32(strings ? GgufType.String : GgufType.Uint32), u64(items.length), ...body]);
}

// why: a header built by hand checks the reader against the format, not against itself
export function ggufBytes(metadata: Readonly<Record<string, FixtureValue>>, tensors: readonly { name: string; type: number; shape: readonly number[] }[] = [], version = 3): Buffer {
  const keys = Object.entries(metadata).map(([key, value]) => Buffer.concat([str(key), typed(value)]));
  const infos = tensors.map((t, i) => Buffer.concat([str(t.name), u32(t.shape.length), ...t.shape.map(u64), u32(t.type), u64(i * 1024)]));
  return Buffer.concat([Buffer.from("GGUF", "latin1"), u32(version), u64(tensors.length), u64(keys.length), ...keys, ...infos, Buffer.alloc(64)]);
}

export const writeGguf = (file: string, ...args: Parameters<typeof ggufBytes>): void => writeFileSync(file, ggufBytes(...args));
