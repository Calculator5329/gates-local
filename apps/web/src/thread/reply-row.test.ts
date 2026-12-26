import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import type { Message, ReplyTimes } from "@gates-local/contracts";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { LiveTurn } from "../lib/store/store.ts";
import { FakeDocument, FakeElement, FakeIFrame } from "../../test/fake-dom.ts";

vi.mock("../lib/session/index.ts", () => ({ cancelImage: vi.fn(), retryImage: vi.fn(), reloadThread: vi.fn(), retry: vi.fn(), fileUrl: vi.fn(), loadEarlier: vi.fn(async () => false), earlierOf: () => 0, onEarlier: () => () => undefined }));

const doc = new FakeDocument();
const glRows: { renders: Record<string, number> } = { renders: {} };
let root: Root;
let store: typeof import("../lib/store/store.ts");

const media = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

beforeAll(async () => {
  const win = { document: doc, HTMLIFrameElement: FakeIFrame, matchMedia: media, requestIdleCallback: () => 0, cancelIdleCallback() {}, addEventListener() {}, removeEventListener() {}, glRows };
  doc.defaultView = win;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", media);
  vi.stubGlobal("requestIdleCallback", () => 0);
  vi.stubGlobal("cancelIdleCallback", () => {});
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("HTMLElement", FakeElement);
  const { createRoot } = await import("react-dom/client");
  store = await import("../lib/store/store.ts");
  root = createRoot(doc.body.appendChild(doc.createElement("div")) as unknown as Element);
});
afterAll(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
beforeEach(() => {
  act(() => root.render(createElement("div")));
  act(() => store.setState({ messages: {}, turns: {} }));
  glRows.renders = {};
});

const ask = (id: string, content = `Question ${id}`, more: Partial<Message> = {}): Message => ({ id, threadId: "T", role: "user", content, createdAt: 1, ...more });
const answer = (id: string, more: Partial<Message> = {}): Message => ({ id, threadId: "T", role: "assistant", content: `Answer ${id}`, model: "qwen3.5:9b", createdAt: 2, ...more });
const pairs = (n: number) => Array.from({ length: n }, (_, i) => [ask(`u${i}`), answer(`a${i}`)]).flat();
const failed = (message: string, code = "model-error"): ReplyTimes => ({ startedAt: 1_000, spans: [], callsAt: {}, ended: { reason: "failed", at: 3_000 }, why: { code, message } });
const live = (more: Partial<LiveTurn>): LiveTurn => ({ threadId: "T", turnId: "running", userMessageId: "u0", model: "qwen3.5:9b", startedAt: 1, thinking: "", text: "", tools: [], ...more });

async function mount(key: string) {
  const { Timeline } = await import("./Thread.tsx");
  act(() => root.render(createElement(Timeline, { threadId: "T", key })));
}

async function subscriptionsFor(messages: readonly Message[], key: string): Promise<number> {
  act(() => root.render(createElement("div")));
  act(() => store.setState({ messages: { T: messages } }));
  const before = store.listenerCount();
  await mount(key);
  return store.listenerCount() - before;
}

const failLine = (scope: string) => doc.body.querySelector(`${scope} [data-testid="chat.reply.failed"]`);
const failWords = (line: FakeElement | null) => line?.querySelector("span")?.textContent;

it("a saved reply reads nothing from the store: ten saved replies hold as many store subscriptions as one", async () => {
  const one = await subscriptionsFor(pairs(1), "one");
  const ten = await subscriptionsFor(pairs(10), "ten");
  expect(doc.body.querySelectorAll(".turn.a")).toHaveLength(10);
  expect(ten).toBe(one);
});

it("a saved reply with no picture is not drawn again when a message is added; one whose picture links read the thread is", async () => {
  const picture = answer("a0", { tools: [{ callId: "c0", name: "image", state: "done", summary: "Drew a lighthouse" }] });
  const thread = [ask("u0"), picture, ask("u1"), answer("a1"), ask("u2"), answer("a2")];
  act(() => store.setState({ messages: { T: thread } }));
  await mount("grow");
  expect([glRows.renders["a0"], glRows.renders["a1"]]).toEqual([1, 1]);
  act(() => store.setState({ messages: { T: [...thread, ask("u3")] } }));
  expect(glRows.renders["a0"], "the row that reads the thread").toBe(2);
  expect(glRows.renders["a1"], "a plain saved reply").toBe(1);
});

it("a live reply that ended because its model gave way or its runtime changed, or because its context was too small, says the server's own words, and one the person can act on says what to do", async () => {
  const cases = [
    ["preempted", "Stopped so Gemma 4 E4B could load.", "Stopped so Gemma 4 E4B could load."],
    ["runtime-changed", "Stopped when the Ollama runtime changed.", "Stopped when the Ollama runtime changed."],
    ["context-too-small", "This chat no longer fits in the model's context.", "This chat no longer fits in the model's context."],
    // Council climb-025 Q16: the unknown failure ended at "The reply didn't finish." with no next step
    // QA 2026-12-06: a dead runner is not always the model's fault, so another model is the second step, not the only one
    ["model-error", "llama runner process has terminated", "The reply didn't finish. Retry, and if it fails again, try another model."],
    ["connection-failed", "connect ECONNREFUSED 127.0.0.1:5288", "Ollama stopped answering. Retry once it's running."],
    ["model-not-found", "model 'gemma4:12b' not found", "This model isn't installed any more. Pick another in the model menu."],
  ] as const;
  for (const [code, message, words] of cases) {
    act(() => root.render(createElement("div")));
    act(() => store.setState({ messages: { T: [ask("u0")] }, turns: { T: live({ text: "Partly", end: { kind: "error", code, message } }) } }));
    await mount(code);
    const line = failLine(".turn.a");
    expect(failWords(line), code).toBe(words);
    expect(line?.getAttribute("data-tip"), code).toBeNull();
    expect(line?.getAttribute("data-why"), code).toBe(message);
  }
});

// QA 2026-12-06: a 44,000 character message filled the thread; a long one now folds after 20 lines until Show all
it("a long sent message shows its first 20 lines and Show all, which opens the rest; a short one has no button", async () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
  const wall = "x".repeat(44_000);
  act(() => store.setState({ messages: { T: [ask("u0", lines), answer("a0"), ask("u1", wall), answer("a1"), ask("u2", "Short\nquestion")] } }));
  await mount("long");
  const bubbles = doc.body.querySelectorAll(".bubble");
  const more = (i: number) => bubbles[i]?.querySelector('[data-testid="chat.user-message.show-all"]') ?? null;
  expect(bubbles[0]?.textContent).toContain("line 20");
  expect(bubbles[0]?.textContent).not.toContain("line 21");
  expect(more(0)?.textContent).toBe("Show all");
  expect(bubbles[1]?.textContent.length, "one long line folds too").toBeLessThan(2_000);
  expect(more(1)).not.toBeNull();
  expect(more(2), "a short message has no button").toBeNull();
  expect(bubbles[2]?.textContent).toBe("Short\nquestion");
  const open = more(0);
  const key = open === null ? undefined : Object.keys(open).find((k) => k.startsWith("__reactProps$"));
  const onClick = open === null || key === undefined ? undefined : (Reflect.get(open, key) as { onClick?: () => void }).onClick;
  act(() => onClick?.());
  expect(doc.body.querySelectorAll(".bubble")[0]?.textContent).toBe(lines);
});

