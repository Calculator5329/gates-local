// why: a file's whole content may not fit the context window, so the model reads it by tool
import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, realpath, rename, unlink, utimes, writeFile, type FileHandle } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { AttachedFile } from "@gates-local/contracts";
import type { LibraryEntry } from "@gates-local/harness";
import { pdfText } from "./pdf-text.ts";

const sizeWords = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const FILE_PATH = /^files\/att-[a-f0-9-]{36}$/;
const NAME = /^att-[a-f0-9-]{36}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const unavailable = (name: string) => new Error(`${name} is no longer attached. Attach it again; your words are kept.`);

async function folder(dataDir: string): Promise<string> {
  await mkdir(path.join(dataDir, "files"), { recursive: true, mode: 0o700 });
  const root = path.join(await realpath(dataDir), "files");
  if (await realpath(root) !== root) throw new Error("The attached-files folder is not available.");
  return root;
}

type Writer = (handle: FileHandle, bytes: Buffer) => Promise<void>;
const writeAll: Writer = async (handle, bytes) => { await handle.writeFile(bytes); };

export async function saveFile(dataDir: string, input: { name: string; type: string; data: string }, write: Writer = writeAll): Promise<AttachedFile> {
  if (input.data.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw new Error(`${input.name} is over 50 MB, so it was not attached.`);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(input.data)) throw new Error(`${input.name} could not be read, so it was not attached.`);
  const bytes = Buffer.from(input.data, "base64");
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`${input.name} is over 50 MB, so it was not attached.`);
  const root = await folder(dataDir);
  const name = `att-${randomUUID()}`;
  const copy = path.join(root, name);
  const handle = await open(copy, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    try { await write(handle, bytes); } finally { await handle.close(); }
  } catch (error) {
    await unlink(copy).catch(() => undefined);
    throw error;
  }
  return { path: `files/${name}`, name: input.name, size: bytes.length, type: input.type };
}

export interface Holder { threadId: string; owners: ReadonlyMap<string, string>; }

export async function checkFiles(dataDir: string, files: readonly AttachedFile[], holder?: Holder): Promise<AttachedFile[]> {
  if (!files.length) return [];
  const root = await folder(dataDir);
  return Promise.all(files.map(async file => {
    if (!FILE_PATH.test(file.path)) throw unavailable(file.name);
    const owner = holder?.owners.get(file.path);
    if (owner !== undefined && owner !== holder?.threadId) throw new Error(`${file.name} is attached in another chat. Attach it here again; your words are kept.`);
    const info = await lstat(path.join(root, path.basename(file.path))).catch(() => undefined);
    if (!info?.isFile()) throw unavailable(file.name);
    return { ...file, size: info.size };
  }));
}

// why: pages is 0 when the file could not be read as a PDF at all
export interface PdfFacts { readonly pages: number; readonly empty: number }

// why: a PDF's entry points at its text copy, read once and kept beside it
export interface FileEntry extends LibraryEntry { readonly pdf?: PdfFacts }

function pdfWords(pdf: PdfFacts): string {
  if (pdf.pages === 0) return "could not be read as a PDF";
  const pages = `${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"}`;
  if (pdf.empty === pdf.pages) return `${pages}, no text in it: a scan or pictures, which the read tool cannot see`;
  return pdf.empty === 0 ? `${pages}, its text read` : `${pages}, text read from ${pdf.pages - pdf.empty}`;
}

export function fileLine(file: AttachedFile, entry: FileEntry | undefined): string {
  const facts = [sizeWords(file.size), file.type || undefined, entry?.pdf === undefined ? undefined : pdfWords(entry.pdf)].filter(Boolean).join(", ");
  // why: told only the path, models took it for a folder and tried /library/<id>/<name> first
  const read = `read it with the read tool at /library/${entry?.id}, which is the file itself, not a folder`;
  const where = !entry ? "you cannot open it in this reply, because tools are off"
    : entry.attached ? `shell commands and scripts open it as ${WORKSPACE}/${entry.attached.name} (read-only; no need to copy it), or ${read}`
    : read;
  return `[Attached file "${file.name}" (${facts}): ${where}.]`;
}

