import { afterEach, expect, it, vi } from "vitest";
import { draftDatabase } from "../../test/draft-database.ts";
import { installBrowser, tick, until } from "../../test/harness.ts";
import { queuedOf, repliesOf } from "../../test/queue.ts";

const settled = () => new Promise<void>(resolve => setImmediate(resolve));
async function fresh() {
  vi.resetModules();
  return { ...await import("../lib/store/store.ts"), ...await import("../lib/store/drafts.ts"), ...await import("./draft-persistence.ts") };
}
async function drain(fixture: ReturnType<typeof draftDatabase>) {
  while (fixture.pending.length) { fixture.pending[0]!.finish(); await settled(); }
}
afterEach(() => vi.unstubAllGlobals());

it.each([1, 2])("format %i recovers the other owed rows and drafts when one row has damaged pictures", async format => {
  const f = draftDatabase(), a = await fresh();
  const { oldQueueOwed } = await import("./chat.ts");
  const good = { id: "good", threadId: "A", text: "good row", at: 2 };
  const bad = { id: "bad", threadId: "A", text: "bad row", at: 1 };
  const saved = { draft: "first", threadId: "A", owed: true, editing: null,
    slots: ["A", "B"].map(key => ({ key, draft: { text: key === "A" ? "first" : "second", images: [], sendId: null } })) };
  f.records.set(JSON.stringify("rows"), format === 1
    ? { ...saved, images: [], queued: [{ ...bad, images: [42] }, good] }
    : { ...saved, format, attachmentsRevision: "r", queued: [bad, good] });
  if (format === 2) f.records.set(JSON.stringify(["rows", "attachments"]), { images: [], queued: { bad: [42] } });
  const stop = await a.watchDraft("rows");
  try {
    expect(a.getDraft("A").text).toBe("first");
    expect(a.getDraft("B").text).toBe("second");
    expect(oldQueueOwed().map(row => row.id)).toEqual(["good"]);
  } finally { stop(); }
});

it("saves words typed while storage opens without needing a later edit", async () => {
  const f = draftDatabase(), a = await fresh();
  a.setState({ threadId: "A" });
  const opening = a.watchDraft("during-read");
  a.editDraft("typed while opening");
  const stop = await opening;
  await drain(f);
  stop();
  const b = await fresh();
  const close = await b.watchDraft("during-read");
  expect(b.getDraft("A").text).toBe("typed while opening");
  close();
});

it("typing across chats keeps the pictures with their chat without rewriting them", async () => {
  const f = draftDatabase(), a = await fresh();
  const image = (c: string) => "data:image/png;base64," + c.repeat(200_000);
  const stop = await a.watchDraft("switch");
  for (const key of ["A", "B"]) a.replaceDraft(key, { text: key, images: [image(key)] });
  await drain(f);
  const start = f.writes.length;
  for (let i = 0; i < 6; i++) {
    a.setState({ threadId: i % 2 ? "A" : "B" });
    a.editDraft(`edit ${i}`);
    await drain(f);
  }
  stop();
  expect(f.writes.slice(start).reduce((n, write) => n + write.bytes, 0)).toBeLessThan(20_000);
  const b = await fresh();
  const close = await b.watchDraft("switch");
  expect(b.getDraft("A")).toMatchObject({ text: "edit 5", images: [image("A")] });
  expect(b.getDraft("B")).toMatchObject({ text: "edit 4", images: [image("B")] });
  close();
});

it("two windows editing different chats keep both drafts, including pictures and later deletions", async () => {
  const f = draftDatabase(), a = await fresh(), b = await fresh();
  const stopA = await a.watchDraft("shared"), stopB = await b.watchDraft("shared");
  a.setState({ threadId: "A" });
  b.setState({ threadId: "B" });
  a.replaceDraft("A", { text: "first", images: ["image A"] }); await drain(f);
  b.replaceDraft("B", { text: "second", images: ["image B"] }); await drain(f);
  a.editDraft("first again"); await drain(f);
  b.editDraft("second again"); await drain(f);
  const c = await fresh();
  const stopC = await c.watchDraft("shared");
  expect(c.getDraft("A")).toMatchObject({ text: "first again", images: ["image A"] });
  expect(c.getDraft("B")).toMatchObject({ text: "second again", images: ["image B"] });
  a.clearDraft("A"); await drain(f);
  c.replaceDraft("B", { text: "last" }); await drain(f);
  stopA(); stopB(); stopC();
  const d = await fresh();
  const close = await d.watchDraft("shared");
  expect(d.getDraft("A")).toMatchObject({ text: "", images: [] });
  expect(d.getDraft("B")).toMatchObject({ text: "last", images: ["image B"] });
  close();
});

