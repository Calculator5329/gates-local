import { open, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { ApiGraph } from "./convert.ts";
import { GROUPS, type KnownWorkflow, type ModelSource } from "./presets.ts";
import klein from "./setups/flux2-klein-4b.json" with { type: "json" };
import checkpoint from "./setups/sdxl-checkpoint.json" with { type: "json" };
import fileSources from "./setups/files.json" with { type: "json" };

export interface Header { readonly metadata: Readonly<Record<string, string>>; readonly shapes: Readonly<Record<string, readonly number[]>> }

export type Family = "sdxl" | "sd15" | "flux2-klein-4b" | "flux1" | "flux1-kontext" | "zimage" | "qwen-image";
export const FAMILY_NAMES: Readonly<Record<Family, string>> = {
  sdxl: "SDXL", sd15: "Stable Diffusion 1.5", "flux2-klein-4b": "FLUX.2 Klein 4B", flux1: "FLUX.1", "flux1-kontext": "FLUX.1 Kontext", zimage: "Z-Image Turbo", "qwen-image": "Qwen-Image",
};

export interface InstalledFile { readonly kind: "checkpoints" | "loras"; readonly name: string; readonly bytes: number; readonly family: Family; readonly fewStep?: boolean }

const MAX_HEADER = 8 * 1024 * 1024;

export async function readHeader(file: string): Promise<Header | undefined> {
  const handle = await open(file, "r");
  try {
    const head = Buffer.alloc(8);
    if ((await handle.read(head, 0, 8, 0)).bytesRead < 8) return undefined;
    const length = head.readBigUInt64LE(0);
    if (length < 2n || length > BigInt(MAX_HEADER)) return undefined;
    const body = Buffer.alloc(Number(length));
    if ((await handle.read(body, 0, body.length, 8)).bytesRead < body.length) return undefined;
    const json: unknown = JSON.parse(body.toString("utf8"));
    if (typeof json !== "object" || json === null || Array.isArray(json)) return undefined;
    const metadata: Record<string, string> = {}, shapes: Record<string, number[]> = {};
    for (const [key, value] of Object.entries(json)) {
      if (key === "__metadata__") { for (const [k, v] of Object.entries(value ?? {})) if (typeof v === "string") metadata[k] = v; continue; }
      const shape = (value as { shape?: unknown } | null)?.shape;
      if (Array.isArray(shape) && shape.every((n) => typeof n === "number")) shapes[key] = shape;
    }
    return { metadata, shapes };
  } catch { return undefined; }
  finally { await handle.close(); }
}

const byArchitecture = (arch: string): Family | undefined => {
  const a = arch.toLowerCase();
  if (/inpaint|fill|audio/.test(a)) return undefined;
  if (/flux[.-]?2[.-]?klein[.-]?4b/.test(a)) return "flux2-klein-4b";
  if (/kontext/.test(a)) return "flux1-kontext";
  if (/flux[.-]?1/.test(a)) return "flux1";
  if (/stable-diffusion-xl|sdxl/.test(a)) return "sdxl";
  if (/stable-diffusion-v1|sd_?v?1/.test(a)) return "sd15";
  if (/z-?image/.test(a)) return "zimage";
  if (/qwen-?image/.test(a)) return "qwen-image";
  return undefined;
};

const maxIndex = (keys: readonly string[], pattern: RegExp) => Math.max(-1, ...keys.map((k) => Number(pattern.exec(k)?.[1] ?? -1)));

export function familyOf(header: Header, kind: InstalledFile["kind"]): Family | undefined {
  const m = header.metadata;
  for (const v of [m["modelspec.architecture"], m["ss_base_model_version"]]) {
    if (v === undefined) continue;
    if (/inpaint|fill|audio/i.test(v)) return undefined;
    const family = byArchitecture(v);
    if (family !== undefined) return family;
  }
  const keys = Object.keys(header.shapes);
  const has = (re: RegExp) => keys.some((k) => re.test(k));
  const convIn = header.shapes["model.diffusion_model.input_blocks.0.0.weight"]?.[1];
  // external: Stable Diffusion and SDXL inpainting UNets take 9 input channels, plain ones take 4
  if (kind === "checkpoints" && convIn !== undefined && convIn !== 4) return undefined;
  if (has(/^conditioner\.(embedders|conditioners)\./) && !has(/conditioner\.embedders\.1\./)) return undefined;
  if (has(/conditioner\.embedders\.1\./) || has(/^lora_te2_/) || has(/^lora_unet_(input_blocks|output_blocks|middle_block)_/)) return "sdxl";
  if (has(/^cond_stage_model\.transformer\./) || has(/^lora_unet_down_blocks_/) || (has(/^lora_te_text_model/) && !has(/^lora_te2_/))) return "sd15";
  if (has(/double_blocks[._]\d/) || has(/single_blocks[._]\d/)) {
    const imgIn = Object.entries(header.shapes).find(([k]) => /(^|\.)img_in\.weight$/.test(k))?.[1];
    // external: a FLUX Fill model's img_in takes over 128 channels, for its mask and image inputs
    if (kind === "checkpoints" && imgIn !== undefined && imgIn[1] !== undefined && imgIn[1] > 128) return undefined;
    const double = maxIndex(keys, /double_blocks[._](\d+)/), single = maxIndex(keys, /single_blocks[._](\d+)/);
    const wide = Object.entries(header.shapes).some(([k, s]) => /double_blocks[._]\d+[._]img_attn[._]qkv/.test(k) && s.includes(3072));
    if (!wide) return undefined;
    return double <= 4 && single <= 19 ? "flux2-klein-4b" : "flux1";
  }
  return undefined;
}

// why: HyperRealistic and dreamlcmart only contain the word; HyperSDXL, XLHyper and LCMv2 are it
const FEW_STEP = /lightning|turbo|(?:(?<![a-z])(?:hyper|lcm)|(?-i:Hyper|HYPER|LCM))(?:(?![a-z])|(?=sd|v\d))/i;
export const fewStep = (name: string, header: Header) => FEW_STEP.test([name, ...Object.values(header.metadata).filter((v) => v.length < 400)].join(" "));

export async function readInstalled(folders: Readonly<Record<string, readonly string[]>>, lists: Readonly<Record<string, readonly string[]>>): Promise<InstalledFile[]> {
  const out: InstalledFile[] = [];
  for (const kind of ["checkpoints", "loras"] as const) {
    const names = [...new Set(Object.entries(lists).filter(([key]) => key === (kind === "checkpoints" ? "CheckpointLoaderSimple.ckpt_name" : "LoraLoader.lora_name")).flatMap(([, v]) => v))];
    for (const name of names) {
      if (!name.toLowerCase().endsWith(".safetensors")) continue;
      for (const folder of folders[kind] ?? []) {
        const file = path.resolve(folder, name);
        if (!file.startsWith(path.resolve(folder) + path.sep)) continue;
        let bytes: number, real: string;
        try {
          // external: ComfyUI lists and loads models through symlinks out of its model folders
          real = await realpath(file);
          const s = await stat(real);
          // external: under POSIX, opening a FIFO for reading blocks until a writer opens it
          if (!s.isFile()) continue;
          bytes = s.size;
        } catch { continue; }
        const header = await readHeader(real).catch(() => undefined);
        const family = header && familyOf(header, kind);
        if (header && family) out.push({ kind, name, bytes, family, ...fewStep(name, header) ? { fewStep: true } : {} });
        break;
      }
    }
  }
  return out;
}

export function isLocalComfy(baseUrl: string): boolean {
  try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseUrl).hostname); }
  catch { return false; }
}

