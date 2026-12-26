import { afterAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { probeSandbox, runSandbox } from "@gates-local/harness/sandbox";
import { sha256, tarGz, zip } from "../../../../test/fake-packages.ts";
import type { PackageLanguage, PackagesStatus } from "@gates-local/contracts";
import type { HandlerContext } from "../ws/server.ts";
import { createPackages, type Packages, type PackagesDeps } from "./index.ts";
import type { Pins } from "./pins.ts";
import { openStore, StoreError, type Cell } from "./store.ts";
import { readTarGz } from "./unpack.ts";

const made: string[] = [];
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

// Every symlink under a folder, found without following any of them.
const linksIn = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(e =>
  e.isSymbolicLink() ? [path.join(folder, e.name)] : e.isDirectory() ? linksIn(path.join(folder, e.name)) : []);
const tgz = (name: string, version: string) => tarGz([{ name: "package/package.json", body: JSON.stringify({ name, version }) }]);
const AT_ONCE = { idleMs: 30_000, againMs: [0, 0] };
const NO_SYNC = { tree: async () => {}, file: () => {} };
// /dev/full answers every write as a full disk does; the failed write then clears the link away.
const fillFor = (file: string) => symlinkSync("/dev/full", `${file}.${process.pid}.tmp`);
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
  const store = openStore({ root, pins, fetch: fetchFake, sync: NO_SYNC });
  const installAll = async (cells: readonly Cell[]) => {
    for (const artifact of store.missing(cells)) await store.install(artifact, AbortSignal.timeout(10_000), () => {});
  };
  const pinsFile = path.join(base, "pins.json");
  writeFileSync(pinsFile, JSON.stringify(pins));
  const service = (fetchWith: typeof fetch = fetchFake, more: Partial<PackagesDeps> = {}) =>
    createPackages({ dir: path.join(base, "packages"), pinsFile, platform: "linux", fetch: fetchWith, sync: NO_SYNC, ...more });
  return { base, root, wheel, marker, pins, pinsFile, store, tampered, stalled, fetchFake, installAll, service };
}

const desk: HandlerContext = { clientId: 1 };
const cellState = (status: PackagesStatus, shelf: string, language: PackageLanguage) =>
  status.cells.find(c => c.shelf === shelf && c.language === language)?.state;

const cellMessage = (status: PackagesStatus, shelf: string, language: PackageLanguage) =>
  status.cells.find(c => c.shelf === shelf && c.language === language)?.message;