it("TD-13: reload preserves stranded edited words and sending them reveals the backup", async () => {
  const fixture = draftDatabase(), a = await fresh();
  a.setState({ threadId: "A", view: "thread" });
  const stop = await a.watchDraft("stranded");
  const backup = { text: "my unfinished words", images: ["backup image"], sendId: "backup-id" };
  a.replaceDraft("A", backup); a.beginQueuedDraft("A", "queued words", [], "M");
  a.editDraft("queued words, edited"); await drain(fixture); stop();
  const b = await fresh(); b.setState({ threadId: "A", view: "thread" });
  const browser = installBrowser();
  Object.assign(fixture.document, { documentElement: document.documentElement, querySelector: () => null });
  vi.stubGlobal("window", fixture.window); vi.stubGlobal("document", fixture.document);
  const resume = await b.watchDraft("stranded");
  let disconnect: (() => void) | undefined;
  try {
    expect(b.getState().editingQueued).toBeNull();
    expect(b.getDraft("A")).toMatchObject({ text: "queued words, edited", beforeEdit: backup });
    const session = await import("../lib/session/index.ts"); disconnect = session.connect();
    await until(() => b.getState().conn.kind === "open" && b.getState().models !== undefined, 2000, "connected");
    await session.send("queued words, edited");
    expect(browser.server.calls("turn.start").at(-1)?.params).toMatchObject({ content: "queued words, edited" });
    expect(b.getDraft("A")).toMatchObject(backup);
    expect(b.getDraft("A").beforeEdit).toBeUndefined();
  } finally {
    disconnect?.(); browser.server.accepting = false; for (const socket of browser.server.sockets) socket.close();
    await tick(); await drain(fixture); resume();
  }
});

it("TD-14: recovery preserves a cleared editor and never replaces its marker with another saved edit", async () => {
  const fixture = draftDatabase(), a = await fresh();
  const saved = { id: "saved", threadId: "A", text: "queued A", at: 1, waitFor: "reply" as const };
  const active = { id: "active", threadId: "B", text: "queued B", at: 2, waitFor: "reply" as const };
  fixture.records.set(JSON.stringify("cleared-editor"), { draft: "edited A", images: [], threadId: "A", editing: "saved", queued: [saved], slots: [{ key: "A", draft: { text: "edited A", images: [], sendId: null, beforeEdit: { text: "before A", images: [], sendId: null } } }] });
  a.setState({ threadId: "A" });
  const transaction = fixture.db.transaction.bind(fixture.db);
  let started = false;
  fixture.db.transaction = (name, mode) => {
    const tx = transaction(name, mode);
    if (mode === undefined && !started) {
      started = true; a.replaceDraft("B", { text: "before B" }); a.beginQueuedDraft("B", "queued B", [], null);
      a.replaceDraft("B", { text: "" }, true); a.setState({ replies: repliesOf([saved, active]), editingQueued: "active" });
    }
    return tx;
  };
  const stop = await a.watchDraft("cleared-editor");
  expect(a.getState().editingQueued).toBe("active");
  expect(a.getDraft("B")).toMatchObject({ text: "", beforeEdit: { text: "before B" } });
  expect(a.getDraft("A").text).toBe("before A"); stop();
});

