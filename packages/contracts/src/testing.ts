// why: the mapped sample types make a missing method or channel a compile error
import { ORDERED_DOMAINS, type SyncChange, scopesOf } from "./sync.ts";
import { CHAT_MODELS, suggestedList } from "./chat-models.ts";
import type { ImageFitAnswer, ImageFitInput } from "./image-fit.ts";
import type { PackagesStatus } from "./packages.ts";
import { type Channel, type MethodName, type Params, type Payload, type ResultOf, pushSync } from "./protocol.ts";
import type {
  FitTable,
  GpuStatus,
  ImageStatus,
  Message,
  ModelInfo,
  PullProgress,
  RuntimeStatus,
  Settings,
  SetupPlan,
  SetupProbe,
  Source,
  Thread,
  ToolStep,
  UpdateStatus,
} from "./shapes.ts";

const packagesStatus: PackagesStatus = {
  available: true, python: "3.13", node: "24", runtimes: { python: 118_000_000, node: 202_000_000 }, runtimeBytes: 0, diskBytes: 0, allBytes: 1_806_000_000,
  shelves: [{ id: "starter", label: "Starter", python: ["numpy", "pandas"], node: ["typescript", "zod"] }],
  cells: [
    { shelf: "starter", language: "python", state: "off", bytes: 246_000_000, share: 0 },
    { shelf: "starter", language: "node", state: "failed", bytes: 64_000_000, share: 0, message: "The download could not connect. Check your connection and retry." },
  ],
};

const thread: Thread ={ id: "t1", title: "First", createdAt: 1_762_500_000_000, updatedAt: 1_762_500_001_000 };

const userMessage: Message = {
  id: "m1",
  threadId: "t1",
  role: "user",
  content: "hello",
  createdAt: 1_762_500_002_000,
};

const assistantMessage: Message = {
  id: "m2",
  threadId: "t1",
  role: "assistant",
  content: "hi there",
  thinking: "greet back",
  model: "qwen3:14b",
  createdAt: 1_762_500_003_000,
  stats: { promptTokens: 12, completionTokens: 4, durationMs: 812.5, numCtx: 16384, evalDurationMs: 240.2, promptEvalDurationMs: 61.4 },
};

const models: ModelInfo[] = [
  {
    name: "qwen3:14b",
    digest: "sha256:abc",
    sizeBytes: 9_300_000_000,
    family: "qwen3",
    parameterSize: "14.8B",
    quantization: "Q4_K_M",
    modifiedAt: "2026-11-01T10:00:00Z",
    capabilities: ["completion", "tools", "thinking"],
  },
  {
    name: "gemma3:4b",
    digest: "sha256:def",
    sizeBytes: 3_300_000_000,
    modifiedAt: "2026-10-01T10:00:00Z",
    capabilities: ["completion", "vision"],
    pick: { numCtx: 16384, verdict: "fits" },
  },
  {
    name: "nomic-embed-text:latest",
    digest: "sha256:0a1",
    sizeBytes: 274_302_450,
    family: "nomic-bert",
    modifiedAt: "2026-10-02T10:00:00Z",
    capabilities: ["embedding"],
  },
];

const toolStep: ToolStep = {
  callId: "c1",
  name: "sql",
  state: "done",
  summary: "Searched your library",
  detail: "SELECT title FROM books WHERE topic = 'effect'",
  durationMs: 42,
};

const settings: Settings = {
  defaultNumCtx: 16384,
  thinking: true,
  theme: "dark",
  runtimeMode: "system",
  tools: true,
  imageGen: false,
};

const gpu: GpuStatus = {
  vendor: "nvidia",
  name: "RTX 5070 Ti",
  totalBytes: 17_094_934_528,
  freeBytes: 12_884_901_888,
  occupants: [
    { label: "Whisper", bytes: 2_254_857_830, kind: "whisper", protected: true },
    { label: "Media Vault vision", bytes: 1_932_735_283, kind: "other-app", protected: true },
  ],
  systemMemoryAvailableBytes: 17_000_000_000,
  measuredAt: 1_762_500_005_000,
};

