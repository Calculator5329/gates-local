// What `pnpm machine-check` says about a machine, from readings passed in.
// The text pick is the app's own Recommended rule (the catalog for a machine
// with nothing installed yet), imported so the two cannot disagree. Reads only.
import type { CatalogEntry, SetupDownload, SetupPlan, SetupProbe } from "@gates-local/contracts";
import { decideFit, estimateBeforeDownload, preDownloadNeed } from "../apps/server/src/fit/fit.ts";
import { defaultNvidiaSmi, readGpu } from "../apps/server/src/fit/gpu.ts";
import type { GpuCard, NvidiaSmiRunner } from "../apps/server/src/fit/types.ts";
import { cardBytes, judgeRow, NO_GPU, presetFiles, PRESETS, tiersFor, type ComfyLists } from "../apps/server/src/image/presets.ts";
import { markRecommended } from "../apps/server/src/runtime/catalog.ts";
import { canonicalTag, curated, curatedModels } from "../apps/server/src/runtime/recommended.ts";
import { tierFor } from "../apps/server/src/runtime/tiers.ts";
import { defaultSettings } from "../apps/server/src/settings/store.ts";

const GPU_NAME_ARGS = ["--query-gpu=name", "--format=csv,noheader"] as const;

export type GpuReading = { kind: "nvidia"; name?: string; totalBytes: number; freeBytes: number; cards?: readonly GpuCard[] } | { kind: "none" } | { kind: "unreadable"; reason: string };

export interface MachineReadings {
  os: string;
  gpu: GpuReading;
  ramTotalBytes: number;
  ramAvailableBytes: number;
  diskFreeBytes: number;
  measuredAt: number;
}

export type TextAdvice =
  | { use: true; model: string; label: string; purpose: string; downloadBytes: number; verdict: "fits" | "spills"; needBytes: number; alsoRecommended: string[] }
  | { use: false; why: string };

/** One of Image mode's tier rows for this GPU: the setup and the files it loads. */
export interface ImageSetup { tier: string; name: string; files: string[] }
/** `downloadBytes`: every file the rows load, each once, at the app's recorded size. */
export type ImageAdvice = { use: true; setups: ImageSetup[]; downloadBytes: number; note?: string } | { use: false; why: string };

export interface Advice {
  numCtx: number;
  text: TextAdvice;
  image: ImageAdvice;
  warnings: string[];
}

/** Memory and disk as a card or drive is sold: 16376 MiB reads 16.0 GB. */
const memory = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
/** Downloads in decimal GB, as Ollama and download pages show them. */
const download = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

/** Judged as the app judges: against the GPU's memory and the system memory the machine has, by its tier. */
function catalog(machine: MachineReadings, numCtx: number): CatalogEntry[] {
  const gpuTotalBytes = machine.gpu.kind === "nvidia" ? machine.gpu.totalBytes : 0;
  const cards = machine.gpu.kind === "nvidia" ? machine.gpu.cards : undefined;
  const gpuCount = cards?.length ?? (gpuTotalBytes > 0 ? 1 : 0);
  const entries = curatedModels().filter((c) => c.pullable).map((c) => ({
    name: c.name,
    label: c.label,
    purpose: c.purpose,
    downloadBytes: c.downloadBytes,
    installed: false,
    recommended: false,
    fit: estimateBeforeDownload({
      model: c.name,
      numCtx,
      downloadBytes: c.downloadBytes,
      gpu: { gpuCount, ...(cards && { cards }), freeBytes: gpuTotalBytes, totalBytes: gpuTotalBytes, measuredAt: machine.measuredAt },
      memTotalBytes: machine.ramTotalBytes,
    }),
  }));
  const tier = tierFor({ gpuCount, gpuTotalBytes, systemTotalBytes: machine.ramTotalBytes });
  return markRecommended(entries, numCtx, tier);
}

function textAdvice(machine: MachineReadings, entries: readonly CatalogEntry[]): TextAdvice {
  const recommended = entries.filter((e) => e.recommended).toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  const best = recommended[0];
  if (best?.fit === undefined || best.fit.verdict === "refuse") {
    const lightest = entries.toSorted((a, b) => (a.fit?.needVramBytes ?? 0) - (b.fit?.needVramBytes ?? 0))[0];
    const gpu = machine.gpu.kind === "nvidia" ? `${memory(machine.gpu.totalBytes)} of GPU memory and ` : "";
    return { use: false, why: `The lightest model, ${lightest?.name}, needs about ${memory(lightest?.fit?.needVramBytes ?? 0)}. This machine has ${gpu}${memory(machine.ramTotalBytes)} of system memory.` };
  }
  return {
    use: true,
    model: best.name,
    label: best.label,
    purpose: best.purpose,
    downloadBytes: best.downloadBytes,
    verdict: best.fit.verdict,
    needBytes: best.fit.needVramBytes,
    alsoRecommended: recommended.slice(1).map((e) => e.name),
  };
}

