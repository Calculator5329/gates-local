// First run is for a server with nothing on it. A browser that has never opened the app (a phone,
// a new profile) on a server that already holds threads goes straight to the chat once the first
// read lands, whatever this browser's storage says.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Browser, installBrowser, tick, until } from "../../test/harness.ts";

let browser: Browser;
let disconnect: (() => void) | undefined;

beforeEach(() => {
  browser = installBrowser();
  vi.resetModules();
});

afterEach(async () => {
  disconnect?.();
  browser.server.accepting = false;
  for (const socket of browser.server.sockets) socket.close();
  await tick();
  vi.unstubAllGlobals();
});

async function boot(): Promise<typeof import("../lib/store/store.ts")> {
  const session = await import("../lib/session/index.ts");
  const store = await import("../lib/store/store.ts");
  store.setState(session.initialView(null));
  expect(store.getState().view).toBe("firstrun");
  disconnect = session.connect();
  await until(() => store.getState().hydrationSettled && store.getState().imageStatus !== undefined);
  return store;
}

it("a new browser on a server that holds threads leaves first run for the chat, and stays out next start", async () => {
  const store = await boot();
  expect(store.getState().view).toBe("new");
  const session = await import("../lib/session/index.ts");
  expect(session.initialView(null).view).toBe("new");
});

it("a server with no threads keeps first run", async () => {
  browser.server.answer("threads.list", () => []);
  const store = await boot();
  expect(store.getState().view).toBe("firstrun");
});
