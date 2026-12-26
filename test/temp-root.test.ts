import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import setup from "./global-setup.ts";

const PREFIX = "gates-local-test-run-";
vi.mock("node:fs", async original => {
  const actual = await original<typeof import("node:fs")>();
  return { ...actual, rmSync: vi.fn(actual.rmSync), chmodSync: vi.fn(actual.chmodSync), openSync: vi.fn(actual.openSync) };
});
const parents: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const parent of parents.splice(0)) rmSync(parent, { recursive: true, force: true });
});

function parentForRun() {
  const parent = mkdtempSync(path.join(tmpdir(), "setup-probe-"));
  parents.push(parent);
  for (const name of ["TMPDIR", "TMP", "TEMP"]) vi.stubEnv(name, parent);
  return parent;
}

test("workers and their children use the disposable run root", () => {
  const root = tmpdir();
  expect(path.basename(root)).toMatch(/^gates-local-test-run-/);
  expect(process.env["TMP"]).toBe(root);
  expect(process.env["TEMP"]).toBe(root);
  mkdtempSync(path.join(root, "worker-"));
  const childRoot = execFileSync(process.execPath, ["-e", 'const os = require("node:os"); const fs = require("node:fs"); const path = require("node:path"); fs.mkdtempSync(path.join(os.tmpdir(), "child-")); process.stdout.write(os.tmpdir());'], { encoding: "utf8" });
  expect(childRoot).toBe(root);
});

test("teardown removes the run folder and restores the calling environment", () => {
  const parent = parentForRun();
  const teardown = setup({ config: { env: {} } });
  const root = tmpdir();
  expect(path.dirname(root)).toBe(parent);
  expect(path.basename(root)).toMatch(/^gates-local-test-run-/);
  expect(existsSync(root)).toBe(true);
  teardown();
  expect(existsSync(root)).toBe(false);
  expect(tmpdir()).toBe(parent);
});

test("teardown can remove a child whose owner permissions were cleared", () => {
  parentForRun();
  const teardown = setup({ config: { env: {} } });
  const root = tmpdir();
  const locked = path.join(root, "locked");
  mkdirSync(path.join(locked, "child"), { recursive: true });
  chmodSync(locked, 0o000);
  try {
    expect(() => teardown()).not.toThrow();
    expect(existsSync(root)).toBe(false);
  } finally { if (existsSync(locked)) chmodSync(locked, 0o700); }
});

test("setup sweeps only old run folders with its own exact prefix", () => {
  const parent = parentForRun();
  const old = path.join(parent, PREFIX + "old");
  const fresh = path.join(parent, PREFIX + "fresh");
  const foreign = path.join(parent, "another-test-old");
  for (const dir of [old, fresh, foreign]) mkdirSync(dir);
  const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000);
  for (const dir of [old, foreign]) utimesSync(dir, yesterday, yesterday);
  const teardown = setup({ config: { env: {} } });
  try {
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(foreign)).toBe(true);
  } finally { teardown(); }
});

const endedPid = () => execFileSync(process.execPath, ["-p", "process.pid"], { encoding: "utf8" }).trim();

test("a run whose vitest is alive survives a clock a day ahead; one whose vitest ended is collected", () => {
  const parent = parentForRun();
  const ended = path.join(parent, PREFIX + "ended");
  mkdirSync(ended);
  writeFileSync(path.join(ended, "owner.pid"), endedPid());
  const stopLive = setup({ config: { env: {} } });
  const live = tmpdir();
  vi.stubEnv("TMPDIR", parent);
  vi.stubEnv("TMP", parent);
  vi.stubEnv("TEMP", parent);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
  const stopNext = setup({ config: { env: {} } });
  try {
    expect(existsSync(live)).toBe(true);
    expect(existsSync(ended)).toBe(false);
  } finally { stopNext(); stopLive(); }
});

test("a watch session idle for over a day keeps its folder until its vitest ends", () => {
  const parent = parentForRun();
  const idle = path.join(parent, PREFIX + "watch");
  mkdirSync(idle);
  const owner = path.join(idle, "owner.pid");
  const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000);
  const sweep = (pid: string) => {
    writeFileSync(owner, pid);
    utimesSync(idle, yesterday, yesterday);
    setup({ config: { env: {} } })();
    return existsSync(idle);
  };
  expect(sweep(String(process.ppid))).toBe(true);
  expect(sweep(endedPid())).toBe(false);
});