/** Image mode's own tier rows (presets.ts tiersFor) for the GPU's whole memory, so the two cannot disagree. */
function imageAdvice(gpu: GpuReading): ImageAdvice {
  if (gpu.kind === "none") return { use: false, why: `Found no GPU the app can read (it reads GPU memory with nvidia-smi, so NVIDIA only). ${NO_GPU}` };
  if (gpu.kind === "unreadable") return { use: false, why: gpu.reason };
  const card = gpu.cards?.[0] ?? gpu;
  const rows = tiersFor(cardBytes(card.totalBytes));
  if (rows.length === 0) return { use: false, why: `This GPU has ${memory(card.totalBytes)} of memory. ${NO_GPU}` };
  const presets = rows.map((r) => ({ tier: r.tier, preset: PRESETS.find((p) => p.id === r.preset)! }));
  const setups = presets.map(({ tier, preset }) => ({ tier, name: preset.name, files: presetFiles(preset) }));
  const sizes = new Map(presets.flatMap(({ preset }) => presetFiles(preset).map((f) => [f, preset.sources?.[f]?.bytes ?? 0] as const)));
  const base = { use: true as const, setups, downloadBytes: [...sizes.values()].reduce((a, b) => a + b, 0) };
  // what other programs hold never changes the tier (owner ruling 2026-11-13): it is said, as information, when the card's setups would not all fit in it now
  if (tiersFor(card.freeBytes).map((r) => r.preset).join() === rows.map((r) => r.preset).join()) return base;
  return { ...base, note: `${memory(card.freeBytes)} is free on the GPU right now; other programs hold the rest.` };
}

interface SetupOptions {
  images?: boolean;
  files?: ComfyLists;
}

const skip = (reason: string) => ({ image: { tier: null, model: null, enabled: false, reason }, downloads: [] });

function picturePlan(gpu: SetupProbe["gpu"], options: SetupOptions): Pick<SetupPlan, "image" | "downloads"> {
  if (options.images === false) return skip("You asked for text only.");
  if (gpu.vendor !== "nvidia") return skip("Pictures are off by default without a supported GPU.");
  const tier = tiersFor(cardBytes(gpu.totalBytes ?? 0))[0];
  const preset = PRESETS.find(p => p.id === tier?.preset);
  const need = preset?.sizes[0]?.bytes;
  if (!tier || !preset || !need) return skip("The card is too small for the image setups.");
  const free = gpu.freeBytes ?? 0;
  if (need > free) return skip(`${preset.name} needs about ${memory(need)} on the GPU. Only ${memory(free)} is free now.`);
  const row = options.files && judgeRow(options.files, preset);
  if (row?.why) return skip(row.why);
  const downloads: SetupDownload[] = [];
  for (const what of new Set(presetFiles(preset))) {
    const file = preset.sources?.[what];
    if (!file?.url || !file.bytes) return skip(`There is no download size or source for ${what}.`);
    const installed = row !== undefined && !(row.needs?.files.includes(what) ?? false);
    downloads.push({ what, bytes: file.bytes, source: file.url, installed });
  }
  const reason = `${preset.name} needs about ${memory(need)} of the ${memory(free)} free on the GPU. Run pictures and chat one at a time.`;
  return { image: { tier: tier.tier, model: preset.id, enabled: true, reason }, downloads };
}

export function setupPlan(machine: SetupProbe, options: SetupOptions = {}): SetupPlan | { error: string } {
  const { gpu, memory: ram } = machine;
  if (gpu.vendor === "unreadable") return { error: "GPU memory could not be read. Check the driver and run the probe again." };
  const card = gpu.vendor === "nvidia";
  const tier = tierFor({ gpuCount: card ? 1 : 0, gpuTotalBytes: gpu.totalBytes ?? 0, systemTotalBytes: ram.totalBytes });
  const freeVramBytes = card ? Math.min(gpu.freeBytes ?? 0, gpu.totalBytes ?? 0) : 0;
  const memAvailableBytes = Math.min(ram.totalBytes, ram.availableBytes);
  const installed = new Set(machine.ollama?.models.map(canonicalTag));
  // Pick the tier by total memory, then admit only what fits in the free memory measured this time.
  for (const numCtx of [defaultSettings("system").defaultNumCtx, 8192] as const) {
    for (const model of tier.picks) {
      const entry = curated(model);
      if (!entry?.pullable) continue;
      const needBytes = preDownloadNeed(entry.downloadBytes, numCtx);
      const fit = decideFit({ model, numCtx, needBytes, freeVramBytes, memAvailableBytes, measuredAt: gpu.measuredAt });
      if (fit.verdict === "refuse") continue;
      const where = fit.verdict === "fits" ? "on the GPU" : card ? "using some system memory" : "in system memory";
      const reason = `${entry.label} needs about ${memory(needBytes)} at ${numCtx / 1024}k context and fits ${where}.`;
      const text = { tier: `${tier.by}-${tier.gb}gb`, model, numCtx, think: card, reason };
      const pictures = picturePlan(gpu, options);
      const chat = { what: model, bytes: entry.downloadBytes, source: "ollama", installed: installed.has(canonicalTag(model)) };
      const downloads = [chat, ...pictures.downloads];
      const totalBytes = downloads.reduce((sum, d) => sum + (d.installed ? 0 : d.bytes), 0);
      if (totalBytes > machine.diskFreeBytes) {
        const action = chat.installed || chat.bytes <= machine.diskFreeBytes ? "Free space or plan with --no-images." : "Free some space and check again.";
        return { error: `The models need a ${download(totalBytes)} download and the disk has ${download(machine.diskFreeBytes)} free. ${action}` };
      }
      return { text, image: pictures.image, downloads, totalBytes };
    }
  }
  return { error: "No recommended chat model fits in the free memory. Close other programs and check again." };
}

