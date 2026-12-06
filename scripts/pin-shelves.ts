// Regenerates the pinned package list for one platform from apps/server/src/packages/shelves.json.
//   node scripts/pin-shelves.ts [--python <python with pip>] [--cache <folder>] [--disk-only]
// Resolves every shelf together (one consistent set of versions), then each shelf alone against
// those versions to learn what it needs. Downloads every file once to measure it and check its
// checksum, installs the runtimes and wheels into a store under the cache to measure what they keep
// with bytecode, and writes apps/server/src/packages/pins/linux-x64.json. Needs the network, pip,
// npm and the shell's sandbox. --disk-only keeps the current list and measures it again.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readTarGz, readZip, unpackedBytes } from "../apps/server/src/packages/unpack.ts";
import { loadPins, PINS_FORMAT, type NpmPin, type Pins, type RuntimePin, type ShelfDef, type WheelPin } from "../apps/server/src/packages/pins.ts";
import { openStore } from "../apps/server/src/packages/store.ts";
import { sandboxCompile } from "../apps/server/src/packages/compile.ts";

const root = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const option = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1]! : fallback; };
const python = option("--python", "python3");
const cache = option("--cache", path.join(os.homedir(), ".cache", "gates-local-shelves"));
mkdirSync(cache, { recursive: true });

// The two runtimes, pinned by hand: bump these and rerun to move a release to new ones.
const PYTHON = { version: "3.13.18", release: "20261201", tag: "cp313" };
const NODE = { version: "24.23.0" };
const PLATFORM = {
  id: "linux-x64",
  pipPlatforms: [28, 27, 26, 25, 24, 17, 12, 5].map(minor => `manylinux_2_${minor}_x86_64`).concat(["manylinux2014_x86_64", "manylinux2010_x86_64", "manylinux1_x86_64"]),
  npm: { os: "linux", cpu: "x64", libc: "glibc" },
  pythonAsset: `cpython-${PYTHON.version}+${PYTHON.release}-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz`,
  nodeAsset: `node-v${NODE.version}-linux-x64.tar.gz`,
};

const defs = (JSON.parse(readFileSync(path.join(root, "apps/server/src/packages/shelves.json"), "utf8")) as { shelves: ShelfDef[] }).shelves;

async function fetchCached(url: string): Promise<Buffer> {
  const file = path.join(cache, createHash("sha256").update(url).digest("hex").slice(0, 24) + "-" + path.basename(new URL(url).pathname));
  if (existsSync(file)) return readFileSync(file);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  writeFileSync(file, body);
  return body;
}

const fetchFromCache: typeof fetch = async input => new Response(new Uint8Array(await fetchCached(String(input))));
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

// ---- Python ----
type Report = { install: { metadata: { name: string; version: string }; download_info: { url: string; archive_info: { hashes: { sha256: string } } } }[] };
const normal = (name: string) => name.toLowerCase().replace(/[-_.]+/g, "-");

