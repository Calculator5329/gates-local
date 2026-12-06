import { crc32, gunzipSync, inflateRawSync } from "node:zlib";

export type ArchiveEntry =
  | { kind: "dir"; path: string }
  | { kind: "file"; path: string; executable: boolean; size: number; data: () => Buffer }
  | { kind: "symlink"; path: string; target: string };

export type ArchiveRead = { entries: ArchiveEntry[]; skippedLinks: number };

export function symlinkStaysInside(entry: { path: string; target: string }): boolean {
  if (entry.target === "" || entry.target.startsWith("/") || entry.target.includes("\\") || entry.target.includes("\0")) return false;
  const parts = [...entry.path.split("/").slice(0, -1), ...entry.target.split("/")];
  const kept: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") { if (kept.pop() === undefined) return false; } else kept.push(part);
  }
  return kept.length > 0;
}

export function unsafeName(name: string): boolean {
  if (name === "" || name.startsWith("/") || name.includes("\\") || name.includes("\0") || /^[A-Za-z]:/.test(name)) return true;
  return name.split("/").some(part => part === ".." || part === ".");
}

const clean = (name: string) => name.replace(/^\.\//, "").replace(/\/+$/, "");

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_COMMENT = 0xffff;
const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

export function readZip(zip: Buffer): ArchiveRead {
  const from = Math.max(0, zip.length - 22 - MAX_COMMENT);
  let end = -1;
  for (let i = zip.length - 22; i >= from; i--) if (zip.readUInt32LE(i) === EOCD) { end = i; break; }
  if (end < 0) throw new Error("not a zip archive");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw new Error("zip64 archives are not supported");
  const entries: ArchiveEntry[] = [];
  let skippedLinks = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== CENTRAL) throw new Error("the zip's directory is damaged");
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packed = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const mode = zip.readUInt32LE(at + 38) >>> 16;
    const local = zip.readUInt32LE(at + 42);
    const raw = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (unsafeName(clean(raw))) throw new Error(`the archive names an unsafe path: ${raw}`);
    const name = clean(raw);
    if ((mode & S_IFMT) === S_IFLNK) { skippedLinks++; continue; }
    if (raw.endsWith("/")) { entries.push({ kind: "dir", path: name }); continue; }
    if (method !== 0 && method !== 8) throw new Error(`${name}: compression method ${method} is not supported`);
    const data = () => {
      if (zip.readUInt32LE(local) !== LOCAL) throw new Error(`${name}: local header is damaged`);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(start, start + packed);
      // why: a file that inflates past the size its entry states stops there, not at memory's end
      const out = method === 0 ? Buffer.from(body) : inflateRawSync(body, { maxOutputLength: Math.max(1, size) });
      if (out.length !== size || crc32(out) !== crc) throw new Error(`${name}: does not match its checksum inside the archive`);
      return out;
    };
    entries.push({ kind: "file", path: name, executable: (mode & 0o111) !== 0, size, data });
  }
  return { entries, skippedLinks };
}

const field = (block: Buffer, start: number, length: number) => {
  const raw = block.subarray(start, start + length);
  const stop = raw.indexOf(0);
  return raw.toString("utf8", 0, stop < 0 ? raw.length : stop);
};

function octal(block: Buffer, start: number, length: number): number {
  // external: POSIX tar sets the top bit for sizes too large for octal digits (base-256)
  if ((block[start]! & 0x80) !== 0) {
    let value = 0;
    for (let i = start + 1; i < start + length; i++) value = value * 256 + block[i]!;
    return value;
  }
  const text = field(block, start, length).trim();
  return text === "" ? 0 : Number.parseInt(text, 8);
}

function paxRecords(body: Buffer): Map<string, string> {
  const records = new Map<string, string>();
  let at = 0;
  while (at < body.length) {
    const space = body.indexOf(0x20, at);
    if (space < 0) break;
    const length = Number.parseInt(body.toString("utf8", at, space), 10);
    if (!Number.isFinite(length) || length <= 0) break;
    const record = body.toString("utf8", space + 1, at + length - 1);
    const eq = record.indexOf("=");
    if (eq > 0) records.set(record.slice(0, eq), record.slice(eq + 1));
    at += length;
  }
  return records;
}

// external: npm packs every file under `package/`, which `strip` drops
export function readTarGz(archive: Buffer, strip = 0, maxOutputLength?: number): ArchiveRead {
  const tar = gunzipSync(archive, maxOutputLength === undefined ? {} : { maxOutputLength });
  const entries: ArchiveEntry[] = [];
  let skippedLinks = 0;
  let longName: string | undefined;
  let longLink: string | undefined;
  let pax = new Map<string, string>();
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512);
    if (header.every(byte => byte === 0)) break;
    const type = String.fromCharCode(header[156]!);
    const size = octal(header, 124, 12);
    const mode = octal(header, 100, 8);
    // why: a negative or unreadable size would hold the next header in place and loop forever
    if (!Number.isSafeInteger(size) || size < 0) throw new Error("the tar archive states an impossible size");
    const body = at + 512;
    at = body + Math.ceil(size / 512) * 512;
    if (at > tar.length) throw new Error("the tar archive ends early");
    if (type === "x") { pax = paxRecords(tar.subarray(body, body + size)); continue; }
    if (type === "g") continue;
    if (type === "L") { longName = field(tar, body, size); continue; }
    if (type === "K") { longLink = field(tar, body, size); continue; }
    const prefix = field(header, 345, 155);
    const plain = field(header, 0, 100);
    const raw = pax.get("path") ?? longName ?? (prefix ? `${prefix}/${plain}` : plain);
    const linkTarget = pax.get("linkpath") ?? longLink ?? field(header, 157, 100);
    if (pax.has("size") && Number(pax.get("size")) !== size) throw new Error("the tar archive states two sizes for one file");
    pax = new Map();
    longName = undefined;
    longLink = undefined;
    const parts = clean(raw).split("/").filter(part => part !== "");
    const name = parts.slice(strip).join("/");
    if (name === "") continue;
    if (unsafeName(name)) throw new Error(`the archive names an unsafe path: ${raw}`);
    if (type === "5") { entries.push({ kind: "dir", path: name }); continue; }
    if (type === "2") { entries.push({ kind: "symlink", path: name, target: linkTarget }); continue; }
    if (type === "1") { skippedLinks++; continue; }
    if (type !== "0" && type !== "\0" && type !== "7") continue;
    const start = body;
    entries.push({ kind: "file", path: name, executable: (mode & 0o111) !== 0, size, data: () => Buffer.from(tar.subarray(start, start + size)) });
  }
  return { entries, skippedLinks };
}

export const unpackedBytes = (read: ArchiveRead): number => read.entries.reduce((sum, entry) => sum + (entry.kind === "file" ? entry.size : 0), 0);
