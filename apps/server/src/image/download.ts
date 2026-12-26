// external: Hugging Face's redirect gives the upload's ETag as x-linked-etag, and CDN links expire
import { gb, type PullProgress } from "@gates-local/contracts";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";

export function huggingFace(url: URL, redirected: boolean): boolean {
  if (url.protocol !== "https:" || url.port !== "") return false;
  if (!redirected) return url.hostname === "huggingface.co";
  return url.hostname === "huggingface.co" || url.hostname.endsWith(".huggingface.co") || url.hostname.endsWith(".hf.co");
}

export function fetchFrom(origin: string, get: typeof fetch = fetch): typeof fetch {
  const base = new URL(origin);
  if (base.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) throw new Error(`${origin} is not an http address on this computer.`);
  return (input, init) => { const url = new URL(String(input)); return get(new URL(`${url.pathname}${url.search}`, base), init); };
}

export interface DownloadOptions {
  readonly url: string;
  readonly dir: string;
  readonly name: string;
  readonly sha256?: string;
  readonly signal?: AbortSignal;
  readonly progress?: (p: PullProgress) => void;
  readonly fetch?: typeof fetch;
  readonly allow?: (url: URL, redirected: boolean) => boolean;
  readonly freeBytes?: (dir: string) => Promise<number>;
  readonly now?: () => number;
  readonly intervalMs?: number;
  readonly idleMs?: number;
}

type Request = Pick<DownloadOptions, "url" | "name" | "signal" | "fetch" | "allow" | "idleMs">;

// external: Node's fetch waits 300 s on a stalled body (undici's bodyTimeout)
const IDLE_MS = 30_000;

export interface Downloaded {
  readonly file: string; readonly bytes: number; readonly sha256: string;
  readonly replaced?: string;
}

const fail = (message: string) => Object.assign(new Error(message), { code: "image-download" });
const diskFull = (error: unknown) => error instanceof Error && "code" in error && (error.code === "ENOSPC" || error.code === "EDQUOT");
const shortDisk = (name: string, need: number, free: number | undefined) =>
  fail(`Not enough disk space for ${name}: it needs ${gb(need)} more${free === undefined || free >= need ? "" : `, and ${gb(free)} is free`}. Free some space, then download it again.`);
const diskFree = async (dir: string) => { const s = await statfs(dir); return s.bavail * s.bsize; };

export async function nearestFolder(dir: string): Promise<string> {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (await stat(at).then((s) => s.isDirectory(), () => false)) return at;
    if (path.dirname(at) === at) return at;
  }
}

export async function volumeFree(dir: string): Promise<number> {
  return diskFree(await nearestFolder(dir));
}

export async function volumeOf(dir: string): Promise<number> {
  return (await stat(await nearestFolder(dir))).dev;
}

const partSize = (part: string) => stat(part).then((s) => s.size, () => 0);

export async function partBytes(dir: string, name: string, url: string): Promise<number> {
  const part = path.join(dir, `${name}.part`);
  const kept = await readPartOf(`${part}.json`);
  if (kept?.url !== url) return 0;
  return Math.min(await partSize(part), kept.size);
}

// why: a part that cannot be resumed is written over, so its bytes come back to the disk
export async function staleBytes(dir: string, name: string, url: string): Promise<number> {
  return await partSize(path.join(dir, `${name}.part`)) - await partBytes(dir, name, url);
}

export async function haveFile(dir: string, name: string, bytes: number | undefined): Promise<boolean> {
  return stat(path.join(dir, name)).then((s) => s.isFile() && (bytes === undefined || s.size === bytes), () => false);
}

export async function sizeOf(options: Request): Promise<number> {
  const head = await locate(options, watchNetwork(options), "HEAD");
  if (!head.response.ok) throw fail(`${options.name}: the download answered ${head.response.status}.`);
  const total = Number(head.response.headers.get("content-length"));
  if (!Number.isSafeInteger(total) || total <= 0) throw fail(`${options.name}: the download did not say its size.`);
  return total;
}

interface NetworkWatch {
  readonly signal: AbortSignal;
  waiting(): void;
  resting(): void;
  silence(): string | undefined;
}

function watchNetwork({ signal, idleMs = IDLE_MS }: Request): NetworkWatch {
  const idle = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const resting = () => clearTimeout(timer);
  return {
    signal: signal === undefined ? idle.signal : AbortSignal.any([signal, idle.signal]),
    waiting() { resting(); timer = setTimeout(() => idle.abort(new Error("The network went silent.")), idleMs); },
    resting,
    silence: () => idle.signal.aborted ? `nothing arrived for ${idleMs / 1000} s` : undefined,
  };
}

