// How a screen reads a model's row from the fit table: at the app's context,
// capped to the model's own limit as the server caps it, and never from a
// catalog entry's own estimate.
import { expect, it } from "vitest";
import type { FitTable } from "@gates-local/contracts";
import { cardLine, chatMemory, phaseOf, rowOf } from "./fit-table.ts";

it("shows the whole chat pool in Settings without lending a second card to pictures", () => {
  const gpu = { vendor: "nvidia", name: "RTX 4080", totalBytes: 16, freeBytes: 12, measuredAt: 1, systemMemoryAvailableBytes: 0, occupants: [] } as const;
  expect(chatMemory(gpu, { kind: "gpu", totalBytes: 18, freeBytes: 13, usableBytes: 12, gpuCount: 2 }))
    .toEqual({ ...gpu, name: "2 GPUs", totalBytes: 18, freeBytes: 13 });
  expect(chatMemory(gpu, { kind: "gpu", totalBytes: 16, freeBytes: 10, usableBytes: 9 })).toBe(gpu);
  expect(gpu.totalBytes).toBe(16);
});

const row = (model: string, numCtx: number, verdict: "fits" | "spills" | "refuse") =>
  ({ model, numCtx, verdict, needVramBytes: 1, freeVramBytes: 2, spillRamBytes: 0, source: "estimate", stops: [] }) as const;
const table = (...rows: ReturnType<typeof row>[]): FitTable =>
  ({ reading: { boot: "b", seq: 1, measuredAt: 0 }, memory: { kind: "gpu", freeBytes: 2, usableBytes: 1 }, rows }) as unknown as FitTable;

it("an 8k-capped model at a 16k app context reads its 8k row, the one the server built for it", () => {
  const t = table(row("small:1", 8192, "fits"));
  const models = [{ name: "small:1", maxContext: 8192 }];
  expect(rowOf({ fitTable: t, models, numCtx: 16384 }, "small:1")?.numCtx).toBe(8192);
  // a model with no limit reads the context asked for
  expect(rowOf({ fitTable: table(row("big:1", 16384, "spills")), models: [], numCtx: 16384 }, "big:1")?.verdict).toBe("spills");
});

it("a row is fresh in the table, checking before the first table, and none when the table has no reading for it", () => {
  const t = table(row("a:1", 16384, "fits"));
  const s = { fitTable: t, models: [], numCtx: 16384 };
  expect(phaseOf(t, rowOf(s, "a:1"))).toBe("fresh");
  expect(phaseOf(t, rowOf(s, "missing:1"))).toBe("none");
  expect(phaseOf(undefined, rowOf({ ...s, fitTable: undefined }, "a:1"))).toBe("checking");
});

it("a table built before the runtime gave rows is not an answer, and one on a GPU reading that failed says so", () => {
  const empty = table();
  const unread = { ...table(row("a:1", 16384, "fits")), memory: { kind: "unreadable" } } as unknown as FitTable;
  expect(phaseOf(empty, rowOf({ fitTable: empty, models: [], numCtx: 16384 }, "a:1"))).toBe("checking");
  expect(phaseOf(unread, undefined)).toBe("unreadable");
  expect(phaseOf({ ...unread, rows: [] }, undefined)).toBe("unreadable");
});

it("the picker's card line names every card together, and one card as before", () => {
  const GIB = 1024 ** 3;
  const NBSP = String.fromCharCode(160);
  expect(cardLine({ kind: "gpu", freeBytes: 1, usableBytes: 1, totalBytes: 18 * GIB, gpuCount: 2 }, 18 * GIB)).toBe(`2 GPUs, 18${NBSP}GB`);
  expect(cardLine({ kind: "gpu", freeBytes: 1, usableBytes: 1, totalBytes: 16 * GIB }, 16 * GIB)).toBe(`16${NBSP}GB GPU`);
  expect(cardLine({ kind: "cpu" }, undefined)).toBe("Runs in system memory");
});