// QA 2026-12-06: Regenerate's tip opened again over the new reply while the pointer sat still
it("Regenerate's tip stays shut after a click until the pointer moves, and a key press leaves it be", async () => {
  const moves: ((e: { clientX: number; clientY: number }) => void)[] = [];
  const spy = vi.spyOn(doc, "addEventListener").mockImplementation((...args: unknown[]) => {
    const [type, fn] = args;
    if (type === "pointermove" && typeof fn === "function") moves.push((e) => Reflect.apply(fn, undefined, [e]));
  });
  act(() => store.setState({ messages: { T: [ask("u0"), answer("a0")] } }));
  await mount("regen");
  const regen = () => doc.body.querySelector('[data-testid="chat.reply.regenerate"]');
  const press = (e: { detail: number; clientX: number; clientY: number }) => {
    const el = regen();
    const key = el === null ? undefined : Object.keys(el).find((k) => k.startsWith("__reactProps$"));
    const onClick = el === null || key === undefined ? undefined : (Reflect.get(el, key) as { onClick?: (e: unknown) => void }).onClick;
    act(() => onClick?.(e));
  };
  expect(regen()?.getAttribute("data-tip")).toBe("Regenerate");
  press({ detail: 0, clientX: 0, clientY: 0 });
  expect(regen()?.getAttribute("data-tip"), "Enter on a focused button keeps its tip").toBe("Regenerate");
  press({ detail: 1, clientX: 40, clientY: 40 });
  expect(regen()?.getAttribute("data-tip")).toBeNull();
  act(() => moves.forEach((m) => m({ clientX: 41, clientY: 40 })));
  expect(regen()?.getAttribute("data-tip"), "a hand's tremor is not a move").toBeNull();
  act(() => moves.forEach((m) => m({ clientX: 60, clientY: 40 })));
  expect(regen()?.getAttribute("data-tip")).toBe("Regenerate");
  spy.mockRestore();
});

