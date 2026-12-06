import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { probeSandbox, runSandbox } from "@gates-local/harness/sandbox";
import { sha256, tarGz, zip } from "../../../../test/fake-packages.ts";
import type { PackageLanguage, PackagesStatus } from "@gates-local/contracts";
import type { HandlerContext } from "../ws/server.ts";
import { createPackages, type Packages } from "./index.ts";
import type { Pins } from "./pins.ts";
import { openStore, StoreError, type Cell } from "./store.ts";
import { readTarGz } from "./unpack.ts";

const made: string[] = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

// Every symlink under a folder, found without following any of them.
const linksIn = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(e =>
  e.isSymbolicLink() ? [path.join(folder, e.name)] : e.isDirectory() ? linksIn(path.join(folder, e.name)) : []);
const tgz = (name: string, version: string) => tarGz([{ name: "package/package.json", body: JSON.stringify({ name, version }) }]);
// Where a link lands, read from the folder it really sits in.
const lands = (at: string) => path.resolve(realpathSync.native(path.dirname(at)), readlinkSync(at));

// A two-shelf list served from memory: Aye holds python `demoa` and npm `scripted`, Bee holds `demob`.
function fixture() {
  const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), "gl-store-")));
  made.push(base);
  const marker = path.join(base, "install-script-ran");
  const served = new Map<string, Buffer>();
  const pin = (url: string, data: Buffer) => {
    served.set(url, data);
    return { url, hash: sha256(data), size: data.length, unpacked: data.length };
  };
  const wheel = (name: string, shelf: string) => ({
    name, version: "1.0", shelves: [shelf],
    ...pin(`https://files.example.test/${name}-1.0-py3-none-any.whl`, zip([
      { name: `${name}/__init__.py`, body: `VALUE = "${name}"\n` },
      { name: `${name}-1.0.dist-info/METADATA`, body: `Name: ${name}\nVersion: 1.0\n` },
    ])),
  });
  const pins: Pins = {
    format: 1, platform: "linux-x64", pythonTag: "cp313",
    python: { version: "3.13.0", ...pin("https://runtimes.example.test/python.tar.gz", tarGz([
      { name: "python/bin/python3.13", body: "#!/usr/bin/bash\nexec /usr/bin/python3 \"$@\"\n", mode: 0o755 },
    ])) },
    node: { version: "24.0.0", ...pin("https://runtimes.example.test/node.tar.gz", tarGz([{ name: "node/README.md", body: "node\n" }])) },
    shelves: [
      { id: "aye", label: "Aye", python: ["demoa"], node: ["scripted"] },
      { id: "bee", label: "Bee", python: ["demob"], node: [] },
    ],
    wheels: [wheel("demoa", "aye"), wheel("demob", "bee")],
    npm: [{
      path: "node_modules/scripted", name: "scripted", version: "1.0.0", shelves: ["aye"],
      ...pin("https://registry.example.test/scripted-1.0.0.tgz", tarGz([
        { name: "package/package.json", body: JSON.stringify({ name: "scripted", version: "1.0.0", scripts: { preinstall: "node mark.js", install: "node mark.js", postinstall: "node mark.js" } }) },
        { name: "package/mark.js", body: `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran")\n` },
      ])),
    }],
  };
  const tampered = new Set<string>();
  const stalled = new Set<string>();
  const fetchFake: typeof fetch = async (input, init) => {
    const url = String(input);
    const data = served.get(url);
    if (!data) return new Response(null, { status: 404 });
    if (stalled.has(url)) {
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(data.subarray(0, 10)));
          init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason), { once: true });
        },
      }));
    }
    if (!tampered.has(url)) return new Response(new Uint8Array(data));
    const changed = Buffer.from(data);
    changed.writeUInt8(changed.readUInt8(changed.length - 30) ^ 0xff, changed.length - 30);
    return new Response(new Uint8Array(changed));
  };
  const root = path.join(base, "store");
  const store = openStore({ root, pins, fetch: fetchFake });
  const installAll = async (cells: readonly Cell[]) => {
    for (const artifact of store.missing(cells)) await store.install(artifact, AbortSignal.timeout(10_000), () => {});
  };
  const pinsFile = path.join(base, "pins.json");
  writeFileSync(pinsFile, JSON.stringify(pins));
  const service = (fetchWith: typeof fetch = fetchFake) => createPackages({ dir: path.join(base, "packages"), pinsFile, platform: "linux", fetch: fetchWith });
  return { base, root, marker, pins, pinsFile, store, tampered, stalled, fetchFake, installAll, service };
}