test.skipIf(process.platform !== "linux")("a folder swapped for a link as its permissions are repaired leaves the link's target alone", () => {
  const parent = parentForRun();
  const outside = path.join(parent, "outside");
  mkdirSync(outside);
  const teardown = setup({ config: { env: {} } });
  const locked = path.join(tmpdir(), "locked");
  mkdirSync(path.join(locked, "child"), { recursive: true });
  chmodSync(locked, 0o000);
  chmodSync(outside, 0o500);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const real = vi.mocked(chmodSync).getMockImplementation()!;
  let calls = 0;
  vi.mocked(chmodSync).mockImplementation((target, mode) => {
    // The root is repaired first; the swap lands just before the locked folder's own repair.
    if (++calls === 2) {
      renameSync(locked, `${locked}-moved`);
      symlinkSync(outside, locked);
    }
    real(target, mode);
  });
  try {
    teardown();
    expect(calls).toBeGreaterThan(1);
    expect(statSync(outside).mode & 0o777).toBe(0o500);
    expect(warning).not.toHaveBeenCalled();
    expect(existsSync(locked)).toBe(false);
  } finally {
    vi.mocked(chmodSync).mockImplementation(real);
    warning.mockRestore();
    chmodSync(outside, 0o700);
  }
});

test.skipIf(process.platform !== "linux")("a folder swapped for a link just before it is opened for repair is not opened", () => {
  const parent = parentForRun();
  const outside = path.join(parent, "outside");
  mkdirSync(outside);
  const teardown = setup({ config: { env: {} } });
  const root = tmpdir();
  const locked = path.join(root, "locked");
  mkdirSync(path.join(locked, "child"), { recursive: true });
  chmodSync(locked, 0o000);
  chmodSync(outside, 0o500);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const real = vi.mocked(openSync).getMockImplementation()!;
  let swapped = false;
  vi.mocked(openSync).mockImplementation((target, ...rest) => {
    if (!swapped && String(target).endsWith("/locked")) {
      swapped = true;
      renameSync(locked, `${locked}-moved`);
      symlinkSync(outside, locked);
    }
    return real(target, ...rest);
  });
  try {
    teardown();
    expect(swapped).toBe(true);
    expect(statSync(outside).mode & 0o777).toBe(0o500);
  } finally {
    vi.mocked(openSync).mockImplementation(real);
    warning.mockRestore();
    chmodSync(outside, 0o700);
    if (existsSync(`${locked}-moved`)) chmodSync(`${locked}-moved`, 0o700);
  }
});

test.skipIf(process.platform === "win32")("stale cleanup repairs directories without changing linked outside entries", () => {
  const parent = parentForRun();
  const stale = path.join(parent, PREFIX + "locked");
  const locked = path.join(stale, "locked");
  const outside = path.join(parent, "outside");
  const outsideFile = path.join(parent, "outside-file");
  mkdirSync(locked, { recursive: true });
  mkdirSync(outside);
  writeFileSync(path.join(outside, "kept"), "outside contents");
  symlinkSync(outside, path.join(stale, "link"));
  writeFileSync(outsideFile, "hard-linked contents", { mode: 0o400 });
  linkSync(outsideFile, path.join(stale, "hard-link"));
  chmodSync(outside, 0o500);
  chmodSync(locked, 0o000);
  // Keep the first removal from unlinking the link before it finds the locked child.
  chmodSync(stale, 0o000);
  const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000);
  utimesSync(stale, yesterday, yesterday);
  const teardown = setup({ config: { env: {} } });
  try {
    expect(existsSync(stale)).toBe(false);
    expect(statSync(outside).mode & 0o777).toBe(0o500);
    expect(readFileSync(path.join(outside, "kept"), "utf8")).toBe("outside contents");
    expect(statSync(outsideFile).mode & 0o777).toBe(0o400);
    expect(readFileSync(outsideFile, "utf8")).toBe("hard-linked contents");
  } finally {
    teardown();
    chmodSync(outside, 0o700);
    if (existsSync(stale)) chmodSync(stale, 0o700);
    if (existsSync(locked)) chmodSync(locked, 0o700);
  }
});

test("empty temp environment values count as unset", () => {
  const parent = parentForRun();
  vi.stubEnv("TMPDIR", "");
  vi.stubEnv("TEMP", "");
  const teardown = setup({ config: { env: {} } });
  try { expect(path.dirname(tmpdir())).toBe(parent); }
  finally { teardown(); }
});

test("cleanup warns once and restores the environment if removal stays blocked", () => {
  const parent = parentForRun();
  const teardown = setup({ config: { env: {} } });
  const root = tmpdir();
  const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const blocked = () => { throw new Error(`Removal is busy: ${root}`); };
  vi.mocked(rmSync).mockImplementationOnce(blocked).mockImplementationOnce(blocked);
  expect(() => teardown()).not.toThrow();
  expect(warning).toHaveBeenCalledOnce();
  expect(warning.mock.calls[0]?.[0]).toContain(root);
  expect(existsSync(root)).toBe(true);
  expect(tmpdir()).toBe(parent);
});
