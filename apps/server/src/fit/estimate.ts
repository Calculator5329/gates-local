import { KV_BYTES_PER_ELEMENT, RUNTIME_OVERHEAD_BYTES, SWA_BATCH_TOKENS, UNREPORTED_MAX_CONTEXT } from "./constants.ts";
import { FitError, type NeedEstimate } from "./types.ts";

export interface ArchInfo {
  architecture: string;
  blockCount: number;
  contextLength?: number;
  headCountKv: number[];
  keyLength: number;
  valueLength: number;
  keyLengthSwa?: number;
  valueLengthSwa?: number;
  slidingWindow?: number;
  swaPattern?: boolean[];
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function numArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out = value.map(num);
  return out.every((v) => v !== undefined) ? (out as number[]) : undefined;
}

// external: llama.cpp gives these a pattern of its own when the file lists none: every Nth layer full, the rest sliding. Ollama's files say "gptoss" where llama.cpp's say "gpt-oss".
const FULL_LAYER_EVERY: ReadonlyMap<string, number> = new Map([["gemma3", 6], ["gpt-oss", 2], ["gptoss", 2]]);

function slidingLayers(arch: string, blockCount: number, listed: unknown): boolean[] | undefined {
  if (Array.isArray(listed)) return listed.map((v) => v === true);
  const usual = FULL_LAYER_EVERY.get(arch);
  // why: a pattern this app does not know is counted as full layers, never as less than it needs
  if (usual === undefined) return undefined;
  const every = num(listed) ?? usual;
  return every < 1 ? undefined : Array.from({ length: blockCount }, (_, i) => (i + 1) % every !== 0);
}

export function parseArchInfo(model: string, modelInfo: Readonly<Record<string, unknown>> | undefined): ArchInfo {
  const info = modelInfo ?? {};
  const arch = info["general.architecture"];
  if (typeof arch !== "string" || arch === "") {
    throw new FitError("model-info-incomplete", `${model}: /api/show has no general.architecture`);
  }
  const get = (key: string) => info[`${arch}.${key}`];
  const blockCount = num(get("block_count"));
  const contextLength = num(get("context_length"));
  const headCount = num(get("attention.head_count")) ?? numArray(get("attention.head_count"))?.[0];
  const embedding = num(get("embedding_length"));
  if (blockCount === undefined) {
    throw new FitError("model-info-incomplete", `${model}: /api/show lacks ${arch}.block_count`);
  }

  const kvRaw = get("attention.head_count_kv");
  let headCountKv: number[];
  // external: Ollama lists head_count_kv per layer for a hybrid model (gemma4, qwen35), with 0 for a recurrent layer, whose few MiB of state sit inside the runtime overhead.
  const kvPerLayer = numArray(kvRaw);
  if (kvPerLayer) {
    headCountKv = Array.from({ length: blockCount }, (_, i) => kvPerLayer[i] ?? 0);
  } else {
    const scalar = num(kvRaw) ?? headCount;
    if (scalar === undefined) {
      throw new FitError("model-info-incomplete", `${model}: /api/show lacks ${arch}.attention.head_count_kv and head_count`);
    }
    const interval = num(get("full_attention_interval"));
    // external: Ollama reports full_attention_interval N when only every Nth layer keeps a KV cache.
    headCountKv = Array.from({ length: blockCount }, (_, i) => (interval !== undefined && interval > 1 && (i + 1) % interval !== 0 ? 0 : scalar));
  }
  // external: Gemma 4's last shared_kv_layers layers read the cache of an earlier layer and keep none of their own.
  const shared = num(get("attention.shared_kv_layers")) ?? 0;
  if (shared > 0) headCountKv = headCountKv.map((heads, i) => (i >= blockCount - shared ? 0 : heads));

  const derivedHeadDim = embedding !== undefined && headCount ? embedding / headCount : undefined;
  const keyLength = num(get("attention.key_length")) ?? derivedHeadDim;
  const valueLength = num(get("attention.value_length")) ?? keyLength;
  if (keyLength === undefined || valueLength === undefined) {
    throw new FitError("model-info-incomplete", `${model}: /api/show gives no key_length and no embedding_length/head_count to derive it`);
  }

  const slidingWindow = num(get("attention.sliding_window"));
  const swaPattern = slidingLayers(arch, blockCount, get("attention.sliding_window_pattern"));
  const keyLengthSwa = num(get("attention.key_length_swa"));
  const valueLengthSwa = num(get("attention.value_length_swa"));

  return {
    architecture: arch,
    blockCount,
    ...(contextLength === undefined ? {} : { contextLength }),
    headCountKv,
    keyLength,
    valueLength,
    ...(keyLengthSwa === undefined ? {} : { keyLengthSwa }),
    ...(valueLengthSwa === undefined ? {} : { valueLengthSwa }),
    ...(slidingWindow === undefined ? {} : { slidingWindow }),
    ...(swaPattern === undefined ? {} : { swaPattern }),
  };
}

export interface KvEstimate {
  bytes: number;
  layers: number;
}

export function estimateKvCache(arch: ArchInfo, numCtx: number, bytesPerElement = KV_BYTES_PER_ELEMENT): KvEstimate {
  let bytes = 0;
  let layers = 0;
  const window = arch.slidingWindow ?? 0;
  for (let i = 0; i < arch.blockCount; i++) {
    const heads = arch.headCountKv[i] ?? 0;
    if (heads <= 0) continue;
    layers++;
    const swa = window > 0 && arch.swaPattern?.[i] === true;
    const k = swa ? (arch.keyLengthSwa ?? arch.keyLength) : arch.keyLength;
    const v = swa ? (arch.valueLengthSwa ?? arch.valueLength) : arch.valueLength;
    const windowAndOneBatch = window + SWA_BATCH_TOKENS;
    const tokens = swa ? Math.min(numCtx, windowAndOneBatch) : numCtx;
    bytes += heads * (k + v) * tokens * bytesPerElement;
  }
  return { bytes, layers };
}

export function reportedContextLength(modelInfo: Readonly<Record<string, unknown>> | undefined): number | undefined {
  const arch = modelInfo?.["general.architecture"];
  if (typeof arch !== "string" || arch === "") return undefined;
  const length = modelInfo?.[`${arch}.context_length`];
  return typeof length === "number" && Number.isInteger(length) && length > 0 ? length : undefined;
}

export function effectiveNumCtx(requested: number, contextLength: number | undefined): number {
  return Math.min(requested, contextLength ?? UNREPORTED_MAX_CONTEXT);
}

export interface EstimateOptions {
  overheadBytes?: number;
  kvBytesPerElement?: number;
}

export function estimateNeed(
  model: string,
  numCtx: number,
  weightsBytes: number,
  arch: ArchInfo,
  options: EstimateOptions = {},
): NeedEstimate {
  const kv = estimateKvCache(arch, numCtx, options.kvBytesPerElement);
  const overheadBytes = options.overheadBytes ?? RUNTIME_OVERHEAD_BYTES;
  return {
    model,
    numCtx,
    weightsBytes,
    kvCacheBytes: kv.bytes,
    overheadBytes,
    totalBytes: weightsBytes + kv.bytes + overheadBytes,
    ...(arch.contextLength === undefined ? {} : { contextLength: arch.contextLength }),
    kvLayers: kv.layers,
  };
}