interface Located { readonly response: Response; readonly first: Headers }

async function locate(options: Request, watch: NetworkWatch, method: "HEAD" | "GET", headers: Record<string, string> = {}): Promise<Located> {
  const get = options.fetch ?? fetch, allow = options.allow ?? huggingFace;
  let url = new URL(options.url);
  if (!allow(url, false)) throw fail(`Downloads come from Hugging Face only, not ${url.host}.`);
  let first: Headers | undefined;
  for (let hop = 0; ; hop++) {
    let response: Response;
    watch.waiting();
    try { response = await get(url, { method, redirect: "manual", signal: watch.signal, headers }); }
    catch (error) {
      if (options.signal?.aborted) throw error;
      throw Object.assign(fail(`Could not reach huggingface.co for ${options.name}. Check the network, then download it again.`), { cause: error });
    } finally { watch.resting(); }
    first ??= response.headers;
    if (response.status < 300 || response.status >= 400) return { response, first };
    await response.body?.cancel();
    const next = new URL(response.headers.get("location") ?? "", url);
    if (hop > 0) throw fail(`${options.name}: the download redirected more than once.`);
    if (!allow(next, true)) throw fail(`${options.name}: the download redirected to ${next.host}, which is not Hugging Face.`);
    url = next;
  }
}

// why: the idle limit runs only while bytes are awaited, never while the disk is being written
async function* arriving(response: Response, watch: NetworkWatch, broken: (error: unknown) => unknown): AsyncGenerator<Uint8Array> {
  try {
    watch.waiting();
    for await (const chunk of response.body ?? []) {
      watch.resting();
      yield chunk as Uint8Array;
      watch.waiting();
    }
  } catch (error) { throw broken(error); }
  finally { watch.resting(); }
}

async function hashOf(file: string): Promise<ReturnType<typeof createHash>> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash;
}

interface PartOf { readonly url: string; readonly etag: string; readonly size: number }

async function readPartOf(sidecar: string): Promise<PartOf | undefined> {
  try {
    const v = JSON.parse(await readFile(sidecar, "utf8")) as Partial<PartOf>;
    return typeof v.url === "string" && typeof v.etag === "string" && typeof v.size === "number" ? { url: v.url, etag: v.etag, size: v.size } : undefined;
  } catch { return undefined; }
}

// external: HTTP If-Range accepts only a strong ETag, never a weak W/ one
const strong = (etag: string | null) => etag !== null && etag !== "" && !etag.startsWith("W/") ? etag : undefined;

// external: for a large file, Hugging Face's x-linked-etag is the sha256 of its bytes, in quotes
const publishedSha = (first: Headers) => /^"?([0-9a-f]{64})"?$/i.exec(first.get("x-linked-etag") ?? "")?.[1]?.toLowerCase();

function rangeOf(header: string | null): { start: number; total: number } | undefined {
  const m = /^bytes (\d+)-\d+\/(\d+)$/.exec(header?.trim() ?? "");
  return m ? { start: Number(m[1]), total: Number(m[2]) } : undefined;
}

export async function downloadFile(options: DownloadOptions): Promise<Downloaded> {
  const at = { done: 0, total: 0 };
  try { return await fetchFile(options, at); }
  catch (error) {
    if (!diskFull(error)) throw error;
    const free = await (options.freeBytes ?? diskFree)(options.dir).catch(() => undefined);
    throw Object.assign(shortDisk(options.name, at.total - at.done, free), { cause: error });
  }
}