// A body that breaks off after its first bytes, as a dropped connection does.
const cutOff = (data: Uint8Array) => new Response(new ReadableStream({
  start(controller) { controller.enqueue(data.subarray(0, 10)); },
  pull(controller) { controller.error(new TypeError("terminated")); },
}, { highWaterMark: 0 }));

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
  it("an update blocks new shelf downloads and retries before saving the switch", async () => {
    const { service } = fixture();
    const packages = service(undefined, { admit: () => { throw new Error("Updating"); } });
    const ref = { shelf: "aye", language: "python" } as const;
    try {
      await expect(packages.handlers["packages.set"]({ ...ref, on: true }, desk)).rejects.toThrow("Updating");
      expect(() => packages.handlers["packages.retry"](ref, desk)).toThrow("Updating");
      expect(cellState(packages.handlers["packages.status"]({}, desk), "aye", "python")).toBe("off");
    } finally { packages.close(); }
  });
  it("switching a shelf off mid-download stops it and frees what it took; the other shelf stays on", async () => {
    const { base, pins, stalled, service } = fixture();
    const packages = service();
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    const onlyAye = await settle(packages, s => cellState(s, "aye", "python") === "on");
    stalled.add(pins.wheels[1]!.url);
    const started = await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: true }, desk);
    expect(cellState(started, "bee", "python")).toBe("downloading");
    const installing = packages.installing();
    const after = await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: false }, desk);
    expect(cellState(after, "bee", "python")).toBe("off");
    expect(cellState(after, "aye", "python")).toBe("on");
    expect(installing).toBe(true);
    expect(packages.installing()).toBe(false);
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

  it.each([false, true])("a shelf waiting for a cancelled runtime starts a fresh download unless switched off too (off: %s)", async off => {
    const { pins, service, fetchFake } = fixture();
    let finish!: () => void;
    const closing = new Promise<void>(resolve => { finish = resolve; });
    let first: AbortSignal | undefined;
    let requests = 0;
    const packages = service(async (input, init) => {
      if (String(input) === pins.python.url && ++requests === 1) {
        first = init?.signal ?? undefined;
        await closing;
        first?.throwIfAborted();
      }
      return fetchFake(input, init);
    }, { free: async () => 1e9 });
    const set = (shelf: string, on: boolean) => packages.handlers["packages.set"]({ shelf, language: "python", on }, desk);
    try {
      await set("aye", true);
      await expect.poll(() => requests).toBe(1);
      await set("aye", false);
      expect(first?.aborted).toBe(true);
      await set("bee", true);
      await new Promise<void>(resolve => setImmediate(resolve));
      const stopping = off ? set("bee", false) : undefined;
      finish();
      await stopping;
      const status = await settle(packages, s => cellState(s, "bee", "python") !== "downloading");
      expect(cellState(status, "bee", "python")).toBe(off ? "off" : "on");
      expect(requests).toBe(off ? 1 : 2);
    } finally {
      finish();
      packages.close();
    }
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

  it("a file whose connection drops is asked for again, and the shelf ends on", async () => {
    const { pins, fetchFake, service } = fixture();
    const { url } = pins.wheels[0]!;
    let asked = 0;
    const dropping: typeof fetch = async (input, init) => {
      const response = await fetchFake(input, init);
      return String(input) === url && ++asked <= 2 ? cutOff(new Uint8Array(await response.arrayBuffer())) : response;
    };
    const packages = service(dropping, { waits: AT_ONCE });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    const status = await settle(packages, s => cellState(s, "aye", "python") !== "downloading");
    expect([cellState(status, "aye", "python"), cellMessage(status, "aye", "python"), asked]).toEqual(["on", undefined, 3]);
    packages.close();
  });

  it.each([503, 429, 408, "closed early"])("an answer of %s is asked for again", async first => {
    const { pins, fetchFake, service } = fixture();
    let asked = 0;
    const packages = service(async (input, init) => {
      const response = await fetchFake(input, init);
      if (String(input) !== pins.wheels[0]!.url || ++asked > 1) return response;
      return typeof first === "number" ? new Response(null, { status: first }) : new Response((await response.arrayBuffer()).slice(0, 10));
    }, { waits: AT_ONCE });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    const status = await settle(packages, s => cellState(s, "aye", "python") !== "downloading");
    expect([cellState(status, "aye", "python"), cellMessage(status, "aye", "python")]).toEqual(["on", undefined]);
    packages.close();
  });

  it("two shelves switched on together fetch what they share once, and never replace it under the one already on", async () => {
    const { pins, pinsFile, wheel, fetchFake, service } = fixture();
    const both = { ...wheel("both", "aye"), shelves: ["aye", "bee"] };
    writeFileSync(pinsFile, JSON.stringify({ ...pins, wheels: [...pins.wheels, both] }));
    const asked: string[] = [];
    let open!: () => void;
    const gate = new Promise<void>(resolve => { open = resolve; });
    let checks = 0;
    // why: Bee has listed what it lacks and waits here until Aye has installed the shared files
    const free = async () => { if (++checks === 2) await gate; return 1e9; };
    const packages = service((input, init) => { asked.push(String(input)); return fetchFake(input, init); }, { free });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: true }, desk);
    await settle(packages, s => cellState(s, "aye", "python") === "on");
    open();
    await settle(packages, s => cellState(s, "bee", "python") === "on");
    expect(asked.toSorted()).toEqual([pins.python.url, both.url, ...pins.wheels.map(w => w.url)].toSorted());
    packages.close();
  });

  it("a failed shelf is on again once another shelf's Retry brings back the files they share", async () => {
    const { base, service } = fixture();
    const packages = service();
    for (const shelf of ["aye", "bee"]) {
      await packages.handlers["packages.set"]({ shelf, language: "python", on: true }, desk);
      await settle(packages, s => cellState(s, shelf, "python") === "on");
    }
    rmSync(path.join(base, "packages", "linux-x64", "runtimes"), { recursive: true });
    packages.mounts();
    expect(cellState(packages.handlers["packages.status"]({}, desk), "bee", "python")).toBe("failed");
    packages.handlers["packages.retry"]({ shelf: "aye", language: "python" }, desk);
    const status = await settle(packages, s => cellState(s, "aye", "python") === "on");
    expect([cellState(status, "bee", "python"), cellMessage(status, "bee", "python")]).toEqual(["on", undefined]);
    packages.close();
  });

  it("files that go missing during a shelf's download end it as Failed, not Off", async () => {
    const { base, pins, fetchFake, service } = fixture();
    let open!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>(resolve => { open = resolve; });
    const atWheel = new Promise<void>(resolve => { reached = resolve; });
    const packages = service(async (input, init) => {
      if (String(input) === pins.wheels[0]!.url) { reached(); await gate; }
      return fetchFake(input, init);
    });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await atWheel;
    rmSync(path.join(base, "packages", "linux-x64", "runtimes"), { recursive: true });
    packages.mounts();
    open();
    const status = await settle(packages, s => cellState(s, "aye", "python") !== "downloading");
    expect([cellState(status, "aye", "python"), cellMessage(status, "aye", "python")]).toEqual(["failed", "Some of its files are missing. Retry."]);
    packages.close();
  });

  it("a network gone silent is said after one wait, with no further file asked for", async () => {
    const { pins, pinsFile, wheel, stalled, fetchFake, service } = fixture();
    const many = Array.from({ length: 40 }, (_, i) => wheel(`many${i}`, "aye"));
    writeFileSync(pinsFile, JSON.stringify({ ...pins, wheels: [...many, pins.wheels[1]!], shelves: [{ ...pins.shelves[0]!, python: many.map(w => w.name) }, pins.shelves[1]!] }));
    for (const w of many) stalled.add(w.url);
    const asked: string[] = [];
    const packages = service((input, init) => { asked.push(String(input)); return fetchFake(input, init); }, { waits: { ...AT_ONCE, idleMs: 300 } });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    const status = await settle(packages, s => cellState(s, "aye", "python") === "failed");
    expect(cellMessage(status, "aye", "python")).toBe("The download stalled for 30 seconds. Retry.");
    expect(asked.filter(url => stalled.has(url))).toHaveLength(4);
    packages.close();
  });

  it("a file that stalls while others still arrive is asked for again", async () => {
    const { pins, pinsFile, stalled, fetchFake, service } = fixture();
    const [demoa, demob] = pins.wheels as [Pins["wheels"][number], Pins["wheels"][number]];
    writeFileSync(pinsFile, JSON.stringify({ ...pins, shelves: [{ ...pins.shelves[0]!, python: ["demoa", "demob"] }, pins.shelves[1]!], wheels: [demoa, { ...demob, shelves: ["aye", "bee"] }] }));
    stalled.add(demoa.url);
    let asked = 0;
    const slowOther: typeof fetch = async (input, init) => {
      if (String(input) === demoa.url && ++asked === 2) stalled.clear();
      const response = await fetchFake(input, init);
      if (String(input) !== demob.url) return response;
      const data = new Uint8Array(await response.arrayBuffer());
      let at = 0;
      return new Response(new ReadableStream({
        async pull(controller) {
          if (asked >= 2) { controller.enqueue(data.subarray(at)); controller.close(); return; }
          await new Promise(resolve => setTimeout(resolve, 20));
          controller.enqueue(data.subarray(at, at + 1));
          at++;
        },
      }));
    };
    const packages = service(slowOther, { waits: { ...AT_ONCE, idleMs: 400 } });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    const status = await settle(packages, s => cellState(s, "aye", "python") !== "downloading");
    expect([cellState(status, "aye", "python"), cellMessage(status, "aye", "python"), asked]).toEqual(["on", undefined, 2]);
    packages.close();
  });

  it("after an app update moves a package's version, its shelf fetches the new one by itself", async () => {
    const { base, pins, pinsFile, fetchFake, service } = fixture();
    const first = service();
    await first.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(first, s => cellState(s, "aye", "python") === "on");
    first.close();
    const data = zip([{ name: "demoa/__init__.py", body: "VALUE = 2\n" }]);
    const demoa = { ...pins.wheels[0]!, version: "2.0", url: "https://files.example.test/demoa-2.0-py3-none-any.whl", hash: sha256(data), size: data.length, unpacked: data.length };
    writeFileSync(pinsFile, JSON.stringify({ ...pins, wheels: [demoa, pins.wheels[1]!] }));
    const asked: string[] = [];
    const updated = service(async (input, init) => { asked.push(String(input)); return String(input) === demoa.url ? new Response(new Uint8Array(data)) : fetchFake(input, init); });
    const opened = updated.handlers["packages.status"]({}, desk);
    expect([cellState(opened, "aye", "python"), cellMessage(opened, "aye", "python")]).toEqual(["downloading", undefined]);
    await settle(updated, s => cellState(s, "aye", "python") === "on");
    expect(asked, "what did not change is not fetched again").toEqual([demoa.url]);
    expect(readdirSync(path.join(base, "packages", "linux-x64", "wheels"))).toEqual(["demoa-2.0"]);
    updated.close();
  });

  it("after an update, a first start with no network does not make the next one say the app closed", async () => {
    const { pins, pinsFile, fetchFake, service } = fixture();
    const first = service();
    await first.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(first, s => cellState(s, "aye", "python") === "on");
    first.close();
    const data = zip([{ name: "demoa/__init__.py", body: "VALUE = 2\n" }]);
    const demoa = { ...pins.wheels[0]!, version: "2.0", url: "https://files.example.test/demoa-2.0-py3-none-any.whl", hash: sha256(data), size: data.length, unpacked: data.length };
    writeFileSync(pinsFile, JSON.stringify({ ...pins, wheels: [demoa, pins.wheels[1]!] }));
    const offline = service(async () => { throw new TypeError("fetch failed"); }, { waits: AT_ONCE });
    const failed = await settle(offline, s => cellState(s, "aye", "python") === "failed");
    expect(cellMessage(failed, "aye", "python")).toBe("The download could not connect. Check your connection and retry.");
    offline.close();
    const online = service(async (input, init) => String(input) === demoa.url ? new Response(new Uint8Array(data)) : fetchFake(input, init));
    expect(cellMessage(online.handlers["packages.status"]({}, desk), "aye", "python")).toBe(undefined);
    await settle(online, s => cellState(s, "aye", "python") === "on");
    online.close();
  });

  it.each([["damaged", "{"], ["empty", ""], ["not readable", undefined]])("with its switches file %s, what is installed stays on and nothing is deleted", async (_name, text) => {
    const { base, service } = fixture();
    const first = service();
    await first.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(first, s => cellState(s, "aye", "python") === "on");
    first.close();
    const file = path.join(base, "packages", "state.json");
    if (text === undefined) { rmSync(file); mkdirSync(file); } else writeFileSync(file, text);
    const left = path.join(base, "packages", "linux-x64", "wheels", "demob-1.0");
    mkdirSync(left);
    const again = service();
    const status = again.handlers["packages.status"]({}, desk);
    expect([cellState(status, "aye", "python"), cellState(status, "bee", "python"), existsSync(left)]).toEqual(["on", "off", true]);
    expect(again.mounts()?.wheels.map(w => w.name)).toEqual(["demoa"]);
    again.close();
  });

  it("with its record damaged, a shelf says so, and once switched off its files go; a folder it does not know stays", async () => {
    const { base, service } = fixture();
    const first = service();
    await first.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(first, s => cellState(s, "aye", "python") === "on");
    first.close();
    const root = path.join(base, "packages", "linux-x64");
    mkdirSync(path.join(root, "wheels", "unknown-1.0"));
    writeFileSync(path.join(root, "installed.json"), "");
    const again = service();
    expect(cellMessage(again.handlers["packages.status"]({}, desk), "aye", "python")).toBe("The record of its files is damaged. Retry.");
    await again.handlers["packages.set"]({ shelf: "aye", language: "python", on: false }, desk);
    expect([readdirSync(path.join(root, "wheels")), readdirSync(path.join(root, "runtimes"))]).toEqual([["unknown-1.0"], []]);
    again.close();
  });

  it("a record that cannot be read does not stop the start, and nothing is deleted for it", async () => {
    const { base, service } = fixture();
    const first = service();
    await first.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(first, s => cellState(s, "aye", "python") === "on");
    first.close();
    const root = path.join(base, "packages", "linux-x64");
    rmSync(path.join(root, "installed.json"));
    mkdirSync(path.join(root, "installed.json"));
    const again = service();
    expect(cellMessage(again.handlers["packages.status"]({}, desk), "aye", "python")).toBe("The record of its files cannot be read. Retry.");
    await again.handlers["packages.set"]({ shelf: "aye", language: "python", on: false }, desk);
    expect(readdirSync(path.join(root, "wheels"))).toEqual(["demoa-1.0"]);
    again.close();
  });

  it("Retry reads a temporarily locked record again and keeps both installed shelves", async () => {
    const { base, service, fetchFake } = fixture();
    const first = service();
    for (const shelf of ["aye", "bee"]) {
      await first.handlers["packages.set"]({ shelf, language: "python", on: true }, desk);
      await settle(first, s => cellState(s, shelf, "python") === "on");
    }
    first.close();
    const file = path.join(base, "packages", "linux-x64", "installed.json");
    renameSync(file, file + ".kept");
    mkdirSync(file);
    const downloads: string[] = [];
    const again = service(async (url, init) => {
      downloads.push(String(url));
      return fetchFake(url, init);
    });
    renameSync(file, file + ".blocked");
    renameSync(file + ".kept", file);
    again.handlers["packages.retry"]({ shelf: "aye", language: "python" }, desk);
    const status = await settle(again, s => cellState(s, "aye", "python") === "on");
    expect([cellState(status, "bee", "python"), downloads]).toEqual(["on", []]);
    again.close();
    const reopened = service();
    expect(cellState(reopened.handlers["packages.status"]({}, desk), "bee", "python")).toBe("on");
    reopened.close();
  });

  it("a package folder gone from disk is not mounted, its shelf shows Failed, and Retry brings it back", async () => {
    const { base, service } = fixture();
    const folder = path.join(base, "packages", "linux-x64", "wheels", "demoa-1.0");
    const packages = service();
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(packages, s => cellState(s, "aye", "python") === "on");
    rmSync(folder, { recursive: true });
    expect(packages.mounts()?.wheels).toEqual([]);
    expect(cellState(packages.handlers["packages.status"]({}, desk), "aye", "python")).toBe("failed");
    packages.close();
    const again = service();
    const opened = again.handlers["packages.status"]({}, desk);
    expect([cellState(opened, "aye", "python"), cellMessage(opened, "aye", "python")]).toEqual(["failed", "Some of its files are missing. Retry."]);
    again.handlers["packages.retry"]({ shelf: "aye", language: "python" }, desk);
    await settle(again, s => cellState(s, "aye", "python") === "on");
    expect(again.mounts()?.wheels).toEqual([{ name: "demoa", dir: folder }]);
    again.close();
  });

  it("a shelf the disk has no room for is refused before anything is fetched, and Retry works once there is", async () => {
    const { pins, pinsFile, fetchFake, service } = fixture();
    writeFileSync(pinsFile, JSON.stringify({ ...pins, wheels: [{ ...pins.wheels[0]!, disk: 100e6 }, pins.wheels[1]!] }));
    const asked: string[] = [];
    let room = 50.9e6;
    const packages = service((input, init) => { asked.push(String(input)); return fetchFake(input, init); }, { free: async () => room });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    const refused = await settle(packages, s => cellState(s, "aye", "python") !== "downloading");
    expect(cellMessage(refused, "aye", "python")).toBe("Needs 111 MB free; 50 MB is free on this drive. Free some space, then retry.");
    expect(asked).toEqual([]);
    room = 500e6;
    packages.handlers["packages.retry"]({ shelf: "aye", language: "python" }, desk);
    await settle(packages, s => cellState(s, "aye", "python") === "on");
    packages.close();
  });

  it("a shelf counts the room of one already downloading", async () => {
    const { pins, pinsFile, stalled, service } = fixture();
    writeFileSync(pinsFile, JSON.stringify({ ...pins, wheels: pins.wheels.map(w => ({ ...w, disk: 100e6 })) }));
    stalled.add(pins.wheels[0]!.url);
    const packages = service(undefined, { free: async () => 150e6 });
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await packages.handlers["packages.set"]({ shelf: "bee", language: "python", on: true }, desk);
    const status = await settle(packages, s => cellState(s, "bee", "python") === "failed");
    expect(cellMessage(status, "bee", "python")).toMatch(/^Needs 22\d MB free; 150 MB is free/);
    expect(cellState(status, "aye", "python")).toBe("downloading");
    packages.close();
  });

  it("switching a shelf off keeps the files a running command has mounted until that command ends", async () => {
    const { base, service } = fixture();
    const wheels = path.join(base, "packages", "linux-x64", "wheels");
    const packages = service();
    for (const shelf of ["aye", "bee"]) {
      await packages.handlers["packages.set"]({ shelf, language: "python", on: true }, desk);
      await settle(packages, s => cellState(s, shelf, "python") === "on");
    }
    const release = packages.mounts()!.hold!();
    const secondRelease = packages.mounts()!.hold!();
    const off = await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: false }, desk);
    expect(cellState(off, "aye", "python")).toBe("off");
    expect(packages.mounts()?.wheels.map(w => w.name), "the next command does not get it").toEqual(["demob"]);
    expect(readdirSync(wheels).toSorted()).toEqual(["demoa-1.0", "demob-1.0"]);
    release();
    expect(readdirSync(wheels).toSorted(), "another command still has it").toEqual(["demoa-1.0", "demob-1.0"]);
    const freed = settle(packages, s => s.diskBytes < off.diskBytes);
    secondRelease();
    await freed;
    expect(readdirSync(wheels)).toEqual(["demob-1.0"]);
    packages.close();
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

