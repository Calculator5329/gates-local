import { CHAT_MODELS } from "@gates-local/contracts";
import { describe, expect, it } from "vitest";
import { activeEntry, makerGroups, makerOf, memoryRuler, pickerEntries, pickerLabel, pickerLabels, suggestedOf } from "./picker-models.ts";

/** An installed model that can chat. */
const chat = (name: string) => ({ name, capabilities: ["completion"] }) as never;

const file = (name: string, modifiedAt: string) => ({
  name, digest: name, modifiedAt, sizeBytes: 100, runtime: "llama-server", capabilities: ["completion"],
} as const);

describe("model picker presentation", () => {
  it("names a model file by its file name, without folder, extension or quantization unless two collide", () => {
    const a = "family/made-up-chat-7b-Q4_K_M.gguf";
    const b = "family/made-up-chat-7b-IQ3_S.gguf";
    expect(pickerLabel(a)).toBe("made up chat 7b");
    expect(pickerLabel("odd.gguf")).toBe("odd");
    expect(pickerLabel("big-Q8_0-00001-of-00003.gguf")).toBe("big");
    const pair = pickerLabels([a, b]);
    expect([pair.get(a), pair.get(b)]).toEqual(["made up chat 7b · Q4_K_M", "made up chat 7b · IQ3_S"]);
  });

  it("keeps single names clean and falls back to a full tag when collision suffixes also match", () => {
    const a = "hf.co/someone/gemma-4-26B-A4B-it-GGUF:Q4_K_M";
    const b = a.replace(":Q4_K_M", ":Q8_0");
    expect(pickerLabels([a]).get(a)).toBe(pickerLabel(a));
    const pair = pickerLabels([a, b]);
    expect(pair.get(a)).toContain("Q4_K_M"); expect(pair.get(b)).toContain("Q8_0");
    const sameSuffix = pickerLabels(["local-a:latest", "local-b:latest"], [{ name: "local-a:latest", label: "Same name" }, { name: "local-b:latest", label: "Same name" }]);
    expect(sameSuffix.get("local-a:latest")).toContain("local-a:latest");
    expect(new Set(sameSuffix.values()).size).toBe(2);
  });
  it("normalizes installed tags without losing a community build's identity", () => {
    const examples = [
      ["gemma4:12b", "Gemma 4 12B"],
      ["gemma3-abliterated:12b-q4", "Gemma 3 12B abliterated"],
      ["gemma4-abliterated:26b", "Gemma 4 26B abliterated"],
      // a Hugging Face copy: its repository's words, its publisher in brackets (no per-name rules)
      ["hf.co/someone/gemma-4-26B-A4B-it-GGUF:Q4_K_M", "Gemma 4 26B A4B it (someone)"],
      ["hf.co/another/Qwen3.8-27B-Instruct-GGUF:IQ3_M", "Qwen3.8 27B Instruct (another)"],
      ["milo-e2b-v3:latest", "Milo E2B v3"],
      ["milo-e4b-v3:latest", "Milo E4B v3"],
      ["milo-e4b-v4:latest", "Milo E4B v4"],
      ["qwen3.5:9b", "Qwen 3.5 9B"],
      ["qwen3.8-abliterated:27b", "Qwen 3.8 27B abliterated"],
      ["qwen2.5-coder:14b", "Qwen 2.5 14B coder"],
      ["phi4:latest", "Phi 4"],
      ["gpt-oss:20b", "gpt-oss 20B"],
    ];
    for (const [tag, label] of examples) expect(pickerLabel(tag ?? "")).toBe(label);
  });
  it("groups raw and hosted variants under a stable maker, including downloads", () => {
    const makers = CHAT_MODELS.makers;
    expect(makerOf("gemma4-abliterated:26b", makers)).toBe("Gemma");
    expect(makerOf("hf.co/person/Qwen3.8-custom-GGUF:Q4_K_M", makers)).toBe("Qwen");
    expect(makerOf("milo-e4b-v4:latest", makers)).toBe("Milo");
    expect(makerOf("mistral-small3.2:24b", makers)).toBe("Mistral");
    expect(makerOf("phi4:latest", makers)).toBe("Phi");
    expect(makerOf("gpt-oss:20b", makers)).toBe("gpt-oss");
    expect(makerOf("an-unknown-local-name:latest", makers)).toBe("Other");
  });
  it("takes its makers from the list the server sends, and names none before it arrives", () => {
    expect(makerOf("newco-7b:latest", [{ name: "Newco", match: "^newco" }])).toBe("Newco");
    expect(makerOf("gemma4:12b", undefined)).toBe("Other");
  });
  it("a tag two makers' patterns both find joins the first in the list's order, matched without regard to case, and the groups keep that order", () => {
    const coderFirst = [{ name: "Coder", match: "coder" }, { name: "Qwen", match: "^QWEN" }];
    const qwenFirst = coderFirst.toReversed();
    expect(makerOf("qwen2.5-coder:14b", coderFirst)).toBe("Coder");
    expect(makerOf("qwen2.5-coder:14b", qwenFirst)).toBe("Qwen");
    expect(makerOf("Qwen3.5:9b", coderFirst)).toBe("Qwen");
    expect(makerGroups(coderFirst)).toEqual(["Coder", "Qwen", "Other"]);
    expect(makerGroups(qwenFirst)).toEqual(["Qwen", "Coder", "Other"]);
  });
  it("scales to usable memory, exposes overflow, and keeps a bounded display", () => {
    const fitting = memoryRuler(7.64, 11.56);
    expect(fitting.fill).toBeCloseTo(7.64 / 11.56 * 100);
    expect(fitting.overflow).toBe(0);
    const spill = memoryRuler(14.59, 11.56);
    expect(spill.fill).toBe(100);
    expect(spill.overflow).toBeCloseTo(3.03 / 11.56 * 100);
    expect(spill.continues).toBe(false);
    expect(memoryRuler(32.59, 11.56).continues).toBe(true);
    expect(memoryRuler(32.59, 11.56).overflow).toBeLessThanOrEqual(36);
    expect(memoryRuler(5, 0)).toEqual({ fill: 0, overflow: 36, continues: true });
  });

  it("keeps the newest folder model in view after the selected model, even with eight installed", () => {
    const latest = file("zeta.gguf", "2026-12-24T21:14:00Z");
    const older = file("epsilon.gguf", "2026-11-01T11:00:00Z");
    const models = [...["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"].map(chat), older, latest];
    const rows = pickerEntries(models, {}, undefined, "foxtrot");
    expect(rows.slice(0, 2).map(row => row.tag)).toEqual(["foxtrot", latest.name]);
    expect(rows.slice(2).map(row => row.tag)).toEqual(["alpha", "bravo", "charlie", "delta", "echo", older.name]);
  });

  it("lists the selected model first, then by visible name in number order, a download among them", () => {
    const models = [chat("gpt-oss:120b"), chat("gpt-oss:20b"), chat("phi4:latest")];
    const pulls = { "gpt-oss:9b": { name: "gpt-oss:9b", state: "downloading" } } as never;
    expect(pickerEntries(models, pulls, undefined, "phi4:latest").map(e => e.tag)).toEqual(["phi4:latest", "gpt-oss:9b", "gpt-oss:20b", "gpt-oss:120b"]);
  });
  it("the context column follows a pending choice, else the highlighted row, else the selected one, else the first listed", () => {
    const a = { tag: "a" }, b = { tag: "b" }, c = { tag: "c" }, d = { tag: "d" };
    const rows = [a, b, c];
    expect(activeEntry(rows, "b", "c", d)).toBe(d);
    expect(activeEntry(rows, "b", "c")).toBe(c);
    expect(activeEntry(rows, "b", null)).toBe(b);
    expect(activeEntry(rows, "gone", "also-gone")).toBe(a);
  });
  it("reads the chat list the server sent, a newer one than the built-in list included, and none before it arrives", () => {
    const newer = { ...CHAT_MODELS, makers: [{ name: "Newco", match: "^newco" }] } as never;
    expect(suggestedOf({ suggested: newer })).toBe(newer);
    expect(suggestedOf({ suggested: "na" } as never)).toBeUndefined();
  });
});