export function advise(machine: MachineReadings): Advice {
  const numCtx = defaultSettings("system").defaultNumCtx;
  const text = textAdvice(machine, catalog(machine, numCtx));
  const image = imageAdvice(machine.gpu);
  const warnings: string[] = [];
  if (machine.gpu.kind === "unreadable") warnings.push(`${machine.gpu.reason} The app will not start a chat until this is fixed, so the text pick below plans as if there were no GPU.`);
  const total = (text.use ? text.downloadBytes : 0) + (image.use ? image.downloadBytes : 0);
  if (total > machine.diskFreeBytes) warnings.push(`The downloads recommended here total ${download(total)}, before ComfyUI itself, and the disk has ${memory(machine.diskFreeBytes)} free.`);
  return { numCtx, text, image, warnings };
}

/** The app's classification: missing command or confirmed GPU absence is none; other failures are unreadable. */
export async function readGpuReading(run: NvidiaSmiRunner = defaultNvidiaSmi): Promise<GpuReading> {
  try {
    const gpu = await readGpu(run);
    if (gpu.gpuCount === 0) return { kind: "none" };
    if (gpu.cards) return { kind: "nvidia", name: `${gpu.gpuCount} GPUs`, totalBytes: gpu.totalBytes, freeBytes: gpu.freeBytes, cards: gpu.cards };
    const name = await run(GPU_NAME_ARGS).then((t) => t.split(/\r?\n/)[0]?.trim(), () => undefined);
    return { kind: "nvidia", ...(name ? { name } : {}), totalBytes: gpu.totalBytes, freeBytes: gpu.freeBytes };
  } catch (e) {
    return { kind: "unreadable", reason: (e as Error).message };
  }
}

function gpuLine(gpu: GpuReading): string {
  if (gpu.kind === "none") return "None the app can read (it uses nvidia-smi, so NVIDIA only)";
  if (gpu.kind === "unreadable") return gpu.reason;
  return `${gpu.name ?? "NVIDIA GPU"}, ${memory(gpu.totalBytes)} total, ${memory(gpu.freeBytes)} free right now`;
}

function textLines({ text, numCtx }: Advice): string[] {
  if (!text.use) return [`No model to recommend. ${text.why}`];
  const where = text.verdict === "fits" ? "Runs on the GPU" : "Uses system memory, slower";
  return [
    `${text.model} (${text.label}: ${text.purpose})`,
    `${download(text.downloadBytes)} download. ${where} at ${numCtx / 1024}k context, needs about ${memory(text.needBytes)}.`,
    ...(text.alsoRecommended.length > 0 ? [`Also recommended here: ${text.alsoRecommended.join(", ")}`] : []),
  ];
}

function imageLines({ image }: Advice): string[] {
  if (!image.use) return [`Skip image generation. ${image.why}`];
  return [
    `ComfyUI, with Image mode's setups for this GPU (${download(image.downloadBytes)} of files; the picker downloads them):`,
    ...image.setups.map((s) => `${s.tier}: ${s.name} (${s.files.join(", ")})`),
    ...(image.note === undefined ? [] : [image.note]),
  ];
}

const row = (label: string, lines: readonly string[]) => lines.map((line, i) => `${(i === 0 ? label : "").padEnd(12)}${line}`);

export function formatReport(machine: MachineReadings, advice: Advice): string {
  return [
    "Gates Local machine check. This only reads: nothing was downloaded, installed or started.",
    "",
    ...row("OS", [machine.os]),
    ...row("GPU", [gpuLine(machine.gpu)]),
    ...row("RAM", [`${memory(machine.ramTotalBytes)} total, ${memory(machine.ramAvailableBytes)} available`]),
    ...row("Free disk", [`${memory(machine.diskFreeBytes)} on the drive with your home folder`]),
    "",
    ...row("Text", textLines(advice)),
    ...row("Image", imageLines(advice)),
    "",
    ...advice.warnings.map((w) => `Warning: ${w}`),
    ...(advice.warnings.length > 0 ? [""] : []),
    "The text pick is the app's Recommended rule, from the memory free right now.",
  ].join("\n");
}
