// The rules behind Settings › Models (models-rules.ts): sizes, the installed
// order, the next default and the name truncation. The fit words are the
// server's (contracts fit-words.ts).
import type { CatalogEntry, FitReport, FitVerdict } from "@gates-local/contracts";
import { describe, expect, it } from "vitest";
import { describeModel } from "../lib/words/format.ts";
import { pickerLabels } from "../picker/picker-models.ts";
import {
  FIT_DOT,
  type Row,
  about,
  canBeDefault,
  filterShows,
  labelOf,
  nameOf,
  nextDefault,
  noteSettled,
  place,
  pullName,
  shortTag,
  sizeText,
  sortRows,
  splitTail,
} from "./models-rules.ts";

const GIB = 1024 ** 3;

const fit = (verdict: FitVerdict, need = 8 * GIB, free = 14 * GIB): FitReport => ({
  model: "m",
  numCtx: 16384,
  freeVramBytes: free,
  needVramBytes: need,
  spillRamBytes: verdict === "spills" ? need - free : 0,
  verdict,
  source: "estimate",
  measuredAt: 0,
});

const entry = (name: string, verdict: FitVerdict | undefined, more: Partial<CatalogEntry> = {}): CatalogEntry => ({
  name,
  label: name.toUpperCase(),
  purpose: "Curated purpose",
  downloadBytes: 5 * GIB,
  installed: false,
  recommended: verdict === "fits",
  ...(verdict === undefined ? {} : { fit: fit(verdict) }),
  ...more,
});

const row = (name: string, verdict: FitVerdict | undefined = "fits", chat = true, display = name): Row => ({ name, display, chat, verdict });

describe("sizes", () => {
  it("rounds sizes to one decimal under 10 GB", () => {
    expect(about(6.6 * GIB)).toBe("6.6 GB");
    expect(about(9.97 * GIB)).toBe("10 GB");
    expect(about(43.2 * GIB)).toBe("43 GB");
  });

  it("gives a model under 1 GB its size in MB", () => {
    expect(sizeText(274 * 1024 ** 2)).toBe("274 MB");
    expect(sizeText(6.6 * GIB)).toBe("6.6 GB");
  });
});

describe("names", () => {
  it("shows curated models by label and purpose, any other by a cleaned name and its Ollama id, with no invented tagline", () => {
    const cat = [entry("qwen3.5:9b", "fits", { label: "Qwen 3.5 9B", purpose: "Fast everyday answers" }), entry("mine:latest", "fits", { label: "mine", purpose: "Installed by you" })];
    expect(nameOf("qwen3.5:9b", cat)).toEqual({ text: "Qwen 3.5 9B", purpose: "Fast everyday answers" });
    expect(nameOf("mine:latest", cat)).toEqual({ text: "mine", purpose: "", id: "mine:latest" });
    expect(nameOf("other3:7b", undefined)).toEqual({ text: "Other 3 7B", purpose: "", id: "other3:7b" });
  });

  it("names a Download row as Installed names the same model", () => {
    const own = entry("qwen3.8-abliterated:27b", "spills", { label: "qwen3.8-abliterated:27b", purpose: "Installed by you" });
    const curated = entry("qwen3.5:9b", "fits", { label: "Qwen 3.5 9B", purpose: "Fast everyday answers" });
    expect(labelOf(own)).toBe("Qwen 3.8 27B abliterated");
    expect(labelOf(own)).toBe(nameOf(own.name, [own]).text);
    expect(labelOf(curated)).toBe("Qwen 3.5 9B");
  });

  it("Models, the picker, Per model and fit use the same name including the maker", () => {
    const tags = ["huihui_ai/gemma-4-abliterated:12b", "hf.co/someone/qwen3.5-GGUF:9b", "llama3.2:3b", "family/chat-7b-Q4_K_M.gguf"];
    const catalog = tags.map(name => entry(name, "fits", { label: name, purpose: "Installed by you" }));
    const labels = pickerLabels(tags, catalog);
    expect(labels.get(tags[0]!)).toContain("huihui_ai/");
    expect(labels.get(tags[1]!)).toContain("(someone)");
    for (const tag of tags) {
      expect(nameOf(tag, catalog).text).toBe(labels.get(tag));
      expect(describeModel(tag, catalog).name).toBe(labels.get(tag));
    }
  });

  it("collapses the hf.co owner and drops :latest", () => {
    expect(shortTag("hf.co/llmfan46/gemma-4-26B-A4B-it-ultra-uncensored-heretic-GGUF:Q4_K_M")).toBe("hf.co/…/gemma-4-26B-A4B-it-ultra-uncensored-heretic-GGUF:Q4_K_M");
    expect(shortTag("milo-e4b-v4:latest")).toBe("milo-e4b-v4");
  });

  it("cuts long names in the middle and always keeps the quant tail", () => {
    const [head, tail] = splitTail("hf.co/…/gemma-4-26B-A4B-it-ultra-uncensored-heretic-GGUF:Q4_K_M");
    expect(tail).toBe("GGUF:Q4_K_M");
    expect(head + tail).toBe("hf.co/…/gemma-4-26B-A4B-it-ultra-uncensored-heretic-GGUF:Q4_K_M");
    expect(splitTail("hf.co/…/Qwen3.8-27B-Heretic-Abliterated-Uncensored-GGUF:IQ3_M")[1]).toBe("GGUF:IQ3_M");
    expect(splitTail("qwen3.8-abliterated:27b")).toEqual(["qwen3.8-abliterated:27b", ""]);
  });
});