const fitTable: FitTable = {
  reading: { boot: "sample-process", seq: 3, measuredAt: 1_762_500_005_000 },
  memory: { kind: "gpu", freeBytes: 12_884_901_888, usableBytes: 12_348_030_976 },
  rows: [
    { model: "qwen3:14b", numCtx: 16384, freeVramBytes: 12_884_901_888, needVramBytes: 11_200_000_000, spillRamBytes: 0, verdict: "fits", source: "estimate", stops: [], message: "qwen3:14b at num_ctx 16384 needs 11.2 GB (estimate): fits." },
    { model: "qwen3:14b", numCtx: 32768, freeVramBytes: 11_000_000_000, needVramBytes: 12_500_000_000, spillRamBytes: 1_500_000_000, verdict: "spills", source: "estimate", stops: [] },
    { model: "qwen3.5:9b", numCtx: 65536, freeVramBytes: 4_000_000_000, needVramBytes: 9_000_000_000, spillRamBytes: 0, verdict: "refuse", shortfallBytes: 500_000_000, source: "measured", stops: ["gemma3:4b"] },
  ],
};

const probe: SetupProbe = {
  os: { platform: "linux", release: "7.2.9", arch: "x64" },
  cpu: { model: "AMD Ryzen 7 7800X3D", threads: 16 },
  memory: { totalBytes: 33_000_000_000, availableBytes: 17_000_000_000 },
  gpu,
  diskFreeBytes: 400_000_000_000,
  ollama: { baseUrl: "http://127.0.0.1:11434", version: "0.13.0", owner: "external", models: ["qwen3.5:9b"] },
  comfy: {
    baseUrl: "http://127.0.0.1:8188",
    owner: "external",
    modelsDir: "/home/me/ComfyUI/models",
    devices: [{ name: "cuda:0 RTX 5070 Ti", type: "cuda", vramTotalBytes: 17_094_934_528, vramFreeBytes: 10_000_000_000 }],
  },
  probedAt: 1_762_500_006_000,
};

const plan: SetupPlan = {
  text: { tier: "nvidia-16gb", model: "qwen3.5:9b", numCtx: 32768, think: true, reason: "Fits 9.7 GB free with room for 32k" },
  image: { tier: "nvidia-16gb", model: "flux2-klein-4b", enabled: true, secondsPerImage: 4, reason: "Fits beside the text model when it unloads" },
  downloads: [
    { what: "qwen3.5:9b", bytes: 6_600_000_000, source: "ollama", installed: true },
    { what: "flux-2-klein-4b-fp8.safetensors", bytes: 4_070_624_520, source: "https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8", installed: false },
  ],
  totalBytes: 4_070_624_520,
};

const pull: PullProgress = {
  name: "qwen3.5:14b",
  state: "downloading",
  completedBytes: 3_100_000_000,
  totalBytes: 9_000_000_000,
  bytesPerSecond: 48_000_000,
};

const source: Source = {
  id: "s1",
  kind: "sqlite",
  label: "library.db",
  path: "/home/me/library.db",
  addedAt: 1_762_500_006_000,
  snapshotAt: 1_762_500_007_000,
  sizeBytes: 52_428_800,
  state: "ready",
};

const measured = {
  model: "qwen3.5:9b",
  digest: "sha256:6a0746a1ec1a",
  at: 1_762_500_008_000,
  numCtx: 4096,
  tokensPerSecond: 61.4,
  score: 75,
  checks: [{ id: "tools-weather", kind: "tools" as const, ok: true }, { id: "sql-count", kind: "sql" as const, ok: false }],
};

const measureTurn = {
  id: "tools-weather", part: "tools" as const, n: 1, of: 5, prompt: "What is the weather in Oslo?", thinking: "", answer: "It is 4 °C and raining in Oslo.",
  steps: [toolStep], check: { id: "tools-weather", kind: "tools" as const, ok: true, needs: "Calls the weather tool for Oslo" },
};