const desk: HandlerContext = { clientId: 1 };
const cellState = (status: PackagesStatus, shelf: string, language: PackageLanguage) =>
  status.cells.find(c => c.shelf === shelf && c.language === language)?.state;

async function settle(packages: Packages, done: (status: PackagesStatus) => boolean): Promise<PackagesStatus> {
  let latest = packages.handlers["packages.status"]({}, desk);
  if (done(latest)) return latest;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error(`still waiting: ${JSON.stringify(latest.cells)}`)); }, 10_000);
    const off = packages.onChange(status => {
      latest = status;
      if (done(status)) { clearTimeout(timer); off(); resolve(status); }
    });
  });
}

describe("the Packages switches", () => {
  it("switching a shelf off mid-download stops it and frees what it took; the other shelf stays on", async () => {
    const { base, pins, stalled, service } = fixture();
    const packages = service();
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    const onlyAye = await settle(packages, s => cellState(s, "aye", "python") === "on");
    stalled.add(pins.wheels[1]!.url);
    const started = await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: true }, desk);
    expect(cellState(started, "bee", "python")).toBe("downloading");
    const after = await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: false }, desk);
    expect(cellState(after, "bee", "python")).toBe("off");
    expect(cellState(after, "aye", "python")).toBe("on");
    expect(after.diskBytes).toBe(onlyAye.diskBytes);
    const kept = path.join(base, "packages", "linux-x64");
    expect(readdirSync(path.join(kept, "wheels"))).toEqual(["demoa-1.0"]);
    const off = await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: false }, desk);
    expect(off.diskBytes).toBe(0);
    expect(readdirSync(path.join(kept, "wheels"))).toEqual([]);
    expect(readdirSync(path.join(kept, "runtimes"))).toEqual([]);
    packages.close();
  });

  it("switched on again while the switch-off is still stopping its download, the shelf ends on", async () => {
    const { pins, stalled, service } = fixture();
    const packages = service();
    stalled.add(pins.wheels[1]!.url);
    await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: true }, desk);
    const stopping = packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: false }, desk);
    stalled.clear();
    await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: true }, desk);
    await stopping;
    await settle(packages, s => cellState(s, "bee", "python") === "on");
    packages.close();
  });

  it("a failed file leaves its shelf's other downloads stoppable by the switch", async () => {
    const { pins, pinsFile, tampered, stalled, fetchFake, service } = fixture();
    const [demoa, demob] = pins.wheels as [Pins["wheels"][number], Pins["wheels"][number]];
    const both: Pins = { ...pins, shelves: [{ ...pins.shelves[0]!, python: ["demoa", "demob"] }, pins.shelves[1]!], wheels: [demoa, { ...demob, shelves: ["aye", "bee"] }] };
    writeFileSync(pinsFile, JSON.stringify(both));
    tampered.add(demoa.url);
    stalled.add(demob.url);
    const signals = new Map<string, AbortSignal>();
    const watching: typeof fetch = (input, init) => { if (init?.signal) signals.set(String(input), init.signal); return fetchFake(input, init); };
    const packages = service(watching);
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await expect.poll(() => signals.has(demob.url)).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 50));
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: false }, desk);
    expect(signals.get(demob.url)?.aborted, "the stalled download was stopped").toBe(true);
    packages.close();
  });

  it("a download the app closed during comes back failed, and Retry finishes it", async () => {
    const { pins, stalled, service } = fixture();
    stalled.add(pins.wheels[0]!.url);
    const first = service();
    await first.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    first.close();
    stalled.clear();
    const again = service();
    const status = again.handlers["packages.status"]({}, desk);
    expect(status.cells.find(c => c.shelf === "aye" && c.language === "python")).toMatchObject({ state: "failed", message: "The download stopped when the app closed. Retry." });
    again.handlers["packages.retry"]({ shelf: "aye", language: "python" }, desk);
    await settle(again, s => cellState(s, "aye", "python") === "on");
    again.close();
  });

  it("sizes before a switch are what the install will keep, and with every shelf on the total is the disk", async () => {
    const { pins, pinsFile, service } = fixture();
    const [demoa, demob] = pins.wheels as [Pins["wheels"][number], Pins["wheels"][number]];
    const measured: Pins = { ...pins, python: { ...pins.python, disk: pins.python.unpacked + 500 }, wheels: [{ ...demoa, disk: demoa.unpacked + 70 }, { ...demob, disk: demob.unpacked + 90 }] };
    writeFileSync(pinsFile, JSON.stringify(measured));
    const packages = service();
    const before = packages.handlers["packages.status"]({}, desk);
    expect(before.cells.find(c => c.shelf === "aye" && c.language === "python")?.bytes).toBe(demoa.unpacked + 70);
    expect(before.runtimes).toEqual({ python: pins.python.unpacked + 500, node: pins.node.unpacked });
    expect(before.allBytes).toBe(pins.python.unpacked + 500 + pins.node.unpacked + demoa.unpacked + 70 + demob.unpacked + 90 + pins.npm[0]!.unpacked);
    for (const cell of before.cells) await packages.handlers["packages.set"]({ shelf: cell.shelf, language: cell.language, on: true }, desk);
    const all = await settle(packages, s => s.cells.every(c => c.state === "on"));
    expect(all.allBytes).toBe(all.diskBytes);
    expect(all.runtimes.python + all.runtimes.node).toBe(all.runtimeBytes);
    packages.close();
  });

  it("counts what the shell asked for and did not get, nowhere but its own file", async () => {
    const { base, service } = fixture();
    const packages = service();
    const asked = packages.mounts()?.asked;
    asked?.([{ language: "python", name: "scipy" }]);
    asked?.([{ language: "python", name: "scipy" }, { language: "node", name: "d3" }]);
    const saved = JSON.parse(readFileSync(path.join(base, "packages", "asks.json"), "utf8")) as { asks: { name: string; times: number }[] };
    expect(saved.asks.map(a => [a.name, a.times]).toSorted()).toEqual([["d3", 1], ["scipy", 2]]);
    packages.close();
  });
});

