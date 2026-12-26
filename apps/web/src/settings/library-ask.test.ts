// A sample's question pressed while the runtime is still being set up, when its new chat cannot be made:
// the real session, draft store and fake server; only the composer's focus is faked.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { methodSamples } from "@gates-local/contracts/testing";
import { installBrowser, tick, until } from "../../test/harness.ts";
import { queuedOf } from "../../test/queue.ts";

vi.mock("../composer/focus.ts", () => ({ focusComposer: () => {} }));

let browser: ReturnType<typeof installBrowser>;
let store: typeof import("../lib/store/store.ts");
let drafts: typeof import("../lib/store/drafts.ts");
let session: typeof import("../lib/session/index.ts");
let starter: typeof import("../composer/starter.ts");
let disconnect: () => void;
beforeEach(async () => {
  vi.resetModules(); browser = installBrowser();
  store = await import("../lib/store/store.ts"); drafts = await import("../lib/store/drafts.ts");
  session = await import("../lib/session/index.ts"); starter = await import("../composer/starter.ts");
  disconnect = session.connect();
  await until(() => store.getState().conn.kind === "open" && store.getState().models !== undefined, 2000, "connected");
});
afterEach(async () => { disconnect(); browser.server.accepting = false; for (const socket of browser.server.sockets) socket.close(); await tick(); vi.unstubAllGlobals(); });

it("a question that would have waited for the runtime says it was not sent, and leaves the person's draft", async () => {
  session.newThread();
  drafts.replaceDraft(null, { text: "my half-written question" });
  browser.server.push("runtime.changed", { ...methodSamples["runtime.status"].result, state: "installing" });
  await until(() => store.getState().runtime?.state === "installing", 2000, "setup");
  const creating = browser.server.hold("threads.create");
  starter.askWith("In Chinook: Which artist has the most albums?");
  (await creating).fail("internal", "down");
  await until(() => store.getState().notice !== null, 2000, "a notice");
  expect(store.getState().notice).toContain("didn't send");
  expect(store.getState().view).toBe("new");
  expect(queuedOf(store.getState())).toHaveLength(0);
  expect(browser.server.calls("turn.start")).toHaveLength(0);
  expect(drafts.getDraft(null).text).toBe("my half-written question");
});
