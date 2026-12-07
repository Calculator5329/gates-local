/// <reference lib="dom" />
// Files in and out of a chat, one journey: an attached PDF reaches the model as
// its text, a reply's write steps and a file a shell command made show as file
// cards, an HTML file draws under its card in a box of one size with no click,
// and as soon as its write step ends while the reply is still running,
// Preview opens markdown and an image in the pop-up, small HTML in a reply draws
// at reply width with the app's theme and fits its height in one jump, and Save
// hands the browser the file.
import { readFile } from "node:fs/promises";
import { createClient } from "@gates-local/contracts";
import type { Page } from "@playwright/test";
import { textPdf } from "../../apps/server/test/text-pdf.ts";
import { FAKE_URL } from "./env.ts";
import { expect, sendMessage, stack, test, waitReady } from "./fixtures.ts";
import { MADE_REPORT } from "./seed.ts";

const PDF_WORDS = "Rooms cost three hundred and ten.";

/** The reply the fake holds after its first words writes on to its end. */
async function release(): Promise<void> {
  const r = await fetch(`${FAKE_URL}/__fake/release`, { method: "POST", body: "{}" });
  expect(r.ok).toBe(true);
}

function client(page: Page) {
  const server = new URL(page.url()).searchParams.get("server");
  if (!server) throw new Error("No test server");
  return createClient(new WebSocket(server));
}

/** A PDF dropped on the window from outside, as a file manager would. */
async function dropPdf(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.evaluate(file => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: "application/pdf" }));
    for (const type of ["dragenter", "dragover", "drop"]) window.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
  }, { name, bytes: [...bytes] });
}

test.use({ seed: "files" });