const imageReady: ImageStatus ={ state: "ready", owner: "external", baseUrl: "http://127.0.0.1:8188" };

const runtime: RuntimeStatus = { state: "ready", owner: "external", baseUrl: "http://127.0.0.1:11434", version: "0.40.4" };

const updateStatus: UpdateStatus = {
  version: { kind: "release", tag: "v0.1.0", commit: "85507ce", date: 1_762_500_000_000 },
  result: { at: 1_762_500_005_000, outcome: "updated", line: "Updated to v0.1.0, 12 changes." },
  lastCheck: null,
};

export const methodSamples: { readonly [M in MethodName]: { readonly params: Params<M>; readonly result: ResultOf<M> } } = {
  "sync.negotiate": { params: { ordered: ORDERED_DOMAINS }, result: { epoch: "sample-process", ordered: ORDERED_DOMAINS } },
  "voice.check": { params: { url: "http://127.0.0.1:18078" }, result: { ready: true } },
  "voice.transcribe": { params: { id: "v1", audio: "UklGRg==" }, result: { text: "spoken words" } },
  "voice.cancel": { params: { id: "v1" }, result: {} },
  "threads.list": { params: {}, result: [thread] },
  "threads.create": { params: { title: "First" }, result: thread },
  "threads.get": { params: { threadId: "t1" }, result: { thread, messages: [userMessage, assistantMessage] } },
  "threads.search": { params: { query: "hello" }, result: [{ threadId: "t1", excerpt: "Hello" }] },
  "threads.pages": { params: { threadId: "t1", before: "m2" }, result: [{ messageId: "m0", code: "<!doctype html><title>Loan</title>" }] },
  "threads.rename": { params: { threadId: "t1", title: "Renamed" }, result: { ...thread, title: "Renamed" } },
  "threads.setImageChoice": { params: { threadId: "t1", choice: { preset: "moss-image", width: 1024, height: 1024 } }, result: { ...thread, imageChoice: { preset: "moss-image", width: 1024, height: 1024 } } },
  "threads.setImageCount": { params: { threadId: "t1", count: 3 }, result: { ...thread, imageCount: 3 } },
  "threads.delete": { params: { threadId: "t1" }, result: { threadId: "t1" } },
  "models.list": { params: {}, result: { runtime, models } },
  "models.refresh": { params: {}, result: { runtime, models } },
  "runtime.status": { params: {}, result: runtime },
  "runtime.retry": { params: {}, result: runtime },
  "runtime.discover": { params: {}, result: runtime },
  "fit.table": { params: {}, result: fitTable },
  "reply.send": {
    params: { id: "q-2", threadId: "t1", messageId: "m-q3", text: "one more thing", model: "qwen3:14b", numCtx: 8192, think: true, askFirst: true },
    result: { answer: "done", reply: { id: "q-2", threadId: "t1", rev: 2, messageId: "m-q3", text: "one more thing", model: "qwen3:14b", numCtx: 8192, think: true, at: 1_700_000_000_000, stage: "held", held: { why: "refused", code: "wont-fit", message: "it does not fit" } } },
  },
  "reply.change": { params: { id: "q-1", base: "m-q1", messageId: "m-q2", text: "and after that?" }, result: { answer: "done", reply: { id: "q-1", threadId: "t1", rev: 3, messageId: "m-q2", text: "and after that?", at: 1_700_000_000_000, stage: "queued" } } },
  "reply.edit": { params: { id: "q-1", open: true }, result: { answer: "elsewhere", reply: { id: "q-1", threadId: "t1", rev: 4, messageId: "m-q1", text: "and then?", at: 1_700_000_000_000, stage: "editing", by: "2", back: { stage: "held", held: { why: "stopped" } } } } },
  "reply.remove": { params: { id: "q-1" }, result: { answer: "gone", why: "removed" } },
  "reply.now": { params: { id: "q-1", consent: { kind: "standing" } }, result: { answer: "sending", reply: { id: "q-1", threadId: "t1", rev: 5, messageId: "m-q1", text: "and then?", at: 1_700_000_000_000, stage: "starting", attempt: 1, startedAt: 1_700_000_000_500 } } },
  "reply.hold": { params: { id: "q-1" }, result: { answer: "gone", why: "sent", question: userMessage } },
  "reply.stop": { params: { id: "turn-1" }, result: { answer: "done", reply: { id: "turn-1", threadId: "t1", rev: 6, questionId: "m1", model: "qwen3:14b", startedAt: 1_700_000_000_000, readyAt: 1_700_000_000_800, workMs: 1200, toolMs: 0, try: 1, spans: [], callsAt: {}, stage: "stopping", stoppedAt: 1_700_000_002_000 } } },
  "reply.list": {
    params: {},
    result: [
      { reply: { id: "q-1", threadId: "t1", rev: 7, messageId: "m-q1", text: "and then?", at: 1_700_000_000_000, stage: "held", held: { why: "refused", code: "wont-fit", message: "It needs more memory than this GPU has." } } },
      { reply: { id: "turn-1", threadId: "t1", rev: 8, questionId: "m1", model: "qwen3:14b", startedAt: 1_700_000_000_000, workMs: 0, toolMs: 0, try: 1, spans: [], callsAt: {}, stage: "loading" } },
      { reply: { id: "turn-2", threadId: "t2", rev: 9, questionId: "m3", model: "qwen3:14b", startedAt: 1_700_000_000_000, workMs: 0, toolMs: 0, try: 1, spans: [], callsAt: {}, stage: "writing" }, soFar: { text: "hi ", thinking: "greet", steps: [] } },
    ],
  },

  "messages.delete": { params: { threadId: "t1", messageId: "m1" }, result: { messageId: "m1" } },
  "files.attach": { params: { name: "notes.txt", type: "text/plain", data: "aGVsbG8=" }, result: { path: "files/att-0f8b5c1e-3a2d-4c7e-9b1a-2d3e4f5a6b7c", name: "notes.txt", size: 5, type: "text/plain" } },
  "files.keep": { params: { paths: ["files/att-0f8b5c1e-3a2d-4c7e-9b1a-2d3e4f5a6b7c"] }, result: { missing: [] } },
  "files.release": { params: { paths: ["files/att-0f8b5c1e-3a2d-4c7e-9b1a-2d3e4f5a6b7c"] }, result: {} },
  "workspace.plan": {
    params: { threadId: "t1", target: "/srv/site" },
    result: { target: "/srv/site", unchanged: 1, token: "ab12", items: [
      { path: "index.html", change: "changed", bytes: 12, kind: "html", diff: "@@ -1,1 +1,1 @@\n-<p>hi</p>\n+<p>hello</p>" },
      { path: "run.sh", change: "new", bytes: 8, kind: "code", runDropped: true },
      { path: ".env", change: "skipped", why: "hidden; not applied", bytes: 0, kind: "other" },
    ] },
  },
  "workspace.apply": { params: { threadId: "t1", target: "/srv/site", token: "ab12" }, result: { written: 2, target: "/srv/site", kept: [] } },
  "turns.blocking": { params: { model: "qwen3:14b", numCtx: 16384 }, result: [{ threadId: "t1", title: "First", model: "qwen3.5:9b" }] },
  "settings.get": { params: {}, result: settings },
  "settings.update": { params: { thinking: false, defaultModel: null }, result: { ...settings, thinking: false } },
  "settings.model.update": { params: { model: "qwen3.5:9b", patch: { temperature: 0.6 } }, result: { ...settings, modelSettings: { "qwen3.5:9b": { temperature: 0.6 } } } },
  "settings.modelDefaults": { params: { model: "qwen3.5:9b" }, result: { system: "", parameters: "temperature 0.8" } },
  "gpu.status": { params: {}, result: gpu },
  "memory.status": { params: {}, result: { resident: { kind: "chat", model: "qwen3.5:9b", numCtx: 16384, since: 1 } } },
  "memory.free": { params: { free: [{ kind: "engine", name: "ComfyUI", bytes: 9_663_676_416 }] }, result: { left: ["ComfyUI"] } },
  "models.catalog": {
    params: {},
    result: [
      {
        name: "qwen3.5:9b",
        label: "Qwen 3.5 9B",
        purpose: "Fast everyday answers",
        downloadBytes: 6_600_000_000,
        installed: true,
        recommended: true,
      },
    ],
  },
  "models.suggested": { params: {}, result: suggestedList(CHAT_MODELS) },
  "models.estimate": { params: { name: "gemma4:26b", numCtx: 16384 }, result: { name: "gemma4:26b", found: "yes", downloadBytes: 17_400_000_000 } },
  "models.pull": { params: { name: "qwen3.5:14b" }, result: { ...pull, state: "queued", completedBytes: 0 } },
  "models.cancelPull": { params: { name: "qwen3.5:14b" }, result: { cancelled: true } },
  "models.pulls": { params: {}, result: [] },
  "models.remove": { params: { name: "gemma3:4b" }, result: { name: "gemma3:4b" } },
  "models.load": { params: { model: "qwen3.5:9b", numCtx: 16384 }, result: { model: "qwen3.5:9b", numCtx: 16384, state: "ready" } },
  // why: a client test that does not ask about speed sees none
  "models.speed": { params: {}, result: [] },
  "models.measures": { params: {}, result: { measures: [measured] } },
  "models.measure": { params: { name: "qwen3.5:9b" }, result: { model: "qwen3.5:9b", state: "waiting", done: 0, total: 9 } },
  "models.measurePages": { params: { model: "qwen3.5:9b", at: measured.at, pages: [{ id: "page-counter", seen: ["0", "3"] }] }, result: measured },
  "models.measurePagesClaim": { params: { model: "qwen3.5:9b", at: measured.at }, result: { claimed: true } },
  "models.measureStop": { params: { name: "qwen3.5:9b" }, result: { stopped: true } },
  "models.measureChat": { params: { model: "qwen3.5:9b" }, result: { model: "qwen3.5:9b", at: measured.at, turns: [measureTurn] } },
  "sources.list": { params: {}, result: [source] },
  "sources.add": { params: { kind: "sqlite", path: "/home/me/library.db" }, result: source },
  "sources.remove": { params: { id: "s1" }, result: { id: "s1" } },
  "sources.refresh": { params: { id: "s1" }, result: source },
  "sources.imports": { params: {}, result: { samples: [], jobs: [] } },
  "sources.downloadSample": { params: { id: "chinook" }, result: { id: "i1", key: "chinook", label: "Chinook", kind: "sample", state: "downloading", bytes: 0 } },
  "sources.clone": { params: { url: "https://github.com/example/docs" }, result: { id: "i2", key: "https://github.com/example/docs", label: "example/docs", kind: "repository", state: "cloning", bytes: 0 } },
  "sources.cancelImport": { params: { id: "i1" }, result: { cancelled: true } },
  "image.status": { params: {}, result: imageReady },
  "tools.shell": { params: {}, result: { state: "ready" } },
  "packages.status": { params: {}, result: packagesStatus },
  "packages.set": { params: { shelf: "starter", language: "python", on: true }, result: { ...packagesStatus, cells: [{ ...packagesStatus.cells[0]!, state: "downloading", done: 0, total: 61_000_000 }, ...packagesStatus.cells.slice(1)] } },
  "packages.retry": { params: { shelf: "starter", language: "node" }, result: packagesStatus },
  "image.presets": {
    params: {},
    result: {
      presets: [{ id: "flux2-klein-4b", name: "FLUX.2 Klein 4B", short: "Klein 4B", family: "flux", group: "General", tier: "Fast", measured: false, sizes: [{ width: 1024, height: 1024, bytes: 8_589_934_592 }] }],
      readAt: 1_762_500_006_000,
      current: { preset: { id: "flux2-klein-4b", name: "FLUX.2 Klein 4B", short: "Klein 4B", family: "flux", group: "General", measured: false, sizes: [{ width: 1024, height: 1024, bytes: 8_589_934_592 }] }, width: 1024, height: 1024 },
    },
  },
  "image.generate": { params: { prompt: "a gate at dusk", threadId: "t1" }, result: { jobId: "j1" } },
  "image.cancel": { params: { jobId: "j1" }, result: { cancelled: true } },
  "image.download": { params: { preset: "flux2-klein-4b" }, result: { files: ["flux-2-klein-4b-fp8.safetensors", "qwen_3_4b.safetensors"] } },
  "image.stopDownload": { params: { preset: "flux2-klein-4b" }, result: { stopped: true } },
  "image.setupInfo": {
    params: {},
    result: { engine: { version: "0.44.0", bytes: 2_054_400_000, installed: false }, model: { preset: "flux2-klein-4b-compact", name: "FLUX.2 Klein 4B", bytes: 8_260_000_000 }, cpu: { low: 100, high: 235 }, freeBytes: 120_000_000_000, needBytes: 16_477_600_000 },
  },
  "image.setup": { params: {}, result: { started: true } },
  "image.start": {
    params: {},
    result: {
      presets: [],
      others: [{ id: "flux2-klein-4b", name: "FLUX.2 Klein 4B", family: "flux", group: "General", measured: false, sizes: [{ width: 1024, height: 1024, bytes: 10_737_418_240 }], needs: { files: ["qwen_3_4b.safetensors"], bytes: 8_044_982_048, download: true } }],
      readAt: 1_762_500_006_000,
      current: { preset: { id: "flux2-klein-4b", name: "FLUX.2 Klein 4B", family: "flux", measured: false, sizes: [{ width: 1024, height: 1024, bytes: 10_737_418_240 }] }, width: 1024, height: 1024 },
      download: { preset: "flux2-klein-4b", file: 1, files: 1, name: "qwen_3_4b.safetensors", state: "downloading", completedBytes: 1_000_000, totalBytes: 8_044_982_048 },
    },
  },
  "pictures.list": {
    params: { limit: 120, q: "space battle" },
    result: {
      pictures: [{ jobId: "j1", threadId: "t1", threadTitle: "First", prompt: "a space battle", preset: "flux2-klein-4b", width: 1344, height: 768, seed: 4_120_331, steps: 8, queuedAt: 1_762_500_003_000, doneAt: 1_762_500_006_000, runMs: 2_900, bytes: 1_603_112, imagePath: "images/j1.png" }],
      count: 1,
    },
  },
  "setup.probe": { params: {}, result: probe },
  "setup.plan": {
    params: { images: false },
    result: {
      ...plan,
      image: { tier: null, model: null, enabled: false, reason: "Images are off until you ask" },
      downloads: plan.downloads.slice(0, 1),
      totalBytes: 0,
    },
  },
  "update.status": { params: {}, result: updateStatus },
  "update.prepare": { params: { approval: "approval-1" }, result: { state: "ready", reservation: "reservation-1", target: "b".repeat(40) } },
  "update.commit": { params: { reservation: "reservation-1", target: "b".repeat(40), release: "main-release-1" }, result: { accepted: true, release: "main-release-1" } },
  "update.cancel": { params: { reservation: "reservation-1" }, result: { cancelled: true } },
  "update.check": {
    params: {},
    result: {
      ...updateStatus,
      lastCheck: {
        state: "available",
        checkedAt: 1_762_500_006_000,
        channel: "release",
        current: "v0.1.0",
        target: "v0.2.0",
        total: 23,
        changes: ["Settings: an Updates group", "Fix the model picker on phones"],
      },
    },
  },
  "update.dismissResult": { params: {}, result: { ...updateStatus, result: null } },
  "update.download": {
    params: {},
    result: {
      version: { kind: "installed", version: "1.2.3" },
      result: null,
      lastCheck: {
        state: "newer",
        checkedAt: 1_762_500_006_000,
        current: "1.2.3",
        target: "1.3.0",
        forThisCopy: true,
        lines: ["Downloading version 1.3.0 (0 of 98 MB). You can keep chatting."],
        page: "https://example.invalid/releases/latest",
        download: "downloading",
      },
    },
  },
  "usage.read": {
    params: { since: 0 },
    result: { rows: [{ hour: 1_762_506_000_000, model: "qwen3:14b", promptTokens: 1200, completionTokens: 340, replies: 2, decodeMs: 6800, decodeTokens: 340, readMs: 410, readTokens: 1200, wallMs: 7600 }], models: ["qwen3:14b"] },
  },
};

