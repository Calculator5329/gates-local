/// <reference lib="dom" />
// Files in and out of a chat, one journey: an attached PDF reaches the model as
// its text, a reply's write steps and a file a shell command made show as file
// cards, an HTML file and a picture are each one box (a bar with the name and
// buttons, then the page or picture) of one size, drawn with no click and as
// soon as the step that made them ends while the reply is still running, a
// drawn budget app's form and storage work while a form that sends goes nowhere, Code
// flips an HTML file's box to its text and back, a click on a picture opens it
// in the pop-up, Preview opens markdown there, small HTML in a reply draws
// at reply width with the app's theme and fits its height in one jump, and Save
// hands the browser the file.
import { readFile } from "node:fs/promises";
import { createClient } from "@gates-local/contracts";
import type { Page } from "@playwright/test";
import { textPdf } from "../../apps/server/test/text-pdf.ts";
import { FAKE_ORIGIN, LEFT_PATH } from "../fake-ollama/page-replies.ts";
import { FAKE_URL } from "./env.ts";
import { expect, sendMessage, stack, test, waitReady } from "./fixtures.ts";
import { MADE_REPORT } from "./seed.ts";
import { holds } from "./waits.ts";

const PDF_WORDS = "Rooms cost three hundred and ten.";
/** A whole PNG, two pixels by two, as the bytes the shell's own printf writes. */
const TINY_PNG = String.raw`\211\120\116\107\015\012\032\012\000\000\000\015\111\110\104\122\000\000\000\002\000\000\000\002\010\002\000\000\000\375\324\232\163\000\000\000\020\111\104\101\124\170\332\143\320\237\347\002\104\014\020\012\000\035\226\004\105\147\032\157\274\000\000\000\000\111\105\116\104\256\102\140\202`;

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

/**
 * A budget app as models write it: storage read on its first line, an inline submit handler, and a
 * second form that would send to the fake server, whose request log shows whether it did.
 */
const BUDGET_PAGE = [
  '<!doctype html><html><head><meta charset="utf-8"><title>Budget</title></head><body>',
  '<form onsubmit="add(event)"><input id="cost" type="number" step="any"><button>Add</button></form>',
  '<p>Total: <b id="total">none</b></p><ul id="rows"></ul>',
  `<a href="${FAKE_ORIGIN}${LEFT_PATH}/outside"><span>Rates</span></a>`,
  `<form action="${FAKE_ORIGIN}${LEFT_PATH}/form" method="post"><input name="what" value="rent"><button>Send</button></form>`,
  "<script>",
  'const items = JSON.parse(localStorage.getItem("items") || "[]");',
  'function draw() { document.getElementById("total").textContent = String(items.reduce((s, n) => s + n, 0)); document.getElementById("rows").innerHTML = items.map((n) => "<li>" + n + "</li>").join(""); }',
  'function add(e) { e.preventDefault(); const cost = document.getElementById("cost"); items.push(Number(cost.value)); localStorage.setItem("items", JSON.stringify(items)); cost.value = ""; draw(); }',
  "draw();",
  "</script></body></html>",
].join("");

