import { afterEach, expect, it, vi } from "vitest";
import { recoverDraft, watchDraft } from "./draft-persistence.ts";
import { draftDatabase } from "../../test/draft-database.ts";
import { getState, setState } from "../lib/store/store.ts";
import { clearDraft, editDraft, getDraft, replaceDraft, type Draft } from "../lib/store/drafts.ts";
import type { State } from "../lib/store/store.ts";
import { oldQueueOwed } from "./chat.ts";
import { queuedOf, repliesOf } from "../../test/queue.ts";

// Combine independent sources only for compact assertions, never in the app store. `queued`: the messages that wait, read from the window's records.
const observation = (state: State, draft: Draft) => ({ ...state, draft: draft.text, draftImages: draft.images, draftSendId: draft.sendId, queued: queuedOf(state) });
const observed = () => observation(getState(), getDraft());
const savedSlot = (key: string) => ({ key, draft: { text: key, images: [], sendId: null } });

const initial = getState();
const settled = () => new Promise<void>(resolve => setImmediate(resolve));
async function freshWatcher() {
  vi.resetModules();
  const store = await import("../lib/store/store.ts");
  const persistence = await import("./draft-persistence.ts");
  const drafts = await import("../lib/store/drafts.ts");
  return { ...store, ...drafts, watchDraft: persistence.watchDraft, observed: () => observation(store.getState(), drafts.getDraft()) };
}

const reset = () => { clearDraft(null); clearDraft("t"); setState(initial); };
afterEach(() => { vi.unstubAllGlobals(); reset(); });

it("TD-10: the active text is stored once and both slots reload", async () => {
  const fixture = draftDatabase(), a = await freshWatcher();
  a.replaceDraft("B", { text: "other chat" }); a.setState({ threadId: "A" });
  const stop = await a.watchDraft("one-copy"), text = "x".repeat(50_000);
  a.editDraft(text); fixture.pending[0]!.finish(); await settled(); stop();
  const metadata = JSON.stringify(fixture.records.get(JSON.stringify("one-copy")));
  expect(metadata.split(text).length - 1).toBe(1);
  const b = await freshWatcher(); b.setState({ threadId: "A" });
  const resume = await b.watchDraft("one-copy");
  expect(b.getDraft("A").text).toBe(text);
  expect(b.getDraft("B").text).toBe("other chat"); resume();
});

it.each([{ key: 42, draft: { text: "bad", images: [], sendId: null } }, { key: "bad", draft: { text: 42, images: [], sendId: null } }, { key: "bad", draft: { text: "bad", images: [], sendId: null, beforeEdit: { text: 42 } } }])("TD-12: a malformed slot does not discard other drafts or the queue: %j", invalid => {
  const recovered = recoverDraft({ draft: "A", images: [], queued: [{ id: "q", threadId: "A", text: "queued words", at: 1 }], slots: [savedSlot("A"), invalid, savedSlot("B")] });
  expect(recovered?.slots?.map(s => s.key)).toEqual(["A", "B"]);
  expect(recovered?.queued).toMatchObject([{ id: "q", text: "queued words" }]);
});

it("reload keeps both threads' words and deletion removes the saved draft", async () => {
  const fixture = draftDatabase();
  const a = await freshWatcher();
  a.setState({ view: "thread", threadId: "A", threads: [{ id: "A", title: "A", createdAt: 1, updatedAt: 1 }, { id: "B", title: "B", createdAt: 1, updatedAt: 1 }] });
  const stop = await a.watchDraft("both");
  a.editDraft("A words");
  fixture.pending[0]!.finish(); await settled();
  a.setState({ threadId: "B" }); a.editDraft("B words");
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  stop();
  const b = await freshWatcher();
  const resume = await b.watchDraft("both");
  b.setState({ threadId: "A", view: "thread" });
  expect(b.getDraft().text).toBe("A words");
  b.setState({ threadId: "B" });
  expect(b.getDraft().text).toBe("B words");
  // what a confirmed deletion of A does to its slot (thread/threads.ts)
  b.dropDraft("A");
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  resume();
  const c = await freshWatcher();
  const again = await c.watchDraft("both");
  c.setState({ threadId: "A", view: "thread" });
  expect(c.getDraft().text).toBe("");
  c.setState({ threadId: "B" });
  expect(c.getDraft().text).toBe("B words");
  again();
});