describe.skipIf(process.platform !== "linux")("the Packages switches on a full disk", () => {
  it("a shelf still switches off, and its files go", async () => {
    const { base, service } = fixture();
    const state = path.join(base, "packages", "state.json");
    const packages = service();
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(packages, s => cellState(s, "aye", "python") === "on");
    fillFor(state);
    fillFor(path.join(base, "packages", "linux-x64", "installed.json"));
    const off = await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: false }, desk);
    expect([cellState(off, "aye", "python"), off.diskBytes]).toEqual(["off", 0]);
    expect(readdirSync(path.join(base, "packages", "linux-x64", "wheels"))).toEqual([]);
    expect(JSON.parse(readFileSync(state, "utf8"))).toMatchObject({ wanted: [] });
    packages.close();
    const again = service();
    expect(cellState(again.handlers["packages.status"]({}, desk), "aye", "python"), "and stays off").toBe("off");
    again.close();
  });

  it("a shelf that cannot be switched on says why and stays off", async () => {
    const { base, service } = fixture();
    const packages = service();
    mkdirSync(path.join(base, "packages"), { recursive: true });
    fillFor(path.join(base, "packages", "state.json"));
    await expect(packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk)).rejects.toThrow("Not switched on: the disk is full.");
    expect(cellState(packages.handlers["packages.status"]({}, desk), "aye", "python")).toBe("off");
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
    const store = openStore({ root: path.join(base, "linked"), pins: { ...pins, python }, fetch: get, sync: NO_SYNC });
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
    const via = (url: string) => openStore({ root: path.join(base, url.slice(8, 9)), pins: { ...pins, wheels: [{ ...demoa, url }] }, fetch: get, sync: NO_SYNC });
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
    const updated = openStore({ root, pins: { ...pins, wheels: [demoa, pins.wheels[1]!] }, fetch: get, sync: NO_SYNC });
    const [wheel] = updated.missing([{ shelf: "aye", language: "python" }]);
    await updated.install(wheel!, AbortSignal.timeout(10_000), () => {});
    expect(readdirSync(path.join(root, "wheels"))).toEqual(["demoa-2.0"]);
    const older = openStore({ root, pins, fetch: get, sync: NO_SYNC });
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
    const first = openStore({ root, pins: { ...pins, npm: [npm("node_modules/p", "p", "1.0.0"), child] }, fetch: get, sync: NO_SYNC });
    for (const a of first.missing([cell])) await first.install(a, AbortSignal.timeout(10_000), () => {});
    const next = openStore({ root, pins: { ...pins, npm: [npm("node_modules/p", "p", "2.0.0"), child] }, fetch: get, sync: NO_SYNC });
    next.collect([cell]);
    for (const a of next.missing([cell])) await next.install(a, AbortSignal.timeout(10_000), () => {});
    expect(next.complete(cell)).toBe(true);
    expect(existsSync(path.join(root, "npm", "node_modules/p/node_modules/c/package.json"))).toBe(true);
  });

  it("an npm parent that fails after taking its nested packages along claims none of them, and a retry has them all", async () => {
    const { root, pins } = fixture();
    const served = new Map<string, Buffer>();
    const npm = (at: string, name: string, version: string) => {
      const data = tgz(name, version);
      const url = `https://registry.example.test/${name}-${version}.tgz`;
      served.set(url, data);
      return { path: at, name, version, shelves: ["aye"], url, hash: sha256(data), size: data.length, unpacked: data.length };
    };
    const child = npm("node_modules/p/node_modules/c", "c", "1.0.0");
    const cell: Cell = { shelf: "aye", language: "node" };
    const open = (version: string) => openStore({ root, pins: { ...pins, npm: [npm("node_modules/p", "p", version), child] }, sync: NO_SYNC,
      fetch: async input => new Response(new Uint8Array(served.get(String(input))!)) });
    served.set(pins.node.url, tarGz([{ name: "node/README.md", body: "node\n" }]));
    const first = open("1.0.0");
    for (const a of first.missing([cell])) await first.install(a, AbortSignal.timeout(10_000), () => {});
    const next = open("2.0.0");
    const modules = path.join(root, "npm", "node_modules");
    chmodSync(modules, 0o555);
    try {
      await expect(next.install(next.missing([cell])[0]!, AbortSignal.timeout(10_000), () => {})).rejects.toThrow("EACCES");
    } finally { chmodSync(modules, 0o755); }
    expect(next.missing([cell]).map(a => a.key)).toEqual(["npm:node_modules/p", "npm:node_modules/p/node_modules/c"]);
    expect(readdirSync(path.join(root, ".work"))).toEqual([]);
    for (const a of next.missing([cell])) await next.install(a, AbortSignal.timeout(10_000), () => {});
    expect(next.complete(cell)).toBe(true);
    expect(existsSync(path.join(modules, "p/node_modules/c/package.json"))).toBe(true);
  });

  it("counts the bytes of a download that dropped and was asked for again once", async () => {
    const { base, pins, fetchFake } = fixture();
    let asked = 0;
    const store = openStore({ root: path.join(base, "again"), pins, sync: NO_SYNC, waits: AT_ONCE,
      fetch: async (input, init) => { const response = await fetchFake(input, init); return ++asked === 1 ? cutOff(new Uint8Array(await response.arrayBuffer())) : response; } });
    let counted = 0;
    await store.install(store.all.find(a => a.key === "wheel:demoa")!, AbortSignal.timeout(10_000), bytes => { counted += bytes; });
    expect([asked, counted]).toEqual([2, pins.wheels[0]!.size]);
  });

  it("syncs a package's folder before it is put in place, and the record before it names the package", async () => {
    const { base, pins, fetchFake } = fixture();
    const root = path.join(base, "synced");
    const record = path.join(root, "installed.json");
    const placed = path.join(root, "wheels", "demoa-1.0");
    const recorded = () => existsSync(record) && readFileSync(record, "utf8").includes("wheel:demoa");
    const seen: [string, { unpacked: boolean; placed: boolean; recorded: boolean }][] = [];
    let work = "";
    const now = () => ({ unpacked: existsSync(path.join(work, "demoa", "__init__.py")), placed: existsSync(placed), recorded: recorded() });
    const store = openStore({ root, pins, fetch: fetchFake, sync: {
      tree: async at => { work = at; seen.push(["folder", now()]); },
      file: () => { seen.push(["record", now()]); },
    } });
    const wheel = store.missing([{ shelf: "aye", language: "python" }]).find(a => a.key === "wheel:demoa")!;
    await store.install(wheel, AbortSignal.timeout(10_000), () => {});
    expect(seen).toEqual([
      ["folder", { unpacked: true, placed: false, recorded: false }],
      ["record", { unpacked: false, placed: true, recorded: false }],
    ]);
    expect(recorded()).toBe(true);
  });

  it("a folder a kill left before its record was written goes in the sweep, one of an unknown name stays", async () => {
    const { root, pins, fetchFake, installAll } = fixture();
    await installAll([{ shelf: "aye", language: "python" }, { shelf: "aye", language: "node" }]);
    const nested = { ...pins.npm[0]!, path: "node_modules/scripted/node_modules/c", name: "c" };
    const left = ["wheels/demob-1.0", "wheels/demoa-0.9", "runtimes/python-2.0", `npm/${nested.path}`].map(at => path.join(root, at));
    const unknown = ["wheels/ghost-1.0", "npm/node_modules/ghost"].map(at => path.join(root, at));
    for (const at of [...left, ...unknown]) mkdirSync(at, { recursive: true });
    const store = openStore({ root, pins: { ...pins, npm: [...pins.npm, nested] }, fetch: fetchFake });
    store.sweep();
    expect([...left, ...unknown].filter(at => existsSync(at))).toEqual(unknown);
    expect(["wheels/demoa-1.0", "npm/node_modules/scripted/package.json", "runtimes/node-24.0.0"].filter(at => !existsSync(path.join(root, at)))).toEqual([]);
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

  it("a command keeps a shelf's files when that shelf is switched off while it runs", async () => {
    const { base, service } = fixture();
    const workspace = path.join(base, "ws");
    mkdirSync(workspace);
    const packages = service();
    await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: true }, desk);
    await settle(packages, s => cellState(s, "aye", "python") === "on");
    const shelves = packages.mounts();
    if (!shelves) throw new Error("no shelves to mount");
    const running = runSandbox({
      command: "touch started; until [ -e go ]; do sleep 0.05; done; python3 -c 'import demoa; print(demoa.VALUE)'",
      sources: [], workspace, shelves,
    });
    await expect.poll(() => existsSync(path.join(workspace, "started")), { timeout: 10_000 }).toBe(true);
    const off = await packages.handlers["packages.set"]({ shelf: "aye", language: "python", on: false }, desk);
    expect(cellState(off, "aye", "python")).toBe("off");
    writeFileSync(path.join(workspace, "go"), "");
    expect(await running).toContain("demoa");
    expect(packages.handlers["packages.status"]({}, desk).diskBytes, "and they go once it has ended").toBe(0);
    packages.close();
  });
});