// external: ComfyUI's /internal/folder_paths maps each model kind to its list of folder paths
export async function readInstalledSetups(get: (route: string) => Promise<unknown>, baseUrl: string, files: Readonly<Record<string, readonly string[]>>): Promise<KnownWorkflow[] | undefined> {
  if (!isLocalComfy(baseUrl)) return undefined;
  let answer: unknown;
  try { answer = await get("/internal/folder_paths"); } catch { return undefined; }
  const folders = comfyFolders(answer);
  return folders && installedWorkflows(await readInstalled(folders, files));
}

// external: ComfyUI saves into the first folder listed for a kind
export function comfyFolders(answer: unknown): Record<string, string[]> | undefined {
  if (typeof answer !== "object" || answer === null || Array.isArray(answer)) return undefined;
  const folders: Record<string, string[]> = {};
  for (const [kind, value] of Object.entries(answer)) if (Array.isArray(value)) folders[kind] = value.filter((p): p is string => typeof p === "string" && path.isAbsolute(p));
  return folders;
}

const clone = (graph: unknown): ApiGraph => structuredClone(graph) as ApiGraph;
const base = (name: string) => name.replaceAll("\\", "/").split("/").at(-1)!;
const title = (name: string) => base(name).replace(/\.safetensors$/i, "");
const MARK: Readonly<Record<Family, string>> = { sdxl: "sdxl", sd15: "sd15", "flux2-klein-4b": "flux", flux1: "flux", "flux1-kontext": "flux", zimage: "zimage", "qwen-image": "qwen" };
const noSetup = (family: Family): string => family === "flux2-klein-4b" ? `A ${FAMILY_NAMES[family]} model; ComfyUI loads it from diffusion_models, not checkpoints.`
  : `A ${FAMILY_NAMES[family]} checkpoint; Image mode has no ${FAMILY_NAMES[family]} setup to run it in.`;