describe("installed order and the default", () => {
  const rows = [row("zeta"), row("Alpha"), row("big", "refuse"), row("embed", undefined, false), row("beta"), row("mid", "spills")];

  it("puts the default first, then A to Z with case ignored", () => {
    expect(sortRows(rows, "mid").map((r) => r.name)).toEqual(["mid", "Alpha", "beta", "big", "embed", "zeta"]);
    expect(sortRows(rows, undefined).map((r) => r.name)).toEqual(["Alpha", "beta", "big", "embed", "mid", "zeta"]);
  });

  it("offers Use as default only on loadable chat models that are not the default", () => {
    expect(canBeDefault(row("beta"), "mid")).toBe(true);
    expect(canBeDefault(row("mid", "spills"), "mid")).toBe(false);
    expect(canBeDefault(row("big", "refuse"), "mid")).toBe(false);
    expect(canBeDefault(row("embed", undefined, false), "mid")).toBe(false);
    expect(canBeDefault(row("unchecked", undefined), "mid")).toBe(true);
  });

  it("keeps the filter field while it holds text, even when the list got short (MR-03)", () => {
    expect(filterShows(9, "")).toBe(true);
    expect(filterShows(8, "")).toBe(false);
    expect(filterShows(8, "qwen")).toBe(true);
  });

  it("moves the default to the next chat model that can load, skipping won't-run and embeddings", () => {
    const sorted = sortRows([row("a-def"), row("b-big", "refuse"), row("c-embed", undefined, false), row("d-slow", "spills"), row("e")], "a-def");
    expect(nextDefault(sorted, "a-def", "a-def")).toBe("d-slow");
  });

  it("leaves the default alone when another model goes, and clears it when nothing can take over", () => {
    const sorted = sortRows([row("a"), row("b")], "a");
    expect(nextDefault(sorted, "b", "a")).toBeUndefined();
    expect(nextDefault(sortRows([row("only"), row("big", "refuse")], "only"), "only", "only")).toBeNull();
  });
});


describe("the name typed under Any model from the Ollama library", () => {
  it("takes a command pasted from the Ollama site as the model it names", () => {
    expect(pullName("ollama run gemma4:26b")).toBe("gemma4:26b");
    expect(pullName("  ollama pull  phi5:14b ")).toBe("phi5:14b");
    expect(pullName("Ollama Run hf.co/a/b:Q4_K_M")).toBe("hf.co/a/b:Q4_K_M");
  });

  it("leaves a plain name alone, trimmed", () => {
    expect(pullName(" qwen3.5:9b ")).toBe("qwen3.5:9b");
    expect(pullName("ollama")).toBe("ollama");
    expect(pullName("   ")).toBe("");
  });
});

describe("the fit dot", () => {
  it("is ok for a model that fits, a warning for one that spills, and off, a limit and not a failure, for one too big", () => {
    expect(FIT_DOT).toEqual({ fits: "ok", spills: "warn", refuse: "off" });
  });
});

describe("a long name with no separator near its end", () => {
  it("cuts at the last 10 characters", () => {
    expect(splitTail("abcdefghijklmnopqrstuvwxyz0123")).toEqual(["abcdefghijklmnopqrst", "uvwxyz0123"]);
    expect(splitTail("abcdefghijklmnopq-rstuvwxyz012")).toEqual(["abcdefghijklmnopq-rs", "tuvwxyz012"]);
  });
});

describe("the note that the next default could not be saved", () => {
  it("is settled once any default other than the removed model is saved, not by saving the removed one again", () => {
    expect(noteSettled("alpha", undefined)).toBe(false);
    expect(noteSettled("alpha", "alpha")).toBe(false);
    expect(noteSettled("alpha", "beta")).toBe(true);
  });
});

describe("where a model's row sits for a visit", () => {
  const none = { installed: [], pending: [], offered: [] };
  it("puts what is installed or downloading when the page opens at the top", () => {
    expect(place(undefined, { ...none, installed: ["a"], pending: ["b"], offered: ["b", "c"] })).toEqual({ top: ["a", "b"], typed: [] });
  });
  it("leaves an offered model in its offered place when it downloads and installs", () => {
    const open = place(undefined, { ...none, installed: ["a"], offered: ["c"] });
    const running = place(open, { ...none, installed: ["a"], pending: ["c"], offered: ["c"] });
    expect(running).toBe(open);
    expect(place(running, { ...none, installed: ["a", "c"], offered: ["c"] })).toBe(open);
  });
  it("puts a typed name's download in its own place and keeps it there once installed", () => {
    const open = place(undefined, { ...none, installed: ["a"] });
    const running = place(open, { ...none, installed: ["a"], pending: ["x"] });
    expect(running).toEqual({ top: ["a"], typed: ["x"] });
    expect(place(running, { ...none, installed: ["a", "x"] })).toBe(running);
  });
  it("gives a typed name's row up to the catalog once the catalog offers it, so it is listed once", () => {
    const running = place(place(undefined, { ...none, installed: ["a"] }), { ...none, installed: ["a"], pending: ["x"] });
    expect(place(running, { ...none, installed: ["a", "x"], offered: ["x"] })).toEqual({ top: ["a"], typed: [] });
  });
  it("drops a removed model and a cancelled download, and adds one installed from outside the page at the top", () => {
    const open = place(undefined, { ...none, installed: ["a", "b"] });
    const typed = place(open, { ...none, installed: ["a", "b"], pending: ["x"] });
    expect(place(typed, { ...none, installed: ["b"] })).toEqual({ top: ["b"], typed: [] });
    expect(place(open, { ...none, installed: ["a", "b", "z"] })).toEqual({ top: ["a", "b", "z"], typed: [] });
  });
});
