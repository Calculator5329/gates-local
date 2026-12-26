// The setup recommendation from injected readings, and the agent runbook's
// commands. Nothing here touches the real GPU or Ollama.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeResult, type SetupProbe } from "@gates-local/contracts";
import { json, startFakeServer } from "../apps/server/src/fit/fake-http.ts";
import { readGpuStatus } from "../apps/server/src/fit/gpu-status.ts";
import { comfyLists } from "../apps/server/src/image/presets.ts";
import { comfyInfo, KLEIN_FILES } from "../apps/server/test/comfy/info.ts";
import { setupProbe } from "../scripts/machine-check.ts";
import type { NvidiaSmiRunner } from "../apps/server/src/fit/types.ts";
import { advise, setupPlan, formatReport, type GpuReading, type MachineReadings, readGpuReading } from "../scripts/machine-advice.ts";

const GIB = 1024 ** 3;
const KLEIN = { tier: "Fast", name: "FLUX.2 Klein 4B", files: ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b.safetensors", "flux2-vae.safetensors"] };
// Klein is one name: the app picks the full or compact setup by the card
const COMPACT = { tier: "Fast", name: "FLUX.2 Klein 4B", files: ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b_fp4_flux2.safetensors", "flux2-vae.safetensors"] };
const Z_IMAGE = { tier: "Balanced", name: "Z-Image Turbo int8", files: ["qwen_3_4b_fp8_mixed.safetensors", "ae.safetensors", "z_image_turbo_int8_convrot.safetensors"] };
const MOSS = { tier: "Best", name: "MOSS-Image", files: ["moss_image_sft_int8_convrot.safetensors", "qwen3.5_9b_w4a8_gptq.safetensors", "flux2-vae.safetensors"] };
const root = path.resolve(import.meta.dirname, "..");

const machine = (gpu: GpuReading, ramAvailable = 16 * GIB, diskFree = 200 * GIB): MachineReadings => ({
  os: "Linux 6.1 x64",
  gpu,
  ramTotalBytes: ramAvailable + 4 * GIB,
  ramAvailableBytes: ramAvailable,
  diskFreeBytes: diskFree,
  measuredAt: 1,
});
const nvidia = (total: number, free = total): GpuReading => ({ kind: "nvidia", name: "Example GPU", totalBytes: total * GIB, freeBytes: free * GIB });

describe("the JSON setup probe", () => {
  it.each([[16, 32], [8, 16], [0, 16], [0, 8]] as const)("reads a %i GB card and %i GB system without starting a service", async (card, ram) => {
    const gpu = await readGpuStatus({
      platform: "linux",
      readMeminfo: async () => `MemAvailable: ${(ram - 2) * 1024 ** 2} kB\n`,
      runNvidiaSmi: async (args) => {
        if (!card) throw Object.assign(new Error("missing"), { code: "ENOENT" });
        if (args[0]?.includes("memory.total")) return `NVIDIA Example, ${card * 1024}, 2048, ${(card - 2) * 1024}\n`;
        return "120, /usr/bin/whisper-server, 2048\n";
      },
    });
    const service = await startFakeServer({
      "GET /api/version": (_body, res) => json(res, 200, { version: "0.7.1" }),
      "GET /": (_body, res) => { res.end("Ollama is running"); },
      "GET /api/tags": (_body, res) => json(res, 200, { models: [{ name: "llama:latest", digest: "d", size: 4, modified_at: "2026-01-01" }] }),
      "GET /system_stats": (_body, res) => json(res, 200, { system: {}, devices: [{ name: "Example", type: "cuda", vram_total: 20, vram_free: 7 }] }),
    });
    try {
      const result = await setupProbe(gpu, ram * GIB, 50 * GIB, { ollama: service.baseUrl, comfy: service.baseUrl });
      expect(decodeResult("setup.probe", result).ok).toBe(true);
      expect(result.memory).toEqual({ totalBytes: ram * GIB, availableBytes: (ram - 2) * GIB });
      expect(result.diskFreeBytes).toBe(50 * GIB);
      expect(result.gpu.vendor).toBe(card ? "nvidia" : "none");
      if (card) {
        expect(result.gpu.totalBytes).toBe(card * GIB);
        expect(result.gpu.occupants).toEqual([{ label: "Whisper", kind: "whisper", protected: true, bytes: 2 * GIB }]);
      }
      expect(result.ollama).toMatchObject({ owner: "external", version: "0.7.1", models: ["llama:latest"] });
      expect(result.comfy).toMatchObject({ owner: "external", devices: [{ name: "Example", type: "cuda", vramTotalBytes: 20, vramFreeBytes: 7 }] });
      expect(service.requests.map(r => r.method + " " + r.path).toSorted()).toEqual(["GET /", "GET /api/tags", "GET /api/version", "GET /system_stats"]);
    } finally { await service.close(); }
  });

  it("another service on the usual ports is neither engine and its redirect is never followed", async () => {
    const server = await startFakeServer({
      "GET /api/version": (_body, res) => json(res, 200, { version: "1" }),
      "GET /system_stats": (_body, res) => { res.writeHead(302, { location: "/elsewhere" }); res.end(); },
    });
    try {
      const gpu = { vendor: "none", occupants: [], systemMemoryAvailableBytes: GIB, measuredAt: 1 } as const;
      const result = await setupProbe(gpu, 8 * GIB, GIB, { ollama: server.baseUrl, comfy: server.baseUrl });
      expect(result).toMatchObject({ ollama: null, comfy: null });
      expect(server.requests.map(r => r.path).toSorted()).toEqual(["/", "/api/version", "/system_stats"]);
    } finally { await server.close(); }
  });
});

function host(card: number, ram: number, free = card, available = ram - 2): SetupProbe {
  const gpu = card ? { vendor: "nvidia" as const, totalBytes: card * GIB, freeBytes: free * GIB } : { vendor: "none" as const };
  return {
    os: { platform: "linux", arch: "x64", release: "6" }, cpu: { model: "Example", threads: 8 },
    memory: { totalBytes: ram * GIB, availableBytes: available * GIB },
    gpu: { ...gpu, occupants: [], systemMemoryAvailableBytes: available * GIB, measuredAt: 1 },
    diskFreeBytes: 50 * GIB, probedAt: 1, ollama: null, comfy: null,
  };
}

describe("the setup plan", () => {
  it.each([
    [16, 32, 13, "qwen3.5:9b", "flux2-klein-4b"],
    [8, 16, 8, "qwen3.5:4b", "flux2-klein-4b"],
    [0, 16, 0, "qwen3.5:4b", null],
    [0, 8, 0, "qwen3.5:2b", null],
  ] as const)("chooses within a %i GB card and %i GB of system memory", (card, ram, free, model, image) => {
    const result = setupPlan(host(card, ram, free));
    if ("error" in result) throw new Error(result.error);
    expect(decodeResult("setup.plan", result).ok).toBe(true);
    expect(result.text).toMatchObject({ model, numCtx: 16384, think: card > 0 });
    expect(result.image).toMatchObject({ model: image, enabled: image !== null });
    expect(result.downloads.map(d => d.what)).toEqual([model, ...(image ? KLEIN.files : [])]);
    expect(result.downloads.every(d => d.bytes > 0 && d.source !== "" && !d.installed)).toBe(true);
    expect(result.totalBytes).toBe(result.downloads.reduce((sum, d) => sum + d.bytes, 0));
    expect(result.text.reason.length).toBeGreaterThan(10);
    expect(result.image.reason.length).toBeGreaterThan(10);
  });

  it("counts only the files still missing and respects a request to skip images", () => {
    const installed = { ...host(16, 32), ollama: { owner: "external" as const, baseUrl: "http://127.0.0.1:11434", version: "0.7", models: ["qwen3.5:9b"] } };
    const files = comfyLists(comfyInfo({ ...KLEIN_FILES, vae: [] }));
    const result = setupPlan(installed, { files });
    if ("error" in result) throw new Error(result.error);
    expect(result.downloads.filter(d => !d.installed).map(d => d.what)).toEqual(["flux2-vae.safetensors"]);
    expect(result.totalBytes).toBe(result.downloads.find(d => d.what === "flux2-vae.safetensors")?.bytes);
    expect(setupPlan(installed, { images: false })).toMatchObject({ image: { enabled: false, model: null }, totalBytes: 0 });
  });

  it("shortens context only if no pick fits at the default, and never suggests removing pictures from a text-only plan", () => {
    expect(setupPlan(host(0, 8, 0, 5.7))).toMatchObject({ text: { model: "qwen3.5:2b", numCtx: 8192, think: false } });
    const tight = setupPlan({ ...host(0, 8), diskFreeBytes: 1 });
    expect(tight).toMatchObject({ error: expect.not.stringContaining("--no-images") });
  });

  it("leaves pictures out when the card is busy and refuses a plan that cannot fit", () => {
    expect(setupPlan(host(16, 32, 1))).toMatchObject({ text: { model: "qwen3.5:9b" }, image: { enabled: false, model: null } });
    expect(setupPlan(host(16, 32, 1, 1))).toMatchObject({ error: expect.stringContaining("memory") });
    expect(setupPlan({ ...host(16, 32), diskFreeBytes: 1 })).toMatchObject({ error: expect.stringContaining("disk") });
    const noCard = host(0, 16);
    expect(setupPlan({ ...noCard, gpu: { ...noCard.gpu, vendor: "unreadable" } })).toMatchObject({ error: expect.stringContaining("GPU") });
  });
});

describe("what the machine check recommends", () => {
  it("no GPU: the lightest text model in system memory, and skip images because there is no GPU", () => {
    const { text, image } = advise(machine({ kind: "none" }));
    expect(text).toMatchObject({ use: true, model: "qwen3.5:4b", verdict: "spills" });
    expect(image.use).toBe(false);
    expect(image).toMatchObject({ why: expect.stringContaining("no GPU") });
  });

  it("a small GPU: the text model that fits it, and Image mode's tiers for its memory", () => {
    const { text, image } = advise(machine(nvidia(6)));
    expect(text).toMatchObject({ use: true, model: "qwen3.5:4b", verdict: "fits" });
    expect(image).toMatchObject({ use: true, setups: [COMPACT, Z_IMAGE, MOSS] });
  });

  it("a GPU under 4 GB: skip images, with the picker's own reason", () => {
    const { image } = advise(machine(nvidia(3)));
    expect(image).toEqual({ use: false, why: "This GPU has 3.0 GB of memory. Image mode needs a GPU with 4 GB." });
  });

  it("an 8 GB card that reports 8188 MiB gets the 8 GB tiers: a card is its memory to the nearest GB", () => {
    const { image } = advise(machine(nvidia(8188 / 1024)));
    expect(image).toMatchObject({ use: true, setups: [KLEIN, Z_IMAGE, MOSS] });
  });

  it("a large GPU: the app's first recommended model, the others it recommends, and images on", () => {
    const { text, image } = advise(machine(nvidia(24)));
    // the 24 GB tier's picks, in the tier table's order (row 21)
    expect(text).toMatchObject({ use: true, model: "qwen3.8:27b", verdict: "fits" });
    if (!text.use) throw new Error("expected a text model");
    expect(text.alsoRecommended).toContain("gpt-oss:20b");
    expect(text.alsoRecommended).not.toContain("qwen3.8:27b");
    expect(image).toMatchObject({ use: true, setups: [KLEIN, Z_IMAGE, MOSS] });
    // each file once, at the size the app's own record gives
    if (!image.use) throw new Error("expected images");
    expect(image.downloadBytes).toBeGreaterThan(20e9);
    expect(image).not.toHaveProperty("note");
  });

  it("a large GPU that is busy right now keeps its card's tiers, and says what is free only as information", () => {
    const { text, image } = advise(machine(nvidia(16, 4)));
    // owner ruling 2026-11-13: what other programs hold never changes the tier, for text as for images
    expect(text).toMatchObject({ use: true, model: "qwen3.5:9b", verdict: "fits" });
    expect(image).toMatchObject({ use: true, setups: [KLEIN, Z_IMAGE, MOSS], note: "4.0 GB is free on the GPU right now; other programs hold the rest." });
  });

  it("too little memory for any model says so and names the lightest", () => {
    expect(advise(machine({ kind: "none" }, 3 * GIB)).text).toMatchObject({ use: true, model: "qwen3.5:2b" });
    const { text } = advise(machine({ kind: "none" }, GIB));
    expect(text.use).toBe(false);
    expect(text).toMatchObject({ why: expect.stringContaining("qwen3.5:2b") });
  });

  it("an nvidia-smi that fails: images skipped for that reason, text planned without the GPU, and a warning", async () => {
    const gpu = await readGpuReading(broken);
    if (gpu.kind !== "unreadable") throw new Error("expected an unreadable GPU");
    const readings = machine(gpu);
    const advice = advise(readings);
    const { text, image, warnings } = advice;
    expect(text).toMatchObject({ use: true, model: "qwen3.5:4b" });
    expect.soft(image).toEqual({ use: false, why: gpu.reason });
    expect.soft(warnings[0]).toBe(`${gpu.reason} The app will not start a chat until this is fixed, so the text pick below plans as if there were no GPU.`);
    expect.soft(formatReport(readings, advice)).not.toContain("Could not be read:");
  });

  it("warns when the recommended text download is larger than the free disk", () => {
    expect(advise(machine(nvidia(24), 16 * GIB, 1 * GIB)).warnings.join(" ")).toContain("1.0 GB free");
    expect(advise(machine(nvidia(24), 16 * GIB, 200 * GIB)).warnings).toEqual([]);
  });

  it("the report names every reading and both recommendations", () => {
    const m = machine(nvidia(24, 20));
    const report = formatReport(m, advise(m));
    for (const expected of ["Linux 6.1 x64", "Example GPU", "24.0 GB", "20.0 GB", "Free disk", "qwen3.8:27b", "Fast: FLUX.2 Klein 4B", "Balanced: Z-Image Turbo int8", "Best: MOSS-Image", ...MOSS.files]) expect(report).toContain(expected);
    const none = machine({ kind: "none" });
    expect(formatReport(none, advise(none))).toMatch(/Skip/);
  });
});

const smi = (name: string, totals: string): NvidiaSmiRunner => async (args) => (args[0] === "--query-gpu=name" ? name : args[0]?.includes("memory") ? totals : "");
const broken: NvidiaSmiRunner = async () => {
  throw new Error("driver mismatch");
};

describe("reading the GPU", () => {
  it("reports combined chat memory but checks picture tiers on one card", async () => {
    const gpu = await readGpuReading(smi("Display\nRenderer\n", "2048, 0, 2048\n4096, 0, 4096\n"));
    expect(gpu).toMatchObject({ name: "2 GPUs", totalBytes: 6 * GIB, freeBytes: 6 * GIB });
    const advice = advise(machine(gpu));
    expect(advice.text).toEqual(advise(machine(nvidia(6))).text);
    expect(advice.image).toEqual(advise(machine(nvidia(4))).image);
    expect(advice.image).not.toEqual(advise(machine(nvidia(6))).image);
  });

  it("reads the name and memory from nvidia-smi", async () => {
    await expect(readGpuReading(smi("Example GPU\n", "16376, 1000, 15376\n"))).resolves.toEqual({
      kind: "nvidia",
      name: "Example GPU",
      totalBytes: 16376 * 1024 ** 2,
      freeBytes: 15376 * 1024 ** 2,
    });
  });

  it.each([
    Object.assign(new Error("spawn nvidia-smi ENOENT"), { code: "ENOENT" }),
    new Error("No devices were found"),
    new Error("NVIDIA-SMI has failed because it couldn't communicate with the NVIDIA driver. Make sure that the latest NVIDIA driver is installed and running. This can also be happening if non-NVIDIA GPU is running as primary display, and NVIDIA GPU is in WDDM mode."),
  ])("missing NVIDIA software or confirmed absence means no GPU the app can read: %s", async (error) => {
    const run: NvidiaSmiRunner = async () => { throw error; };
    await expect(readGpuReading(run)).resolves.toEqual({ kind: "none" });
  });

  it("an nvidia-smi that fails is unreadable, not no GPU", async () => {
    await expect(readGpuReading(broken)).resolves.toMatchObject({ kind: "unreadable", reason: expect.stringContaining("driver mismatch") });
  });
});

// `pnpm install` is pnpm's own command; every other name must be a script here.
const PNPM_BUILTINS = new Set(["install"]);

/** The scripts named by `pnpm <name>` or `pnpm run <name>` inside code spans and fenced blocks. */
function pnpmScriptsNamed(markdown: string): string[] {
  const code = [...markdown.matchAll(/```[\s\S]*?```|`[^`\n]+`/g)].map((m) => m[0].replaceAll("`", ""));
  const names = code.flatMap((c) => [...c.matchAll(/(?:^|[\s;&|(])pnpm\s+(?:run\s+)?([a-z][\w:-]*)/gm)].map((m) => m[1] as string));
  return [...new Set(names)].filter((n) => !PNPM_BUILTINS.has(n));
}

const runbook = () => readFileSync(path.join(root, "docs/setup/with-claude-code.md"), "utf8");
const scripts = () => Object.keys((JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts);

describe("the agent runbook", () => {
  it("the check finds scripts in code only, and leaves pnpm's own commands out", () => {
    expect(pnpmScriptsNamed("Run `pnpm nope --x` and\n```sh\npnpm install\npnpm run other\n```\nif pnpm start is prose")).toEqual(["nope", "other"]);
  });

  it("names only pnpm scripts that exist", () => {
    const named = pnpmScriptsNamed(runbook());
    expect(named).toEqual(expect.arrayContaining(["machine-check", "start"]));
    expect(named.filter((n) => !scripts().includes(n))).toEqual([]);
  });
});