it("an old single draft uses its known thread rather than the new-chat slot", async () => {
  const fixture = draftDatabase();
  fixture.records.set(JSON.stringify("old-thread"), { draft: "recover A", images: [], queued: [], sendThreadId: "A", sendId: "retry" });
  const a = await freshWatcher();
  const stop = await a.watchDraft("old-thread");
  expect(a.getDraft().text).toBe("");
  a.setState({ view: "thread", threadId: "A" });
  expect(a.observed()).toMatchObject({ draft: "recover A", draftSendId: "retry" });
  stop();
});

it("stores 32 recent drafts, retaining images in only the newest two slots", async () => {
  const fixture = draftDatabase();
  const a = await freshWatcher();
  for (let i = 0; i < 34; i++) { a.setState({ threadId: String(i) }); a.replaceDraft(String(i), { text: `words ${i}`, images: [`image ${i}`] }); }
  const stop = await a.watchDraft("bounded");
  a.editDraft("words 33 final");
  fixture.pending[0]!.finish(); await settled(); stop();
  const b = await freshWatcher();
  const resume = await b.watchDraft("bounded");
  for (let i = 0; i < 34; i++) {
    b.setState({ threadId: String(i) });
    expect(b.getDraft().text).toBe(i < 2 ? "" : i === 33 ? "words 33 final" : `words ${i}`);
    expect(b.getDraft().images).toEqual(i < 32 ? [] : [`image ${i}`]);
  }
  resume();
});

it("reload preserves the draft saved before a queued edit", async () => {
  const fixture = draftDatabase();
  const a = await freshWatcher();
  const drafts = await import("../lib/store/drafts.ts");
  a.setState({ threadId: "A", replies: repliesOf([{ id: "q", threadId: "A", text: "queued", at: 1, waitFor: "reply" }]) });
  a.replaceDraft("A", { text: "before edit", images: ["before-image"] });
  const stop = await a.watchDraft("edit");
  drafts.beginQueuedDraft("A", "changed queue", ["edit-image"], "send");
  a.setState({ editingQueued: "q" });
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  stop();
  const b = await freshWatcher();
  b.setState({ threadId: "A" });
  const resume = await b.watchDraft("edit");
  expect(b.observed()).toMatchObject({ draft: "changed queue", draftImages: ["edit-image"], editingQueued: "q" });
  (await import("../lib/store/drafts.ts")).cancelQueuedDraft("A");
  expect(b.observed()).toMatchObject({ draft: "before edit", draftImages: ["before-image"] });
  resume();
});

it("opening a queued editor makes an old draft recent enough to persist its images", async () => {
  vi.resetModules();
  const drafts = await import("../lib/store/drafts.ts");
  for (let i = 0; i < 34; i++) drafts.replaceDraft(String(i), { text: `words ${i}`, images: [`image ${i}`] });
  drafts.beginQueuedDraft("0", "queued edit", ["edit-image"], null);
  expect(drafts.savedDrafts().at(-1)).toMatchObject({ key: "0", draft: { text: "queued edit", images: ["edit-image"], beforeEdit: { text: "words 0", images: ["image 0"] } } });
});

it("typing in an old draft makes it the newest, so it persists with its images", async () => {
  vi.resetModules();
  const drafts = await import("../lib/store/drafts.ts");
  for (let i = 0; i < 34; i++) drafts.replaceDraft(String(i), { text: `words ${i}`, images: [`image ${i}`] });
  drafts.replaceDraft("0", { text: "words 0, more" }, true);
  expect(drafts.savedDrafts().at(-1)).toMatchObject({ key: "0", draft: { text: "words 0, more", images: ["image 0"] } });
});

it("keeps a restored draft or queued copy's saved-message identity for a safe retry", () => {
  expect(recoverDraft({ draft: "retry words", images: [], sendId: "draft-send", sendThreadId: "A", queued: [{ id: "q", messageId: "queued-send", threadId: "t", text: "queued words", images: [], at: 1 }] })).toMatchObject({ sendId: "draft-send", sendThreadId: "A", queued: [expect.objectContaining({ messageId: "queued-send" })] });
});