async function fetchFile(options: DownloadOptions, at: { done: number; total: number }): Promise<Downloaded> {
  const { dir, name } = options;
  const now = options.now ?? Date.now, interval = options.intervalMs ?? 250;
  const file = path.join(dir, name), part = `${file}.part`, sidecar = `${part}.json`;
  const report = (p: Omit<PullProgress, "name">) => options.progress?.({ name, ...p });

  const watch = watchNetwork(options);

  const head = await locate(options, watch, "HEAD");
  if (!head.response.ok) throw fail(`${name}: the download answered ${head.response.status}.`);
  const total = Number(head.response.headers.get("content-length"));
  if (!Number.isSafeInteger(total) || total <= 0) throw fail(`${name}: the download did not say its size.`);
  at.total = total;
  const published = publishedSha(head.first), expected = options.sha256 ?? published;
  if (published !== undefined && published !== expected) throw fail(`${name} is not the file expected: Hugging Face has another file under that name now. Nothing was downloaded.`);
  const upload: PartOf = { url: options.url, etag: head.first.get("x-linked-etag") ?? head.response.headers.get("etag") ?? "", size: total };
  const ifRange = strong(head.response.headers.get("etag"));

  await mkdir(dir, { recursive: true });
  const kept = await readPartOf(sidecar);
  const onDisk = await partSize(part);
  let have = onDisk;
  const same = upload.etag !== "" && kept?.url === upload.url && kept.etag === upload.etag && kept.size === total;
  if (!same || have > total || (have < total && ifRange === undefined)) have = 0;
  const free = await (options.freeBytes ?? diskFree)(dir);
  const room = have === 0 ? free + onDisk : free;
  if (room < total - have) throw shortDisk(name, total - have, room);

  report({ state: "downloading", completedBytes: have, totalBytes: total });
  let hash: ReturnType<typeof createHash>, done = have;
  if (have === total) hash = await hashOf(part);
  else {
    const get = async (from: number) => (await locate(options, watch, "GET", from > 0 ? { range: `bytes=${from}-`, "if-range": ifRange! } : {})).response;
    let response = await get(have);
    if (have > 0 && response.status === 206) {
      const range = rangeOf(response.headers.get("content-range"));
      if (range?.start !== have || range.total !== total) { await response.body?.cancel(); have = 0; response = await get(0); }
    } else if (response.status === 200) have = 0;
    if (response.status !== (have > 0 ? 206 : 200)) { await response.body?.cancel(); throw fail(`${name}: the download answered ${response.status}.`); }
    hash = have > 0 ? await hashOf(part) : createHash("sha256");
    const handle = await open(part, have > 0 ? "a" : "w");
    await writeFile(sidecar, JSON.stringify(upload)).catch(async (error: unknown) => { await handle.close(); throw error; });
    let lastAt = now(), lastBytes = have, rate: number | undefined, over = false;
    done = at.done = have;
    const broken = (error: unknown) => options.signal?.aborted ? error
      : Object.assign(fail(`${name}: ${watch.silence() ?? "the connection dropped"}, so the download stopped at ${gb(done)} of ${gb(total)}. Download it again to carry on.`), { cause: error });
    try {
      for await (const bytes of arriving(response, watch, broken)) {
        // external: in Node, leaving a for-await over a web ReadableStream cancels the stream
        if (done + bytes.length > total) { over = true; break; }
        hash.update(bytes);
        await handle.appendFile(bytes);
        done += bytes.length;
        at.done = done;
        const time = now();
        if (time - lastAt >= interval) {
          const sample = (done - lastBytes) / ((time - lastAt) / 1000);
          rate = rate === undefined ? sample : rate * 0.7 + sample * 0.3;
          lastAt = time; lastBytes = done;
          report({ state: "downloading", completedBytes: done, totalBytes: total, bytesPerSecond: rate });
        }
      }
    } finally { await handle.close(); }
    if (over) {
      await rm(part, { force: true }); await rm(sidecar, { force: true });
      throw fail(`${name}: the download sent more than the ${gb(total)} it said it was, so it was stopped and its part removed.`);
    }
    if (done !== total) throw fail(`${name}: the download stopped at ${gb(done)} of ${gb(total)}. Download it again to carry on.`);
  }

  report({ state: "verifying", completedBytes: done, totalBytes: total });
  const sha256 = hash.digest("hex");
  if (expected !== undefined && expected !== sha256) {
    await rm(sidecar, { force: true });
    throw Object.assign(fail(`${name} is not the file expected, so it was not put with ComfyUI's models. Download it again.`), { cause: `its sha256 is ${sha256}, not ${expected}; the bytes stay in ${name}.part` });
  }
  const replaced = await moveAside(file, now());
  await rename(part, file);
  await rm(sidecar, { force: true });
  const message = replaced === undefined ? {} : { message: `A file named ${name} was already there. It was kept as ${path.basename(replaced)}.` };
  report({ state: "done", completedBytes: done, totalBytes: total, ...message });
  return { file, bytes: done, sha256, ...replaced === undefined ? {} : { replaced } };
}

async function moveAside(file: string, at: number): Promise<string | undefined> {
  if (!await taken(file)) return undefined;
  const base = `${file}.replaced-${new Date(at).toISOString().replace(/[:.]/g, "-")}`;
  let aside = base;
  for (let i = 1; await taken(aside); i++) aside = `${base}.${i}`;
  await rename(file, aside);
  return aside;
}

const taken = (file: string) => lstat(file).then(() => true, () => false);
