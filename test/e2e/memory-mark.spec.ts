// Settings row 28, the owner 2026-11-13 (proposal 05, he picked A): "the measure for a model is not
// what is available now its based on the ram in the card". One memory mark, the same wherever a
// model's memory shows: a bar that is the whole card, a fill for what this model takes, and the
// number ("6.6 / 16 GB"). What other programs hold is said once under the list, never per row.
import type { Locator, Page } from "@playwright/test";
import { expect, openModels, stack, test, waitReady } from "./fixtures.ts";
import { holds } from "./waits.ts";

const BLENDER_MIB = Math.round(9.7 * 1024);
/** One decimal under 10 GB, whole from 10 up, as the picture reads ("6.6 / 16 GB", "17 / 16 GB"); "~" before an estimate, as the picker writes it. */
const MARK = /^~?(\d\.\d|\d{2,}) \/ (\d+) GB$/;
/** The installed list says the need alone ("~8.6 GB", 2026-11-21): the card's size would repeat on every row. */
const BARE = /^~?(\d\.\d|\d{2,}) GB$/;

/** The mark's number, the whole it is against (from its spoken label, which always names it), and its fill as a share of its bar. */
async function readMark(mark: Locator) {
  const text = (await mark.locator(".mm-n").textContent()) ?? "";
  const need = (MARK.exec(text) ?? BARE.exec(text))?.[1];
  const whole = / of (\d+) GB/.exec((await mark.getAttribute("aria-label")) ?? "")?.[1];
  const fill = await mark.evaluate((el) => {
    const bar = el.querySelector(".mm-bar")?.getBoundingClientRect().width ?? 0;
    const f = el.querySelector(".mm-bar i")?.getBoundingClientRect().width ?? 0;
    return bar > 0 ? f / bar : -1;
  });
  return { text, need: Number(need), whole: Number(whole), fill };
}

async function expectMarks(rows: Locator, whole: number, bare = false) {
  const all = await rows.all();
  expect(all.length, "rows to check").toBeGreaterThan(0);
  for (const row of all) {
    const m = await readMark(row.locator(".mm:visible"));
    expect(m.text,`${await row.getAttribute("data-dm") ?? await row.getAttribute("data-cat")}: ${bare ? '"need GB"' : '"need / card GB"'}`).toMatch(bare ? BARE : MARK);
    expect(m.whole, "the bar is the whole card").toBe(whole);
    // the fill is the need over the card, whole when it needs more than the card has
    expect(m.fill).toBeCloseTo(Math.min(1, m.need / whole), 1);
  }
}

/** The line about other programs is said once, and under the list. */
async function saidOnceUnder(page: Page, line: Locator, list: Locator) {
  await expect(line).toHaveText("blender is using 9.7 GB of GPU memory right now.", { timeout: 15_000 });
  await expect(page.getByText(/blender/)).toHaveCount(1);
  const [l, b] = [await line.boundingBox(), await list.boundingBox()];
  expect(l && b && l.y >= b.y + b.height - 1, "the line sits under the list").toBe(true);
}

test("one memory mark on installed and offered rows, against the card, with other programs said once under the installed list", async ({ page, open }, info) => {
  await stack.scenario("models", { installed: ["qwen3.5:9b", "gemma4:12b"] });
  await open();
  await waitReady(page);
  await openModels(page);
  const installed = page.getByTestId("models.list.installed").locator(".mp-row[data-dm]");
  await expect(installed.first().locator(".mm:visible")).toHaveCount(1);
  // another program takes GPU memory once the app has seen the card at rest (fit-card.spec.ts)
  await stack.gpu(BLENDER_MIB);
  await expectMarks(installed, 16, true);
  await saidOnceUnder(page, page.locator(".mp-others"), page.getByTestId("models.list.installed"));
  await page.screenshot({ path: info.outputPath("mark-models.png"), animations: "disabled" });

  const list = page.locator(".mp");
  await expect(list.locator("[aria-busy=true]")).toHaveCount(0);
  await expectMarks(list.locator(".mp-row[data-cat]"), 16);
  await expect(list.locator(".dl-others"), "the line is not said again under the models on offer").toHaveCount(0);
  await list.locator(".mp-row[data-cat]").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("mark-download.png"), animations: "disabled" });
  // a value has no tooltip (decision 19, 2026-11-14): the name and the mark show none on hover,
  // and the mark's verdict lives in its accessible name
  const row = list.locator(".mp-row[data-cat]").first();
  const tip = page.locator("#tip");
  await row.locator(".mp-nm").hover();
  await row.locator(".mm:visible").hover();
  // longer than the tooltip's delay, and no tip shows at any point of it
  await holds(page, 1000, () => tip.isVisible(), false, { message: "a tooltip over the mark" });
  await page.screenshot({ path: info.outputPath("mark-download-hover.png"), animations: "disabled" });
  await expect(tip).toBeHidden();
  // a model not downloaded yet is an estimate: "~" on screen, said in words to a screen reader
  await expect(row.locator(".mm:visible .mm-n")).toHaveText(/^~/);
  await expect(row.locator(".mm:visible")).toHaveAttribute("aria-label", /^Runs on the GPU: (\d\.\d|\d{2,}) of 16 GB, estimated$/);
});

// The computer keeps some of its memory for itself, so a model can be too big while needing less than the whole.
test("with no GPU the mark is the computer's memory, and a model too big for it is a full grey bar", async ({ page, open }, info) => {
  await stack.scenario("models", { installed: ["qwen3.5:9b", "gemma4:12b"] });
  await stack.computer(15.6, "none");
  await open();
  await waitReady(page);
  await openModels(page);
  const big = page.locator("details.dl-bigs");
  await big.locator("summary").click();
  const rows = big.locator(".mp-row");
  await expect(rows.first(), "the group is not empty").toBeVisible();
  await expect(big.locator(".mp-row:not([data-cat])"), "each model in it has a mark").toHaveCount(0);
  for (const row of await rows.all()) {
    const mark = row.locator(".mm:visible");
    const m = await readMark(mark);
    expect(m.text).toMatch(MARK);
    expect(m.whole, "the computer's own memory").toBe(16);
    expect(m.need).toBeGreaterThan(12);
    await expect(mark).toHaveClass(/\bno\b/);
    await expect(mark).toHaveAttribute("aria-label", /^Too big for this computer: /);
    expect(m.fill, "a model too big for the computer fills the bar").toBeCloseTo(1, 2);
  }
  await page.screenshot({ path: info.outputPath("mark-nogpu-big.png"), animations: "disabled" });
});