const APP_SOURCES: Readonly<Record<string, ModelSource>> = fileSources;

function checkpointGraph(file: InstalledFile): ApiGraph {
  const graph = clone(checkpoint);
  graph["1"]!.inputs["ckpt_name"] = file.name;
  const side = file.family === "sd15" ? 512 : 1024;
  Object.assign(graph["5"]!.inputs, { width: side, height: side });
  if (!file.fewStep) Object.assign(graph["6"]!.inputs, { steps: 28, cfg: file.family === "sd15" ? 7 : 5, sampler_name: "dpmpp_2m", scheduler: "karras" });
  graph["8"]!.inputs["filename_prefix"] = `gates-local/${file.family}`;
  return graph;
}

function withLora(graph: ApiGraph, lora: string): ApiGraph {
  graph["2"] = { class_type: "LoraLoader", inputs: { lora_name: lora, strength_model: 0.8, strength_clip: 0.8, model: ["1", 0], clip: ["1", 1] } };
  graph["3"]!.inputs["clip"] = ["2", 1];
  graph["4"]!.inputs["clip"] = ["2", 1];
  graph["6"]!.inputs["model"] = ["2", 0];
  return graph;
}

function kleinLora(lora: string): ApiGraph {
  const graph = clone(klein);
  graph["14"] = { class_type: "LoraLoaderModelOnly", inputs: { lora_name: lora, strength_model: 0.8, model: ["1", 0] } };
  graph["6"]!.inputs["model"] = ["14", 0];
  return graph;
}

export function installedWorkflows(files: readonly InstalledFile[]): KnownWorkflow[] {
  const out: KnownWorkflow[] = [];
  const checkpoints = files.filter((f) => f.kind === "checkpoints").toSorted((a, b) => Number(a.fewStep ?? false) - Number(b.fewStep ?? false));
  const baseOf = (family: Family) => checkpoints.find((f) => f.family === family);
  for (const file of files) {
    const own: Record<string, ModelSource> = { [file.name]: { directory: file.kind, bytes: file.bytes } };
    const kept = { id: `file:${file.kind}/${file.name}`, group: GROUPS.installed, family: MARK[file.family] };
    const familyName = FAMILY_NAMES[file.family];
    if (file.kind === "checkpoints") {
      if (file.family === "sdxl" || file.family === "sd15") out.push({ ...kept, name: title(file.name), graph: checkpointGraph(file), sources: own });
      else out.push({ ...kept, name: title(file.name), why: noSetup(file.family) });
      continue;
    }
    const name = `${title(file.name)} style`;
    const onCheckpoint = file.family === "sdxl" || file.family === "sd15";
    const under = onCheckpoint ? baseOf(file.family) : undefined;
    if (file.family === "flux2-klein-4b") out.push({ ...kept, name, graph: kleinLora(file.name), sources: { ...APP_SOURCES, ...own } });
    else if (under !== undefined) out.push({ ...kept, name, graph: withLora(checkpointGraph(under), file.name), sources: { [under.name]: { directory: "checkpoints", bytes: under.bytes }, ...own } });
    else out.push({ ...kept, name, why: `A ${familyName} LoRA; it needs a ${familyName} model, and ${onCheckpoint ? "none is installed" : `Image mode has no ${familyName} setup that takes a LoRA`}.` });
  }
  return out;
}
