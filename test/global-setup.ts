import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { processAlive } from "@gates-local/update/process-state";
import type { TestProject } from "vitest/node";

const PREFIX = "gates-local-test-run-";
const DAY = 24 * 60 * 60 * 1000;
// why: in a file, not the name, because a longer root pushes test sockets past Linux's path limit
const OWNER = "owner.pid";
// external: Linux's O_PATH opens a folder its owner cannot read; Node's constants leave it out
const O_PATH = 0o10000000;

/** Restore only owner permissions, on the folder held open, so a link put in its place is never followed. */
function restoreOwnerAccess(folder: string) {
  const fd = openSync(folder, O_PATH | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const held = `/proc/self/fd/${fd}`;
    chmodSync(held, fstatSync(fd).mode | 0o700);
    for (const entry of readdirSync(held, { withFileTypes: true })) if (entry.isDirectory()) restoreOwnerAccess(path.join(held, entry.name));
  } finally { closeSync(fd); }
}

/** The run's vitest is still there, however old the folder looks. */
function ownerAlive(root: string): boolean {
  try { return processAlive(Number(readFileSync(path.join(root, OWNER), "utf8"))); }
  catch { return false; /* No readable owner: only age decides, as for folders from before this file. */ }
}

/** A failed cleanup is diagnostic, so it cannot turn a green suite red. */
function removeRun(root: string) {
  try {
    try { rmSync(root, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }); }
    catch {
      if (process.platform === "linux") restoreOwnerAccess(root);
      rmSync(root, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 });
    }
  } catch (error) { console.warn(`Test scratch folder could not be removed: ${root}: ${error instanceof Error ? error.message : String(error)}`); }
}

/** One disposable scratch tree per invocation, also inherited by child processes. */
export default function setup(project: { config: Pick<TestProject["config"], "env"> }) {
  const fallback = path.join(homedir(), ".cache", "gates-local-test-tmp");
  const parent = process.platform === "win32"
    ? process.env["TEMP"] || process.env["TMP"] || fallback
    : process.env["TMPDIR"] || process.env["TMP"] || process.env["TEMP"] || fallback;
  mkdirSync(parent, { recursive: true });
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(PREFIX)) continue;
    const folder = path.join(parent, entry.name);
    try { if (Date.now() - lstatSync(folder).mtimeMs > DAY && !ownerAlive(folder)) removeRun(folder); }
    catch { /* Another invocation may have removed its own folder. */ }
  }
  const root = mkdtempSync(path.join(parent, PREFIX));
  writeFileSync(path.join(root, OWNER), String(process.pid));
  const previous = { TMPDIR: process.env["TMPDIR"], TMP: process.env["TMP"], TEMP: process.env["TEMP"] };
  const env = { TMPDIR: root, TMP: root, TEMP: root };
  Object.assign(process.env, env);
  project.config.env = { ...project.config.env, ...env };
  return () => {
    try { removeRun(root); }
    finally {
      for (const key of ["TMPDIR", "TMP", "TEMP"] as const) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  };
}