const PDF_HEAD = /^\[PDF: (\d+) pages?, (\d+) without text\]\n/;
const isPdf = (file: AttachedFile) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
const textCopyOf = (copy: string) => `${copy}.txt`;

// why: the read tool reads bytes as UTF-8, so a PDF goes to it as its text, kept beside the copy
async function pdfTextCopy(copy: string): Promise<{ path: string; pdf: PdfFacts }> {
  const text = textCopyOf(copy);
  const kept = await readFile(text, { encoding: "utf8", flag: constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) }).catch(() => undefined);
  const head = kept === undefined ? null : PDF_HEAD.exec(kept);
  if (head !== null) return { path: text, pdf: { pages: Number(head[1]), empty: Number(head[2]) } };
  const bytes = await readFile(copy);
  const read = bytes.subarray(0, 5).toString("latin1") === "%PDF-" ? await pdfText(bytes).catch(() => undefined) : undefined;
  const pdf = { pages: read?.pages ?? 0, empty: read?.empty ?? 0 };
  const body = read === undefined ? "This file could not be read as a PDF.\n" : read.text;
  const temp = `${text}.${randomUUID()}`;
  await writeFile(temp, `[PDF: ${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"}, ${pdf.empty} without text]\n${body}`, { flag: "wx", mode: 0o600 });
  await rename(temp, text);
  return { path: text, pdf };
}

