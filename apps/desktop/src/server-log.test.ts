import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { openServerLog, SERVER_LOG_MAX_BYTES } from "./server-log.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function dataDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "gates-server-log-"));
  dirs.push(dir);
  return dir;
}
const NOW = Date.UTC(2026, 11, 26, 1, 2, 3);
const open = (dir: string) => openServerLog(dir, () => NOW);
const read = (dir: string, name = "server.log") => readFileSync(path.join(dir, "logs", name), "utf8");

it("keeps the newest lines and one old file, each within the cap, across a restart of the app", () => {
  const dir = dataDir();
  const line = `[server] ${"x".repeat(991)}`;
  const lines = Math.ceil((SERVER_LOG_MAX_BYTES * 2.5) / 1000);
  let log = open(dir);
  for (let i = 0; i < lines; i++) {
    if (i === lines >> 1) log = open(dir);
    log(`${line} ${i}`);
  }
  expect(readdirSync(path.join(dir, "logs")).toSorted()).toEqual(["server.log", "server.log.1"]);
  for (const name of ["server.log", "server.log.1"]) expect(statSync(path.join(dir, "logs", name)).size).toBeLessThanOrEqual(SERVER_LOG_MAX_BYTES);
  expect(read(dir).endsWith(` ${lines - 1}\n`)).toBe(true);
  if (process.platform !== "win32") expect(statSync(path.join(dir, "logs", "server.log")).mode & 0o777).toBe(0o600);
});

// Each is a line the server can print about words it failed on; the saying of what went wrong stays.
it.each([
  [`[server] queue not read: Unexpected token 'p', ..."my private words"... is not valid JSON`, `[server] queue not read: Unexpected token 'p', ..."…"... is not valid JSON`],
  [`[server] turn 1 failed: bad JSON in line "{\\"content\\":\\"private words\\"}"`, `[server] turn 1 failed: bad JSON in line "…"`],
  [`[server]   at ["messages"]["role"]`, `[server]   at ["messages"]["role"]`],
  [`[server] ws dropped frame: got "private words cut o`, `[server] ws dropped frame: got "…`],
  [`[server] turn 1 failed: error parsing tool call: raw='private words', err=unexpected end`, `[server] turn 1 failed: error parsing tool call: raw='…', err=unexpected end`],
  ["[server] turn 1 failed: connect ECONNREFUSED 127.0.0.1:11434", "[server] turn 1 failed: connect ECONNREFUSED 127.0.0.1:11434"],
])("leaves out the text an error quotes: %s", (line, kept) => {
  const dir = dataDir();
  open(dir)(line);
  expect(read(dir)).toBe(`2026-12-26T01:02:03.000Z ${kept}\n`);
});

it("a folder that cannot be written never stops the app", () => {
  const dir = dataDir();
  writeFileSync(path.join(dir, "logs"), "a file in the folder's place");
  const log = open(dir);
  expect(() => log("[desktop] first")).not.toThrow();
  rmSync(path.join(dir, "logs"));
  mkdirSync(path.join(dir, "logs"));
  log("[desktop] second");
  expect(read(dir)).toBe("2026-12-26T01:02:03.000Z [desktop] second\n");
});
