/// <reference lib="dom" />
// The space between one turn and the next, read off the screen for each way a reply can end:
// done, stopped by Stop, and stopped to make way for another model, with its note under it.
// The two spacing rules live in styles.css (`--turn-gap`, `.turn.noted`); a note is read twice,
// under the reply that was live when it ended and under the same reply read back from disk.
import type { Page } from "@playwright/test";
import { createClient } from "@gates-local/contracts";
import { SERVER_PORT, TOKEN, appUrl } from "./env.ts";
import { expect, sendMessage, test, waitReady } from "./fixtures.ts";
import { INSTALLED, configure, finished, start, state } from "./threads-support.ts";
import { settled } from "./waits.ts";

test.use({ installed: INSTALLED });

const DONE = "Answer this one whole";
const STOPPED = "Stop this one";
const GAVE_WAY = "Give way to another model";
const AFTER = "Answer after the note";
const HELD = 40;

/** Each pair of neighbours in the chat and the pixels from the end of one box to the start of the next. */
const gaps = (page: Page) => page.locator(".col").evaluate((col) => {
  const rows = [...col.querySelectorAll(":scope > .turn, :scope > .stop-note")];
  const kinds = rows.map((el, i) => el.matches(".stop-note") ? "note" : el.matches(".turn.u") ? "sent" : el.matches(".done") ? "done" : rows[i + 1]?.matches(".stop-note") ? "gave way" : "stopped");
  return rows.slice(1).map((el, i) => `${kinds[i]} > ${kinds[i + 1]}: ${Math.round(el.getBoundingClientRect().top - rows[i]!.getBoundingClientRect().bottom)}`);
});

const pairs = (gap: { sent: number; done: number; stopped: number }) => [
  `sent > done: ${gap.sent}`, `done > sent: ${gap.done}`,
  `sent > stopped: ${gap.sent}`, `stopped > sent: ${gap.stopped}`,
  `sent > gave way: ${gap.sent}`, "gave way > note: -12", "note > sent: 0",
  `sent > done: ${gap.sent}`,
];

/** Another chat's message on a model that needs the memory, sent past the window, so the window stays on its own live reply. */
async function anotherModelTakesOver(): Promise<void> {
  const client = createClient(new WebSocket(`ws://127.0.0.1:${SERVER_PORT}/?token=${TOKEN}`));
  try {
    await client.negotiate();
    const { id } = await client.call("threads.create", { title: "The other chat" });
    await client.call("reply.send", { id: "takes-over", threadId: id, messageId: "takes-over", text: "On the other model", model: "qwen3.5:9b", numCtx: 32768, consent: { kind: "standing" } });
  } finally { client.close(); }
}

/** The held reply has sent every word it will send before it is let go. */
const allSent = (prompt: string) => expect.poll(async () => (await state()).turns.findLast((t) => t.prompt === prompt)?.tokens).toBe(HELD);

// Guards the settled spacing (F40): one gap after every turn, and a note that sits on the reply it explains.
test("turns keep their gaps, and a stop note sits on its reply while the last words still appear and after a reload", async ({ page, open, browser }) => {
  test.info().annotations.push({ type: "budget", description: "Four turns ended four ways, a second model loaded over the first, a reload and a phone." });
  await page.clock.install();
  await open(); await waitReady(page);
  await configure({ burstTokens: 20, prompts: { [STOPPED]: { holdAfterTokens: HELD }, [GAVE_WAY]: { holdAfterTokens: HELD } } });
  await start(page, DONE, "gemma4:12b");
  await finished(page, DONE);
  await sendMessage(page, STOPPED);
  await allSent(STOPPED);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.locator(".turn.a.interrupted")).toHaveCount(1);

  const note = page.locator(".stop-note");
  await test.step("the note under a live reply whose last words are still appearing", async () => {
    // every word has come while the page's clock stands still; then it moves a frame at a time
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await sendMessage(page, GAVE_WAY);
    await allSent(GAVE_WAY);
    const live = page.locator(".turn.a").last();
    const words = () => live.evaluate((el: HTMLElement) => ({ received: Number(el.dataset["received"]), revealed: Number(el.dataset["revealed"]) }));
    await expect.poll(async () => { await page.clock.runFor(16); return (await words()).revealed; }, { message: "a few frames show the first words" }).toBeGreaterThan(0);
    await anotherModelTakesOver();
    await expect(note).toHaveText("Stopped so Qwen 3.5 9B could load.");
    const { received, revealed } = await words();
    expect(revealed, "some words are on screen").toBeGreaterThan(0);
    expect(revealed, "and the last are still to appear").toBeLessThan(received);
    expect((await gaps(page)).at(-1)).toBe("gave way > note: -12");
    await page.clock.resume();
    await expect.poll(async () => { const w = await words(); return w.received - w.revealed; }).toBe(0);
    expect((await gaps(page)).at(-1), "every word shown").toBe("gave way > note: -12");
  });

  await page.reload(); await waitReady(page);
  await expect(note).toBeVisible();
  await sendMessage(page, AFTER);
  await finished(page, AFTER, 2);
  await settled(page);
  expect(await gaps(page), "a wide window").toEqual(pairs({ sent: 32, done: 12, stopped: 44 }));

  const hash = new URL(page.url()).hash;
  const touch = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "dark" });
  try {
    const phone = await touch.newPage();
    await phone.addInitScript(() => localStorage.setItem("gates-local.first-run-done", "1"));
    await phone.goto(appUrl(hash));
    await waitReady(phone);
    await expect(phone.locator(".turn.a.done")).toHaveCount(2);
    await settled(phone);
    // a finger's action rows are taller, so a message gives its row some of the gap; every reply has the same one
    expect(await gaps(phone), "390 wide, by touch").toEqual(pairs({ sent: 12, done: 24, stopped: 24 }));
  } finally { await touch.close(); }
});