function idFor(name: string, taken: Set<string>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "file";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

const WORKSPACE = "/workspace";
// why: the harness mounts no name longer than this; it leaves room for a "-2" on a long name
const MAX_NAME_BYTES = 200;

// decision: docs/decisions.md "Attached files are in the shell's workspace, read-only; the card note goes"
function workspaceNameFor(name: string, taken: Set<string>): string {
  const cleaned = name.replace(/[/\\\p{Cc}]/gu, "-").replace(/^[\s.-]+/u, "").trimEnd() || "file";
  const dot = cleaned.lastIndexOf(".");
  const extension = dot > 0 && cleaned.length - dot <= 16 ? cleaned.slice(dot) : "";
  const stem = Array.from(cleaned.slice(0, cleaned.length - extension.length));
  while (stem.length > 1 && Buffer.byteLength(stem.join("") + extension) > MAX_NAME_BYTES) stem.pop();
  const base = stem.join("");
  let shown = base + extension;
  for (let n = 2; taken.has(shown); n++) shown = `${base}-${n}${extension}`;
  taken.add(shown);
  return shown;
}

// why: an empty file is a stand-in a stopped shell call left, which the attachment takes back
async function heldNames(workspace: string): Promise<Set<string>> {
  const names = await readdir(workspace).catch((e: unknown) => {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  });
  const held = new Set<string>();
  for (const name of names) {
    const info = await lstat(path.join(workspace, name)).catch(() => undefined);
    if (!info?.isFile() || info.size > 0) held.add(name);
  }
  return held;
}

// why: earlier files are named first, so a workspace name never moves to a later file
export async function fileSources(dataDir: string, files: readonly AttachedFile[], library: readonly LibraryEntry[], options: { workspace?: string } = {}): Promise<Map<string, FileEntry>> {
  const entries = new Map<string, FileEntry>();
  if (!files.length) return entries;
  const root = await folder(dataDir);
  const taken = new Set(library.map(s => s.id));
  const held = options.workspace === undefined ? undefined : await heldNames(options.workspace);
  for (const file of files) {
    if (entries.has(file.path) || !FILE_PATH.test(file.path)) continue;
    const copy = path.join(root, path.basename(file.path));
    const entry = { id: idFor(file.name, taken), kind: "file", label: file.name, ...(held ? { attached: { name: workspaceNameFor(file.name, held), path: copy } } : {}) } as const;
    entries.set(file.path, isPdf(file) ? { ...entry, ...await pdfTextCopy(copy) } : { ...entry, path: copy });
  }
  return entries;
}

interface References {
  fileReferences(): ReadonlyMap<string, number>;
  fileOwners?(): ReadonlyMap<string, string>;
  unreadList?(of: "files", threadId?: string): boolean;
}

export function fileLifecycle(dataDir: string, store: References, options: { firstSweepAfterMs?: number; sweepEveryMs?: number; log?: (line: string) => void } = {}) {
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.then(work, work);
    tail = result.catch(() => undefined);
    return result;
  };
  const carried = new Map<string, number>();
  const collect = async (paths: readonly string[], threadId?: string) => {
    // why: what an unread list named may look unused; it is taken once that message is gone
    if (store.unreadList?.("files", threadId) === true) return;
    let root: string;
    try { root = await folder(dataDir); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error; }
    const refs = store.fileReferences();
    for (const file of new Set(paths)) {
      if (!FILE_PATH.test(file) || (refs.get(file) ?? 0) > 0 || carried.has(file)) continue;
      const copy = path.join(root, path.basename(file));
      for (const gone of [copy, textCopyOf(copy)]) {
        try { await unlink(gone); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      }
    }
  };
  const sweep = () => serial(async () => {
    const root = await folder(dataDir);
    const names = await readdir(root);
    const copies = new Set(names.filter(name => NAME.test(name)));
    for (const name of names) {
      const of = name.slice(0, -".txt".length);
      if (name.endsWith(".txt") && NAME.test(of) && !copies.has(of)) await unlink(path.join(root, name)).catch(() => undefined);
      if (!NAME.test(name)) continue;
      const info = await lstat(path.join(root, name)).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs >= DAY_MS) await collect([`files/${name}`]);
    }
  });
  const sweepNow = () => { sweep().catch((error: unknown) => options.log?.(`attached-file sweep failed: ${String(error)}`)); };
  // why: open windows need time to say which copies their drafts keep before the first sweep
  const first = options.firstSweepAfterMs === undefined ? undefined : setTimeout(sweepNow, options.firstSweepAfterMs);
  first?.unref();
  const timer = options.sweepEveryMs === undefined ? undefined : setInterval(sweepNow, options.sweepEveryMs);
  timer?.unref();
  return {
    stop: () => { clearTimeout(first); clearInterval(timer); },
    // why: files of one chat wait only for that chat's lists; with no chat named, for every list
    collect: (paths: readonly string[], threadId?: string) => serial(() => collect(paths, threadId)),
    release: (paths: readonly string[]) => serial(() => collect(paths)),
    keep: (paths: readonly string[]) => serial(async () => {
      const missing: string[] = [];
      const root = await folder(dataDir);
      const at = new Date();
      for (const file of new Set(paths)) {
        if (!FILE_PATH.test(file)) { missing.push(file); continue; }
        const copy = path.join(root, path.basename(file));
        const info = await lstat(copy).catch(() => undefined);
        if (!info?.isFile()) { missing.push(file); continue; }
        await utimes(copy, at, at).catch(() => undefined);
      }
      return { missing };
    }),
    sending: (paths: readonly string[]): (() => void) => {
      for (const file of paths) carried.set(file, (carried.get(file) ?? 0) + 1);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        for (const file of paths) {
          const left = (carried.get(file) ?? 1) - 1;
          if (left > 0) carried.set(file, left); else carried.delete(file);
        }
      };
    },
    save: <T>(files: readonly AttachedFile[], append: () => T, threadId?: string): Promise<T> => serial(async () => {
      await checkFiles(dataDir, files, threadId === undefined || !store.fileOwners ? undefined : { threadId, owners: store.fileOwners() });
      return append();
    }),
    sweep,
  };
}