describe("the package store", () => {
  it("refuses an archive that does not match its checksum and writes nothing", async () => {
    const { root, pins, store, tampered } = fixture();
    const demoa = pins.wheels[0]!;
    tampered.add(demoa.url);
    const artifact = store.missing([{ shelf: "aye", language: "python" }]).find(a => a.key === "wheel:demoa")!;
    const failure = store.install(artifact, AbortSignal.timeout(10_000), () => {});
    await expect(failure).rejects.toThrow(StoreError);
    await expect(failure).rejects.toThrow("did not match its checksum; nothing was installed.");
    expect(existsSync(path.join(root, "wheels"))).toBe(false);
    expect(existsSync(path.join(root, ".work")) ? readdirSync(path.join(root, ".work")) : []).toEqual([]);
    expect(store.diskBytes()).toBe(0);
  });

  it("keeps a runtime's links inside it, even one that reaches out through another link", async () => {
    const { base, pins } = fixture();
    const data = tarGz([
      { name: "python/bin/python3.13", body: "#!/usr/bin/bash\n", mode: 0o755 },
      { name: "python/lib/a/b/up", body: "", link: ".." },
      { name: "python/lib/a/b/up/c/out", body: "", link: "../../../.." },
      { name: "python/lib/a/same", body: "", link: "b" },
      { name: "python/lib/through", body: "", link: "a/b/up/../../../../x" },
    ]);
    const python = { ...pins.python, url: "https://runtimes.example.test/linked.tar.gz", hash: sha256(data), size: data.length };
    const get: typeof fetch = async () => new Response(new Uint8Array(data));
    const store = openStore({ root: path.join(base, "linked"), pins: { ...pins, python }, fetch: get });
    const runtime = store.missing([{ shelf: "aye", language: "python" }]).find(a => a.kind === "runtime")!;
    await store.install(runtime, AbortSignal.timeout(10_000), () => {});
    const dir = path.join(base, "linked", "runtimes");
    const links = linksIn(dir);
    expect(links.filter(at => !lands(at).startsWith(dir + path.sep))).toEqual([]);
    expect(links.map(at => path.basename(at)).toSorted()).toEqual(["same", "up"]);
  });

  it("follows HTTPS redirects, and refuses one to plain HTTP before asking that server", async () => {
    const { base, pins, fetchFake } = fixture();
    const demoa = pins.wheels[0]!;
    const asked: string[] = [];
    const hops = new Map([["https://a.example.test/w", "https://b.example.test/w"], ["https://b.example.test/w", demoa.url], ["https://c.example.test/w", "http://plain.example.test/w"], ["http://plain.example.test/w", demoa.url]]);
    // why: like fetch, the fake follows redirects itself unless asked not to
    const get: typeof fetch = async (input, init) => {
      const url = String(input);
      asked.push(url);
      const next = hops.get(url);
      if (next === undefined) return fetchFake(input, init);
      return init?.redirect === "manual" ? new Response(null, { status: 302, headers: { location: next } }) : get(next, init);
    };
    const via = (url: string) => openStore({ root: path.join(base, url.slice(8, 9)), pins: { ...pins, wheels: [{ ...demoa, url }] }, fetch: get });
    const followed = via("https://a.example.test/w");
    await followed.install(followed.missing([{ shelf: "aye", language: "python" }]).find(a => a.kind === "wheel")!, AbortSignal.timeout(10_000), () => {});
    expect(followed.diskBytes()).toBeGreaterThan(0);
    const refused = via("https://c.example.test/w");
    const install = refused.install(refused.missing([{ shelf: "aye", language: "python" }]).find(a => a.kind === "wheel")!, AbortSignal.timeout(10_000), () => {});
    await expect(install).rejects.toThrow("redirected away from HTTPS");
    expect(asked).not.toContain("http://plain.example.test/w");
  });

  it("a record that cannot be saved leaves no folder behind for Retry or collect to miss", async () => {
    const { root, store } = fixture();
    const wheel = store.missing([{ shelf: "aye", language: "python" }]).find(a => a.key === "wheel:demoa")!;
    mkdirSync(path.join(root, "installed.json", "blocked"), { recursive: true });
    await expect(store.install(wheel, AbortSignal.timeout(10_000), () => {})).rejects.toThrow();
    expect(store.diskBytes()).toBe(0);
    expect(readdirSync(path.join(root, "wheels"))).toEqual([]);
  });

  it("after an update changes a pin, no folder of the old version is left behind", async () => {
    const { root, pins, installAll } = fixture();
    await installAll([{ shelf: "aye", language: "python" }]);
    const data = zip([{ name: "demoa/__init__.py", body: "VALUE = 2\n" }]);
    const demoa = { ...pins.wheels[0]!, version: "2.0", url: "https://files.example.test/demoa-2.0-py3-none-any.whl", hash: sha256(data), size: data.length, unpacked: data.length };
    const get: typeof fetch = async () => new Response(new Uint8Array(data));
    const updated = openStore({ root, pins: { ...pins, wheels: [demoa, pins.wheels[1]!] }, fetch: get });
    const [wheel] = updated.missing([{ shelf: "aye", language: "python" }]);
    await updated.install(wheel!, AbortSignal.timeout(10_000), () => {});
    expect(readdirSync(path.join(root, "wheels"))).toEqual(["demoa-2.0"]);
    const older = openStore({ root, pins, fetch: get });
    older.collect([]);
    expect(readdirSync(path.join(root, "wheels")), "a version no pin names is freed too").toEqual([]);
  });

  it("after an update changes an npm parent, a package nested in it is fetched again", async () => {
    const { root, pins, fetchFake } = fixture();
    const served = new Map<string, Buffer>();
    const npm = (at: string, name: string, version: string) => {
      const data = tgz(name, version);
      const url = `https://registry.example.test/${name}-${version}.tgz`;
      served.set(url, data);
      return { path: at, name, version, shelves: ["aye"], url, hash: sha256(data), size: data.length, unpacked: data.length };
    };
    const get: typeof fetch = async (input, init) => {
      const data = served.get(String(input));
      return data ? new Response(new Uint8Array(data)) : fetchFake(input, init);
    };
    const child = npm("node_modules/p/node_modules/c", "c", "1.0.0");
    const cell: Cell = { shelf: "aye", language: "node" };
    const first = openStore({ root, pins: { ...pins, npm: [npm("node_modules/p", "p", "1.0.0"), child] }, fetch: get });
    for (const a of first.missing([cell])) await first.install(a, AbortSignal.timeout(10_000), () => {});
    const next = openStore({ root, pins: { ...pins, npm: [npm("node_modules/p", "p", "2.0.0"), child] }, fetch: get });
    next.collect([cell]);
    for (const a of next.missing([cell])) await next.install(a, AbortSignal.timeout(10_000), () => {});
    expect(next.complete(cell)).toBe(true);
    expect(existsSync(path.join(root, "npm", "node_modules/p/node_modules/c/package.json"))).toBe(true);
  });

  it("refuses a tar that states a negative size instead of reading it forever", () => {
    const tar = gunzipSync(tarGz([{ name: "package/a.txt", body: "a" }]));
    tar.write("-0000001000\0", 124, "latin1");
    expect(() => readTarGz(gzipSync(tar), 1)).toThrow("impossible size");
  });

  it("unpacks an npm package without running its install scripts", async () => {
    const { root, marker, installAll } = fixture();
    await installAll([{ shelf: "aye", language: "node" }]);
    expect(readFileSync(path.join(root, "npm", "node_modules", "scripted", "mark.js"), "utf8")).toContain("install-script-ran");
    expect(existsSync(marker)).toBe(false);
  });
});

