import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileLabel } from "@gates-local/contracts";
import { readGgufHeader, type GgufHeader } from "./gguf.ts";

// external: llama.cpp names split files name-00001-of-00003.gguf and loads the rest from the first
const SPLIT = /-(\d{5})-of-(\d{5})\.gguf$/i;
// external: llama.cpp keeps a vision projector beside its model as an mmproj file, not a model
const PROJECTOR = /mmproj/i;
const MOST_DEPTH = 2;

export interface ModelFile {
  // why: the file's path inside the folder, forward slashes, so a name never holds the owner's home
  readonly name: string;
  readonly file: string;
  readonly sizeBytes: number;
  readonly modifiedAt: string;
  readonly mmproj?: string;
}

export const isModelFileName = (name: string): boolean => name.toLowerCase().endsWith(".gguf");

type FileOnDisk = Pick<ModelFile, "file" | "sizeBytes" | "modifiedAt">;
export type HeaderReader = (file: FileOnDisk) => Promise<GgufHeader>;

// external: Hugging Face uploads mark how a quantization was made with "UD" or "i1", as in name-UD-Q4_K_XL.gguf
const NOT_THE_NAME = new Set(["", "model", "ud", "i1"]);
const wordsOf = (name: string): string => name.toLowerCase().replace(PROJECTOR, " ").split(/[^a-z0-9.]+/).filter((w) => !NOT_THE_NAME.has(w)).join(" ");
const keyOf = (file: FileOnDisk): string => wordsOf(fileLabel(path.basename(file.file)));

interface Origin {
  readonly name: string;
  readonly width: number | undefined;
}

// external: llama.cpp's converter writes one general.name into a model and its projector, and the model's embedding_length into the projector as projection_dim. Older projectors have no general.type and another number there.
async function originOf(file: FileOnDisk, header: HeaderReader): Promise<Origin> {
  const meta = await header(file).then((h) => h.metadata, () => undefined);
  const name = meta?.["general.name"];
  const width = meta?.[meta["general.type"] === "mmproj" ? "clip.vision.projection_dim" : `${String(meta["general.architecture"])}.embedding_length`];
  return { name: typeof name === "string" ? wordsOf(name) : "", width: typeof width === "number" ? width : undefined };
}

// external: llama.cpp will not start a model with a projector of another width; with none, the model runs and only cannot read images.
async function projectorFor(model: FileOnDisk, projectors: readonly FileOnDisk[], others: readonly FileOnDisk[], header: HeaderReader): Promise<string | undefined> {
  if (projectors.length === 0) return undefined;
  const key = keyOf(model);
  const named = projectors.find((p) => key !== "" && keyOf(p) === key);
  if (named !== undefined) return named.file;
  // why: one model in several quantizations is still the only model a projector here can be for
  const alone = others.every((m) => keyOf(m) === key);
  const own = await originOf(model, header);
  for (const projector of projectors) {
    const its = await originOf(projector, header);
    const widthsKnown = own.width !== undefined && its.width !== undefined;
    if (widthsKnown && own.width !== its.width) continue;
    const sameOrigin = its.name !== "" && its.name === own.name;
    const startsAlike = widthsKnown && [keyOf(projector), its.name].some((k) => k !== "" && `${key} `.startsWith(`${k} `));
    if (alone || sameOrigin || startsAlike) return projector.file;
  }
  return undefined;
}

async function walk(dir: string, depth: number, into: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    // why: people link model files and folders in from another drive; the depth bound stops a loop
    const kind = entry.isSymbolicLink() ? await stat(full).catch(() => undefined) : entry;
    if (kind === undefined) continue;
    if (kind.isDirectory() && depth < MOST_DEPTH && !entry.name.startsWith(".")) await walk(full, depth + 1, into);
    else if (kind.isFile() && isModelFileName(entry.name)) into.push(full);
  }
}

export async function listModelFiles(folder: string, header: HeaderReader = ({ file }) => readGgufHeader(file)): Promise<ModelFile[]> {
  const found: string[] = [];
  await walk(folder, 0, found);
  const splitSizes = new Map<string, number>();
  const sizes = new Map<string, { size: number; modified: number }>();
  for (const file of found) {
    try {
      const s = await stat(file);
      sizes.set(file, { size: s.size, modified: s.mtimeMs });
      const split = SPLIT.exec(file);
      if (split) {
        const first = file.replace(SPLIT, `-00001-of-${split[2]}.gguf`);
        splitSizes.set(first, (splitSizes.get(first) ?? 0) + s.size);
      }
    } catch {}
  }
  const models: FileOnDisk[] = [];
  const projectors: FileOnDisk[] = [];
  for (const file of found.toSorted()) {
    const split = SPLIT.exec(file);
    const own = sizes.get(file);
    if (own === undefined || (split && split[1] !== "00001")) continue;
    const onDisk = { file, sizeBytes: splitSizes.get(file) ?? own.size, modifiedAt: new Date(own.modified).toISOString() };
    (PROJECTOR.test(path.basename(file)) ? projectors : models).push(onDisk);
  }
  return Promise.all(models.map(async (model): Promise<ModelFile> => {
    const beside = (other: FileOnDisk) => path.dirname(other.file) === path.dirname(model.file);
    const mmproj = await projectorFor(model, projectors.filter(beside), models.filter(beside), header);
    return { name: path.relative(folder, model.file).split(path.sep).join("/"), ...model, ...(mmproj === undefined ? {} : { mmproj }) };
  }));
}