// QA 2026-12-06: a message too long for the context offered a Retry that could only fail again
it("a message too long for the model's context gets no Retry, live or saved, and says how to fix it", async () => {
  const message = "This message is too long for this model, which keeps about 4K tokens in view. Shorten it or pick a model with more context.";
  act(() => store.setState({ messages: { T: [ask("u0")] }, turns: { T: live({ text: "", end: { kind: "error", code: "context-too-small", message } }) } }));
  await mount("live");
  const liveLine = failLine(".turn.a");
  expect(failWords(liveLine)).toBe(message);
  expect(liveLine?.querySelector('[data-testid="chat.reply.retry"]')).toBeNull();
  act(() => root.render(createElement("div")));
  act(() => store.setState({ turns: {}, messages: { T: [ask("u0", "A very long paste", { times: failed(message, "context-too-small") })] } }));
  await mount("saved");
  const saved = failLine(".stop-note.under-u");
  expect(failWords(saved)).toBe(message);
  expect(saved?.querySelector('[data-testid="chat.reply.retry"]')).toBeNull();
});

it.each(["model-not-found", "num-ctx-invalid"])("%s points to another model without offering the same Retry", async code => {
  act(() => store.setState({ messages: { T: [ask("u0")] }, turns: { T: live({ text: "", end: { kind: "error", code, message: "failed" } }) } }));
  await mount("live");
  const line = failLine(".turn.a");
  expect(failWords(line)).toContain("Pick another in the model menu.");
  expect(line?.querySelector('[data-testid="chat.reply.retry"]')).toBeNull();
  act(() => root.render(createElement("div")));
  act(() => store.setState({ turns: {}, messages: { T: [ask("u0", "Question", { times: failed("failed", code) })] } }));
  await mount("saved");
  const saved = failLine(".stop-note.under-u");
  expect(failWords(saved)).toContain("Pick another in the model menu.");
  expect(saved?.querySelector('[data-testid="chat.reply.retry"]')).toBeNull();
});

it("a saved failure says what to do from its code, as the live one did, under the reply and under its question", async () => {
  const question = ask("u0", "What guides ships?", { times: failed("connect ECONNREFUSED 127.0.0.1:5288", "connection-failed") });
  act(() => store.setState({ messages: { T: [question] } }));
  await mount("last");
  expect(failWords(failLine(".stop-note.under-u"))).toBe("Ollama stopped answering. Retry once it's running.");
  act(() => store.setState({ messages: { T: [ask("u0"), answer("a0", { content: "Half", times: failed("model 'gemma4:12b' not found", "model-not-found") })] } }));
  const line = failLine(".turn.a");
  expect(failWords(line)).toBe("This model isn't installed any more. Pick another in the model menu.");
  expect(line?.getAttribute("data-why")).toBe("model 'gemma4:12b' not found");
});

it("a question whose reply failed before its first word carries the failed reply's line: its words, the runtime's text kept off the tip, and Retry only on the last turn", async () => {
  const question = ask("u0", "What guides ships?", { times: failed("the model crashed") });
  act(() => store.setState({ messages: { T: [question] } }));
  await mount("last");
  const last = failLine(".stop-note.under-u");
  expect(failWords(last)).toBe("The reply didn't finish. Retry, and if it fails again, try another model.");
  expect(last?.getAttribute("data-tip")).toBeNull();
  expect(last?.getAttribute("data-why")).toBe("the model crashed");
  expect(last?.querySelector('[data-testid="chat.reply.retry"]')?.textContent).toBe("Retry");
  act(() => store.setState({ messages: { T: [question, ask("u1"), answer("a1")] } }));
  const earlier = failLine(".stop-note.under-u");
  // council climb-025 Q16: with no Retry here, the line ended with no next step
  expect(failWords(earlier), "no Retry here, so the line names the step there is").toBe("The reply didn't finish. Ask again below.");
  expect(earlier?.querySelector('[data-testid="chat.reply.retry"]')).toBeNull();
});

// council climb-025 Q16: "The connection dropped before this reply finished." ended there
it("a reply cut by a dropped connection says what to do: Retry once it reconnects on the last turn, ask again on an earlier one", async () => {
  const question = ask("u0", "What guides ships?", { times: failed("socket closed before reply.send answered", "closed") });
  act(() => store.setState({ messages: { T: [question] } }));
  await mount("closed-last");
  expect(failWords(failLine(".stop-note.under-u"))).toBe("The connection dropped before this reply finished. Retry once it reconnects.");
  act(() => store.setState({ messages: { T: [question, ask("u1"), answer("a1")] } }));
  expect(failWords(failLine(".stop-note.under-u"))).toBe("The connection dropped before this reply finished. Ask again below.");
});