it("R1: typing during recovery preserves the other chats on disk", async () => {
  const fixture = draftDatabase(), a = await fresh();
  const stop = await a.watchDraft("r1");
  a.setState({ threadId: "A" }); a.editDraft("A words"); await drain(fixture);
  a.setState({ threadId: "B" }); a.editDraft("B words"); await drain(fixture); stop();
  const b = await fresh();
  b.setState({ threadId: "C", view: "thread" });
  const transaction = fixture.db.transaction.bind(fixture.db);
  let typed = false;
  fixture.db.transaction = (name, mode) => {
    const tx = transaction(name, mode);
    if (mode === undefined && !typed) { typed = true; b.editDraft("C while reading"); }
    return tx;
  };
  const resume = await b.watchDraft("r1");
  b.editDraft("C while reading!"); await drain(fixture); resume();
  const c = await fresh(), again = await c.watchDraft("r1");
  expect(Object.fromEntries(["A", "B", "C"].map(key => [key, c.getDraft(key).text]))).toEqual({ A: "A words", B: "B words", C: "C while reading!" });
  again();
});

it.each(["before opening", "while opening"])("R3: memory wins for the same chat %s", async timing => {
  const fixture = draftDatabase(), a = await fresh();
  const stop = await a.watchDraft("r3");
  a.setState({ threadId: "C" }); a.editDraft("old C"); await drain(fixture); stop();
  const b = await fresh(); b.setState({ threadId: "C", view: "thread" });
  if (timing === "before opening") b.editDraft("new C");
  const loading = b.watchDraft("r3");
  if (timing === "while opening") b.editDraft("new C");
  const resume = await loading;
  expect(b.getDraft("C").text).toBe("new C"); resume();
});

it("R7: an editor restored off screen returns to its earlier draft", async () => {
  const fixture = draftDatabase(), a = await fresh();
  a.setState({ threadId: "A", replies: repliesOf([{ id: "q", messageId: "M", threadId: "A", text: "queued", at: 1, waitFor: "reply" }]) });
  a.replaceDraft("A", { text: "before edit" });
  const stop = await a.watchDraft("r7");
  a.beginQueuedDraft("A", "queued", [], "M"); a.setState({ editingQueued: "q" });
  await drain(fixture); stop();
  const b = await fresh(); b.setState({ threadId: "B", view: "thread" });
  const resume = await b.watchDraft("r7");
  // the queue itself is the server's, listed at connect: this save holds none of it
  expect({ editing: b.getState().editingQueued, text: b.getDraft("A").text, id: b.getDraft("A").sendId, queued: queuedOf(b.getState()).map(q => q.messageId) }).toEqual({ editing: null, text: "before edit", id: null, queued: [] });
  resume();
});

it("R7: saved editing cannot capture words typed before the read", async () => {
  const fixture = draftDatabase();
  fixture.records.set(JSON.stringify("marker"), { draft: "saved queued edit", images: [], editing: "q", threadId: "A", queued: [{ id: "q", threadId: "A", text: "queued", at: 1 }] });
  const a = await fresh(); a.setState({ threadId: "A" }); a.editDraft("new words");
  const stop = await a.watchDraft("marker");
  expect({ text: a.getDraft("A").text, editing: a.getState().editingQueued }).toEqual({ text: "new words", editing: null }); stop();
});

it("R7: recovery leaves a different active editor alone", async () => {
  const fixture = draftDatabase(), a = await fresh();
  const saved = { id: "saved", threadId: "A", text: "queued A", at: 1, waitFor: "reply" as const };
  const active = { id: "active", threadId: "B", text: "queued B", at: 2, waitFor: "reply" as const };
  fixture.records.set(JSON.stringify("other-editor"), { draft: "edited A", images: [], threadId: "A", editing: "saved", queued: [saved], slots: [{ key: "A", draft: { text: "edited A", images: [], sendId: null, beforeEdit: { text: "before A", images: [], sendId: null } } }] });
  a.setState({ threadId: "B" });
  const transaction = fixture.db.transaction.bind(fixture.db);
  let started = false;
  fixture.db.transaction = (name, mode) => {
    const tx = transaction(name, mode);
    if (mode === undefined && !started) {
      started = true; a.setState({ replies: repliesOf([saved, active]), editingQueued: "active" });
      a.beginQueuedDraft("B", "editing B", [], null);
    }
    return tx;
  };
  const stop = await a.watchDraft("other-editor");
  expect(a.getState().editingQueued).toBe("active");
  expect(a.getDraft("A").text).toBe("before A");
  expect(a.getDraft("B").text).toBe("editing B");
  expect(queuedOf(a.getState()).map(q => q.id)).toEqual(["saved", "active"]); stop();
});

