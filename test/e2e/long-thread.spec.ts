/// <reference lib="dom" />
// One journey through a 2,000-message thread: it opens at its end with a
// bounded first commit, scrolling to the top mounts a slice at once, the turn
// the reader is looking at stays put while idle slices mount the rest of the
// window above it, and the page holds only that window (chat row 40) until the
// reader presses Load earlier, which adds the window before it and moves
// nothing in view. A send from the top then brings the chat to its end. A probe
// in the page samples after each slice and in the frame after it, and asks for
// no other frames, so the backfill runs at the browser's own pace.
import { expect, sendMessage, stack, test, waitReady } from "./fixtures.ts";
import { holds } from "./waits.ts";
import { configure, release } from "./threads-support.ts";
import { threadReply } from "../fake-ollama/fake-ollama.ts";

const TURNS = 2000;
test.use({ seed: TURNS });

/** Thread.tsx FIRST_TURNS, SLICE_TURNS, FILL_TURNS and WINDOW_TURNS. */
const FIRST = 40;
const SLICE = 40;
const FILL = 120;
const WINDOW = 200;

interface LongProbe {
  /** Turns in the first commit that mounted any. */
  first: number;
  /** Milliseconds from navigation to the first turns, and to every turn mounted. */
  firstAt: number;
  fullAt: number;
  /** Idle callbacks the app's backfill has run. */
  idleRuns: number;
  /** The scroll to the top: turns and idle runs just before and just after the app handled it. */
  scroll: { turns: number; idleRuns: number; turnsAfter: number; idleRunsAfter: number; moved: number } | null;
  /** Largest distance the turn in view moved from its place, sampled after each slice and in the frame after it. */
  drift: number;
  samples: number;
  /** Times the turn count grew after the scroll: the idle slices that mounted the rest. */
  steps: number;
}

declare global {
  interface Window { longProbe?: LongProbe; timerSlices?: number[] }
}

test.describe("a live answer while older messages arrive", () => {
  test.use({ seed: WINDOW + 20 });

  test("the answer keeps its words and follows the end through the fill", async ({ page, open, seededThread }) => {
    await page.addInitScript(() => {
      const idle = window.requestIdleCallback.bind(window);
      const cancel = window.cancelIdleCallback.bind(window);
      const waiting = new Map<number, () => void>();
      let next = 0;
      window.requestIdleCallback = (fn, options) => {
        waiting.set(--next, () => idle(fn, options));
        return next;
      };
      window.cancelIdleCallback = id => { if (!waiting.delete(id)) cancel(id); };
      window.addEventListener("fill-history", () => {
        window.requestIdleCallback = idle;
        window.cancelIdleCallback = cancel;
        for (const run of waiting.values()) run();
        waiting.clear();
      }, { once: true });
    });
    await open(`#thread=${seededThread ?? ""}`);
    await waitReady(page);
    const turns = page.locator(".tl .turn");
    await expect(turns).toHaveCount(FIRST);
    const prompt = "Continue the long conversation";
    await configure({ holdAfterTokens: 12 });
    await sendMessage(page, prompt);
    const reply = turns.last();
    const text = threadReply(prompt);
    const first = (text.match(/\s*\S+/g) ?? []).slice(0, 12).join("");
    await expect(reply).toHaveAttribute("data-received", String(first.length));
    await expect(turns).toHaveCount(FIRST + 2);
    await page.evaluate(() => window.dispatchEvent(new Event("fill-history")));
    await expect(turns).toHaveCount(WINDOW + 2);
    await expect(reply).toHaveAttribute("data-received", String(first.length));
    await expect(reply).toBeInViewport();
    await release(prompt);
    await expect(reply).toHaveClass(/\bdone\b/);
    await expect(reply.locator(".md")).toHaveText(text.replaceAll("\n\n", ""));
    await expect(reply).toBeInViewport();
    await expect(page.getByRole("button", { name: "Jump to latest" })).toBeHidden();
  });
});

test.describe("history without idle callbacks", () => {
  test.use({ seed: WINDOW + 20 });

  test("the timer fills the newest page at the end and Load earlier keeps its first message in place", async ({ page, open, seededThread }) => {
    await page.addInitScript(total => {
      Object.defineProperty(window, "requestIdleCallback", { value: undefined });
      const counts: number[] = [];
      window.timerSlices = counts;
      const watch = new MutationObserver(() => {
        const n = document.querySelectorAll(".tl .turn").length;
        if (n && n !== counts.at(-1)) counts.push(n);
        if (n >= total) watch.disconnect();
      });
      watch.observe(document, { childList: true, subtree: true });
    }, WINDOW);
    await open(`#thread=${seededThread ?? ""}`);
    await waitReady(page);
    const turns = page.locator(".tl .turn");
    await expect(turns).toHaveCount(WINDOW);
    expect(await page.evaluate(() => window.timerSlices)).toEqual([FIRST, FIRST + SLICE, WINDOW]);
    await expect(turns.last()).toBeInViewport();
    const first = turns.filter({ hasText: "Question 11:" });
    const earlier = page.getByTestId("chat.thread.earlier");
    await earlier.scrollIntoViewIfNeeded();
    const before = await first.evaluate(el => el.getBoundingClientRect().top);
    await earlier.click();
    await expect(turns).toHaveCount(WINDOW + 20);
    const after = await first.evaluate(el => el.getBoundingClientRect().top);
    expect(Math.abs(before - after)).toBeLessThanOrEqual(1);
  });
});

