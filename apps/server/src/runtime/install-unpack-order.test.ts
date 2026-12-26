import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Transform } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installPinned } from "./install.ts";
import { FAKE_RELEASE_FORMAT, type ReleaseServer, buildFakeRelease, removeDir, startReleaseServer, tmpDir } from "./test-fakes.ts";

// why: set, tar has shut its input (the `shut` file) and lives on until the feed has heard so (`heard`)
const broken = vi.hoisted((): { files?: { shut: string; heard: string } } => ({}));
const SHUTS_THEN_EXITS = 'tar "$@"; s=$?; exec 0<&-; : > "$SHUT"; i=0; while [ ! -e "$HEARD" ] && [ $i -lt 1000 ]; do sleep 0.01; i=$((i+1)); done; exit $s';

vi.mock("node:zlib", async (real) => {
  const z = await real<typeof import("node:zlib")>();
  const afterShut = (shut: string, then: () => void): void => { if (existsSync(shut)) then(); else setTimeout(afterShut, 5, shut, then); };
  // why: every byte reaches tar at once and only the end of the feed is held back: 300 ms, or a last
  // block of padding until tar has shut its input
  const createZstdDecompress = () => new Transform({
    transform: (c: Buffer, _e, cb) => cb(null, z.zstdDecompressSync(c)),
    flush: (cb) => { if (broken.files) afterShut(broken.files.shut, () => cb(null, Buffer.alloc(512))); else setTimeout(cb, 300); },
  });
  return { ...z, default: { ...z, createZstdDecompress }, createZstdDecompress };
});
vi.mock("node:child_process", async (real) => {
  const cp = await real<typeof import("node:child_process")>();
  const spawnTar = (args: string[], opts: object) => {
    // why: tar runs as itself; a sleep left behind keeps its output open 200 ms after it exits
    if (!broken.files) return cp.spawn("sh", ["-c", 'tar "$@"; s=$?; (sleep 0.2 </dev/null &); exit $s', "sh", ...args], opts);
    const { shut, heard } = broken.files;
    const child = cp.spawn("sh", ["-c", SHUTS_THEN_EXITS, "sh", ...args], { ...opts, env: { ...process.env, SHUT: shut, HEARD: heard } });
    child.stdin?.on("error", (e: NodeJS.ErrnoException) => writeFileSync(heard, String(e.code)));
    return child;
  };
  const spawn = ((cmd: string, args: string[], opts: object) => (cmd === "tar" ? spawnTar(args, opts) : cp.spawn(cmd, args, opts))) as typeof cp.spawn;
  return { ...cp, default: { ...cp, spawn }, spawn };
});

let work: string;
let server: ReleaseServer;
let tarball: Buffer;
beforeEach(async () => {
  work = tmpDir("forced");
  tarball = buildFakeRelease(work);
  server = await startReleaseServer(tarball);
});
afterEach(async () => {
  delete broken.files;
  await server.close();
  removeDir(work);
});

const install = () => {
  const sha256 = createHash("sha256").update(tarball).digest("hex");
  return installPinned({ appDataDir: path.join(work, "data", "gates-local"), manifest: { version: "9.9.9-test", url: server.url, sha256, sizeBytes: tarball.length, format: FAKE_RELEASE_FORMAT, verified: true, source: "test" } });
};

// external: GNU tar exits at its end-of-archive mark, which can be before its input ends
it.skipIf(process.platform === "win32")("a good archive unpacks when tar exits before its input ends", async () => {
  expect((await install()).alreadyInstalled).toBe(false);
});

it.skipIf(process.platform === "win32")("a good archive unpacks when the feed's write is refused before tar is seen to exit", async () => {
  broken.files = { shut: path.join(work, "shut"), heard: path.join(work, "heard") };
  expect((await install()).alreadyInstalled).toBe(false);
  expect(readFileSync(broken.files.heard, "utf8"), "the order this test is about came to pass").toBe("EPIPE");
});
