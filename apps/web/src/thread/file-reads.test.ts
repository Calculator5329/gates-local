import { act, createElement, Fragment } from "react";
import type { Root } from "react-dom/client";
import type { FileRef, ToolStep } from "@gates-local/contracts";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { FakeDocument, FakeElement, FakeIFrame } from "../../test/fake-dom.ts";
import type { LiveTurn } from "../lib/store/store.ts";

vi.mock("../lib/session/index.ts", () => ({ fileUrl: (origin: string, _token: string | null, at: string) => `${origin}/files/${at}` }));

const doc = new FakeDocument();
const asked: { url: string; answer: (status: number) => void }[] = [];
let root: Root;
let store: typeof import("../lib/store/store.ts");
let FileCard: typeof import("./FileCard.tsx")["FileCard"];

// the server's answer to each file request, held until the test gives it
const fetchFile = (url: string) => new Promise<Response>((answer) => {
  asked.push({ url, answer: (status) => answer(new Response(status === 200 ? new Uint8Array([1, 2, 3]) : null, { status })) });
});

beforeAll(async () => {
  const win = { document: doc, HTMLIFrameElement: FakeIFrame, addEventListener() {}, removeEventListener() {} };
  doc.defaultView = win;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("fetch", fetchFile);
  const { createRoot } = await import("react-dom/client");
  store = await import("../lib/store/store.ts");
  ({ FileCard } = await import("./FileCard.tsx"));
  root = createRoot(doc.body.appendChild(doc.createElement("div")) as unknown as Element);
});
afterAll(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });
afterEach(() => {
  act(() => root.render(null));
  asked.length = 0;
  store.setState({ turns: {} });
});

const picture = (name: string): FileRef => ({ path: name, bytes: 3, kind: "image" });
const step = (state: ToolStep["state"], n: number): ToolStep => ({ callId: `c${n}`, name: "shell", state, summary: "Ran a command" });

/** The thread's running reply with these steps; `undefined` is no reply running. */
function reply(steps: readonly ToolStep[] | undefined) {
  const turns: Record<string, LiveTurn> = steps === undefined ? {} : { thread: { threadId: "thread", turnId: "turn", model: "m", startedAt: 1, thinking: "", text: "", tools: steps } };
  act(() => store.setState({ turns }));
}

function draw(...names: string[]) {
  act(() => root.render(createElement(Fragment, null, ...names.map((name) => createElement(FileCard, { key: name, file: picture(name), threadId: "thread", origin: "http://server", token: null })))));
}

it("two boxes ask for their files at once, not one after the other", async () => {
  reply([step("done", 1)]);
  draw("a.png", "b.png");
  await vi.waitFor(() => expect(asked.map((a) => a.url)).toEqual(["http://server/files/workspaces/thread/a.png", "http://server/files/workspaces/thread/b.png"]));
});

it("a busy answer while a call runs leaves the box quiet, and that call's finished step draws it with the reply still running", async () => {
  reply([step("done", 1), step("running", 2)]);
  draw("shot.png");
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  await act(async () => { asked[0]?.answer(409); });
  expect(doc.body.querySelector(".fp-none")).toBeNull();
  expect(doc.body.querySelector("img")).toBeNull();
  reply([step("done", 1), step("done", 2)]);
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await act(async () => { asked[1]?.answer(200); });
  await vi.waitFor(() => expect(doc.body.querySelector("img")).not.toBeNull());
  expect(doc.body.querySelector(".fp-none")).toBeNull();
});

it("a file that is gone says it could not be opened", async () => {
  reply(undefined);
  draw("gone.png");
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  await act(async () => { asked[0]?.answer(404); });
  await vi.waitFor(() => expect(doc.body.querySelector(".fp-none")?.textContent).toContain("could not be opened"));
});
