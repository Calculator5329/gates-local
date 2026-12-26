import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ModelSettings, ModelSettingsPatch, Settings, SettingsPatch, type SyncChange } from "@gates-local/contracts";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import { canonicalTag } from "../runtime/recommended.ts";
import { createRevisions } from "../ws/revisions.ts";
import { boundedModelSettings } from "./turn.ts";

export const SETTINGS_FILE_VERSION = 1;
export const SETTINGS_FILE_NAME = "settings.json";

export type SettingsListener = (next: Settings, previous: Settings) => void;

export interface SettingsReader {
  get(): Settings;
  onChange(listener: SettingsListener): () => void;
}

export interface SettingsStore extends SettingsReader {
  stamp(value: Settings): SyncChange;
  update(patch: SettingsPatch): Settings;
  updateModel(model: string, patch: ModelSettingsPatch | null): Settings;
  readonly loadNote: string | undefined;
}

export interface SettingsStoreOptions {
  dataDir: string;
  systemOllamaAnswers: () => Promise<boolean>;
  now?: () => number;
  rename?: (from: string, to: string) => void;
}

export function defaultSettings(runtimeMode: Settings["runtimeMode"]): Settings {
  return { defaultNumCtx: 16384, thinking: true, theme: "dark", runtimeMode, tools: true, imageGen: false };
}

const SettingsFile = S.Struct({ version: S.Number, settings: S.Record(S.String, S.Unknown) });
const RETIRED = new Set(["textSize"]);

// why: a raw value this build cannot use is written back for the version that wrote it
interface Held { readonly at: readonly string[]; readonly value: unknown }
interface Found { readonly settings: Partial<Settings>; readonly held: readonly Held[]; readonly unusable: readonly string[] }
type Loaded = ({ readonly kind: "ok" } & Found) | { readonly kind: "absent" } | { readonly kind: "bad"; readonly why: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function readModel(raw: Record<string, unknown>): { good: ModelSettings; bad: string[]; unknown: string[] } {
  const good: Record<string, unknown> = {};
  const bad: string[] = [];
  const unknown: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(ModelSettings.fields, key)) { unknown.push(key); continue; }
    // why: a file from before the limits holds any finite number; it is clamped, then decoded strictly
    const bounded = boundedModelSettings({ [key]: value })[key as keyof ModelSettings];
    if (bounded === undefined || Result.isFailure(S.decodeUnknownResult(ModelSettings)({ [key]: bounded }))) bad.push(key);
    else good[key] = bounded;
  }
  return { good: S.decodeUnknownSync(ModelSettings)(good), bad, unknown };
}

function readSettings(raw: Record<string, unknown>): Found {
  const settings: Record<string, unknown> = {};
  const held: Held[] = [];
  const unusable: string[] = [];
  const hold = (value: unknown, known: boolean, ...at: string[]) => {
    held.push({ at, value });
    if (known) unusable.push(at.join("."));
  };
  for (const [key, value] of Object.entries(raw)) {
    if (RETIRED.has(key)) continue;
    if (!Object.hasOwn(Settings.fields, key)) hold(value, false, key);
    else if (key === "modelSettings" && isRecord(value)) {
      const models = Object.entries(value).flatMap(([model, controls]) => {
        if (!isRecord(controls)) { hold(controls, true, key, model); return []; }
        const { good, bad, unknown } = readModel(controls);
        for (const control of bad) hold(controls[control], true, key, model, control);
        for (const control of unknown) hold(controls[control], false, key, model, control);
        return Object.keys(good).length > 0 ? [[model, good] as const] : [];
      });
      if (models.length > 0) settings[key] = Object.fromEntries(models);
    } else if (Result.isSuccess(S.decodeUnknownResult(Settings)({ ...defaultSettings("system"), [key]: value }))) settings[key] = value;
    else hold(value, true, key);
  }
  return { settings: settings as Partial<Settings>, held, unusable };
}

function putBack(into: unknown, at: readonly string[], value: unknown): unknown {
  const [key, ...rest] = at;
  if (key === undefined) return value;
  const record = isRecord(into) ? into : {};
  return { ...record, [key]: putBack(Object.hasOwn(record, key) ? record[key] : undefined, rest, value) };
}

