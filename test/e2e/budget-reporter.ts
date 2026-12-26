import type { FullResult, Reporter, TestCase, TestResult, TestStep } from "@playwright/test/reporter";

export const SUITE_MS = 360_000;
export const JOURNEY_MS = 10_000;
const SETUP = ["reset backend", "page load", "page ready", "teardown"];
const LONG_BY_NATURE = /flicker audit|state-swap survey|measure mixed Markdown/;

interface Journey { readonly title: string; readonly ms: number; readonly setupMs: number; readonly noted: boolean }
const runOf = (test: TestCase, result: TestResult) => `${test.id}#${result.retry}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** One report for a whole run: the suite against its budget, what setup cost, and long journeys nobody explained. */
export function report(suiteMs: number, journeys: readonly Journey[], setup: ReadonlyMap<string, number>): string[] {
  const costliest = journeys.toSorted((a, b) => b.setupMs - a.setupMs)[0];
  const unexplained = journeys.filter((j) => j.ms > JOURNEY_MS && !j.noted).toSorted((a, b) => b.ms - a.ms);
  return [
    `BROWSER_SUITE_MS=${Math.round(suiteMs)}`,
    `Browser suite: ${seconds(suiteMs)} for ${journeys.length} journeys, ${suiteMs > SUITE_MS ? "over" : "within"} its ${seconds(SUITE_MS)}`,
    ...(setup.size === 0 ? [] : [`Setup: ${SETUP.flatMap((s) => (setup.has(s) ? [`${s} ${seconds(setup.get(s)!)}`] : [])).join(", ")}`]),
    ...(costliest === undefined || costliest.setupMs === 0 ? [] : [`Most setup: ${seconds(costliest.setupMs)}, ${costliest.title}`]),
    ...unexplained.map((j) => `Over ${seconds(JOURNEY_MS)} with no budget annotation: ${seconds(j.ms)}, ${j.title}`),
  ];
}

// Informational only: machine contention must never become a correctness failure.
export default class BudgetReporter implements Reporter {
  private readonly setupOf = new Map<string, number>();
  private readonly setup = new Map<string, number>();
  /** By test id: a journey run a second time counts once, by its last run. */
  private readonly journeys = new Map<string, Journey>();

  onStepEnd(test: TestCase, result: TestResult, step: TestStep): void {
    if (!SETUP.includes(step.title)) return;
    this.setup.set(step.title, (this.setup.get(step.title) ?? 0) + step.duration);
    const run = runOf(test, result);
    this.setupOf.set(run, (this.setupOf.get(run) ?? 0) + step.duration);
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === "skipped" || LONG_BY_NATURE.test(test.titlePath().join(" "))) return;
    this.journeys.set(test.id, { title: test.title, ms: result.duration, setupMs: this.setupOf.get(runOf(test, result)) ?? 0, noted: test.annotations.some((a) => a.type === "budget" && a.description) });
  }

  onEnd(result: FullResult): void {
    for (const line of report(result.duration, [...this.journeys.values()], this.setup)) console.log(line);
  }
}