function resolve(names: readonly string[], constraints?: string): Report["install"] {
  const report = path.join(cache, `report-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  execFileSync(python, ["-m", "pip", "install", "--dry-run", "--quiet", "--ignore-installed", "--no-cache-dir", "--report", report,
    "--only-binary=:all:", ...PLATFORM.pipPlatforms.flatMap(p => ["--platform", p]),
    "--python-version", PYTHON.version.split(".").slice(0, 2).join("."), "--implementation", "cp", "--abi", PYTHON.tag, "--abi", "abi3", "--abi", "none",
    ...(constraints ? ["-c", constraints] : []), ...names], { stdio: ["ignore", "inherit", "inherit"] });
  return (JSON.parse(readFileSync(report, "utf8")) as Report).install;
}

async function pinPython(): Promise<WheelPin[]> {
  const all = resolve(defs.flatMap(d => d.python));
  const constraints = path.join(cache, "constraints.txt");
  writeFileSync(constraints, all.map(i => `${i.metadata.name}==${i.metadata.version}`).join("\n") + "\n");
  const shelvesOf = new Map<string, string[]>();
  for (const def of defs) {
    if (def.python.length === 0) continue;
    for (const item of resolve(def.python, constraints)) {
      const key = normal(item.metadata.name);
      shelvesOf.set(key, [...shelvesOf.get(key) ?? [], def.id]);
    }
  }
  const wheels: WheelPin[] = [];
  for (const item of all) {
    const url = item.download_info.url;
    if (!url.endsWith(".whl")) throw new Error(`${item.metadata.name} resolved to a file that is not a wheel: ${url}`);
    const data = await fetchCached(url);
    const digest = sha256(data);
    if (digest !== item.download_info.archive_info.hashes.sha256) throw new Error(`${url}: checksum differs from the index`);
    const name = normal(item.metadata.name);
    wheels.push({ name, version: item.metadata.version, url, hash: `sha256:${digest}`, size: data.length, unpacked: unpackedBytes(readZip(data)), shelves: shelvesOf.get(name) ?? [] });
  }
  return wheels.toSorted((a, b) => a.name.localeCompare(b.name));
}

// ---- npm ----
type LockEntry = { version?: string; resolved?: string; integrity?: string; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; peerDependencies?: Record<string, string>; peerDependenciesMeta?: Record<string, { optional?: boolean }>; bin?: Record<string, string> | string; os?: string[]; cpu?: string[]; libc?: string[]; dev?: boolean; link?: boolean; name?: string };

const fits = (want: string[] | undefined, have: string) => want === undefined || (want.some(w => !w.startsWith("!")) ? want.includes(have) : !want.includes(`!${have}`));

const nameOf = (lockPath: string, entry: LockEntry) => entry.name ?? lockPath.slice(lockPath.lastIndexOf("node_modules/") + "node_modules/".length);

/** The lock path Node would load `dep` from when asked by the package at `from`. */
function locate(packages: Record<string, LockEntry>, from: string, dep: string): string | undefined {
  for (let base = from; ; base = base.slice(0, Math.max(0, base.lastIndexOf("/node_modules/")))) {
    const candidate = base === "" ? `node_modules/${dep}` : `${base}/node_modules/${dep}`;
    if (packages[candidate]) return candidate;
    if (base === "") return undefined;
  }
}

async function pinNode(): Promise<NpmPin[]> {
  const work = path.join(cache, `npm-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  const dependencies = Object.fromEntries(defs.flatMap(d => d.node).map(name => [name, "latest"]));
  writeFileSync(path.join(work, "package.json"), JSON.stringify({ name: "shelves", private: true, dependencies }, null, 2));
  execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: work, stdio: ["ignore", "inherit", "inherit"] });
  const lock = JSON.parse(readFileSync(path.join(work, "package-lock.json"), "utf8")) as { packages: Record<string, LockEntry> };
  const packages = Object.fromEntries(Object.entries(lock.packages).filter(([key, entry]) => key !== "" && !entry.link
    && fits(entry.os, PLATFORM.npm.os) && fits(entry.cpu, PLATFORM.npm.cpu) && fits(entry.libc, PLATFORM.npm.libc)));
  const shelvesOf = new Map<string, Set<string>>();
  for (const def of defs) {
    const seen = new Set<string>();
    const walk = (at: string) => {
      if (seen.has(at)) return;
      seen.add(at);
      const entry = packages[at]!;
      const required = { ...entry.dependencies, ...entry.optionalDependencies, ...Object.fromEntries(Object.entries(entry.peerDependencies ?? {}).filter(([peer]) => !entry.peerDependenciesMeta?.[peer]?.optional)) };
      for (const dep of Object.keys(required)) {
        const found = locate(packages, at, dep);
        if (found) walk(found);
        else if (!entry.optionalDependencies?.[dep] && entry.peerDependencies?.[dep] === undefined) throw new Error(`${at} needs ${dep}, which the lock does not hold`);
      }
    };
    for (const name of def.node) walk(`node_modules/${name}`);
    for (const at of seen) shelvesOf.set(at, (shelvesOf.get(at) ?? new Set()).add(def.id));
  }
  const pins: NpmPin[] = [];
  for (const [at, entry] of Object.entries(packages)) {
    const shelves = shelvesOf.get(at);
    if (!shelves || !entry.resolved || !entry.integrity || !entry.version) continue;
    const data = await fetchCached(entry.resolved);
    const [algorithm, expected] = entry.integrity.split(" ")[0]!.split("-") as [string, string];
    if (algorithm !== "sha512" || createHash("sha512").update(data).digest("base64") !== expected) throw new Error(`${entry.resolved}: integrity differs from the registry`);
    const bins = typeof entry.bin === "string" ? { [nameOf(at, entry).split("/").pop()!]: entry.bin } : entry.bin;
    pins.push({ path: at, name: nameOf(at, entry), version: entry.version, url: entry.resolved, hash: `sha512:${Buffer.from(expected, "base64").toString("hex")}`,
      size: data.length, unpacked: unpackedBytes(readTarGz(data, 1)), ...(bins && Object.keys(bins).length > 0 ? { bins } : {}), shelves: [...shelves] });
  }
  return pins.toSorted((a, b) => a.path.localeCompare(b.path));
}

