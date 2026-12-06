// Settings › Runtime › Model files mounted for real (react-dom on the fake DOM). The count of files
// found is only said once a read of the models after the last save has landed; until then the row
// says it is looking. Opening the row and coming back to the window each ask for a fresh read.
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { FakeDocument, FakeElement, FakeIFrame, type FakeNode } from "../../test/fake-dom.ts";

const calls = vi.hoisted(() => ({
  update: [] as ((error: string | null) => void)[],
  refresh: [] as (() => void)[],
}));
vi.mock("../lib/session/index.ts", async (original) => ({
  ...await original<typeof import("../lib/session/index.ts")>(),
  updateSettings: () => new Promise<string | null>((r) => calls.update.push(r)),
  refreshModels: () => new Promise<void>((r) => calls.refresh.push(r)),
  folderDialog: () => undefined,
}));

const doc = new FakeDocument();
const listeners = new Map<string, ((e: unknown) => void)[]>();
const win = {
  document: doc, HTMLIFrameElement: FakeIFrame,
  addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
  removeEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn)),
};
let root: Root;
let store: typeof import("../lib/store/store.ts");
let ModelFiles: typeof import("./ModelFiles.tsx")["ModelFiles"];

beforeAll(async () => {
  doc.defaultView = win;
  Object.assign(doc, { addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const { createRoot } = await import("react-dom/client");
  store = await import("../lib/store/store.ts");
  ({ ModelFiles } = await import("./ModelFiles.tsx"));
  root = createRoot(doc.body.appendChild(doc.createElement("div")) as unknown as Element);
});
afterAll(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });
beforeEach(() => { calls.update = []; calls.refresh = []; });

const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const find = (pred: (el: FakeElement) => boolean, from: FakeNode = doc.body): FakeElement | null => {
  for (const c of from.childNodes) if (c instanceof FakeElement) { if (pred(c)) return c; const got = find(pred, c); if (got) return got; }
  return null;
};
const props = (el: FakeElement | null): Record<string, (e: unknown) => void> => {
  const key = el === null ? undefined : Object.keys(el).find((k) => k.startsWith("__reactProps$"));
  return key === undefined ? {} : (el as unknown as Record<string, Record<string, (e: unknown) => void>>)[key]!;
};
const file = { name: "tiny-chat-Q4_K_M.gguf", digest: "f", sizeBytes: 1, modifiedAt: "", capabilities: ["completion"], runtime: "llama-server" };

async function mount(settings: { modelFilesFolder?: string } = { modelFilesFolder: "/models" }) {
  store.setState({
    conn: { kind: "open" }, unavailable: {}, models: [] as never,
    settings: settings as never,
    runtime: { state: "missing", owner: "none", baseUrl: "http://127.0.0.1:9", modelFiles: true } as never,
  });
  act(() => root.render(createElement(ModelFiles)));
  await settle();
}

it("after a path is saved the row says it is looking until the next read of the models lands, never that none were found", async () => {
  await mount();
  const input = find((el) => el.getAttribute("data-testid") === "settings.runtime.llama-server");
  await act(async () => { props(input)["onChange"]!({ target: { value: "/bin/llama-server" } }); });
  await act(async () => { props(input)["onBlur"]!({}); });
  await settle();
  expect(doc.body.textContent).toContain("Looking for GGUF files");
  expect(doc.body.textContent).not.toContain("No GGUF files found");
  await act(async () => { calls.update.shift()?.(null); });
  await settle();
  expect(doc.body.textContent).toContain("Looking for GGUF files");
  act(() => store.setState({ models: [file] as never }));
  expect(doc.body.textContent).toContain("1 GGUF file found");
  act(() => root.render(null));
});

it("an empty folder says none were found and promises nothing about files that are not there", async () => {
  await mount();
  expect(doc.body.textContent).toContain("No GGUF files found.");
  expect(doc.body.textContent).not.toContain("They run with or without Ollama");
  act(() => root.render(null));
});

it("opening the row and coming back to the window each ask for a fresh read of the models", async () => {
  await mount();
  expect(calls.refresh).toHaveLength(1);
  await act(async () => { for (const fn of listeners.get("focus") ?? []) fn({}); });
  expect(calls.refresh).toHaveLength(2);
  act(() => root.render(null));
});

it("with no folder set, opening Settings and coming back to the window read nothing", async () => {
  await mount({});
  await act(async () => { for (const fn of listeners.get("focus") ?? []) fn({}); });
  expect(calls.refresh).toHaveLength(0);
  act(() => root.render(null));
});