/** One sample per channel. */
export const pushSamples: { readonly [C in Channel]: readonly Payload<C>[] } = {
  "reply.changed": [
    { kind: "is", reply: { id: "q-1", threadId: "t1", rev: 3, messageId: "m-q1", text: "and then?", at: 1_700_000_000_000, stage: "starting", attempt: 1, startedAt: 1_700_000_000_500, loading: true } },
    { kind: "is", reply: { id: "q-1", threadId: "t1", rev: 4, questionId: "m1", model: "qwen3:14b", startedAt: 1_700_000_000_500, workMs: 0, toolMs: 0, try: 1, spans: [], callsAt: {}, stage: "thinking" }, saved: [userMessage] },
    { kind: "is", reply: { id: "q-1", threadId: "t1", rev: 9, stage: "done", at: 1_700_000_003_000, questionId: "m1", replyId: "m2" }, saved: [assistantMessage] },
    { kind: "is", reply: { id: "q-1", threadId: "t1", rev: 9, stage: "stopped", at: 1_700_000_003_000, questionId: "m1", by: { who: "preempted", neededBy: "qwen3:14b" } } },
    { kind: "left", id: "q-2", threadId: "t1", rev: 10, why: "removed" },
  ],
  "reply.words": [
    { id: "q-1", part: { type: "thinking", from: 0, text: "greet" } },
    { id: "q-1", part: { type: "text", from: 0, text: "hi " } },
    { id: "q-1", part: { type: "tool", step: { ...toolStep, state: "running" } } },
    { id: "q-1", part: { type: "again" } },
  ],
  "runtime.changed": [runtime, { state: "missing", owner: "none", baseUrl: "http://127.0.0.1:11434", detail: "no answer" }],
  "models.changed": [models, []],
  "models.suggested": [suggestedList(CHAT_MODELS)],
  "threads.changed": [{ threadId: "t1", thread }, { threadId: "t1", thread: null }],
  "settings.changed": [settings],
  "gpu.changed": [gpu, { vendor: "none", occupants: [], systemMemoryAvailableBytes: 9_000_000_000, measuredAt: 1 }],
  "fit.changed": [fitTable, { reading: { boot: "sample-process", seq: 4, measuredAt: 1 }, memory: { kind: "cpu" }, rows: [] }],
  "models.pull": [pull, { name: "qwen3.5:14b", state: "error", completedBytes: 0, message: "no space left" }],
  "update.changed": [methodSamples["update.status"].result],
  "models.load": [
    { model: "qwen3.5:9b", numCtx: 16384, state: "loading" },
    { model: "qwen3.5:9b", numCtx: 32768, state: "error", message: "Not enough memory at 32k" },
  ],
  "memory.changed": [
    { resident: { kind: "image", setup: "z-image-int8 1024x1024", since: 2 }, handoff: { to: { kind: "chat", model: "qwen3.5:9b", numCtx: 16384 }, stage: "leaving" } },
    {},
  ],
  "models.speed": [[{ model: "qwen3.5:9b", tokensPerSecond: 101.6, replies: 8 }, { model: "gemma3:4b", tokensPerSecond: 8.4, replies: 1 }], []],
  "models.measures": [[measured], []],
  "models.measuring": [{ model: "qwen3.5:9b", state: "running", done: 3, total: 9 }, { model: "qwen3.5:9b", state: "error", done: 0, total: 9, message: "Ollama is not running." }],
  "models.measureTurn": [{ model: "qwen3.5:9b", at: measured.at, index: 0, turn: measureTurn }],
  "sources.changed": [[source], []],
  "sources.imports": [{ samples: [], jobs: [] }],
  "packages.changed": [packagesStatus, { ...packagesStatus, available: false, reason: "Packages are not available on Windows yet." }],
  "image.status": [imageReady, { state: "off", owner: "none" }],
  "image.presets": [methodSamples["image.presets"].result, methodSamples["image.start"].result],
  "image.event": [
    { jobId: "j1", threadId: "t1", state: "running", progress: 0.4 },
    { jobId: "j1", state: "done", imagePath: "images/j1.png" },
  ],
  "image.download": [
    { preset: "flux2-klein-4b", file: 2, files: 2, name: "qwen_3_4b.safetensors", state: "downloading", completedBytes: 1_000_000, totalBytes: 8_044_982_048, bytesPerSecond: 50_000_000 },
    { preset: "flux2-klein-4b", file: 2, files: 2, name: "qwen_3_4b.safetensors", state: "error", completedBytes: 0, message: "Not enough disk space for qwen_3_4b.safetensors: it needs 8.0 GB more, and 2.1 GB is free.", ended: true },
  ],
  "image.setup": [
    { step: "engine", completedBytes: 1_000_000_000, totalBytes: 14_506_218_860 },
    { step: "error", completedBytes: 0, totalBytes: 14_506_218_860, message: "The image engine download did not match its pinned checksum. Nothing was installed." },
  ],
  "usage.changed": [{}],
};