/** What the fake server was asked at the path a page's form would send to. */
const sentFrom = async () => ((await (await fetch(`${FAKE_URL}/__fake/state`)).json()) as { requests: { path: string }[] }).requests.map((r) => r.path).filter((p) => p.includes(LEFT_PATH));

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

  await test.step("a picture a reply made is drawn under its bar with no click, and a click opens the pop-up", async () => {
    await sendMessage(page, `Use the tool to run \`printf '${TINY_PNG}' > shot.png\``);
    const shot = page.getByTestId("chat.reply.turn").last().getByTestId("chat.file");
    await expect(shot).toContainText("shot.png");
    const drawn = shot.getByTestId("chat.file.page").locator("img");
    // the picture's own width says it was read and drawn; it is never shown larger than that
    await expect.poll(() => drawn.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
    expect(await drawn.evaluate((img: HTMLImageElement) => img.clientWidth)).toBeLessThanOrEqual(2);
    await expect(page.getByTestId("ui.dialog.panel")).toHaveCount(0);
    await expect(page.getByTestId("chat.reply.turn").last()).toHaveClass(/\bdone\b/);
    await shot.getByTestId("chat.file.preview").click();
    const body = page.getByTestId("chat.file.preview.body");
    await expect.poll(() => body.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
    await page.keyboard.press("Escape");
    await expect(body).toHaveCount(0);
    // an SVG is a picture too: drawn as an image from its bytes, never put into the app's own page
    await sendMessage(page, 'Use the tool to write `mark.svg` with `<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"><rect width="3" height="2" fill="green"/></svg>`');
    const mark = page.getByTestId("chat.reply.turn").last().getByTestId("chat.file").getByTestId("chat.file.page");
    await expect.poll(() => mark.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(3);
    await expect(mark.locator("svg")).toHaveCount(0);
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
    // the bar and the page are one object, and that object is what keeps its size
    const box = turn.getByTestId("chat.file");
    await expect(box.getByTestId("chat.file.page")).toBeVisible();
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

  await test.step("a budget app the model wrote adds a row from its form and keeps it in storage; a form that sends goes nowhere", async () => {
    await sendMessage(page, `Use the tool to write \`budget.html\` with \`${BUDGET_PAGE}\``);
    const turn = page.getByTestId("chat.reply.turn").last();
    const frame = turn.getByTestId("chat.file.page.frame");
    const app = frame.contentFrame();
    // the page's first line reads storage, so the total is drawn only when that read works
    await expect(app.locator("#total")).toHaveText("0");
    await app.locator("#cost").fill("12.5");
    await app.locator("#cost").press("Enter");
    await expect(app.locator("#total")).toHaveText("12.5");
    await app.locator("#cost").fill("30");
    await app.getByRole("button", { name: "Add" }).click();
    await expect(app.locator("#total")).toHaveText("42.5");
    await expect(app.locator("#rows li")).toHaveCount(2);
    // a form with an address and no handler of its own: the frame keeps its page and the total, and nothing reaches the address
    const at = await frame.getAttribute("src");
    const before = await sentFrom();
    await app.locator("#cost").fill("17");
    await app.locator("a span").click();
    await expect(app.locator("#cost")).toHaveValue("17");
    await app.getByRole("button", { name: "Send" }).click();
    await holds(page, 500, async () => [await frame.getAttribute("src"), page.frames().filter((f) => f.url().includes(LEFT_PATH)).length, await sentFrom(), await app.locator("#total").textContent()], [at, 0, before, "42.5"], { message: "the frame's page, what reached the form's address, and the total" });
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

  await test.step("an HTML file is one box at reply width: its bar, then its page, drawn with no click", async () => {
    const file = cards.nth(1);
    const body = file.getByTestId("chat.file.page");
    await expect(body).toBeVisible();
    await expect(file.locator("iframe")).toHaveCount(0);
    const held = await file.boundingBox();
    chart.load?.();
    const drawn = file.getByTestId("chat.file.page.frame").contentFrame();
    await expect(drawn.getByRole("heading", { name: "Costs by day" })).toBeVisible();
    const [loaded, inner, save, line] = [await file.boundingBox(), await body.boundingBox(), await file.getByTestId("chat.file.save").boundingBox(), await reply.getByText("The report and the page are below.").boundingBox()];
    if (held === null || loaded === null || inner === null || save === null || line === null) throw new Error("The file is not on screen");
    expect([loaded.width, loaded.height]).toEqual([held.width, held.height]);
    expect(Math.abs(loaded.width - line.width)).toBeLessThanOrEqual(2);
    expect(inner.height).toBeGreaterThan(300);
    // the page fills the box under the bar, and Save sits in the bar, inside the box and above the page
    expect(inner.x).toBeGreaterThanOrEqual(loaded.x);
    expect(inner.x + inner.width).toBeLessThanOrEqual(loaded.x + loaded.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(loaded.y + loaded.height);
    expect(save.y).toBeGreaterThanOrEqual(loaded.y);
    expect(save.y + save.height).toBeLessThanOrEqual(inner.y);
    expect(save.x + save.width).toBeLessThanOrEqual(loaded.x + loaded.width);
    // the name says html already, so only the size stands beside it
    await expect(file).toContainText("chart.html");
    await expect(file).not.toContainText("HTML");
    // the bar is the page's name now: a click on it opens nothing
    await file.getByText("chart.html").click();
    await expect(page.getByTestId("ui.dialog.panel")).toHaveCount(0);
    // a browser cannot open the file outside the app's own origin, so it shows no arrow
    await expect(reply.getByTestId("chat.file.open")).toHaveCount(0);

    // Code flips the box to the file's text and back; the box keeps its size and the page is not loaded again
    await drawn.locator("body").evaluate((el) => { el.dataset["kept"] = ""; });
    await file.getByTestId("chat.file.code").click();
    await expect(file).toHaveAttribute("data-shown", "code");
    await expect(body.locator("pre")).toContainText("<h1>Costs by day</h1>");
    await expect(file.getByTestId("chat.file.page.frame")).toBeHidden();
    const asCode = await file.boundingBox();
    expect([asCode?.width, asCode?.height]).toEqual([held.width, held.height]);
    await file.screenshot({ path: info.outputPath("files-html-code.png") });
    await file.getByTestId("chat.file.code").click();
    await expect(file).toHaveAttribute("data-shown", "page");
    await expect(drawn.getByRole("heading", { name: "Costs by day" })).toBeVisible();
    await expect(drawn.locator("body")).toHaveAttribute("data-kept", "");
    await expect(body.locator("pre")).toHaveCount(0);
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