it("restores image drafts and queued attachments on hold without losing their model or order", () => {
  const images = ["data:image/png;base64,eA=="];
  expect(recoverDraft({ draft: "look", images, editing: "q-first", queued: [{ id: "q-first", threadId: "t", text: "first", images, at: 1, model: "vision", waitFor: "reply", now: true }, { id: "q-second", threadId: "t", text: "second", at: 2, waitFor: "download" }] })).toEqual({
    draft: "look", images, editing: "q-first", queued: [{ id: "q-first", threadId: "t", text: "first", images, at: 1, model: "vision" }, { id: "q-second", threadId: "t", text: "second", images: [], at: 2 }],
  });
});

it("ignores invalid persisted values instead of starting a broken queue", () => {
  for (const value of [undefined, null, {}, { draft: "", images: [42], queued: [] }]) expect(recoverDraft(value)).toBeUndefined();
});

it("skips one queued row it cannot read and keeps the words, the other rows and every chat's draft", () => {
  const good = { id: "q-good", threadId: "t", text: "still here", images: [], at: 2 };
  const slots = [{ key: "t", draft: { text: "another chat's words", images: [], sendId: null } }];
  expect(recoverDraft({ draft: "typed words", images: [], queued: [{ text: "a row from an older version" }, good], slots })).toEqual({
    draft: "typed words", images: [], editing: null, slots,
    queued: [{ ...good }],
  });
});

it("CI-01: ten edits retain one in-flight write and submit unchanged attachments only once", async () => {
  reset();
  const fixture = draftDatabase();
  const images = Array.from({ length: 8 }, (_, i) => "data:image/png;base64," + String(i).repeat(10 * 1024 * 1024));
  const queuedImage = "data:image/png;base64," + "q".repeat(10 * 1024 * 1024);
  replaceDraft(null, { images }); setState({ replies: repliesOf([{ id: "q", threadId: "t", text: "queued", images: [queuedImage], at: 1, waitFor: "reply" }]) });
  const stop = await watchDraft("scope");
  try {
    editDraft("initial");
    await settled();
    const initialBytes = fixture.writes.reduce((n, put) => n + put.bytes, 0);
    for (let i = 0; i < 10; i++) editDraft(`edit ${i}`);
    process.stdout.write("DRAFT_WRITE_SUBMITTED " + JSON.stringify({ edits: 10, puts: fixture.writes.length, bytes: fixture.writes.reduce((n, put) => n + put.bytes, 0), initialBytes, maximumInFlight: fixture.maximum }) + "\n");
    expect(fixture.maximum, "at most one transaction can be in flight").toBe(1);
    expect(fixture.pending).toHaveLength(1);
    fixture.pending[0]!.finish();
    await settled();
    expect(fixture.pending).toHaveLength(1);
    fixture.pending[0]!.finish();
    await settled();
    expect(fixture.pending).toHaveLength(0);
    const extra = fixture.writes.reduce((n, put) => n + put.bytes, 0) - initialBytes;
    expect(extra, "latest text must not clone the 90 MiB of attachments").toBeLessThan(1024);
    expect(fixture.writes).toHaveLength(3);
    expect(fixture.reads.filter(read => read.mode === "readwrite")).toEqual([{ key: "scope", mode: "readwrite" }, { key: "scope", mode: "readwrite" }]);
    process.stdout.write("DRAFT_WRITE_BOUND " + JSON.stringify({ edits: 10, puts: fixture.writes.length, bytes: fixture.writes.reduce((n, put) => n + put.bytes, 0), initialBytes, textBytes: extra, maximumInFlight: fixture.maximum }) + "\n");
    stop();
    const reloaded = await freshWatcher();
    expect(reloaded.observed()).toMatchObject({ draft: "", draftImages: [], queued: [] });
    const resume = await reloaded.watchDraft("scope");
    // the window's copy of the server's queue is not this save's to keep
    expect(reloaded.observed()).toMatchObject({ draft: "edit 9", draftImages: images, queued: [] });
    resume();
  } finally { stop(); }
});

it("CI-02: hiding the page requests an early commit of the active write", async () => {
  reset();
  const fixture = draftDatabase();
  const stop = await watchDraft("scope");
  try {
    editDraft("final edit");
    await settled();
    fixture.document.visibilityState = "hidden";
    fixture.document.dispatchEvent(new Event("visibilitychange"));
    expect(fixture.pending[0]!.commit).toHaveBeenCalledOnce();
    fixture.window.dispatchEvent(new Event("pagehide"));
    expect(fixture.pending[0]!.commit).toHaveBeenCalledTimes(2);
    fixture.pending[0]!.finish();
    await settled();
  } finally { stop(); }
});

