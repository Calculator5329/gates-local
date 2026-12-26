// Prepare durable test data before starting any timed server-readiness checks.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import type { defaultSettings } from "../../apps/server/src/settings/store.ts";
import type { openThreadStore } from "../../apps/server/src/threads/store.ts";

export interface FixtureIds { short: string; long: string; thousands: string; huge: string; hoverLong: string; hoverThousands: string; typing?: string }

/** Opens a store that does not wait for the disk after each write: made data needs no power-cut safety. */
function openWithoutDiskWaits<T>(open: () => T): T {
  const exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (this: DatabaseSync, sql: string) { exec.call(this, sql.replace("synchronous = FULL", "synchronous = OFF")); };
  try { return open(); } finally { DatabaseSync.prototype.exec = exec; }
}

/** Build one closed, pristine database using the subject commit's store and schema. */
export async function prepareFixture(target: string, cache = path.join(homedir(), ".cache", "gates-local-perf")): Promise<string> {
  mkdirSync(cache, { recursive: true });
  const data = mkdtempSync(path.join(cache, "fixture-"));
  const db = path.join(data, "threads.sqlite");
  const subject = await import(pathToFileURL(path.join(target, "apps/server/src/threads/store.ts")).href) as { openThreadStore: typeof openThreadStore };
  const store = openWithoutDiskWaits(() => subject.openThreadStore(db));
  try {
    function seedLong(messages: number, title = `Perf ${messages === 200 ? "long" : "thousands"} ${messages}`) {
      const id = store.createThread({ title }).id;
      for (let i = 0; i < messages; i++) store.appendMessage({ threadId: id, role: i % 2 ? "assistant" : "user", content: i % 2 ? `A measured answer.${i === messages - 1 ? ` ${title}` : ""}\n\n- First item\n- Second item\n\n\`\`\`ts\nconst value = 42;\n\`\`\`` : `Question ${i}`, ...(i % 2 ? { model: "qwen3.5:9b" } : {}) });
      return id;
    }
    const long = seedLong(200);
    const thousands = seedLong(2000);
    const hoverLong = seedLong(200, "Perf hover 200");
    const hoverThousands = seedLong(2000, "Perf hover 2000");
    const short = store.createThread({ title: "Perf short" }).id;
    store.appendMessage({ threadId: short, role: "user", content: "Short marker" });
    const huge = store.createThread({ title: "Perf huge reply" }).id;
    const hugeText = ["Huge reply marker", "", "```ts", ...Array.from({ length: 4000 }, (_, i) => `const item${i} = { value: ${i}, label: 'deterministic code fixture' };`), "```", "", "| Item | Value |", "| --- | --- |", ...Array.from({ length: 300 }, (_, i) => `| Row ${i} | Value ${i} |`), "", "Huge reply end"].join("\n");
    store.appendMessage({ threadId: huge, role: "assistant", content: hugeText, model: "qwen3.5:9b" });
    // Typing during a reply in a thread of 400 messages, the size the release check opens.
    const typing = seedLong(400, "Perf typing 400");
    for (let i = 0; i < 393; i++) store.createThread({ title: `Perf sidebar ${String(i).padStart(3, "0")}` });
    const settings = await import(pathToFileURL(path.join(target, "apps/server/src/settings/store.ts")).href) as { defaultSettings: typeof defaultSettings; SETTINGS_FILE_NAME: string; SETTINGS_FILE_VERSION: number };
    writeFileSync(path.join(data, settings.SETTINGS_FILE_NAME), JSON.stringify({ version: settings.SETTINGS_FILE_VERSION, settings: { ...settings.defaultSettings("system"), thinking: false } }));
    writeFileSync(path.join(data, "fixture.json"), JSON.stringify({ short, long, thousands, huge, hoverLong, hoverThousands, typing }));
    return data;
  } finally { store.close(); }
}

/** Each server gets independent files; mutations never reach another block or the template. */
export function restoreFixture(prepared: string, destination: string): FixtureIds {
  const ids: unknown = JSON.parse(readFileSync(path.join(prepared, "fixture.json"), "utf8"));
  if (typeof ids !== "object" || ids === null
    || !("short" in ids) || typeof ids.short !== "string" || ids.short.length === 0
    || !("long" in ids) || typeof ids.long !== "string" || ids.long.length === 0
    || !("thousands" in ids) || typeof ids.thousands !== "string" || ids.thousands.length === 0
    || !("huge" in ids) || typeof ids.huge !== "string" || ids.huge.length === 0
    || !("hoverLong" in ids) || typeof ids.hoverLong !== "string" || !ids.hoverLong
    || !("hoverThousands" in ids) || typeof ids.hoverThousands !== "string" || !ids.hoverThousands) throw new Error("Invalid prepared performance fixture");
  cpSync(prepared, destination, { recursive: true, force: false, errorOnExist: true });
  // Data prepared before the typing thread existed has none; only the typing journey needs it.
  const typing = "typing" in ids && typeof ids.typing === "string" && ids.typing ? { typing: ids.typing } : {};
  return { short: ids.short, long: ids.long, thousands: ids.thousands, huge: ids.huge, hoverLong: ids.hoverLong, hoverThousands: ids.hoverThousands, ...typing };
}
