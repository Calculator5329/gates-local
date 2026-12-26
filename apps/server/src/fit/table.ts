import { randomUUID } from "node:crypto";
import { withNow, type CatalogEntry, type ContextSize, type FitMemory, type FitRow, type FitTable, type GpuOccupant, type ModelLoad } from "@gates-local/contracts";
import type { GpuBaseline } from "./baseline.ts";
import { VRAM_SAFETY_MARGIN_BYTES } from "./constants.ts";
import { cardMargins, DEFAULT_MARGINS, estimateBeforeDownload, judge, planWith, takeReadings, type FitDeps, type Readings, type TotalNeed, type TotalReport } from "./fit.ts";
import { defaultNvidiaSmi, GPU_REUSE_MS, readGpu } from "./gpu.ts";
import { holdersOf } from "./gpu-status.ts";
import { isCopyOf } from "./ollama.ts";
import { FitError, type GpuSnapshot } from "./types.ts";

export const TABLE_CONTEXTS: readonly ContextSize[] = [8192, 16384, 32768, 65536];

type TableRow = Omit<FitRow, "needVramBytes"> & { readonly needVramBytes: TotalNeed };

export type TableModel = Pick<CatalogEntry, "name" | "downloadBytes" | "installed">;

const rowOf = ({ measuredAt: _theTableHoldsTheReading, ...report }: TotalReport, stops: readonly string[]): TableRow => ({ ...report, stops: [...stops] });

export function inTheWay(holders: readonly GpuOccupant[], gapBytes: number): GpuOccupant[] {
  const named: GpuOccupant[] = [];
  let freed = 0;
  for (const h of holders) {
    if (h.kind === "chat-model" || h.bytes <= 0) continue;
    if (freed >= gapBytes) break;
    named.push(h);
    freed += h.bytes;
  }
  return named;
}

export interface FitTableDeps {
  readonly baseUrl: () => string | undefined;
  readonly fit?: Omit<FitDeps, "baseUrl">;
  readonly models: () => Promise<readonly TableModel[]>;
  readonly busy: () => readonly string[];
  readonly comfyPid: () => number | undefined;
  readonly push: (table: FitTable) => void;
  readonly boot?: string;
  readonly againMs?: number;
  readonly log?: (line: string) => void;
}

export interface FitTableSource {
  get(): Promise<FitTable>;
  changed(options?: { afterPlan?: boolean }): void;
  load(load: ModelLoad): void;
}

function memoryOf(gpu: GpuSnapshot, margin: number, baseline: GpuBaseline | undefined, own: readonly number[], memTotalBytes?: number): FitMemory {
  if (gpu.gpuCount === 0) return memTotalBytes === undefined ? { kind: "cpu" } : { kind: "cpu", totalBytes: memTotalBytes };
  const others = baseline?.others(gpu, own);
  const usable = gpu.freeBytes - cardMargins({ ...DEFAULT_MARGINS, vramMarginBytes: margin }, gpu, "now").margins.vramMarginBytes;
  return { kind: "gpu", freeBytes: gpu.freeBytes, usableBytes: Math.max(0, usable), totalBytes: gpu.totalBytes, ...(gpu.gpuCount > 1 ? { gpuCount: gpu.gpuCount } : {}), ...(others ? { others } : {}) };
}

