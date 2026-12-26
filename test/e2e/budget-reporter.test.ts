import type { FullResult, TestCase, TestResult, TestStep } from "@playwright/test/reporter";
import { afterEach, expect, it, vi } from "vitest";
import BudgetReporter from "./budget-reporter.ts";

afterEach(() => { vi.restoreAllMocks(); });

const journey = (id: string, title: string, annotations: { type: string; description?: string }[] = []) =>
  ({ id, title, annotations, titlePath: () => ["e2e", title] }) as unknown as TestCase;
const took = (duration: number, status = "passed") => ({ duration, status }) as TestResult;
const step = (title: string, duration: number) => ({ title, duration }) as TestStep;

it("says nothing per journey, then one report: the suite, its setup, and only the long journeys nobody explained", () => {
  const said: string[] = [];
  for (const way of ["log", "warn"] as const) vi.spyOn(console, way).mockImplementation((line: string) => { said.push(line); });
  const reporter = new BudgetReporter();
  const run = (test: TestCase, ms: number, setup: number) => {
    reporter.onStepEnd(test, took(ms), step("reset backend", setup));
    reporter.onStepEnd(test, took(ms), step("click", 900));
    reporter.onTestEnd(test, took(ms));
  };
  run(journey("a", "sends a message"), 7_000, 500);
  run(journey("b", "opens a long chat"), 12_000, 4_000);
  run(journey("c", "downloads a model", [{ type: "budget", description: "a 4 GB fake" }]), 20_000, 100);
  reporter.onTestEnd(journey("d", "not here"), took(30_000, "skipped"));
  expect(said).toEqual([]);

  reporter.onEnd({ duration: 400_000 } as FullResult);
  expect(said).toEqual([
    "BROWSER_SUITE_MS=400000",
    "Browser suite: 400.0 s for 3 journeys, over its 360.0 s",
    "Setup: reset backend 4.6 s",
    "Most setup: 4.0 s, opens a long chat",
    "Over 10.0 s with no budget annotation: 12.0 s, opens a long chat",
  ]);
});