const GIB = 1024 ** 3, MIB = 1024 ** 2;
/**
 * The image fit's edges (image-fit.ts), one table for the server's job fit and the picker's mark:
 * both are tested on every row, so they cannot give different answers.
 */
export const imageFitEdges: readonly (ImageFitInput & { name: string; verdict: ImageFitAnswer["verdict"] })[] = [
  { name: "free exactly the estimate", estimateBytes: 9 * GIB, freeBytes: 9 * GIB, creditedBytes: 0, freeableBytes: 0, verdict: "fits" },
  { name: "inside the old 512 MiB margin", estimateBytes: 9 * GIB, freeBytes: 9 * GIB + 256 * MIB, creditedBytes: 0, freeableBytes: 0, verdict: "fits" },
  { name: "the old margin's own edge", estimateBytes: 9 * GIB, freeBytes: 9 * GIB + 512 * MIB, creditedBytes: 0, freeableBytes: 0, verdict: "fits" },
  { name: "a byte short with an app chat model as big as the gap", estimateBytes: 9 * GIB, freeBytes: 9 * GIB - 1, creditedBytes: 0, freeableBytes: 1, verdict: "frees" },
  { name: "the old margin short with an app chat model that holds just that", estimateBytes: 9 * GIB, freeBytes: 9 * GIB - 512 * MIB, creditedBytes: 0, freeableBytes: 512 * MIB, verdict: "frees" },
  { name: "a byte short with an app chat model a byte too small", estimateBytes: 9 * GIB, freeBytes: 9 * GIB - 2, creditedBytes: 0, freeableBytes: 1, verdict: "refuse" },
  { name: "a byte short and nothing the image may unload", estimateBytes: 9 * GIB, freeBytes: 9 * GIB - 1, creditedBytes: 0, freeableBytes: 0, verdict: "refuse" },
  { name: "ComfyUI's own memory makes up the rest exactly", estimateBytes: 9 * GIB, freeBytes: 5 * GIB, creditedBytes: 4 * GIB, freeableBytes: 0, verdict: "fits" },
];

/** The numbers a test push of `channel` carries: 1 for each scope its row names. */
export function sampleChanges<C extends Channel>(channel: C, payload: Payload<C>): readonly SyncChange[] | undefined {
  const row = pushSync(channel);
  return row === undefined ? undefined : scopesOf(row, payload).map((scope) => ({ scope, kind: "snapshot" as const, rev: 1 }));
}
