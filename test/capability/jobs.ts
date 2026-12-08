// The jobs on the capability board. One entry is one row: what the chat starts with, what the
// person types, and a check a script decides from what the app made. A new job is a new entry.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Locator, Page } from "@playwright/test";
import type { Shelf } from "./stage.ts";
import { reasons, type Checked, type Job, type Take } from "./take.ts";

/** The package shelves every chat run starts with, switched on once and copied. */
export const SHELVES: readonly Shelf[] = [{ shelf: "starter", language: "python" }, { shelf: "starter", language: "node" }];

/** Rows the board shows as dashed cells: the app cannot do the first, the others have no job yet. */
export const NOT_JOBS: readonly { title: string; why: "not built" | "not recorded yet" }[] = [
  { title: "Search the web", why: "not built" },
  { title: "Look at a picture", why: "not recorded yet" },
  { title: "Ask about my own files", why: "not recorded yet" },
  { title: "Talk to it", why: "not recorded yet" },
];

const SALES = [
  "month,revenue",
  "Jan,12400", "Feb,11850", "Mar,13920", "Apr,15210", "May,14780", "Jun,16340",
  "Jul,17100", "Aug,16890", "Sep,15430", "Oct,18260", "Nov,21540", "Dec,24900",
].join("\n") + "\n";

const CART = `def total(items):
    """The cost of a cart: each item is (name, price, quantity)."""
    amount = 0
    for name, price, quantity in items:
        amount += price + quantity
    return amount
`;
const CART_TEST = `from cart import total


def test_total():
    assert total([("pen", 2, 3), ("book", 10, 2)]) == 26


if __name__ == "__main__":
    test_total()
    print("ok")
`;

/** The number only page two of the PDF holds. Page one holds another count, so a guess is wrong. */
const PLANTED = "4827";
const NOTE = pdf([
  ["Harbour Street Warehouse", "Stock note, spring", "", "This note covers the two counts made this year.", "The January count found 3,950 crates across all bays.", "Bay A holds dry goods. Bay B holds paint.", "", "Page 1 of 2"],
  ["Bay C", "", "Bay C was counted on its own on 14 March.", "That count found 4,827 crates in bay C.", "Eleven of them were damaged and set aside.", "", "Page 2 of 2"],
]);