it("legacy drafts migrate atomically, and the old queue stays saved as it was until the server has it", async () => {
  reset();
  setState({ threadId: "t", view: "thread" });
  const fixture = draftDatabase();
  const image = "data:image/png;base64," + "a".repeat(32_000);
  fixture.records.set(JSON.stringify("legacy"), { draft: "old", images: [image], queued: [{ id: "q", threadId: "t", text: "queued", images: [image], model: "vision", at: 1 }], editing: "q", sendId: "retry", sendThreadId: "t" });
  const stop = await watchDraft("legacy");
  expect(observed()).toMatchObject({ draft: "old", draftImages: [image], draftSendId: "retry", editingQueued: "q" });
  // no row yet: the server shows it once it has it. Until then it is owed, on hold, as it was saved
  expect(observed().queued).toEqual([]);
  expect(oldQueueOwed()).toEqual([expect.objectContaining({ images: [image], model: "vision" })]);
  editDraft("new");
  fixture.pending[0]!.finish(); await settled();
  const count = fixture.writes.length;
  // the server's record of it, reworded in another window, is the server's to keep: this save writes nothing for it
  setState({ replies: repliesOf([{ id: "other", threadId: "t", text: "edited queue", at: 1, held: true, waitFor: "reply" }]) });
  await settled();
  expect(fixture.pending).toHaveLength(0);
  expect(fixture.writes.length - count).toBe(0);
  stop(); reset(); setState({ threadId: "t", view: "thread" });
  const resume = await watchDraft("legacy");
  // what is owed is still the saved row, with its image
  expect(observed()).toMatchObject({ draft: "new", draftImages: [image], editingQueued: "q" });
  expect(oldQueueOwed()).toEqual([expect.objectContaining({ text: "queued", images: [image] })]);
  resume();
});

it("an aborted write cannot cache attachments or strand the pending latest edit", async () => {
  reset();
  const fixture = draftDatabase();
  const stop = await watchDraft("abort");
  replaceDraft(null, { images: ["first"] });
  replaceDraft(null, { images: ["latest"] }); editDraft("last edit");
  fixture.pending[0]!.abort(); await settled();
  expect(fixture.pending).toHaveLength(1);
  fixture.pending[0]!.finish(); await settled();
  expect(fixture.maximum).toBe(1);
  stop(); reset();
  const resume = await watchDraft("abort");
  expect(observed()).toMatchObject({ draft: "last edit", draftImages: ["latest"] });
  resume();
});

it("stopping drains the latest pending edit before closing the database", async () => {
  reset();
  const fixture = draftDatabase();
  const stop = await watchDraft("stop");
  editDraft("first"); editDraft("last"); stop();
  expect(fixture.db.close).not.toHaveBeenCalled();
  fixture.pending[0]!.finish(); await settled();
  expect(fixture.pending).toHaveLength(1);
  fixture.pending[0]!.finish(); await settled();
  expect(fixture.db.close).toHaveBeenCalledOnce();
  expect(fixture.maximum).toBe(1);
});

it.each(["replaced", "cleared"])("CI-03: completed %s attachments in another watcher cannot mix with the last writer's words", async (otherEdit) => {
  const fixture = draftDatabase();
  const a = await freshWatcher();
  const b = await freshWatcher();
  const stopA = await a.watchDraft("shared");
  const stopB = await b.watchDraft("shared");
  try {
    a.replaceDraft(null, { text: "A words", images: ["image-A"] }); a.setState({ replies: repliesOf([{ id: "a", threadId: "t", text: "A queue", images: ["queued-A"], at: 1, waitFor: "reply" }]) });
    while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
    b.replaceDraft(null, { text: "B words", images: ["image-B"] }); b.setState({ replies: repliesOf([{ id: "b", threadId: "t", text: "B queue", images: ["queued-B"], at: 2, waitFor: "reply" }]) });
    while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
    if (otherEdit === "cleared") {
      b.clearDraft(null); b.setState({ replies: new Map() });
      while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
    }
    a.editDraft("A final words");
    fixture.pending[0]!.finish(); await settled();
    stopA(); stopB();
    const reloaded = await freshWatcher();
    expect(reloaded.observed()).toMatchObject({ draft: "", draftImages: [], queued: [] });
    const stopReloaded = await reloaded.watchDraft("shared");
    try {
      expect(reloaded.observed()).toMatchObject({ draft: "A final words", draftImages: ["image-A"], queued: [] });
    } finally { stopReloaded(); }
  } finally { stopA(); stopB(); }
});

