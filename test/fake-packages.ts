// Test package archives and a fake package host for Settings › Packages.
// tarGz and zip build the archives the store unpacks; startFakePackages serves a small pinned list
// over loopback http, throttled so a download shows progress. The server reaches it through
// GATES_LOCAL_PACKAGES_ORIGIN and GATES_LOCAL_PACKAGES_LIST, never PyPI or npm.
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { crc32, gzipSync } from "node:zlib";
import type { Pins } from "../apps/server/src/packages/pins.ts";

export type FileSpec = { name: string; body: string | Buffer; mode?: number; link?: string };

// A spec with `link` is a symlink to that target (tar only).
export function tarGz(files: readonly FileSpec[]): Buffer {
  const blocks: Buffer[] = [];
  for (const file of files) {
    const body = Buffer.from(file.link === undefined ? file.body : "");
    const header = Buffer.alloc(512);
    header.write(file.name, 0, 100);
    if (file.link !== undefined) header.write(file.link, 157, 100);
    header.write(`${(file.mode ?? 0o644).toString(8).padStart(7, "0")}\0`, 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
    header.write("00000000000\0", 136);
    header.write("        ", 148);
    header.write(file.link === undefined ? "0" : "2", 156);
    header.write("ustar\0", 257);
    header.write("00", 263);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

// Stored (uncompressed) entries only, which is all the store's reader needs to see.
export function zip(files: readonly FileSpec[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const body = Buffer.from(file.body);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(crc32(body), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(crc32(body), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(body.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((0o100000 | (file.mode ?? 0o644)) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

export const sha256 = (data: Buffer) => `sha256:${createHash("sha256").update(data).digest("hex")}`;

const MB = 1e6;
const BYTES_PER_SECOND = 3 * MB;

// The real shelf labels, each holding one small package padded to a believable size.
function fakeList(): { pins: Pins; served: Map<string, Buffer> } {
  const served = new Map<string, Buffer>();
  const pin = (file: string, data: Buffer, unpacked = data.length) => {
    served.set(`/${file}`, data);
    return { url: `https://files.example.test/${file}`, hash: sha256(data), size: data.length, unpacked };
  };
  const wheel = (name: string, shelf: string, mb: number) => {
    const files = [
      { name: `${name}/__init__.py`, body: `VALUE = "${name}"\n` },
      { name: `${name}/data.bin`, body: randomBytes(mb * MB) },
      { name: `${name}-1.0.dist-info/METADATA`, body: `Name: ${name}\nVersion: 1.0\n` },
    ];
    return { name, version: "1.0", shelves: [shelf], ...pin(`${name}-1.0-py3-none-any.whl`, zip(files), mb * MB) };
  };
  const npm = (name: string, shelf: string, mb: number) => ({
    path: `node_modules/${name}`, name, version: "1.0.0", shelves: [shelf],
    ...pin(`${name}-1.0.0.tgz`, tarGz([
      { name: "package/package.json", body: JSON.stringify({ name, version: "1.0.0" }) },
      { name: "package/data.bin", body: randomBytes(mb * MB) },
    ]), mb * MB),
  });
  const pins: Pins = {
    format: 1, platform: "linux-x64", pythonTag: "cp313",
    python: { version: "3.13.0", ...pin("python.tar.gz", tarGz([
      { name: "python/bin/python3.13", body: "#!/usr/bin/bash\nexec /usr/bin/python3 \"$@\"\n", mode: 0o755 },
      { name: "python/lib/data.bin", body: randomBytes(4 * MB) },
    ]), 4 * MB) },
    node: { version: "24.0.0", ...pin("node.tar.gz", tarGz([{ name: "node/data.bin", body: randomBytes(3 * MB) }]), 3 * MB) },
    shelves: [
      { id: "starter", label: "Starter", python: ["pyalpha"], node: ["jsalpha"] },
      { id: "data", label: "Data", python: ["pybeta"], node: ["jsbeta"] },
      { id: "web", label: "Web and apps", python: ["pygamma"], node: ["jsgamma"] },
      { id: "tools", label: "Tools", python: [], node: ["jsdelta"], pythonIn: "web" },
    ],
    wheels: [wheel("pyalpha", "starter", 9), wheel("pybeta", "data", 12), wheel("pygamma", "web", 4)],
    npm: [npm("jsalpha", "starter", 3), npm("jsbeta", "data", 2), npm("jsgamma", "web", 5), npm("jsdelta", "tools", 3)],
  };
  return { pins, served };
}

// The Data shelf's Python wheel arrives altered the first time, so a test sees a failure and Retry.
const FAILS_FIRST = "/pybeta-1.0-py3-none-any.whl";

export async function startFakePackages(dir: string): Promise<{ origin: string; list: string; reset: () => void; close: () => Promise<void> }> {
  const { pins, served } = fakeList();
  const list = path.join(dir, "packages-list.json");
  writeFileSync(list, JSON.stringify(pins));
  let failed = false;
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://fake").pathname;
    const data = served.get(pathname);
    if (data === undefined) { res.writeHead(404).end(); return; }
    let body = data;
    if (pathname === FAILS_FIRST && !failed) {
      failed = true;
      body = Buffer.from(data);
      body.writeUInt8(body.readUInt8(40) ^ 0xff, 40);
    }
    res.writeHead(200, { "content-length": body.length });
    let at = 0;
    const step = Math.ceil(BYTES_PER_SECOND / 10);
    const timer = setInterval(() => {
      res.write(body.subarray(at, at + step));
      at += step;
      if (at >= body.length) { clearInterval(timer); res.end(); }
    }, 100);
    res.on("close", () => clearInterval(timer));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    list,
    reset: () => { failed = false; },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
