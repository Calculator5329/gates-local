// A message whose saved list of pictures or files cannot be read. The clean-up of every other
// chat goes on, and no file that list may have named is taken for one nobody has.
import { existsSync, utimesSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { AttachedFile } from "@gates-local/contracts";
import { saveAttachments } from "../src/chat/attachments.ts";
import { fileLifecycle, saveFile } from "../src/chat/files.ts";
import { imageLifecycle } from "../src/chat/image-lifecycle.ts";
import { rig, until } from "./send-rig.ts";

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOor6//DwAFewJ94ITM6gAAAABJRU5ErkJggg==";
const CALLER = { clientId: 1 };
type Rig = ReturnType<typeof rig>;

const dirOf = (r: Rig) => path.dirname(r.db.dbPath);
const there = (r: Rig, name: string) => existsSync(path.join(dirOf(r), name));

/** A two-day-old copy on disk, and what a message that has it carries. */
type Kept = { readonly name: string } & ({ readonly images: string[] } | { readonly files: AttachedFile[] });
const dayOld = (r: Rig, name: string) => {
  const at = new Date(Date.now() - 48 * 60 * 60 * 1000);
  utimesSync(path.join(dirOf(r), name), at, at);
};
const KINDS = [
  {
    kind: "pictures", column: "images_json",
    keep: async (r: Rig): Promise<Kept> => {
      const [name = ""] = await saveAttachments(dirOf(r), [PIXEL]);
      dayOld(r, name);
      return { name, images: [name] };
    },
    sweep: (r: Rig) => imageLifecycle(dirOf(r), r.db).sweep(),
  },
  {
    kind: "files", column: "files_json",
    keep: async (r: Rig): Promise<Kept> => {
      const file = await saveFile(dirOf(r), { name: "a.txt", type: "text/plain", data: "YQ==" });
      dayOld(r, file.path);
      return { name: file.path, files: [file] };
    },
    sweep: (r: Rig) => fileLifecycle(dirOf(r), r.db).sweep(),
  },
] as const;

const asks = (r: Rig, threadId: string, { name: _name, ...carried }: Kept) => r.db.appendMessage({ threadId, role: "user", content: "Look", ...carried }).id;
function damage(r: Rig, id: string, column: string, change: (saved: string) => string): void {
  const db = new DatabaseSync(r.db.dbPath);
  try {
    const saved = db.prepare(`SELECT ${column} AS saved FROM messages WHERE id = ?`).get(id)?.["saved"];
    db.prepare(`UPDATE messages SET ${column} = ? WHERE id = ?`).run(change(String(saved)), id);
  } finally { db.close(); }
}

/** What is left of a list: nothing that says what it named, or the whole name without its end. */
const LOST = [
  ["cut inside a name", (saved: string) => saved.slice(0, saved.indexOf("/") + 4)],
  ["written over", () => "not json"],
  ["of another shape", () => "[7]"],
] as const;
const NAMED = (saved: string) => saved.slice(0, -1);

describe.each(KINDS)("a message whose list of $kind cannot be read", ({ kind, column, keep, sweep }) => {
  it.each(LOST)("%s: deleting another chat takes that chat's own away and leaves the message's", async (_how, change) => {
    const r = rig();
    const [mine, theirs] = [await keep(r), await keep(r)];
    damage(r, asks(r, r.thread.id, mine), column, change);
    const other = r.db.createThread({ title: "B" });
    asks(r, other.id, theirs);
    await r.h["threads.delete"]({ threadId: other.id }, CALLER);
    expect(there(r, theirs.name), "the deleted chat's own").toBe(false);
    expect(there(r, mine.name), "the unread message's").toBe(true);
  });

  it.each(LOST)("%s: the sweep of old copies takes none while it may have named one, and goes on once the message is gone", async (_how, change) => {
    const r = rig();
    const mine = await keep(r);
    const id = asks(r, r.thread.id, mine);
    damage(r, id, column, change);
    await sweep(r);
    expect(there(r, mine.name), "no list that can be read names it").toBe(true);
    r.db.deleteMessage(r.thread.id, id);
    await sweep(r);
    expect(there(r, mine.name), "no message has it now").toBe(false);
  });

  it("a copy it shares with a message beside it outlives that message, and one another chat shares outlives the chat while the name can still be made out", async () => {
    const r = rig();
    const [beside, across] = [await keep(r), await keep(r)];
    damage(r, asks(r, r.thread.id, beside), column, () => "not json");
    const twin = asks(r, r.thread.id, beside);
    await r.h["messages.delete"]({ threadId: r.thread.id, messageId: twin }, CALLER);
    expect(there(r, beside.name)).toBe(true);
    damage(r, asks(r, r.thread.id, across), column, NAMED);
    const other = r.db.createThread({ title: "B" });
    asks(r, other.id, across);
    await r.h["threads.delete"]({ threadId: other.id }, CALLER);
    expect(there(r, across.name)).toBe(true);
  });

  it("a send with a file in another chat still goes out", async () => {
    const r = rig();
    r.open();
    damage(r, asks(r, r.thread.id, await keep(r)), column, () => "not json");
    const other = r.db.createThread({ title: "B" });
    const file = await saveFile(dirOf(r), { name: "b.txt", type: "text/plain", data: "Yg==" });
    await r.h["reply.send"]({ id: `send-${kind}`, threadId: other.id, messageId: "asked", text: "And this?", model: "qwen3.5:9b", numCtx: 4096, files: [file] }, CALLER);
    await until(() => r.db.getMessage("asked") !== undefined, "the question saved");
    expect(r.db.getMessage("asked")?.files).toEqual([file]);
  });
});