// Guards the owner's ask that long conversations open fast, at their end, and hold still, and his pick
// (chat row 40, A): the page holds a window of the latest turns, and a button loads the ones before it.
test("a 2,000-message thread opens at its end as a window, keeps the turn in view still, and loads earlier turns on a press", async ({ page, open, seededThread }) => {
  // Seeding 2,000 messages alone takes 3 to 17 s on the test machine, depending on its load; the
  // journey checks counts and positions, never speed.
  test.setTimeout(90_000);
  await page.addInitScript(({ total, timeline }) => {
    const probe: LongProbe = { first: 0, firstAt: 0, fullAt: 0, idleRuns: 0, scroll: null, drift: 0, samples: 0, steps: 0 };
    window.longProbe = probe;
    // Idle callbacks wait until the scroll below has been handled, so no slice can land between the
    // scroll and the app's handler; after that they go to the browser, which runs them at its pace.
    const idle = window.requestIdleCallback.bind(window);
    const cancelIdle = window.cancelIdleCallback.bind(window);
    const waiting = new Map<number, [IdleRequestCallback, IdleRequestOptions | undefined]>();
    let holding = true, nextHeld = 0;
    const counted = (fn: IdleRequestCallback): IdleRequestCallback => (deadline) => { probe.idleRuns++; fn(deadline); };
    window.requestIdleCallback = (fn, options) => {
      if (!holding) return idle(counted(fn), options);
      waiting.set(--nextHeld, [fn, options]);
      return nextHeld;
    };
    window.cancelIdleCallback = (id) => { if (!waiting.delete(id)) cancelIdle(id); };
    const letGo = () => {
      holding = false;
      for (const [fn, options] of waiting.values()) idle(counted(fn), options);
      waiting.clear();
    };
    const count = () => document.querySelectorAll(`${timeline} .turn`).length;
    /** Distance from the top of the timeline's view. */
    const offset = (el: Element) => el.getBoundingClientRect().top - (document.querySelector(timeline)?.getBoundingClientRect().top ?? 0);
    // The turn the reader looks at once scrolled up, and where it sat then.
    let watched: { readonly el: Element; readonly at: number } | null = null;
    let framePending = false;
    const sample = () => {
      if (watched === null) return;
      probe.samples++;
      probe.drift = Math.max(probe.drift, Math.abs(offset(watched.el) - watched.at));
    };
    // After the first commit (the app's scroll listener is attached by then), scroll to the top from
    // a task, as a key or a wheel would: a scroll set inside a frame callback lands after that frame's
    // resize observers, which still see the view stuck to the end and put it back.
    const scrollUp = () => {
      const tl = document.querySelector(timeline);
      const oldest = tl?.querySelector(".turn");
      if (tl == null || oldest == null) throw new Error("no timeline");
      // where the oldest mounted turn sits once scrolled to the top: nothing above it moves
      const expected = offset(oldest) + tl.scrollTop;
      let turns = 0, idleRuns = 0;
      // capture runs before the app's listener on the timeline, the listener below after it
      window.addEventListener("scroll", () => { turns = count(); idleRuns = probe.idleRuns; }, { capture: true, once: true });
      tl.addEventListener("scroll", () => {
        if (probe.scroll !== null) return;
        probe.scroll = { turns, idleRuns, turnsAfter: count(), idleRunsAfter: probe.idleRuns, moved: offset(oldest) - expected };
        letGo();
        // from here the reader looks at that turn while the rest mounts above it
        watched = { el: oldest, at: offset(oldest) };
      });
      tl.scrollTop = 0;
    };
    let seen = 0;
    const watch = new MutationObserver(() => {
      const n = count();
      if (n === 0) return;
      if (watched !== null && n > seen) probe.steps++;
      seen = n;
      if (probe.first === 0) {
        probe.first = n;
        probe.firstAt = performance.now();
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(scrollUp)));
      }
      // each slice is committed and corrected by now; the frame after it shows any resize it caused
      sample();
      if (watched !== null && !framePending) {
        framePending = true;
        requestAnimationFrame(() => { framePending = false; sample(); });
      }
      if (n === total) {
        probe.fullAt = performance.now();
        watch.disconnect();
      }
    });
    watch.observe(document, { childList: true, subtree: true });
  }, { total: WINDOW, timeline: ".tl" });

  // The owner's pick: the server sends a long thread a page at a time, never all of it at once.
  const gets: { before?: string; limit?: number }[] = [];
  page.on("websocket", (ws) => ws.on("framesent", ({ payload }) => {
    if (typeof payload !== "string") return;
    const frame = JSON.parse(payload) as { method?: string; params?: { before?: string; limit?: number } };
    if (frame.method === "threads.get") gets.push({ ...(frame.params?.before === undefined ? {} : { before: frame.params.before }), ...(frame.params?.limit === undefined ? {} : { limit: frame.params.limit }) });
  }));
  await open(`#thread=${seededThread ?? ""}`);
  await waitReady(page);
  const turns = page.locator(".tl .turn");
  await expect(turns).toHaveCount(WINDOW, { timeout: 45_000 });
  expect(gets, "opening the thread asks for its newest page").toEqual([{ limit: WINDOW }]);
  await expect.poll(() => page.evaluate(() => window.longProbe?.fullAt ?? 0), { message: "the probe saw every turn mount" }).toBeGreaterThan(0);
  const probe = await page.evaluate(() => window.longProbe);
  if (probe === undefined || probe.scroll === null) throw new Error(`the probe did not see the scroll: ${JSON.stringify(probe)}`);
  console.info(`LONG_THREAD ${JSON.stringify({ firstCommitTurns: probe.first, firstTurnsMs: Math.round(probe.firstAt), fullyMountedMs: Math.round(probe.fullAt), idleRuns: probe.idleRuns, samples: probe.samples, steps: probe.steps, driftPx: probe.drift, scroll: probe.scroll })}`);

  expect(probe.first, "turns in the first commit").toBeGreaterThan(0);
  expect(probe.first, "turns in the first commit").toBeLessThanOrEqual(FIRST);
  expect(probe.scroll.idleRunsAfter, "no idle slice ran during the scroll").toBe(probe.scroll.idleRuns);
  expect(probe.scroll.turnsAfter, "scrolling to the top mounted one slice at once").toBe(probe.scroll.turns + SLICE);
  expect(Math.abs(probe.scroll.moved), "the turn at the top stayed there").toBeLessThanOrEqual(1);
  expect(probe.samples, "slices watched during the backfill").toBeGreaterThan(0);
  expect(probe.drift, "the turn in view moved while older turns mounted").toBeLessThanOrEqual(1);
  // each slice renders every mounted row and lays out the column again, so the rest goes in few large slices
  expect(probe.steps, "idle slices that mounted the rest of the window").toBeLessThanOrEqual(Math.ceil((WINDOW - FIRST - SLICE) / FILL));
  await expect(turns.last()).toHaveAttribute("aria-label", /reply/i);

  // the page holds only the window: nothing more mounts by itself, idle or scrolled to the top
  const tl = page.locator(".tl");
  await tl.evaluate((n) => { n.scrollTop = 0; });
  await holds(page, 1000, () => turns.count(), WINDOW, { message: "turns on the page" });
  await expect(turns.first()).toContainText(`Question ${(TURNS - WINDOW) / 2 + 1}:`);

  // Load earlier: the window before it goes in at once, and the turn that was first stays where it is
  const earlier = page.getByTestId("chat.thread.earlier");
  // decision 5: the arrow and the number a press adds; how many there are is in the tip
  await expect(earlier).toHaveText("200");
  await expect(earlier).toHaveAttribute("data-tip", `${(TURNS - WINDOW).toLocaleString("en-US")} earlier`);
  const was = turns.filter({ hasText: `Question ${(TURNS - WINDOW) / 2 + 1}:` }).first();
  const before = await was.evaluate((n) => n.getBoundingClientRect().top);
  await earlier.click();
  await expect(turns).toHaveCount(2 * WINDOW);
  expect(gets.slice(1), "the press asked for the page before the first loaded message").toEqual([{ before: expect.any(String), limit: WINDOW }]);
  expect(Math.abs((await was.evaluate((n) => n.getBoundingClientRect().top)) - before), "the turn in view stayed where it was").toBeLessThanOrEqual(1);
  await expect(earlier).toHaveAttribute("data-tip", `${(TURNS - 2 * WINDOW).toLocaleString("en-US")} earlier`);
  await page.screenshot({ path: test.info().outputPath("row40-after-load-earlier.png") });
  await tl.evaluate((n) => { n.scrollTop = 0; });
  await page.screenshot({ path: test.info().outputPath("row40-button.png") });

  const latest = page.getByRole("button", { name: "Jump to latest" });
  await expect(latest).toBeInViewport();
  await latest.click();
  await expect(turns.last()).toBeInViewport();
  await expect(latest).toBeHidden();
  await tl.evaluate(n => { n.scrollTop = 0; });
  await expect(latest).toBeInViewport();

  // The coordinator's pick, awaiting the owner (docs/decisions.md 2026-12-07): a send from far up
  // brings the chat to its end, and the new message and its reply are in view there. The reply
  // comes with no pause between words, so the step costs well under a second.
  await stack.scenario("models", { tokenDelayMs: 0 });
  await sendMessage(page, "One more question");
  await expect(turns).toHaveCount(2 * WINDOW + 2);
  await expect(turns.nth(-2)).toContainText("One more question");
  await expect(turns.last()).toHaveClass(/\bdone\b/);
  await expect(turns.nth(-2)).toBeInViewport();
  await expect(turns.last()).toBeInViewport();
  expect(await tl.evaluate((n) => n.scrollHeight - n.scrollTop - n.clientHeight), "the view is at the end").toBeLessThan(2);
});
