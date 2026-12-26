// Back over a sheet, a file preview or a page panel closes it and stays in the app, on the one
// history entry the screens share. mobile.spec.ts presses it; here the order of close and open.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Browser, installBrowser, tick } from "../../../test/harness.ts";

let browser: Browser;
let back: typeof import("./back.ts");
const settle = async () => { browser.frame(); await tick(); };

beforeEach(async () => {
  browser = installBrowser();
  vi.resetModules();
  back = await import("./back.ts");
  browser.history.onPop(() => void back.answersBack());
});
afterEach(() => vi.unstubAllGlobals());

it("Back closes what is open over the chat, and a plain close takes its entry away", async () => {
  const start = browser.history.index();
  const close = vi.fn();
  const gone = back.closedByBack(close);
  expect(browser.history.index()).toBe(start + 1);
  history.back();
  await tick();
  expect(close).toHaveBeenCalledOnce();
  gone();
  await settle();
  expect(browser.history.index(), "Back took the entry; closing takes no second one").toBe(start);

  back.closedByBack(close)();
  await settle();
  expect(browser.history.index()).toBe(start);
  expect(close, "a plain close is not a Back").toHaveBeenCalledOnce();
});

it("what opens as another closes keeps one entry, and is not closed by the other's step back", async () => {
  history.pushState(null, "");
  const start = browser.history.index();
  const first = back.closedByBack(() => undefined);
  first();
  const gone = back.closedByBack(() => undefined);
  await settle();
  expect(browser.history.index(), "swapped in one commit").toBe(start + 1);

  gone();
  browser.frame();
  // the step back is under way when the next one opens
  const third = vi.fn();
  back.closedByBack(third);
  await tick();
  expect(third).not.toHaveBeenCalled();
  expect(browser.history.index()).toBe(start + 1);
  history.back();
  await tick();
  expect(third).toHaveBeenCalledOnce();
  expect(browser.history.index()).toBe(start);
});