async function rowsFrom(deps: FitTableDeps, baseUrl: string, r: Readings, models: readonly TableModel[], own: readonly number[] = []): Promise<{ rows: TableRow[]; missed: string[] }> {
  const rows: TableRow[] = [];
  const missed = new Set<string>();
  const busy = deps.busy();
  const baseline = deps.fit?.baseline;
  const margins = deps.fit?.margins ? { margins: deps.fit.margins } : {};
  // why: who holds the card besides the runtime is worked out once for every row.
  let holders: GpuOccupant[] | undefined;
  const holdersNow = () => (holders ??= holdersOf(r.gpu.tenants, r.gpu.usedBytes, { image: (t) => own.includes(t.pid) || /comfy/i.test(t.processName) }).holders);
  const cardOf = (row: TableRow, offCardBytes: number | undefined): TableRow => {
    // why: with no card to read, the runner's own list having this model on one is the measurement.
    const listed = r.gpu.gpuCount === 0 ? r.ps.models.filter((m) => isCopyOf(m, row.model) && m.size_vram > 0) : [];
    if (listed.some((m) => m.context_length === row.numCtx) && row.words !== undefined) {
      const { verdict, freeVramBytes, spillRamBytes, shortfallBytes } = row;
      return { ...row, card: { verdict, freeVramBytes, spillRamBytes, ...(shortfallBytes === undefined ? {} : { shortfallBytes }), words: withNow({ ...row.words, basis: "card" }, row) } };
    }
    const { verdict, freeVramBytes, spillRamBytes, shortfallBytes, words } = judge("card", {
      ...(listed.length > 0 ? { onCard: true } : {}),
      model: row.model,
      numCtx: row.numCtx,
      needBytes: row.needVramBytes,
      gpu: r.gpu,
      memTotalBytes: r.memTotalBytes,
      freeVramBytes: row.freeVramBytes,
      ...(offCardBytes === undefined ? {} : { offCardBytes }),
      ...margins,
    });
    // why: the card holds it and right now it spills, so name who is in the way.
    const blocking = verdict === "fits" && row.verdict === "spills" ? inTheWay(holdersNow(), row.spillRamBytes) : [];
    return {
      ...row,
      card: {
        verdict,
        freeVramBytes,
        spillRamBytes,
        ...(shortfallBytes === undefined ? {} : { shortfallBytes }),
        ...(blocking.length > 0 ? { inTheWay: blocking } : {}),
        ...(words === undefined ? {} : { words: withNow(words, row) }),
      },
    };
  };
  // why: with no GPU the card is the computer's own memory, judged the same way.
  const onCard = baseline !== undefined;
  for (const entry of models) {
    const sizes = new Set<number>();
    for (const numCtx of TABLE_CONTEXTS) {
      try {
        const row = entry.installed
          ? await planWith({ ...deps.fit, baseUrl, model: entry.name, numCtx, busy }, r).then((plan) => {
              const planned = rowOf(plan.report, plan.stop);
              return onCard ? cardOf(planned, plan.offCardBytes) : planned;
            })
          : rowOf(
              estimateBeforeDownload({
                model: entry.name,
                numCtx,
                downloadBytes: entry.downloadBytes,
                gpu: r.gpu,
                memTotalBytes: r.memTotalBytes,
                ...margins,
              }),
              [],
            );
        // why: a model that holds less than this context runs at its own size: one row for that size.
        if (sizes.has(row.numCtx)) continue;
        sizes.add(row.numCtx);
        rows.push(row);
      } catch (e) {
        missed.add(entry.name);
        deps.log?.(`fit table: ${entry.name} at ${numCtx}: ${(e as Error).message}`);
      }
    }
  }
  return { rows, missed: [...missed] };
}

const loadKey = (load: ModelLoad): string => `${load.numCtx} ${load.model}`;
const CHECK_AGAIN_MS = 5000;

