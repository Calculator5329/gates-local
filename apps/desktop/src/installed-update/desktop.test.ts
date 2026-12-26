// What a start shows and does when the update it takes over cannot carry on
// (a data folder that takes no write): a page that says why, and while the
// update has moved nothing, a way into the app. Electron and the program's
// launch are faked; the transaction, the lock and the folder are real.
import { chmodSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STARTUP_TOKEN_ENV } from "@gates-local/update/startup";
import * as words from "@gates-local/update/installed/words";
import { routeInstalled } from "./desktop.ts";
import { decideLaunch } from "./launch-kinds.ts";
import { launchFacts } from "./routing.ts";
import type { StopPoint } from "./stop-points.ts";
import { attempt, newLog, removeWorlds, World } from "./watch-fixture.ts";
import { beginUpdate, runWatcher } from "./watch.ts";

type Navigate = (event: { preventDefault(): void }, url: string) => void;
const fake = vi.hoisted(() => ({
  pages: [] as { html: string; go: (url: string) => void; closed: boolean }[],
  spawned: [] as { program: string; args: readonly string[] }[],
  exit: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { getPath: () => "/nowhere", setPath: vi.fn(), on: vi.fn(), quit: vi.fn(), exit: fake.exit, whenReady: () => Promise.resolve(), requestSingleInstanceLock: () => true, releaseSingleInstanceLock: vi.fn() },
  BrowserWindow: class {
    #navigate: Navigate = () => undefined;
    #closed = () => undefined as void;
    #page = { html: "", go: (url: string) => this.#navigate({ preventDefault: () => undefined }, url), closed: false };
    webContents = { setWindowOpenHandler: vi.fn(), on: (name: string, fn: Navigate) => { if (name === "will-navigate") this.#navigate = fn; } };
    on = (name: string, fn: () => void) => { if (name === "closed") this.#closed = fn; };
    loadURL = async (url: string) => { this.#page.html = decodeURIComponent(url); fake.pages.push(this.#page); };
    close = () => { this.#page.closed = true; this.#closed(); };
  },
  Menu: { setApplicationMenu: vi.fn() },
  shell: { openExternal: vi.fn() },
}));
vi.mock("node:child_process", async (original) => ({
  ...await original<typeof import("node:child_process")>(),
  spawn: (program: string, args: readonly string[]) => { fake.spawned.push({ program, args }); return { pid: 4242, on: vi.fn(), unref: vi.fn() }; },
}));

const root = process.getuid?.() === 0;
let locked: string | null = null;
beforeEach(() => { vi.stubEnv(STARTUP_TOKEN_ENV, ""); });
afterEach(() => {
  if (locked !== null) chmodSync(locked, 0o700);
  locked = null;
  fake.pages.length = 0;
  fake.spawned.length = 0;
  fake.exit.mockClear();
  vi.unstubAllEnvs();
  removeWorlds();
});

/** An update cut off at `point`, then its folder stops taking writes and the person starts the app. */
async function startAfter(w: World, point: StopPoint) {
  const fx = w.effects(newLog(), point);
  beginUpdate(w.approval, { spawnWatcher: () => undefined, fs: fx.fs, earlierFailure: false });
  expect(await attempt(() => runWatcher(w.file, fx))).toEqual({ outcome: "crashed", point });
  locked = path.dirname(w.file);
  chmodSync(locked, 0o500);
  const start = vi.fn();
  routeInstalled({ copy: w.approval.copy, testBuild: false, trustedKeys: w.trustedKeys, releasePage: "https://example.test/latest", window: () => ({}), background: false }, start);
  await vi.waitFor(() => expect(fake.pages, "no page, and no app").toHaveLength(1));
  expect(start).not.toHaveBeenCalled();
  return { page: fake.pages[0]!, cause: { kind: "permission", path: locked } as const };
}

it.skipIf(root)("an update that cannot carry on before it moved anything says why, and its button opens the app as it is", async () => {
  const w = new World();
  const { page, cause } = await startAfter(w, "W1.before");
  expect(page.html).toContain(words.updateHalted(cause).text);
  page.go("gates-local-update:continue");
  expect(fake.spawned).toEqual([{ program: w.program, args: [expect.stringMatching(/^--/)] }]);
  expect(page.closed).toBe(true);
  expect(fake.exit).toHaveBeenCalled();
  // What that launch decides: the app, with the update's record left for a start that can write.
  expect(decideLaunch(launchFacts(w.approval.copy, [w.program, ...fake.spawned[0]!.args], {}))).toEqual({ kind: "ordinary" });
  expect(w.transaction()).toMatchObject({ intent: "approved" });
});

it.skipIf(root)("an update that cannot carry on with the chats set aside says why and offers no start", async () => {
  const { page, cause } = await startAfter(new World({ newAcks: false }), "B2a.after");
  expect(page.html).toContain(words.updatePaused(cause).text);
  expect(page.html).not.toContain("gates-local-update:continue");
  expect(fake.spawned).toEqual([]);
});