test("a PDF reaches the model as its text; a reply's files preview and save; small HTML draws in the reply", async ({ page, open }, info) => {
  // every height the inline frame takes, from the moment it is in the page
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const f = document.querySelector<HTMLElement>('[data-testid="chat.inline-html.frame"]');
      if (f === null || f.dataset["watched"] !== undefined) return;
      f.dataset["watched"] = "";
      new ResizeObserver(() => {
        const seen = document.documentElement.dataset["ihHeights"];
        document.documentElement.dataset["ihHeights"] = `${seen === undefined ? "" : `${seen},`}${Math.round(f.getBoundingClientRect().height)}`;
      }).observe(f);
    }).observe(document, { subtree: true, childList: true });
  });
  await open(); await waitReady(page);
  const rpc = client(page);

  await test.step("an attached PDF goes to the model as its text", async () => {
    await rpc.call("settings.update", { tools: true });
    await dropPdf(page, "budget.pdf", textPdf([[PDF_WORDS]]));
    await expect(page.getByTestId("chat.composer.form").getByTestId("chat.attachment.file")).toContainText("budget.pdf");
    await sendMessage(page, "What does it say?");
    const reply = page.getByTestId("chat.reply.turn").last();
    await reply.getByTestId("chat.fold.toggle").click();
    const call = reply.locator("[data-tool-row]").first();
    await expect(call.locator(".wr-h")).toHaveText("Read budget.pdf");
    await call.locator(".wr-line").click();
    await expect(call.locator(".wr-body")).toContainText("--- Page 1 ---");
    await expect(call.locator(".wr-body")).toContainText(PDF_WORDS);
    await page.screenshot({ path: info.outputPath("files-pdf-attached.png") });
  });

  await test.step("a file a shell command makes is a card too", async () => {
    await sendMessage(page, "Use the tool to run `echo a,b > made.csv`");
    const made = page.getByTestId("chat.reply.turn").last().getByTestId("chat.file");
    await expect(made).toHaveCount(1);
    await expect(made).toContainText("made.csv");
    await expect(made).toContainText("CSV ·");
  });

  await test.step("an image card still opens the pop-up", async () => {
    await sendMessage(page, "Use the tool to run `echo x > shot.png`");
    const shot = page.getByTestId("chat.reply.turn").last().getByTestId("chat.file");
    await expect(shot).toContainText("shot.png");
    await expect(page.getByTestId("chat.reply.turn").last()).toHaveClass(/\bdone\b/);
    await shot.getByTestId("chat.file.preview").click();
    const body = page.getByTestId("chat.file.preview.body");
    await expect(body.locator("img")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(body).toHaveCount(0);
  });

  await test.step("an HTML file is drawn once its write step ends, while the reply is still running", async () => {
    // the fake calls write, then stops four words into its answer until released
    await stack.scenario("models", { holdAfterTokens: 4, quietToolRounds: 1 });
    // the page's address waits, so the box is measured before the page arrives
    const early: { load?: () => void } = {};
    const earlyHeld = new Promise<void>((go) => { early.load = go; });
    await page.route(/\/pages(\?.*)?$/, async (route) => {
      if (route.request().method() === "POST" && (route.request().postData() ?? "").includes("Early page")) await earlyHeld;
      await route.continue();
    });
    await sendMessage(page, "Use the tool to write `early.html` with `<h1>Early page</h1>`");
    const turn = page.getByTestId("chat.reply.turn").last();
    const box = turn.getByTestId("chat.file.page");
    await expect(box).toBeVisible();
    await expect(box.locator("iframe")).toHaveCount(0);
    const held = await box.boundingBox();
    early.load?.();
    const frame = turn.getByTestId("chat.file.page.frame");
    await expect(frame.contentFrame().getByRole("heading", { name: "Early page" })).toBeVisible();
    await expect(turn).not.toHaveClass(/\bdone\b/);
    await expect(page.locator(".composer button.send")).toHaveAccessibleName("Stop");
    const loaded = await box.boundingBox();
    if (held === null || loaded === null) throw new Error("The page's box is not on screen");
    expect([loaded.width, loaded.height]).toEqual([held.width, held.height]);
    await turn.screenshot({ path: info.outputPath("files-early-page.png") });
    // the reply's end reads the file again; the same text keeps the frame it has
    await frame.evaluate((el) => { el.dataset["early"] = ""; });
    const readAgain = page.waitForResponse((r) => r.url().includes("/files/workspaces/") && r.url().includes("early.html"));
    await release();
    await expect(turn).toHaveClass(/\bdone\b/);
    await readAgain;
    await expect(frame).toHaveAttribute("data-early", "");
    await page.unroute(/\/pages(\?.*)?$/);
    await stack.scenario("models");
  });

  // the chart's page address waits here, so its box is measured before the page loads
  const chart: { load?: () => void } = {};
  const chartHeld = new Promise<void>((go) => { chart.load = go; });
  await page.route(/\/pages(\?.*)?$/, async (route) => {
    if (route.request().method() === "POST" && (route.request().postData() ?? "").includes("Costs by day")) await chartHeld;
    await route.continue();
  });
  await page.locator(".sb-row", { hasText: "Trip budget" }).click();
  const reply = page.getByTestId("chat.reply.turn").last();
  const cards = reply.getByTestId("chat.file");

  await test.step("an HTML file is drawn under its card with no click, in a box that keeps its size", async () => {
    const box = reply.getByTestId("chat.file.page");
    await expect(box).toBeVisible();
    await expect(box.locator("iframe")).toHaveCount(0);
    const held = await box.boundingBox();
    chart.load?.();
    const drawn = await (await reply.getByTestId("chat.file.page.frame").elementHandle())?.contentFrame();
    if (!drawn) throw new Error("The file's page has no frame");
    await expect(drawn.getByRole("heading", { name: "Costs by day" })).toBeVisible();
    const loaded = await box.boundingBox();
    if (held === null || loaded === null) throw new Error("The page's box is not on screen");
    expect([loaded.width, loaded.height]).toEqual([held.width, held.height]);
    expect(held.height).toBeGreaterThan(300);
    // the card is the page's name now: a click on it opens nothing
    await cards.nth(1).getByText("chart.html").click();
    await expect(page.getByTestId("ui.dialog.panel")).toHaveCount(0);
    // a browser cannot open the file outside the app's own origin, so it shows no arrow
    await expect(reply.getByTestId("chat.file.open")).toHaveCount(0);
  });

  await test.step("small HTML draws at reply width, in the app's theme, with one height jump", async () => {
    const inline = reply.getByTestId("chat.inline-html");
    // a frame off screen reports no height, and the chart's page under its card makes the reply taller
    await inline.scrollIntoViewIfNeeded();
    await expect(inline).toHaveAttribute("data-fit", "");
    const frame = inline.getByTestId("chat.inline-html.frame");
    const [frameBox, lineBox] = [await frame.boundingBox(), await reply.getByText("The report and the page are below.").boundingBox()];
    if (frameBox === null || lineBox === null) throw new Error("The reply is not on screen");
    expect(Math.abs(frameBox.width - lineBox.width)).toBeLessThanOrEqual(2);
    const inside = await (await frame.elementHandle())?.contentFrame();
    if (!inside) throw new Error("The inline frame has no page");
    await expect(inside.locator("b")).toHaveText("394");
    const ours = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim());
    expect(ours).not.toBe("");
    expect(await inside.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--foreground").trim())).toBe(ours);
    const heights = new Set((await page.evaluate(() => document.documentElement.dataset["ihHeights"] ?? "")).split(",").filter(Boolean));
    expect(heights.size, `heights taken: ${[...heights].join(", ")}`).toBeLessThanOrEqual(2);
    await inline.screenshot({ path: info.outputPath("files-inline-html.png") });
  });

  await test.step("Code shows the snippet's source, and the toggle draws it again at a fresh address", async () => {
    const inline = reply.getByTestId("chat.inline-html");
    await inline.hover();
    await inline.getByTestId("chat.inline-html.code").click();
    await expect(inline).toHaveAttribute("data-shown", "source");
    await expect(inline.locator("pre")).toContainText("<b>394</b>");
    await inline.screenshot({ path: info.outputPath("files-inline-code.png") });
    // the phone's code header is taller and sticks; the toggle must still sit on top of it
    const phone = await page.context().newPage();
    try {
      await phone.setViewportSize({ width: 390, height: 844 });
      await phone.goto(page.url()); await waitReady(phone);
      const small = phone.getByTestId("chat.inline-html");
      await small.getByTestId("chat.inline-html.code").click();
      await expect(small).toHaveAttribute("data-shown", "source");
      const toggle = small.getByTestId("chat.inline-html.code");
      // the chart's page under its card makes the reply taller than the phone, so bring the toggle to mid-screen
      await toggle.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const box = await toggle.boundingBox();
      if (box === null) throw new Error("The toggle is not on screen");
      // the topmost element at the toggle's centre is the toggle, not the sticky header
      expect(await phone.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-testid]")?.getAttribute("data-testid"), { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe("chat.inline-html.code");
      await phone.screenshot({ path: info.outputPath("files-inline-code-phone.png") });
    } finally {
      await phone.close();
    }
    await inline.getByTestId("chat.inline-html.code").click();
    await expect(inline).toHaveAttribute("data-shown", "frame");
    await expect(inline).toHaveAttribute("data-fit", "");
    const again = await (await inline.getByTestId("chat.inline-html.frame").elementHandle())?.contentFrame();
    if (!again) throw new Error("The redrawn frame has no page");
    await expect(again.locator("b")).toHaveText("394");
  });

  await test.step("each written file is a card", async () => {
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText("report.md");
    await expect(cards.first()).toContainText("MD ·");
    await expect(cards.nth(1)).toContainText("chart.html");
    // a browser has no print window, so Save as PDF is not offered
    await expect(reply.getByTestId("chat.file.save-pdf")).toHaveCount(0);
    await reply.screenshot({ path: info.outputPath("files-card.png") });
  });

  await test.step("Preview opens markdown, and Escape closes it", async () => {
    await cards.first().getByTestId("chat.file.preview").click();
    const body = page.getByTestId("chat.file.preview.body");
    await expect(body.getByRole("heading", { name: "Trip budget" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("files-preview.png") });
    await page.keyboard.press("Escape");
    await expect(body).toHaveCount(0);
  });

  await test.step("Save hands the browser the file", async () => {
    const download = page.waitForEvent("download");
    await cards.first().getByTestId("chat.file.save").click();
    const got = await download;
    expect(got.suggestedFilename()).toBe("report.md");
    expect(await readFile(await got.path(), "utf8")).toBe(MADE_REPORT);
  });
});