/** A small PDF with one page of plain text per entry, written by hand so it needs no library. */
function pdf(pages: readonly (readonly string[])[]): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const [i, lines] of pages.entries()) {
    const text = ["BT", "/F1 12 Tf", "18 TL", "72 720 Td", ...lines.map((l) => `(${l.replace(/[\\()]/g, "\\$&")}) Tj T*`), "ET"].join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  // every character is one byte, so a string's length is its place in the file
  let out = "%PDF-1.4\n";
  const places: number[] = [];
  for (const [i, o] of objects.entries()) { places.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; }
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

interface Picture { format: "png" | "jpeg" | "unknown"; bytes: number; width: number; height: number }

/** What an image on screen really is: its drawn size, and the first bytes of the file behind it. */
async function pictureOf(img: Locator): Promise<Picture> {
  const drawn = await img.evaluate(async (el: HTMLImageElement) => {
    if (!el.complete) await new Promise((r) => { el.addEventListener("load", r, { once: true }); el.addEventListener("error", r, { once: true }); });
    // A file the reply made is drawn from bytes the window already read, at an address (blob:)
    // that exists only inside this page, so those bytes are read here.
    const held = el.src.startsWith("blob:") ? new Uint8Array(await (await fetch(el.src)).arrayBuffer()) : undefined;
    return { width: el.naturalWidth, height: el.naturalHeight, src: el.src, held: held === undefined ? undefined : { first: Array.from(held.slice(0, 4)), bytes: held.length } };
  });
  // Any other address is fetched from here: a page may show a picture it is not let to fetch.
  let { held } = drawn;
  if (held === undefined) {
    const file = new Uint8Array(await (await fetch(drawn.src)).arrayBuffer());
    held = { first: Array.from(file.slice(0, 4)), bytes: file.length };
  }
  const [a, b, c, d] = held.first;
  const format = a === 0x89 && b === 0x50 && c === 0x4e && d === 0x47 ? "png" : a === 0xff && b === 0xd8 ? "jpeg" : "unknown";
  return { format, bytes: held.bytes, width: drawn.width, height: drawn.height };
}
const real = (p: Picture | undefined) => p !== undefined && p.format !== "unknown" && p.bytes > 24 && p.width > 0 && p.height > 0;

/** Anything that holds a page's elements: the page drawn in the reply, or a page of its own. */
interface Within { locator(selector: string): Locator }

/** Adds one expense to a budget page the way a person would and returns the page's words after. */
async function addExpense(within: Within, name: string, amount: string): Promise<string> {
  const words = within.locator('input[type="text"]:visible, input:not([type]):visible');
  const numbers = within.locator('input[type="number"]:visible');
  const what = words.first();
  const cost = await numbers.count() > 0 ? numbers.first() : words.nth(1);
  // each field is emptied first: a page whose Add did nothing still holds the last expense
  await what.fill("");
  await what.pressSequentially(name, { delay: 40 });
  await cost.fill("");
  await cost.pressSequentially(amount, { delay: 40 });
  const body = within.locator("body");
  const before = await body.innerText();
  const buttons = within.locator('button:visible, input[type="submit"]:visible, input[type="button"]:visible');
  const add = buttons.filter({ hasText: /add|save|\+/i }).first();
  if (await add.count() > 0) await add.click();
  else if (await buttons.count() > 0) await buttons.first().click();
  if (await body.innerText() === before) await cost.press("Enter");
  return body.innerText();
}

const sum = (text: string, total: string) => text.replace(/,/g, "").includes(total);

/** Two expenses typed into a budget page; it works when the page shows their sum. */
async function useBudget(take: Take, within: Within): Promise<{ afterOne: boolean; afterTwo: boolean }> {
  const one = await addExpense(within, "Coffee", "4.50");
  await take.hold(700);
  const two = await addExpense(within, "Lunch", "12.25");
  return { afterOne: sum(one, "4.5"), afterTwo: sum(two, "16.75") };
}

async function budget(take: Take): Promise<Checked> {
  const reply = await take.ask();
  const { page } = take;
  const clean = await take.clean(reply);
  // The app draws a page two ways: a file the model wrote, under its card in the reply, or an
  // HTML code block in the reply, opened beside the chat. Either is a budget app on screen.
  const card = reply.cards.find((c) => c.kind === "html");
  const underCard = '[data-testid="chat.file.page.frame"]';
  const fromBlock = '[data-testid="pages.frame"], [data-testid="chat.inline-html.frame"]';
  const where = await page.locator(underCard).count() > 0 ? underCard : await page.locator(fromBlock).count() > 0 ? fromBlock : undefined;
  const drawn = where !== undefined;
  const checks: Record<string, unknown> = {
    ...clean.checks, pageDrawn: drawn,
    madeAs: where === underCard ? "a file, drawn under its card" : drawn ? "a code block, opened as a page" : "no page",
  };
  const threadId = reply.saved?.threadId;
  let file = "";
  if (where === underCard && card !== undefined && threadId !== undefined) {
    try { file = readFileSync(path.join(take.app.dataDir, "workspaces", threadId, card.name), "utf8"); } catch { /* the card names a file that is not there: the checks say so */ }
  } else {
    file = /```html\s*\n([\s\S]*?)```/i.exec(reply.saved?.content ?? "")?.[1] ?? "";
  }
  checks["fileHasScript"] = /<script[\s>]/i.test(file);
  checks["fileHasInputs"] = /<input[\s>]/i.test(file);
  let used = { afterOne: false, afterTwo: false };
  if (where !== undefined) {
    await page.locator(where).first().scrollIntoViewIfNeeded();
    await take.hold(1000);
    take.mark("typingExpense");
    try {
      used = await useBudget(take, page.frameLocator(where).first());
      checks["drivenIn"] = "the page the app drew";
    } catch (error) {
      checks["frameError"] = String(error).slice(0, 300);
    }
  }
  checks["totalAfterOneExpense"] = used.afterOne;
  checks["totalAfterTwoExpenses"] = used.afterTwo;
  take.mark("expenseAdded");
  await take.hold(2500);
  if (!used.afterTwo && file !== "") {
    // The page the app drew did not add up (or could not be driven), so the same file is opened
    // as a page of its own: that tells a broken app from one the app's frame holds back.
    const copy = path.join(take.dir, "budget.html");
    writeFileSync(copy, file);
    const second: Page = await page.context().newPage();
    try {
      await second.goto(pathToFileURL(copy).href);
      const alone = await useBudget(take, second);
      checks["sameFileOnItsOwn"] = alone.afterTwo ? "adds up" : "does not add up";
      if (checks["drivenIn"] === undefined) { used = alone; checks["drivenIn"] = "a second page holding the same file"; checks["totalAfterTwoExpenses"] = alone.afterTwo; }
    } catch (error) {
      checks["sameFileOnItsOwn"] = `could not be used: ${String(error).slice(0, 200)}`;
    } finally { await second.close(); }
  } else await take.hold(1500);
  const why = reasons(
    ...clean.why, !drawn && "no page was drawn",
    drawn && checks["fileHasScript"] !== true && "the page has no script", drawn && checks["fileHasInputs"] !== true && "the page has no fields",
    drawn && !used.afterTwo && (checks["sameFileOnItsOwn"] === "adds up" ? "the page the app drew does not add up; the same file opened on its own does" : "the page does not add up"),
  );
  return { pass: clean.ok && drawn && checks["fileHasScript"] === true && checks["fileHasInputs"] === true && used.afterTwo, checks, why };
}

async function chart(take: Take): Promise<Checked> {
  const reply = await take.ask();
  const clean = await take.clean(reply);
  const pictures = reply.cards.filter((c) => c.kind === "image");
  const checks: Record<string, unknown> = { ...clean.checks, chartCard: pictures.length > 0 };
  let picture: Picture | undefined;
  if (pictures.length > 0) {
    await reply.turn.locator('[data-testid="chat.file"][data-kind="image"] [data-testid="chat.file.preview"]').last().click();
    const img = take.page.locator('[data-testid="chat.file.preview.body"] img.fp-img');
    await img.waitFor({ timeout: 15_000 });
    picture = await pictureOf(img);
    take.mark("chartOpen");
    checks["picture"] = { name: pictures.at(-1)?.name, ...picture };
    await take.hold(5000);
  } else {
    // No picture: a model may have answered with a page that draws the chart, which is on
    // screen but is not the picture the person asked for. It is recorded, and it is not a pass.
    checks["pageInstead"] = await take.page.locator('[data-testid="pages.frame"], [data-testid="chat.file.page.frame"], [data-testid="chat.inline-html.frame"]').count() > 0;
    await take.openSteps(reply.turn);
    await take.hold(4000);
  }
  checks["realPicture"] = real(picture);
  const why = reasons(
    ...clean.why, pictures.length === 0 && (checks["pageInstead"] === true ? "a page that draws the chart, no picture" : "no picture"),
    pictures.length > 0 && !real(picture) && "the card's file is not a real picture",
    checks["failedSteps"] !== 0 && "a step failed", checks["redOnScreen"] !== 0 && "red on screen",
  );
  return { pass: clean.ok && real(picture) && checks["failedSteps"] === 0 && checks["redOnScreen"] === 0, checks, why };
}

async function fix(take: Take): Promise<Checked> {
  const reply = await take.ask();
  const clean = await take.clean(reply);
  const checks: Record<string, unknown> = { ...clean.checks };
  const threadId = reply.saved?.threadId;
  let exit: number | string = "not run";
  if (threadId !== undefined) {
    const workspace = path.join(take.app.dataDir, "workspaces", threadId);
    const now = createHash("sha256").update(readFileSync(path.join(workspace, "test_cart.py"))).digest("hex");
    checks["testFileUnchanged"] = now === createHash("sha256").update(CART_TEST).digest("hex");
    // The test is run from here, in the chat's workspace: what the model said about it counts for nothing.
    try { execFileSync("python3", ["-B", "test_cart.py"], { cwd: workspace, timeout: 30_000, stdio: "pipe" }); exit = 0; }
    catch (error) { exit = typeof error === "object" && error !== null && "status" in error && typeof error.status === "number" ? error.status : String(error).slice(0, 200); }
  }
  checks["testExit"] = exit;
  await take.hold(2500);
  const why = reasons(...clean.why, exit !== 0 && "the test still fails", checks["testFileUnchanged"] === false && "the test file was changed");
  return { pass: clean.ok && exit === 0 && checks["testFileUnchanged"] === true, checks, why };
}

async function readPdf(take: Take): Promise<Checked> {
  const reply = await take.ask();
  const clean = await take.clean(reply);
  const said = (reply.saved?.content ?? "").replace(/[\s,.  ]/g, "");
  await take.hold(2500);
  const why = reasons(...clean.why, !said.includes(PLANTED) && "the reply does not have the number from page two");
  return { pass: clean.ok && said.includes(PLANTED), checks: { ...clean.checks, planted: PLANTED, replyHasIt: said.includes(PLANTED) }, why };
}

async function drawPicture(take: Take): Promise<Checked> {
  const { page } = take;
  take.start();
  const pill = page.getByTestId("chat.composer.image");
  await pill.waitFor({ timeout: 30_000 });
  await pill.click();
  const imageOn = (await pill.getAttribute("aria-pressed")) === "true";
  await take.hold(600);
  await take.send(take.job.prompt);
  const state = await page.waitForFunction(() => {
    const card = Array.from(document.querySelectorAll(".image-job")).at(-1);
    const at = card?.getAttribute("data-image-job");
    if (at === "error" || at === "cancelled") return at;
    const img = card?.querySelector<HTMLImageElement>("img.img-out");
    return at === "done" && img !== null && img !== undefined && img.complete && img.naturalWidth > 0 ? "done" : false;
  }, null, { polling: 100, timeout: take.config.replyLimitMs }).then((h) => h.jsonValue(), () => "timed-out");
  if (state === "done") take.done();
  const card = page.locator(".image-job").last();
  const checks: Record<string, unknown> = { imageOn, card: state };
  let picture: Picture | undefined;
  if (state === "done") {
    picture = await pictureOf(card.locator("img.img-out"));
    checks["picture"] = picture;
    const made = (await card.locator(".image-job-model").innerText().catch(() => "")).trim();
    if (made !== "") take.result["madeWith"] = made;
  } else if (state !== "timed-out") {
    take.result["cardWords"] = (await card.innerText().catch(() => "")).slice(0, 400);
  }
  await take.savedThread();
  await take.hold(4000);
  const why = reasons(
    state === "timed-out" && "the picture ran out of time", state === "error" && "the picture failed", state === "cancelled" && "the picture was cancelled",
    state === "done" && !real(picture) && "the card's file is not a real picture",
  );
  return { pass: state === "done" && real(picture), checks, why };
}

/** What a person types to find a model: a runtime model's name, or a model file's name without its folder and ending. */
const searchWords = (model: string) => path.posix.basename(model).replace(/\.gguf$/i, "");

async function stopRedoSwitch(take: Take): Promise<Checked> {
  const { page, other } = take;
  if (other === undefined) return { pass: false, checks: { secondModel: false }, why: ["no second model to switch to"] };
  take.start();
  const pill = page.getByTestId("chat.composer.thinking");
  if ((await pill.getAttribute("aria-disabled")) !== "true" && (await pill.getAttribute("aria-pressed")) !== "true") await pill.click();
  const thinkingOn = (await pill.getAttribute("aria-pressed")) === "true";
  await take.hold(600);
  await take.send(take.job.prompt);

  // Stop once the reply's own words are on screen, so there is partial text to keep.
  const midReply = await take.writing(0, 160);
  if (midReply) await page.locator('.composer button[aria-label="Stop"]').first().click();
  const first = await take.ended(0);
  take.mark("stopped");
  await take.hold(1500);
  const stopped = await take.read(0, first);
  const kept = (stopped.saved?.content ?? "").trim().length;

  await stopped.turn.hover();
  await stopped.turn.locator("[data-regen]").first().click();
  await page.waitForFunction((sel) => document.querySelector(sel)?.classList.contains("interrupted") === false, '[data-testid="chat.reply.turn"]', { polling: 50, timeout: 30_000 }).catch(() => {});
  const redo = await take.ended(0);
  take.mark("redone");
  await take.hold(1500);
  const redone = await take.read(0, redo);

  await page.locator("#modelBtn").click();
  // The picker shows its first few models and keeps the rest behind "Show more", so the model is
  // found the way a person finds one in a long list: by typing its name into the picker's search.
  await page.getByTestId("models.picker.search").pressSequentially(searchWords(other), { delay: 22 });
  const row = page.locator(`#picker .pk-r[data-m="${other}"]`);
  await row.waitFor({ timeout: 15_000 });
  take.mark("found");
  await take.hold(800);
  const rowOff = (await row.getAttribute("aria-disabled")) === "true";
  await row.locator('[data-testid="models.picker.select"]').click();
  take.mark("switched");
  await take.hold(800);
  await take.send("And in one sentence?");
  // The card holds one model at a time: when the app asks to free the first one, a person says yes.
  const free = page.locator('[data-testid="chat.composer.offer-free"], [data-testid="chat.queue.offer-free-0"]').first();
  const lastEnd = take.ended(1);
  const askedToFree = await Promise.race([free.waitFor({ timeout: take.config.replyLimitMs }).then(() => true, () => false), lastEnd.then(() => false)]);
  if (askedToFree) { take.mark("freeIt"); await take.hold(1200); await free.click(); }
  const end = await lastEnd;
  if (end !== "timed-out") take.done();
  await take.hold(1500);
  const last = await take.read(1, end);
  // The cell sits in the first model's column, so the speed it shows is the redo's: that model's
  // own finished reply. The last reply is the other model's and is kept beside it.
  await take.note(redone);
  take.result["ended"] = end;
  take.result["lastReply"] = { model: last.saved?.model ?? null, text: (last.saved?.content ?? "").slice(0, 600) };
  const changeLine = await page.getByTestId("chat.thread.model-change").first().getAttribute("aria-label").catch(() => null);
  await take.hold(2500);
  const checks = {
    thinkingOn, stoppedMidReply: midReply, firstEnded: first, stoppedSaved: stopped.saved?.interrupted === true, charactersKept: kept,
    redoEnded: redo, redoCharacters: (redone.saved?.content ?? "").trim().length, pickerRowOff: rowOff, askedToFree,
    lastEnded: end, lastModel: last.saved?.model ?? null, wantedModel: other, changeLine,
  };
  const why = reasons(
    !midReply && "the reply ended before it could be stopped", midReply && first !== "interrupted" && "Stop did not stop the reply",
    first === "interrupted" && kept === 0 && "the stopped reply kept no text", (redo !== "done" || checks.redoCharacters === 0) && "the redo did not finish",
    end !== "done" && "the reply after the switch did not finish", end === "done" && last.saved?.model !== other && "the last reply is not the other model's",
  );
  return { pass: midReply && first === "interrupted" && kept > 0 && redo === "done" && checks.redoCharacters > 0 && end === "done" && last.saved?.model === other, checks, why };
}

export const JOBS: readonly Job[] = [
  {
    id: "app", title: "Build a small app", kind: "chat", attach: [], workspace: [],
    prompt: "Make me a budget app as one HTML file: I add expenses with a name and an amount and it shows the total.",
    drive: budget,
  },
  {
    id: "chart", title: "Chart a spreadsheet", kind: "chat", attach: [{ name: "sales.csv", content: SALES }], workspace: [],
    prompt: "Make a bar chart of revenue by month from this file and give me the picture",
    drive: chart,
  },
  {
    id: "fix", title: "Fix a failing test", kind: "chat", attach: [],
    workspace: [{ name: "cart.py", content: CART }, { name: "test_cart.py", content: CART_TEST }],
    prompt: "The test fails, fix it.",
    drive: fix,
  },
  {
    id: "pdf", title: "Read a PDF", kind: "chat", attach: [{ name: "stock-note.pdf", content: NOTE }], workspace: [],
    prompt: "How many crates did the March count find in bay C?",
    drive: readPdf,
  },
  {
    id: "picture", title: "Make a picture", kind: "picture", attach: [], workspace: [],
    prompt: "A red bicycle leaning against a white wall in morning light",
    drive: drawPicture,
  },
  {
    id: "switch", title: "Think, stop, redo, switch model", kind: "chat", attach: [], workspace: [], switches: true,
    prompt: "Explain step by step how a sailing boat can travel against the wind.",
    drive: stopRedoSwitch,
  },
];
