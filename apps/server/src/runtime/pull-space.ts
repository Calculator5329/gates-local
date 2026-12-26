import { stat, statfs } from "node:fs/promises";
import path from "node:path";
import { shortDisk } from "./install.ts";
import { registryLookup, type ManifestPart, type RegistrySizeOptions } from "./registry-size.ts";

const DISK_ANSWER_MS = 2000;
const REGISTRY_ANSWER_MS = 3000;

export interface RoomOptions extends RegistrySizeOptions {
  readonly name: string;
  readonly modelsDir: string;
  readonly signal: AbortSignal;
  readonly freeBytes?: (dir: string) => Promise<number>;
}

const diskFree = async (dir: string) => {
  const s = await statfs(dir);
  return s.bavail * s.bsize;
};

const isFolder = (dir: string) => stat(dir).then((s) => s.isDirectory(), () => false);

// external: Ollama names a blob sha256-<hex>, and an unfinished one the same with -partial
async function leftToFetch(blobs: string, part: ManifestPart): Promise<number> {
  if (!/^sha256:[0-9a-f]+$/.test(part.digest)) return part.size;
  const file = path.join(blobs, part.digest.replace(":", "-"));
  const whole = await stat(file).then((s) => s.size, () => undefined);
  if (whole !== undefined) return 0;
  // external: Ollama makes the unfinished file full length at once, so only its blocks tell
  const written = await stat(`${file}-partial`).then((s) => s.blocks * 512, () => 0);
  return Math.max(0, part.size - written);
}

async function roomLeft(options: RoomOptions, parts: readonly ManifestPart[]): Promise<string | undefined> {
  const blobs = path.join(options.modelsDir, "blobs");
  // why: free space follows links, and the blobs folder alone may be a link to another drive
  const dir = (await isFolder(blobs)) ? blobs : (await isFolder(options.modelsDir)) ? options.modelsDir : undefined;
  if (dir === undefined) return undefined;
  const free = await (options.freeBytes ?? diskFree)(dir);
  const left = await Promise.all(parts.map((p) => leftToFetch(blobs, p)));
  const need = left.reduce((sum, n) => sum + n, 0);
  return need > free ? shortDisk(need, free) : undefined;
}

// why: anything that cannot be read lets the download start; Ollama says so if the drive fills
export async function shortOfRoom(options: RoomOptions): Promise<string | undefined> {
  const found = await registryLookup(options.name, options.signal, { ...options, timeoutMs: options.timeoutMs ?? REGISTRY_ANSWER_MS });
  if (found.kind !== "size" || found.parts === undefined) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const silent = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, options.timeoutMs ?? DISK_ANSWER_MS, undefined);
  });
  try {
    return await Promise.race([roomLeft(options, found.parts), silent]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