it("format-2 drafts without a revision migrate before metadata-only reuse", async () => {
  const fixture = draftDatabase();
  fixture.records.set(JSON.stringify("old-format-2"), { format: 2, draft: "old", queued: [], editing: null });
  fixture.records.set(JSON.stringify(["old-format-2", "attachments"]), { images: ["old-image"], queued: {} });
  const a = await freshWatcher();
  const stop = await a.watchDraft("old-format-2");
  expect(a.observed()).toMatchObject({ draft: "old", draftImages: ["old-image"] });
  a.editDraft("new"); fixture.pending[0]!.finish(); await settled();
  expect(fixture.writes).toHaveLength(2);
  expect(fixture.records.get(JSON.stringify("old-format-2"))).toMatchObject({ attachmentsRevision: expect.any(String) });
  stop();
  const reloaded = await freshWatcher();
  const stopReloaded = await reloaded.watchDraft("old-format-2");
  expect(reloaded.observed()).toMatchObject({ draft: "new", draftImages: ["old-image"] });
  const count = fixture.writes.length;
  reloaded.editDraft("newer"); fixture.pending[0]!.finish(); await settled();
  expect(fixture.writes.length - count).toBe(1);
  expect(fixture.reads.filter(read => read.mode === "readwrite")).toEqual([{ key: "old-format-2", mode: "readwrite" }, { key: "old-format-2", mode: "readwrite" }]);
  stopReloaded();
});

const file = (n: number) => ({ path: `files/att-0f8b5c1e-3a2d-4c7e-9b1a-2d3e4f5a6b7${n}`, name: `notes-${n}.txt`, size: n, type: "text/plain" });
it("attached files reload in the open draft, another chat's draft and a queued message (chat row 3)", async () => {
  const fixture = draftDatabase(), a = await freshWatcher();
  // a queue saved by a build from before the server kept it, still owed to the server
  fixture.records.set(JSON.stringify("files"), { draft: "", images: [], queued: [{ id: "q", threadId: "A", text: "queued", at: 1, files: [file(3)] }], editing: null });
  a.replaceDraft("B", { text: "other", files: [file(2)] }); a.setState({ threadId: "A" });
  const stop = await a.watchDraft("files");
  const scan = { ...file(1), name: "scan.pdf", type: "application/pdf", pdf: { pages: 1, empty: 1 } };
  a.replaceDraft("A", { text: "open", files: [scan] });
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  stop();
  const b = await freshWatcher(); b.setState({ threadId: "A" });
  const resume = await b.watchDraft("files");
  expect(b.getDraft("A").files).toEqual([scan]);
  expect(b.getDraft("B").files).toEqual([file(2)]);
  expect((await import("./chat.ts")).oldQueueOwed().map(q => q.files)).toEqual([[file(3)]]);
  resume();
});

it("a stored attached file that is not one of the server's own names is dropped, never sent", () => {
  const recovered = recoverDraft({ draft: "", images: [], queued: [{ id: "q", threadId: "A", text: "x", at: 1, files: [{ path: "../secret", name: "s", size: 1, type: "" }] }] });
  expect(recovered?.queued[0]?.files).toBeUndefined();
});

const movedBrowser = () => {
  const storage = new Map([["gates-local.queue-on-server", "1"]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v) });
};
const waiting = { id: "w", threadId: "A", text: "waiting", at: 1, waitFor: "reply" as const };

it("a browser whose queue is the server's saves none of it, and reads an older copy as nothing", async () => {
  const fixture = draftDatabase(); movedBrowser();
  fixture.records.set(JSON.stringify("moved"), { draft: "", images: [], queued: [{ ...waiting, id: "stale" }], editing: null });
  const a = await freshWatcher(); a.setState({ threadId: "A" });
  const stop = await a.watchDraft("moved");
  expect((await import("./chat.ts")).oldQueueOwed(), "a copy of the server's queue, some of it sent since").toEqual([]);
  a.setState({ replies: repliesOf([waiting]) }); a.editDraft("words");
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  stop();
  expect(fixture.records.get(JSON.stringify("moved"))).toMatchObject({ queued: [] });
  expect(fixture.records.get(JSON.stringify("moved"))).not.toHaveProperty("owed");
});