// ---- runtimes ----
async function pinRuntime(url: string, hash: string, version: string): Promise<RuntimePin> {
  const data = await fetchCached(url);
  if (sha256(data) !== hash) throw new Error(`${url}: checksum differs from the release's`);
  return { version, url, hash: `sha256:${hash}`, size: data.length, unpacked: unpackedBytes(readTarGz(data)) };
}

async function runtimes(): Promise<{ python: RuntimePin; node: RuntimePin }> {
  const pyBase = `https://github.com/astral-sh/python-build-standalone/releases/download/${PYTHON.release}`;
  const pySums = (await fetchCached(`${pyBase}/SHA256SUMS`)).toString("utf8");
  const pyHash = pySums.split("\n").find(line => line.endsWith(`  ${PLATFORM.pythonAsset}`))?.split(" ")[0];
  const nodeBase = `https://nodejs.org/dist/v${NODE.version}`;
  const nodeSums = (await fetchCached(`${nodeBase}/SHASUMS256.txt`)).toString("utf8");
  const nodeHash = nodeSums.split("\n").find(line => line.endsWith(`  ${PLATFORM.nodeAsset}`))?.split(" ")[0];
  if (!pyHash || !nodeHash) throw new Error("a runtime's checksum is missing from its release");
  return {
    python: await pinRuntime(`${pyBase}/${encodeURIComponent(PLATFORM.pythonAsset)}`, pyHash, PYTHON.version),
    node: await pinRuntime(`${nodeBase}/${PLATFORM.nodeAsset}`, nodeHash, NODE.version),
  };
}

// ---- Disk ----
// why: an install compiles Python bytecode beside the files, which the archives' sizes leave out
async function measureDisk(pins: Pins): Promise<Pins> {
  const store = openStore({ root: path.join(cache, "measure", pins.platform), pins, fetch: fetchFromCache, compile: sandboxCompile });
  for (const a of store.all) if (a.kind !== "npm" && !store.current(a)) await store.install(a, AbortSignal.timeout(600_000), () => {});
  store.collect(pins.shelves.flatMap(s => [{ shelf: s.id, language: "python" as const }, { shelf: s.id, language: "node" as const }]));
  const kept = (key: string) => {
    const artifact = store.all.find(a => a.key === key);
    const bytes = artifact === undefined ? undefined : store.keptBytes(artifact);
    if (bytes === undefined) throw new Error(`${key} was not kept, so its size on disk is unknown`);
    return bytes;
  };
  return {
    ...pins,
    python: { ...pins.python, disk: kept("runtime:python") },
    node: { ...pins.node, disk: kept("runtime:node") },
    wheels: pins.wheels.map(w => ({ ...w, disk: kept(`wheel:${w.name}`) })),
  };
}

const out = path.join(root, "apps/server/src/packages/pins", `${PLATFORM.id}.json`);
const listed = (): Pins => {
  const loaded = loadPins(out);
  if (!loaded.ok) throw new Error(loaded.message);
  return { ...loaded.pins, shelves: defs };
};
const fresh = async (): Promise<Pins> => {
  const { python: pythonRuntime, node: nodeRuntime } = await runtimes();
  return { format: PINS_FORMAT, platform: PLATFORM.id, pythonTag: PYTHON.tag, python: pythonRuntime, node: nodeRuntime, shelves: defs, wheels: await pinPython(), npm: await pinNode() };
};
const pins = await measureDisk(args.includes("--disk-only") ? listed() : await fresh());
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(pins, null, 1) + "\n");
const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
console.log(`wrote ${path.relative(root, out)}: ${pins.wheels.length} wheels, ${pins.npm.length} npm packages`);
for (const def of defs) {
  const py = pins.wheels.filter(w => w.shelves.includes(def.id)).reduce((s, w) => s + (w.disk ?? w.unpacked), 0);
  const js = pins.npm.filter(p => p.shelves.includes(def.id)).reduce((s, p) => s + p.unpacked, 0);
  console.log(`${def.label}: python ${mb(py)}, node ${mb(js)}`);
}
