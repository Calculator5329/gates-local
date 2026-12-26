import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { TestCase, TestResult } from "@playwright/test/reporter";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PacketReporter from "./reporter.ts";

let out = "";
beforeEach(async () => {
  const cache = path.join(homedir(), ".cache");
  await mkdir(cache, { recursive: true });
  out = mkdtempSync(path.join(cache, "packet-test-"));
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); rmSync(out, { recursive: true, force: true }); });

const journey = (retries = 1) => ({
  id: "a", title: "sends a message", retries, expectedStatus: "passed", location: { file: import.meta.filename, line: 1, column: 1 },
  titlePath: () => ["", "e2e", "chat.spec.ts", "sends a message"], parent: { project: () => ({ name: "e2e", outputDir: out }) },
}) as unknown as TestCase;
const ran = (retry: number, status: string, error?: string) => ({
  retry, status, duration: 2000, startTime: new Date(1_800_000_000_000 + retry * 5000), steps: [], attachments: [], errors: error === undefined ? [] : [{ message: error }],
}) as unknown as TestResult;

/** The packets a run leaves: how many, and what the one packet says of the second run. */
async function packets(test: TestCase, ...runs: TestResult[]) {
  const reporter = new PacketReporter();
  for (const run of runs) reporter.onTestEnd(test, run);
  await reporter.onEnd();
  const dirs = readdirSync(out);
  const read = (name: string) => readFileSync(path.join(out, dirs[0] ?? "", "packet", name), "utf8");
  return { count: dirs.length, json: JSON.parse(read("packet.json")) as { error: string; secondRun: unknown }, said: read("packet.md").split("## Second run\n\n")[1]?.split("\n\n## ")[0] };
}

it("a test that passed the second time is flaky, in one packet about the first failure", async () => {
  const { count, json, said } = await packets(journey(), ran(0, "failed", "no reply came"), ran(1, "passed"));
  expect(count).toBe(1);
  expect(json).toMatchObject({ error: "no reply came", secondRun: { verdict: "flaky", status: "passed", durationMs: 2000, error: null } });
  expect(said).toMatch(/^\*\*Flaky\*\*: it passed the second time/);
});

it("a test that failed twice is broken, and a second error that differs is told", async () => {
  const { count, json, said } = await packets(journey(), ran(0, "failed", "no reply came"), ran(1, "timedOut", "the page never loaded"));
  expect(count).toBe(1);
  expect(json).toMatchObject({ error: "no reply came", secondRun: { verdict: "broken", status: "timedOut", error: "the page never loaded" } });
  expect(said).toMatch(/^\*\*Broken\*\*: it failed the second time too/);
  expect(said).toContain("the page never loaded");
});

it("a run cut off before the second run, or a project that runs a test once, still leaves the packet and says so", async () => {
  expect((await packets(journey(), ran(0, "failed", "no reply came"))).said).toBe("Not run: the run ended before it.");
  expect((await packets(journey(0), ran(0, "failed", "no reply came"))).said).toBe("Not run: this project runs a test once.");
});
