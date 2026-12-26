import { VRAM_SAFETY_MARGIN_BYTES, makerIn, type CatalogEntry, type MakerRule, type ModelInfo, type PullProgress, type SuggestedList } from "@gates-local/contracts";
import { fileQuant, pickerLabel, type Verdict } from "../lib/words/format.ts";
import { chatModels, pendingDownload } from "../models/pick.ts";
import { NA, type State } from "../lib/store/store.ts";

export type Maker = string;

export const suggestedOf = (s: Pick<State, "suggested">): SuggestedList | undefined => (s.suggested === NA ? undefined : s.suggested);

export const makerOf = (tag: string, makers: readonly MakerRule[] | undefined): Maker => (makers === undefined ? "Other" : makerIn(makers, tag));

export const makerGroups = (makers: readonly MakerRule[] | undefined): readonly Maker[] => [...(makers ?? []).map(m => m.name), "Other"];

export { fileQuant, isModelFile, pickerLabel } from "../lib/words/format.ts";

export function compactName(label: string): string | undefined {
  const m = /^(\S+)\s.*?\b(\d+(?:\.\d+)?[BM])\b/i.exec(label);
  const short = m === null ? undefined : `${m[1]} ${m[2]}`;
  return short === label ? undefined : short;
}

export function pickerLabels(tags: readonly string[], catalog: readonly { name: string; label: string }[] = []): ReadonlyMap<string, string> {
  const labels = new Map([...new Set(tags)].map(tag => [tag, pickerLabel(tag, catalog.find(c => c.name === tag)?.label)]));
  const groups = new Map<string, string[]>();
  for (const [tag, label] of labels) groups.set(label, [...(groups.get(label) ?? []), tag]);
  for (const [label, peers] of groups) {
    if (peers.length < 2) continue;
    const suffixes = peers.map(tag => fileQuant(tag) ?? (tag.includes(":") ? tag.slice(tag.lastIndexOf(":") + 1) : tag));
    for (const [i, tag] of peers.entries()) {
      const suffix = suffixes[i];
      labels.set(tag, `${label} · ${suffix && suffixes.filter(s => s === suffix).length === 1 ? suffix : tag}`);
    }
  }
  return labels;
}

export interface PickerEntry { readonly tag: string; readonly label: string; readonly name: string; readonly variant: string; readonly info?: ModelInfo; readonly pull?: PullProgress }

export function pickerEntries(models: readonly ModelInfo[] | undefined, pulls: Readonly<Record<string, PullProgress>>, catalog: readonly CatalogEntry[] | undefined, selected: string | undefined): PickerEntry[] {
  const installed = chatModels(models ?? []);
  const latest = installed.reduce<ModelInfo | undefined>((best, info) =>
    info.runtime === "llama-server" && (!best || info.modifiedAt > best.modifiedAt) ? info : best, undefined);
  const rank = (tag: string) => tag === selected ? 0 : tag === latest?.name ? 1 : 2;
  const downloading = Object.values(pulls).filter(p => pendingDownload(p, models));
  const labels = pickerLabels([...installed.map(m => m.name), ...downloading.map(p => p.name)], catalog);
  const entry = (tag: string) => {
    const name = pickerLabel(tag, catalog?.find(c => c.name === tag)?.label), label = labels.get(tag) ?? name;
    return { tag, name, label, variant: label === name ? "" : label.slice(name.length + 3) };
  };
  return [...installed.map(info => ({ ...entry(info.name), info })), ...downloading.map(pull => ({ ...entry(pull.name), pull }))]
    .toSorted((a, b) => rank(a.tag) - rank(b.tag) || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

export function activeEntry<R extends { readonly tag: string }>(visible: readonly R[], selected: string | undefined, highlight: string | null = null, choice?: R): R | undefined {
  return choice ?? visible.find(r => r.tag === highlight) ?? visible.find(r => r.tag === selected) ?? visible[0];
}

export function memoryRuler(need: number, usable: number): { fill: number; overflow: number; continues: boolean } {
  if (usable <= 0) return { fill: 0, overflow: 36, continues: true };
  const cost = Math.max(0, need / usable * 100);
  return { fill: Math.min(100, cost), overflow: Math.min(36, Math.max(0, cost - 100)), continues: cost > 136 };
}

export function contextRuler(v: Verdict) {
  if (!v.measured) {
    const room = Math.max(0, v.avail - VRAM_SAFETY_MARGIN_BYTES);
    return { ...memoryRuler(v.need, room), room };
  }
  const spill = v.k === "spill" ? v.amt : 0;
  const held = Math.max(0, v.need - spill), room = held + v.avail;
  const allocated = memoryRuler(held, room);
  const extension = spill > 0 ? memoryRuler(room + spill, room) : { overflow: 0, continues: false };
  return { ...allocated, overflow: extension.overflow, continues: extension.continues, room };
}
