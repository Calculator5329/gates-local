import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { methodSamples } from "@gates-local/contracts/testing";
import { installBrowser, tick, until } from "../../test/harness.ts";
import { queuedOf } from "../../test/queue.ts";

// A Library question, pressed in Settings, over a new chat the person has half written:
// the real session, draft store and fake server; only the composer's focus is faked.
vi.mock("./focus.ts", () => ({ focusComposer: () => {} }));

let browser: ReturnType<typeof installBrowser>;
let store: typeof import("../lib/store/store.ts");
let drafts: typeof import("../lib/store/drafts.ts");
let session: typeof import("../lib/session/index.ts");
let starter: typeof import("./starter.ts");
let disconnect: () => void;
const PICTURE = "data:image/png;base64,AAAA";
const QUESTION = "In Chinook: Which artist has the most albums?";
beforeEach(async () => {
  vi.resetModules(); browser = installBrowser();
  store = await import("../lib/store/store.ts"); drafts = await import("../lib/store/drafts.ts"); session = await import("../lib/session/index.ts"); starter = await import("./starter.ts");
  disconnect = session.connect();
  await until(() => store.getState().conn.kind === "open" && store.getState().models !== undefined, 2000, "connected");
  session.newThread();
  drafts.replaceDraft(null, { text: "my half-written question", images: [PICTURE] });
  session.openSettings("library");
  await until(() => store.getState().view === "settings", 2000, "in Settings");
});
afterEach(async () => { disconnect(); browser.server.accepting = false; for (const socket of browser.server.sockets) socket.close(); await tick(); vi.unstubAllGlobals(); });

it.each([
  [{ pasting: 1 }, "paste"],
  [{ models: undefined }, "model"],
  [{ runtime: undefined }, "ready"],
] as const)("says why the Library question did not send with %j", async (state, reason) => {
  session.newThread();
  store.setState(state);
  await session.send(QUESTION, { keepDraft: true });
  expect(store.getState().notice).toContain(reason);
  expect(browser.server.calls("threads.create")).toHaveLength(0);
  expect(drafts.getDraft(null).text).toBe("my half-written question");
});

it("a second starter pressed while another is being checked says why it did not go", async () => {
  const waiting = browser.server.hold("turns.blocking");
  starter.askWith(QUESTION);
  const request = await waiting;
  await session.send("Another question", { keepDraft: true });
  expect(store.getState().notice).toContain("another question");
  request.respond([]);
  await until(() => browser.server.calls("turn.start").length === 1, 2000, "first question sent");
});

it("typing while the stop warning is open leaves the Library question available", async () => {
  const waiting = browser.server.hold("turns.blocking");
  starter.askWith(QUESTION);
  (await waiting).respond([{ threadId: "B", title: "Other chat", model: "gemma3:4b", turnId: "other" }]);
  await until(() => store.getState().stopAsk !== null, 2000, "warning");
  drafts.editDraft("another thought");
  expect(store.getState().stopAsk?.content).toBe(QUESTION);
});

it("the person's Send can start its own chat while the Library question's chat is being created", async () => {
  drafts.replaceDraft(null, { images: [] });
  const waiting = browser.server.hold("threads.create");
  starter.askWith(QUESTION);
  const request = await waiting;
  await session.send("my half-written question");
  expect(browser.server.calls("threads.create")).toHaveLength(2);
  request.respond({ id: "Q", title: QUESTION, createdAt: 1, updatedAt: 1 });
  await until(() => browser.server.calls("turn.start").length === 2, 2000, "both questions sent");
});

it("sends the question alone to a new chat and leaves the person's waiting words and picture as they were", async () => {
  starter.askWith(QUESTION);
  await until(() => browser.server.calls("turn.start").length === 1, 2000, "the turn start");
  const sent = browser.server.calls("turn.start")[0]!.params as { content: string; images?: unknown };
  expect(sent.content).toBe(QUESTION);
  expect(sent.images).toBeUndefined();
  const thread = store.getState().threadId;
  expect(store.getState().view).toBe("thread");
  expect(thread).not.toBeNull();
  expect(drafts.getDraft(thread).text).toBe("");
  expect(drafts.getDraft(null)).toMatchObject({ text: "my half-written question", images: [PICTURE] });
  session.newThread();
  expect(drafts.getDraft()).toMatchObject({ text: "my half-written question", images: [PICTURE] });
});

it("a question that waits for the runtime queues alone in its new chat and leaves the draft too", async () => {
  // the server holds the queue, so it is the server's runtime that is still being set up
  browser.server.push("runtime.changed", { ...methodSamples["runtime.status"].result, state: "installing" });
  await until(() => store.getState().runtime?.state === "installing", 2000, "setup");
  starter.askWith(QUESTION);
  await until(() => queuedOf(store.getState()).length === 1, 2000, "queued");
  const thread = store.getState().threadId;
  expect(queuedOf(store.getState())[0]).toMatchObject({ threadId: thread, text: QUESTION });
  expect(queuedOf(store.getState())[0]?.images ?? [], "none of the draft's pictures").toEqual([]);
  expect(drafts.getDraft(thread).text).toBe("");
  expect(drafts.getDraft(null)).toMatchObject({ text: "my half-written question", images: [PICTURE] });
});

it("a refused send leaves the person in the new chat, with the reason and their own draft", async () => {
  const creating = browser.server.hold("threads.create");
  starter.askWith(QUESTION);
  (await creating).fail("internal", "down");
  await until(() => store.getState().notice !== null, 2000, "a notice");
  expect(store.getState().view).toBe("new");
  // The question is not in the composer, so the reason does not say it is; it is still on its button in Settings, Library.
  expect(store.getState().notice).toBe("The message didn't send. Gates Local isn't answering.");
  expect(browser.server.calls("turn.start")).toHaveLength(0);
  expect(drafts.getDraft(null)).toMatchObject({ text: "my half-written question", images: [PICTURE] });
});
