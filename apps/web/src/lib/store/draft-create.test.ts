import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { methodSamples } from "@gates-local/contracts/testing";
import { installBrowser, tick, until } from "../../../test/harness.ts";
import { queuedOf } from "../../../test/queue.ts";

let browser: ReturnType<typeof installBrowser>;
let store: typeof import("./store.ts");
let drafts: typeof import("./drafts.ts");
let session: typeof import("../session/index.ts");
let disconnect: () => void;
beforeEach(async () => {
  vi.resetModules(); browser = installBrowser();
  store = await import("./store.ts"); drafts = await import("./drafts.ts"); session = await import("../session/index.ts");
  disconnect = session.connect();
  await until(() => store.getState().conn.kind === "open" && store.getState().models !== undefined, 2000, "connected");
});
afterEach(async () => { disconnect(); browser.server.accepting = false; for (const socket of browser.server.sockets) socket.close(); await tick(); vi.unstubAllGlobals(); });

it.each(["refused", "not reached", "chat deleted"])("a send that outlives its chat puts the question in New thread (%s)", async why => {
  store.setState({ threads: [{ id: "A", title: "A", createdAt: 1, updatedAt: 1 }] });
  session.openThread("A");
  drafts.replaceDraft(null, { text: "newer draft" });
  drafts.editDraft("lost words");
  const waiting = browser.server.hold("reply.send"), sent = session.send("lost words");
  const request = await waiting;
  if (why === "chat deleted") request.respond({ answer: "gone", why: "chat-deleted" });
  else {
    await session.deleteThread("A");
    if (why === "refused") request.fail("thread-not-found", "gone");
    else request.fail("closed", "disconnected");
  }
  await sent;
  expect(drafts.savedDrafts().some(slot => slot.key === "A")).toBe(false);
  expect(drafts.getDraft(null)).toMatchObject({ text: "lost words\nnewer draft", sendId: null });
  expect(store.getState().notice).toContain("New thread");
});

it.each([true, false])("overlapping first sends consume only their own drafts (first finishes first: %s)", async firstWins => {
  session.newThread();
  drafts.editDraft("first");
  const creatingA = browser.server.hold("threads.create"), sendingA = session.send("first");
  const a = await creatingA;
  drafts.editDraft(""); drafts.editDraft("second");
  const creatingB = browser.server.hold("threads.create"), sendingB = session.send("second");
  const b = await creatingB;
  const first = async () => { a.respond({ id: "N1", title: "first", createdAt: 1, updatedAt: 1 }); await sendingA; };
  const second = async () => { b.respond({ id: "N2", title: "second", createdAt: 2, updatedAt: 2 }); await sendingB; };
  if (firstWins) { await first(); await second(); } else { await second(); await first(); }
  expect(drafts.savedDrafts()).toHaveLength(0);
  expect(browser.server.calls("reply.send")).toHaveLength(2);
});

it.each([false, true])("erasing then retyping identical words leaves a new draft (queued: %s)", async queued => {
  session.newThread();
  if (queued) { browser.server.push("runtime.changed", { ...methodSamples["runtime.status"].result, state: "installing" }); await tick(); }
  drafts.editDraft("same");
  const waiting = browser.server.hold("threads.create"), sent = session.send("same");
  const request = await waiting;
  drafts.editDraft(""); drafts.editDraft("same");
  request.respond({ id: "N", title: "same", createdAt: 1, updatedAt: 1 });
  await sent;
  expect(drafts.getDraft("N").text).toBe("same");
});

it.each([false, true])("R4: newer words follow the created thread (queued: %s)", async queued => {
  session.newThread();
  if (queued) { browser.server.push("runtime.changed", { ...methodSamples["runtime.status"].result, state: "installing" }); await tick(); }
  drafts.editDraft("first");
  const creating = browser.server.hold("threads.create"), sent = session.send("first");
  const request = await creating;
  drafts.editDraft("first and another thought");
  drafts.replaceDraft(null, { images: ["new-image"], sendId: "new-copy" }, true);
  request.respond({ id: "N", title: "first", createdAt: 1, updatedAt: 1 });
  await sent;
  expect(store.getState().threadId).toBe("N");
  expect(drafts.getDraft("N")).toMatchObject({ text: "first and another thought", images: ["new-image"], sendId: "new-copy" });
  expect(drafts.getDraft(null).text).toBe("");
  session.newThread(); expect(drafts.getDraft().text).toBe("");
});

it.each([false, true])("New thread pressed while the first chat is being created leaves no second copy of the words (queued: %s)", async queued => {
  session.newThread();
  if (queued) { browser.server.push("runtime.changed", { ...methodSamples["runtime.status"].result, state: "installing" }); await tick(); }
  drafts.editDraft("only once");
  const creating = browser.server.hold("threads.create"), sent = session.send("only once");
  const request = await creating;
  session.newThread();
  request.respond({ id: "N", title: "only once", createdAt: 1, updatedAt: 1 });
  await sent;
  expect(store.getState().threadId).toBe("N");
  if (queued) expect(queuedOf(store.getState()).map(q => q.text)).toEqual(["only once"]);
  expect(drafts.getDraft("N").text).toBe("");
  expect(drafts.getDraft(null).text).toBe("");
});
