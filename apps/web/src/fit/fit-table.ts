import type { FitMemory, FitReport, FitRow, FitTable, GpuOccupant, GpuStatus } from "@gates-local/contracts";
import { cardGb, ctxFor } from "../lib/words/format.ts";

export interface SlowNow {
  readonly inTheWay: readonly GpuOccupant[];
  readonly spillRamBytes: number;
  readonly measured: boolean;
}

export type TableFit = FitReport & Pick<FitRow, "stops" | "card"> & { readonly slowNow?: SlowNow };

export function cardFit(fit: TableFit | undefined): TableFit | undefined {
  if (fit?.card === undefined) return fit;
  let report = cards.get(fit);
  if (report === undefined) {
    const { shortfallBytes: _rightNow, card, ...rest } = fit;
    const { inTheWay, ...verdict } = card;
    report = { ...rest, ...verdict, ...(inTheWay === undefined ? {} : { slowNow: { inTheWay, spillRamBytes: fit.spillRamBytes, measured: fit.source === "measured" } }) };
    cards.set(fit, report);
  }
  return report;
}

// why: a selector that returns a report keeps its identity until the next table
const cards = new WeakMap<TableFit, TableFit>();
const reports = new WeakMap<FitRow, TableFit>();

export function fitFor(table: FitTable | undefined, model: string | undefined, numCtx: number): TableFit | undefined {
  if (table === undefined || model === undefined) return undefined;
  const row = table.rows.find((r) => r.model === model && r.numCtx === numCtx);
  if (row === undefined) return undefined;
  let report = reports.get(row);
  if (report === undefined) {
    report = { ...row, measuredAt: table.reading.measuredAt };
    reports.set(row, report);
  }
  return report;
}

export function rowOf(s: { readonly fitTable: FitTable | undefined; readonly models: readonly { readonly name: string; readonly maxContext?: number }[] | undefined; readonly numCtx: number }, model: string | undefined, numCtx = s.numCtx): TableFit | undefined {
  return cardFit(fitFor(s.fitTable, model, ctxFor(numCtx, s.models, model)));
}

export const answers = (table: FitTable | undefined): table is FitTable => table !== undefined && table.memory.kind !== "unreadable" && table.rows.length > 0;

export type RowPhase = "fresh" | "checking" | "none" | "unreadable";
export function phaseOf(table: FitTable | undefined, fit: TableFit | undefined): RowPhase {
  if (fit !== undefined) return "fresh";
  if (table?.memory.kind === "unreadable") return "unreadable";
  return answers(table) ? "none" : "checking";
}

// why: matches the server's words for a driver newer than the loaded module (fit/gpu.ts)
export const unreadWords = (detail: string): string =>
  /driver was updated/i.test(detail) ? "The graphics driver was updated. Restart the computer." : "If it stays this way, restart the computer.";

export const unreadDetail = (table: FitTable | undefined): string | undefined =>
  table?.memory.kind === "unreadable" ? table.memory.detail : undefined;

export const stopsChat = (fit: TableFit | undefined): boolean => (fit?.stops.length ?? 0) > 0;

export const refusedNow = (fit: TableFit | undefined): boolean => fit !== undefined && fit.verdict === "refuse" && !stopsChat(fit);

export const canPick = (fit: TableFit | undefined): boolean => fit !== undefined && (fit.verdict !== "refuse" || stopsChat(fit));

// why: the status describes the card that pictures use. Chat can span several cards.
export function chatMemory(gpu: GpuStatus, memory: FitMemory | undefined): GpuStatus {
  if (gpu.vendor !== "nvidia" || memory?.kind !== "gpu" || !memory.gpuCount || memory.gpuCount < 2 || memory.totalBytes === undefined) return gpu;
  return { ...gpu, name: `${memory.gpuCount} GPUs`, totalBytes: memory.totalBytes, freeBytes: memory.freeBytes };
}

export function cardLine(m: FitMemory, whole: number | undefined): string {
  if (m.kind === "cpu") return "Runs in system memory";
  if (m.kind === "unreadable") return "GPU reading unavailable";
  if (whole === undefined) return "";
  return m.gpuCount !== undefined && m.gpuCount > 1 ? `${m.gpuCount} GPUs, ${cardGb(whole)}` : `${cardGb(whole)} GPU`;
}