it("a saved queue the server has yet to take is read back even once the browser is marked moved", async () => {
  const fixture = draftDatabase(); movedBrowser();
  fixture.records.set(JSON.stringify("owed"), { draft: "", images: [], queued: [waiting], owed: true, editing: null });
  const a = await freshWatcher(); a.setState({ threadId: "A" });
  const stop = await a.watchDraft("owed");
  expect((await import("./chat.ts")).oldQueueOwed()).toMatchObject([{ id: "w" }]);
  // no connection yet: still owed, so still saved
  a.editDraft("words");
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  stop();
  expect(fixture.records.get(JSON.stringify("owed"))).toMatchObject({ owed: true, queued: [expect.objectContaining({ id: "w" })] });
});

it("a lifecycle commit waits for the metadata read to submit its writes", async () => {
  const fixture = draftDatabase();
  const a = await freshWatcher();
  const stop = await a.watchDraft("hide-during-read");
  a.editDraft("first"); fixture.pending[0]!.finish(); await settled();
  a.editDraft("last");
  fixture.window.dispatchEvent(new Event("pagehide"));
  expect(fixture.pending[0]!.commit).not.toHaveBeenCalled();
  await settled();
  expect(fixture.pending[0]!.commit).toHaveBeenCalledOnce();
  fixture.pending[0]!.finish(); await settled(); stop();
  const reloaded = await freshWatcher();
  const stopReloaded = await reloaded.watchDraft("hide-during-read");
  expect(reloaded.getDraft().text).toBe("last");
  stopReloaded();
});

function failFirstSave(fixture: ReturnType<typeof draftDatabase>) {
  const open = fixture.db.transaction.bind(fixture.db);
  const abort = vi.fn();
  let failing = true;
  fixture.db.transaction = (store: string, mode?: string) => {
    const transaction = open(store, mode);
    if (mode !== "readwrite" || !failing) return transaction;
    failing = false;
    return Object.assign(transaction, { abort, objectStore: () => { throw new DOMException("The database is closing.", "InvalidStateError"); } });
  };
  return abort;
}

it("a save that fails while it is being set up is aborted, and the next save starts only once that abort is done", async () => {
  const fixture = draftDatabase(), abort = failFirstSave(fixture);
  const a = await freshWatcher();
  const stop = await a.watchDraft("setup-throws");
  a.editDraft("first");
  expect(abort).toHaveBeenCalledOnce();
  a.editDraft("latest"); await settled();
  expect(fixture.pending).toHaveLength(1);
  fixture.pending[0]!.abort(); await settled();
  expect(a.getState().notice).toBe("This message could not be saved on this device. Keep this window open until you send it.");
  expect(fixture.pending).toHaveLength(1);
  fixture.pending[0]!.finish(); await settled();
  expect(fixture.maximum).toBe(1);
  stop();
  const reloaded = await freshWatcher();
  const resume = await reloaded.watchDraft("setup-throws");
  expect(reloaded.getDraft().text).toBe("latest");
  resume();
});

it("once the server has answered for each message of an old saved queue, the next save keeps neither the queue nor its owed mark", async () => {
  const fixture = draftDatabase();
  fixture.records.set(JSON.stringify("answered"), { draft: "", images: [], queued: [{ id: "q", threadId: "A", text: "waiting", at: 1 }], owed: true, editing: null });
  const a = await freshWatcher(); a.setState({ threadId: "A" });
  const stop = await a.watchDraft("answered");
  a.editDraft("words");
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  expect(fixture.records.get(JSON.stringify("answered"))).toMatchObject({ owed: true, queued: [expect.objectContaining({ id: "q" })] });
  const { createChat } = await import("./chat.ts");
  const chat = createChat({
    applyServerEvent: (patch: Parameters<typeof a.setState>[0]) => a.setState(patch),
    reply: () => Promise.resolve({ answer: "done" }),
    codeOf: () => "internal", loading: () => false, creatingDraft: () => false, blockingFor: () => Promise.resolve([]),
  } as unknown as Parameters<typeof createChat>[0]);
  chat.connected(); chat.replyListed([]);
  await settled();
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
  stop();
  expect(fixture.records.get(JSON.stringify("answered"))).toMatchObject({ draft: "words", queued: [] });
  expect(fixture.records.get(JSON.stringify("answered"))).not.toHaveProperty("owed");
});