it("R8: reading the open chat before recovery does not make it oldest", async () => {
  const d = await fresh(); d.getDraft("X");
  const saved = Array.from({ length: 31 }, (_, i) => ({ key: `s${i}`, draft: { text: `t${i}`, images: [], sendId: null } }));
  saved.push({ key: "X", draft: { text: "X newest", images: [], sendId: null } });
  d.restoreDrafts(saved);
  d.replaceDraft("Z", { text: "new words" });
  expect(d.savedDrafts().map(s => s.key)).toEqual([...Array.from({ length: 30 }, (_, i) => `s${i + 1}`), "X", "Z"]);
});

it("X17b: memory typed during recovery survives the next bounded save of 32 slots", async () => {
  const fixture = draftDatabase(), a = await fresh();
  const slots = Array.from({ length: 32 }, (_, i) => ({ key: `saved-${i}`, draft: { text: `words ${i}`, images: [], sendId: null } }));
  fixture.records.set(JSON.stringify("full"), { draft: "words 31", images: [], threadId: "saved-31", editing: null, queued: [], slots });
  a.setState({ threadId: "typed" });
  const transaction = fixture.db.transaction.bind(fixture.db);
  let typed = false;
  fixture.db.transaction = (name, mode) => {
    const tx = transaction(name, mode);
    if (mode === undefined && !typed) { typed = true; a.editDraft("typed during recovery"); }
    return tx;
  };
  const stop = await a.watchDraft("full");
  // the next save, whatever brings it: here an edit of a waiting message opened and closed
  a.setState({ editingQueued: "q" }); a.setState({ editingQueued: null }); await drain(fixture); stop();
  const b = await fresh(), resume = await b.watchDraft("full");
  expect(b.getDraft("typed").text).toBe("typed during recovery");
  expect(b.savedDrafts().map(slot => slot.key)).toEqual([...Array.from({ length: 31 }, (_, i) => `saved-${i + 1}`), "typed"]);
  resume();
});

it.each([true, false])("X19: main's single-draft format migrates into its own slot (editing: %s)", async editing => {
  const fixture = draftDatabase(), a = await fresh();
  const queued = editing ? [{ id: "q", messageId: "copy-id", threadId: "A", text: "queued words", at: 1 }] : [];
  fixture.records.set(JSON.stringify("upgrade"), { format: 2, attachmentsRevision: "old", draft: "saved words", queued, editing: editing ? "q" : null, sendId: "copy-id", sendThreadId: "A" });
  fixture.records.set(JSON.stringify(["upgrade", "attachments"]), { images: ["saved image"], queued: editing ? { q: ["queued image"] } : {} });
  a.setState({ threadId: "B" });
  const transaction = fixture.db.transaction.bind(fixture.db);
  fixture.db.transaction = (name, mode) => { const tx = transaction(name, mode); if (mode === undefined) a.setState({ threadId: "A" }); return tx; };
  const stop = await a.watchDraft("upgrade");
  expect(a.getDraft("A")).toMatchObject({ text: "saved words", images: ["saved image"], sendId: "copy-id" });
  expect(a.getDraft("B").text).toBe("");
  expect(a.getState().editingQueued).toBe(editing ? "q" : null);
  expect(a.getDraft("A").beforeEdit).toEqual(editing ? { text: "", images: [], sendId: null } : undefined);
  // the old saved message is owed to the server, on hold, with its image; the server shows its row once it has it
  const { oldQueueOwed } = await import("./chat.ts");
  if (editing) expect(oldQueueOwed()).toMatchObject([{ id: "q", images: ["queued image"] }]);
  else expect(oldQueueOwed()).toEqual([]);
  expect(queuedOf(a.getState())).toEqual([]);
  stop();
});