const probe = await probeSandbox();
const mustRun = process.platform === "linux" && process.env["GATES_LOCAL_REQUIRE_HOST_TOOLS"] === "1";
const absent = !mustRun && (process.platform !== "linux" || !existsSync("/usr/bin/python3")
  || (!probe.available && /bubblewrap|cannot create its sandbox/.test(probe.reason)));

describe.skipIf(absent)("the shell with one shelf on and one off", () => {
  it("imports from the shelf that is on; the one that is off is not importable and pip names it", async () => {
    const { base, pins, store, installAll } = fixture();
    const aye: Cell = { shelf: "aye", language: "python" };
    await installAll([aye, { shelf: "bee", language: "python" }]);
    const asks: string[] = [];
    mkdirSync(path.join(base, "ws"));
    const mounts = store.mounts([aye], new Map(pins.shelves.map(s => [s.id, s.label])));
    const out = await runSandbox({
      command: "python3 -c 'import demoa; print(demoa.VALUE)'; python3 -c 'import demob'; ls /opt/gates/py; pip install demob; echo rc=$?",
      sources: [], workspace: path.join(base, "ws"),
      shelves: { ...mounts, asked: found => asks.push(...found.map(a => a.name)) },
    });
    expect(out).toContain("demoa\n");
    expect(out).toContain("No module named 'demob'");
    expect(out).toContain("package demob is on the Bee shelf, which is switched off");
    expect(out).toContain("rc=1");
    expect(asks).toContain("demob");
  });
});