function readFile(file: string): Loaded {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { kind: "absent" };
    return { kind: "bad", why: `could not be read (${(e as Error).message})` };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: "bad", why: "is not valid JSON" };
  }
  const envelope = S.decodeUnknownResult(SettingsFile)(json);
  if (Result.isFailure(envelope)) return { kind: "bad", why: "has no version and settings fields" };
  const { version, settings } = envelope.success;
  if (version > SETTINGS_FILE_VERSION) return { kind: "bad", why: `was written by a newer Gates Local (format ${version}; this build reads ${SETTINGS_FILE_VERSION})` };
  if (version !== SETTINGS_FILE_VERSION) return { kind: "bad", why: `has an unknown format version ${version}` };
  return { kind: "ok", ...readSettings(settings) };
}

function writeAtomic(file: string, settings: Settings, held: readonly Held[], rename: (from: string, to: string) => void = renameSync): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const kept = held.reduce<unknown>((all, { at, value }) => putBack(all, at, value), settings);
  writeFileSync(tmp, `${JSON.stringify({ version: SETTINGS_FILE_VERSION, settings: kept }, null, 2)}\n`);
  try {
    rename(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[:.]/g, "-");

export function applyPatch(current: Settings, patch: SettingsPatch): Settings {
  const { defaultModel, comfyUrl, imageFolder, whisperUrl, systemPrompt, modelSettings, imageChoice, imageTool, modelFilesFolder, llamaServerPath, ...rest } = { ...current };
  const next: Settings = { ...rest };
  const files = patch.modelFilesFolder === undefined ? modelFilesFolder : (patch.modelFilesFolder ?? undefined);
  const llama = patch.llamaServerPath === undefined ? llamaServerPath : (patch.llamaServerPath ?? undefined);
  const model = patch.defaultModel === undefined ? defaultModel : (patch.defaultModel ?? undefined);
  const tool = patch.imageTool === undefined ? imageTool : (patch.imageTool ?? undefined);
  const choice = patch.imageChoice === undefined ? imageChoice : (patch.imageChoice ?? undefined);
  const comfy = patch.comfyUrl === undefined ? comfyUrl : (patch.comfyUrl ?? undefined);
  const folder = patch.imageFolder === undefined ? imageFolder : (patch.imageFolder ?? undefined);
  const whisper = patch.whisperUrl === undefined ? whisperUrl : (patch.whisperUrl ?? undefined);
  const prompt = patch.systemPrompt === undefined ? systemPrompt : (patch.systemPrompt ?? undefined);
  return {
    ...next,
    ...(model === undefined ? {} : { defaultModel: model }),
    ...(comfy === undefined ? {} : { comfyUrl: comfy }),
    ...(folder === undefined ? {} : { imageFolder: folder }),
    ...(whisper === undefined ? {} : { whisperUrl: whisper }),
    ...(prompt === undefined ? {} : { systemPrompt: prompt }),
    ...(choice === undefined ? {} : { imageChoice: choice }),
    ...(patch.modelSettings === null || modelSettings === undefined ? {} : { modelSettings }),
    ...(patch.defaultNumCtx === undefined ? {} : { defaultNumCtx: patch.defaultNumCtx }),
    ...(patch.thinking === undefined ? {} : { thinking: patch.thinking }),
    ...(patch.theme === undefined ? {} : { theme: patch.theme }),
    ...(patch.runtimeMode === undefined ? {} : { runtimeMode: patch.runtimeMode }),
    ...(patch.tools === undefined ? {} : { tools: patch.tools }),
    ...(patch.imageGen === undefined ? {} : { imageGen: patch.imageGen }),
    ...(tool === undefined ? {} : { imageTool: tool }),
    ...(patch.updateEveryChange === undefined ? {} : { updateEveryChange: patch.updateEveryChange }),
    ...(patch.updateAutomatic === undefined ? {} : { updateAutomatic: patch.updateAutomatic }),
    ...(patch.freeOthers === undefined ? {} : { freeOthers: patch.freeOthers }),
    ...(patch.accent === undefined ? {} : { accent: patch.accent }),
    ...(files === undefined ? {} : { modelFilesFolder: files }),
    ...(llama === undefined ? {} : { llamaServerPath: llama }),
  };
}

const sameSettings = (a: Settings, b: Settings) => JSON.stringify(Object.entries(a).toSorted()) === JSON.stringify(Object.entries(b).toSorted());

export async function openSettingsStore(options: SettingsStoreOptions): Promise<SettingsStore> {
  const now = options.now ?? Date.now;
  const file = path.join(options.dataDir, SETTINGS_FILE_NAME);
  const loaded = readFile(file);
  let current: Settings;
  let held: readonly Held[] = [];
  let loadNote: string | undefined;
  const runtimeMode = async () => (await options.systemOllamaAnswers()) ? "system" as const : "app" as const;
  if (loaded.kind === "ok") {
    const { settings, unusable } = loaded;
    current = { ...defaultSettings(settings.runtimeMode ?? await runtimeMode()), ...settings };
    held = loaded.held;
    // why: names only, never a value: this line goes to the log
    if (unusable.length > 0) loadNote = `${file} holds values this version cannot use: ${unusable.join(", ")}; their defaults stand in and the file keeps them.`;
  } else {
    if (loaded.kind === "bad") {
      const aside = `${file}.bad-${stamp(now())}`;
      renameSync(file, aside);
      loadNote = `${file} ${loaded.why}; kept it as ${aside} and loaded the defaults.`;
    }
    current = defaultSettings(await runtimeMode());
    writeAtomic(file, current, held, options.rename);
  }

  const listeners = new Set<SettingsListener>();
  const revisions = createRevisions<Settings>("settings", current);
  const persist = (next: Settings, keep: readonly Held[]): Settings => {
    const same = sameSettings(next, current);
    if (same && keep.length === held.length) return current;
    writeAtomic(file, next, keep, options.rename);
    held = keep;
    if (same) return current;
    const previous = current;
    current = revisions.commit(next);
    for (const l of listeners) l(next, previous);
    return next;
  };
  return {
    loadNote,
    get: () => current,
    stamp: revisions.stamp,
    update(patch) {
      const decoded = S.decodeUnknownSync(SettingsPatch)(patch);
      const chosen = new Set(Object.entries(decoded).filter(([, value]) => value !== undefined).map(([key]) => key));
      return persist(S.decodeUnknownSync(Settings)(applyPatch(current, decoded)), held.filter(({ at }) => !chosen.has(at[0] ?? "")));
    },
    updateModel(model, patch) {
      const key = canonicalTag(model);
      if (!model.trim()) throw new Error("Choose a model before saving its settings.");
      const decoded = patch === null ? null : S.decodeUnknownSync(ModelSettingsPatch)(patch);
      const entries = new Map(Object.entries(current.modelSettings ?? {}));
      // why: an old file may hold the unqualified tag; from here on one canonical key is written.
      const previous = entries.get(key) ?? entries.get(model) ?? {};
      if (model !== key) entries.delete(model);
      if (decoded === null) entries.delete(key);
      else {
        const fields = Object.fromEntries(Object.entries({ ...previous, ...decoded }).filter(([, value]) => value !== null && value !== undefined));
        if (Object.keys(fields).length) entries.set(key, S.decodeUnknownSync(ModelSettings)(fields));
        else entries.delete(key);
      }
      const { modelSettings: _old, ...rest } = current;
      const keep = held.flatMap(({ at, value }) => {
        const [field, name, control] = at;
        if (field !== "modelSettings") return [{ at, value }];
        if (name === undefined) return [];
        if (name !== key && name !== model) return [{ at, value }];
        return control === undefined || decoded === null || control in decoded ? [] : [{ at: [field, key, control], value }];
      });
      return persist(S.decodeUnknownSync(Settings)({ ...rest, ...(entries.size ? { modelSettings: Object.fromEntries(entries) } : {}) }), keep);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