export function createFitTable(deps: FitTableDeps): FitTableSource {
  const boot = deps.boot ?? randomUUID();
  const margin = deps.fit?.margins?.vramMarginBytes ?? VRAM_SAFETY_MARGIN_BYTES;
  let seq = 0;
  let last: FitTable | undefined;
  let lastPushed: string | undefined;
  let building: Promise<FitTable> | undefined;
  let again = false;
  let reuseNext: boolean | undefined;
  // why: said once, as the table rebuilds every second or so while the app fetches its runtime.
  let lastFailure: string | undefined;
  const openLoads = new Map<string, number>();
  let loadsOpened = 0;
  let askedAgainFor = "";
  const now = deps.fit?.now ?? Date.now;
  const unreadable = (seqNow: number, detail: string): FitTable => ({ reading: { boot, seq: seqNow, measuredAt: now() }, memory: { kind: "unreadable", detail }, rows: [] });

  const checkAgain = (missed: readonly string[]) => {
    const key = missed.join("\n");
    if (key === askedAgainFor) return;
    askedAgainFor = key;
    // why: nothing else asks for a row whose check failed; once, so a broken model costs one look
    if (key !== "") setTimeout(() => trigger(), deps.againMs ?? CHECK_AGAIN_MS).unref();
  };

  const build = async (): Promise<FitTable> => {
    const at = ++seq;
    const reuseGpuMs = reuseNext === true ? GPU_REUSE_MS : 0;
    reuseNext = undefined;
    const baseUrl = deps.baseUrl();
    try {
      if (baseUrl === undefined) throw new Error("the model runtime is not running");
      const r = await takeReadings({ ...deps.fit, baseUrl, reuseGpuMs });
      const comfyPid = deps.comfyPid();
      const own = comfyPid === undefined ? [] : [comfyPid];
      deps.fit?.baseline?.observe(r.gpu, own);
      const memory = memoryOf(r.gpu, margin, deps.fit?.baseline, own, r.memTotalBytes);
      const { rows, missed } = await rowsFrom(deps, baseUrl, r, await deps.models(), own);
      lastFailure = undefined;
      checkAgain(missed);
      return { reading: { boot, seq: at, measuredAt: r.gpu.measuredAt }, memory, rows };
    } catch (e) {
      const failure = (e as Error).message;
      if (failure !== lastFailure) deps.log?.(`fit table: ${failure}`);
      lastFailure = failure;
      // why: nvidia-smi and the runtime disagree, so neither the memory line nor a row can be trusted.
      if (e instanceof FitError && e.code === "gpu-unreadable") return unreadable(at, failure);
      if (baseUrl !== undefined) {
        checkAgain(["every model"]);
        return unreadable(at, failure);
      }
      try {
        const gpu = await readGpu(deps.fit?.runNvidiaSmi ?? defaultNvidiaSmi, now, undefined, reuseGpuMs);
        return { reading: { boot, seq: at, measuredAt: gpu.measuredAt }, memory: memoryOf(gpu, margin, undefined, []), rows: [] };
      } catch (gpuError) {
        return unreadable(at, (gpuError as Error).message);
      }
    }
  };

  const publish = (table: FitTable, loadsBefore: number) => {
    // why: a load opened while this build read, so memory was filling under it; its end builds again.
    if (openLoads.size > 0 || loadsOpened !== loadsBefore) return;
    last = table;
    const content = JSON.stringify([table.memory, table.rows]);
    if (content === lastPushed) return;
    lastPushed = content;
    try {
      deps.push(table);
    } catch (e) {
      deps.log?.(`fit.changed push failed: ${(e as Error).message}`);
    }
  };

  const run = (): Promise<FitTable> => {
    if (building) {
      again = true;
      return building;
    }
    const loadsBefore = loadsOpened;
    building = build()
      .then((table) => {
        publish(table, loadsBefore);
        return table;
      })
      .finally(() => {
        building = undefined;
        if (again) {
          again = false;
          kick();
        }
      });
    return building;
  };

  const kick = () => {
    if (openLoads.size === 0) void run();
  };
  const trigger = (reuseGpu = false) => {
    reuseNext = (reuseNext ?? true) && reuseGpu;
    kick();
  };

  return {
    get: async () => {
      if (last !== undefined && last.memory.kind !== "unreadable") return last;
      reuseNext = false;
      return await run();
    },
    changed: (options) => trigger(options?.afterPlan === true),
    load(load) {
      const key = loadKey(load);
      const open = openLoads.get(key) ?? 0;
      if (load.state === "loading") {
        loadsOpened++;
        openLoads.set(key, open + 1);
        return;
      }
      if (open > 1) openLoads.set(key, open - 1);
      else openLoads.delete(key);
      trigger();
    },
  };
}
