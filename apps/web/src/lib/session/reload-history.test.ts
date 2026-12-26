// A reload while a reply is on its way: rows the reply brings before the window has read the chat
// are not the chat, so its history is still read, whichever of them comes first.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Message, ReplyChange } from "@gates-local/contracts";
import { methodSamples } from "@gates-local/contracts/testing";
import { type Browser, installBrowser, tick, until } from "../../../test/harness.ts";

const CHAT = "t1";
const history: Message[] = Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, threadId: CHAT, role: i % 2 ? "assistant" : "user", content: `message ${i}`, createdAt: i }));
const question: Message = { id: "question", threadId: CHAT, role: "user", content: "One more?", createdAt: 20 };
const answer: Message = { id: "answer", threadId: CHAT, role: "assistant", content: "The answer", createdAt: 21 };
const thread = { ...methodSamples["threads.create"].result, id: CHAT };
const running = { id: "reply", threadId: CHAT, questionId: question.id, model: "qwen3.5:9b", startedAt: 20, workMs: 0, toolMs: 0, try: 1, spans: [], callsAt: {} };

const asked: ReplyChange = { kind: "is", reply: { ...running, rev: 2, stage: "writing" }, saved: [question], chatNumber: 1 };
const done: ReplyChange = { kind: "is", reply: { id: "reply", threadId: CHAT, rev: 3, stage: "done", at: 21, questionId: question.id, replyId: answer.id }, saved: [answer], chatNumber: 2 };

let browser: Browser;
let session: typeof import("./index.ts");
let store: typeof import("../store/store.ts");
let disconnect: (() => void) | undefined;
let saved: Message[];

beforeEach(async () => {
  browser = installBrowser();
  saved = history;
  browser.server.answer("threads.list", () => [thread]);
  browser.server.answer("threads.get", () => ({ thread, messages: saved }));
  browser.server.answer("reply.list", () => [{ reply: { id: "reply", threadId: CHAT, rev: 1, messageId: question.id, text: question.content, at: 20, stage: "starting", attempt: 1, startedAt: 20 } }]);
  vi.resetModules();
  session = await import("./index.ts");
  store = await import("../store/store.ts");
});

afterEach(async () => {
  disconnect?.();
  browser.server.accepting = false;
  for (const socket of browser.server.sockets) socket.close();
  await tick();
  vi.unstubAllGlobals();
});

const shown = () => store.getState().messages[CHAT]?.map((m) => m.id);
const written = (change: ReplyChange, row: Message) => {
  saved = [...saved, row];
  browser.server.chatWritten(CHAT);
  browser.server.push("reply.changed", change);
};

/** The page is back on the chat and has read the list of replies; its later reads are still out, the chat's among them. */
async function reloadedUpToTheList(): Promise<() => void> {
  const later = browser.server.hold("threads.get");
  store.setState({ view: "thread", threadId: CHAT });
  disconnect = session.connect();
  const held = await later;
  expect(store.getState().turns[CHAT]?.turnId, "the list of replies is read").toBe("reply");
  expect(shown(), "the chat has not arrived").toBeUndefined();
  return () => held.respond({ thread, messages: saved });
}

it("the open chat arrives while the GPU status is still outstanding", async () => {
  const slow = browser.server.hold("gpu.status");
  store.setState({ view: "thread", threadId: CHAT });
  disconnect = session.connect();
  const gpu = await slow;
  try {
    await until(() => shown()?.length === history.length, 1000, "history while the GPU is busy");
    expect(shown()).toEqual(history.map(m => m.id));
    expect(browser.server.calls("threads.get")).toHaveLength(1);
  } finally { gpu.respond(methodSamples["gpu.status"].result); }
});

it.each([
  ["the question is saved", () => { written(asked, question); }, ["question"]],
  ["the question is saved and the reply ends", () => { written(asked, question); written(done, answer); }, ["question", "answer"]],
] as const)("when %s between the list of replies and the read of the chat, the whole chat still shows", async (_what, between, rows) => {
  const goOn = await reloadedUpToTheList();
  between();
  await tick();
  goOn();
  // why: a wait that runs out falls through, so the failure below names the rows that are missing
  await until(() => shown()?.length === history.length + rows.length, 1000, "the chat's history").catch(() => undefined);
  expect(shown()).toEqual([...history.map((m) => m.id), ...rows]);
});

it("a chat not read yet says nothing of what comes before its rows, and says how much once it is read", async () => {
  const goOn = await reloadedUpToTheList();
  written(asked, question);
  await tick();
  expect(session.earlierOf(CHAT)).toBeUndefined();
  goOn();
  await until(() => session.earlierOf(CHAT) !== undefined, 1000, "the chat read");
  expect(session.earlierOf(CHAT)).toBe(0);
});
