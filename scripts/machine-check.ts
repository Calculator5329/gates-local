// pnpm machine-check: what this machine has and the best models it can run.
// Reads only: nvidia-smi, system memory and free disk. It starts nothing,
// downloads nothing and does not contact Ollama or ComfyUI. The advice is in
// machine-advice.ts. setup:probe and setup:plan also ask both local services for their lists.
import type { GpuStatus, SetupProbe } from "@gates-local/contracts";
import { COMFYUI_PORT, procListeningPids, readGpuStatus, systemdMainPid } from "../apps/server/src/fit/gpu-status.ts";
import { httpGet } from "../apps/server/src/runtime/http.ts";
import { DEFAULT_PROBE_TIMEOUT_MS, probe } from "../apps/server/src/runtime/probe.ts";
import { DEFAULT_EXTERNAL_BASE_URL } from "../apps/server/src/runtime/runtime.ts";
import { ComfyStats, decode, parseJson, TagsResponse } from "../apps/server/src/runtime/schemas.ts";
import { statfs } from "node:fs/promises";
import os from "node:os";
import { readMemAvailable } from "../apps/server/src/fit/gpu.ts";
import { comfyLists } from "../apps/server/src/image/presets.ts";
import { advise, formatReport, setupPlan, type MachineReadings, readGpuReading } from "./machine-advice.ts";

const OS_NAMES: Partial<Record<NodeJS.Platform, string>> = { linux: "Linux", win32: "Windows", darwin: "macOS" };

const LOCAL = { ollama: DEFAULT_EXTERNAL_BASE_URL, comfy: `http://127.0.0.1:${COMFYUI_PORT}` };

async function readLocal(url: string): Promise<unknown> {
  const response = await httpGet(url, DEFAULT_PROBE_TIMEOUT_MS);
  if (response.kind !== "response" || response.status !== 200) return null;
  const data = parseJson(response.body);
  return data.ok ? data.value : null;
}

async function readOllama(baseUrl: string): Promise<SetupProbe["ollama"]> {
  const found = await probe(baseUrl);
  if (found.kind !== "ollama") return null;
  const tags = decode(TagsResponse, await readLocal(`${baseUrl}/api/tags`));
  if (!tags.ok) return null;
  return { baseUrl, version: found.version, owner: "external", models: tags.value.models.map(m => m.name) };
}

async function readComfy(baseUrl: string): Promise<SetupProbe["comfy"]> {
  const stats = decode(ComfyStats, await readLocal(`${baseUrl}/system_stats`));
  if (!stats.ok) return null;
  const devices = stats.value.devices.map(d => ({
    name: d.name ?? d.type,
    type: d.type,
    ...(d.vram_total === undefined ? {} : { vramTotalBytes: d.vram_total }),
    ...(d.vram_free === undefined ? {} : { vramFreeBytes: d.vram_free }),
  }));
  return { baseUrl, owner: "external", devices };
}

export async function setupProbe(gpu: GpuStatus, totalBytes: number, diskFreeBytes: number, urls = LOCAL): Promise<SetupProbe> {
  const [ollama, comfy] = await Promise.all([readOllama(urls.ollama), readComfy(urls.comfy)]);
  const cpus = os.cpus();
  return {
    os: { platform: process.platform, release: os.release(), arch: process.arch },
    cpu: { model: cpus[0]?.model ?? process.arch, threads: cpus.length || os.availableParallelism() },
    memory: { totalBytes, availableBytes: gpu.systemMemoryAvailableBytes },
    gpu, diskFreeBytes, ollama, comfy, probedAt: Date.now(),
  };
}

async function readSetup(): Promise<SetupProbe> {
  const [gpu, disk] = await Promise.all([
    readGpuStatus({ whisperPid: () => systemdMainPid("whisper-server.service"), listeningPids: procListeningPids }),
    statfs(os.homedir()),
  ]);
  return setupProbe(gpu, os.totalmem(), disk.bavail * disk.bsize);
}

if (import.meta.main && process.argv.includes("--plan")) {
  const machine = await readSetup();
  const images = !process.argv.includes("--no-images");
  const info = images && machine.comfy ? await readLocal(`${machine.comfy.baseUrl}/object_info`) : null;
  const files = info && typeof info === "object" && !Array.isArray(info) ? comfyLists(info as Record<string, unknown>) : undefined;
  const plan = setupPlan(machine, { images, ...(files && { files }) });
  console.log(JSON.stringify(plan));
  if ("error" in plan) process.exitCode = 1;
} else if (import.meta.main && process.argv.includes("--probe")) {
  console.log(JSON.stringify(await readSetup()));
} else if (import.meta.main) {
  const [gpu, ramAvailableBytes, disk] = await Promise.all([readGpuReading(), readMemAvailable(), statfs(os.homedir())]);

  const machine: MachineReadings = {
    os: `${OS_NAMES[process.platform] ?? process.platform} ${os.release()} ${process.arch}`,
    gpu,
    ramTotalBytes: os.totalmem(),
    ramAvailableBytes,
    diskFreeBytes: disk.bavail * disk.bsize,
    measuredAt: Date.now(),
  };

  console.log(formatReport(machine, advise(machine)));
}
