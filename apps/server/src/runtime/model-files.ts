import { readdir, stat } from "node:fs/promises";
import path from "node:path";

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

export async function listModelFiles(folder: string): Promise<ModelFile[]> {
  const found: string[] = [];
  await walk(folder, 0, found);
  const projectors = new Map<string, string>();
  for (const file of found.toSorted()) if (PROJECTOR.test(path.basename(file)) && !projectors.has(path.dirname(file))) projectors.set(path.dirname(file), file);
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
  const models: ModelFile[] = [];
  for (const file of found.toSorted()) {
    const split = SPLIT.exec(file);
    const own = sizes.get(file);
    if (PROJECTOR.test(path.basename(file)) || own === undefined || (split && split[1] !== "00001")) continue;
    const mmproj = projectors.get(path.dirname(file));
    models.push({
      name: path.relative(folder, file).split(path.sep).join("/"),
      file,
      sizeBytes: splitSizes.get(file) ?? own.size,
      modifiedAt: new Date(own.modified).toISOString(),
      ...(mmproj === undefined ? {} : { mmproj }),
    });
  }
  return models;
}
