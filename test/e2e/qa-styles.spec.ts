/// <reference lib="dom" />
// Looks the QA pass of 2026-12-06 found wrong: a wide table in a reply, model names in Models at
// 720 and in the phone picker, the inline HTML Code button, and the empty Pictures screen.
import type { Locator, Page, TestInfo } from "@playwright/test";
import { LONG_NAME } from "../fake-ollama/models.ts";
import { expect, openModels, test, waitReady } from "./fixtures.ts";

/** A ten-column table as a model wrote it in QA, drawn with the classes markdown.tsx gives its cells. */
const HEAD = ["Bed", "Crop", "Variety", "Sow indoors", "Transplant", "Spacing cm", "Water L/day", "Sun hours", "Companion", "Notes"];
const ROWS = [
  ["1", "Tomato", "Sungold F1 cherry", "2027-03-10", "2027-05-15", "60", "2.5", "8", "Basil, marigold", "Stake at 1.8 m, pinch suckers weekly"],
  ["2", "Pepper", "Corno di Toro Rosso", "2027-02-25", "2027-05-25", "45", "1.5", "8", "Onion", "Black mulch to warm the soil"],
];

/**
 * Puts the wide table at the end of the last reply. The seeds have no table this wide, and this
 * lane owns the styles, not the renderer; the markup copies what Table in markdown.tsx draws.
 */
async function addWideTable(page: Page): Promise<Locator> {
  await page.locator(".turn.a .md").last().evaluate((md, { head, rows }) => {
    const kind = head.map((_, c) => {
      const col = [head[c] ?? "", ...rows.map((r) => r[c] ?? "")];
      const num = rows.every((r) => /^[\d.]+$/.test(r[c] ?? ""));
      return [num ? "n" : "", col.every((t) => t.length <= 32) ? "s" : ""].filter(Boolean).join(" ");
    });
    const cell = (tag: "th" | "td", text: string, c: number) => {
      const el = document.createElement(tag);
      if (kind[c]) el.className = kind[c];
      if (tag === "td") el.dataset["label"] = head[c] ?? "";
      const span = document.createElement("span");
      span.textContent = text;
      el.append(tag === "td" ? span : text);
      return el;
    };
    const table = document.createElement("table");
    table.dataset["testWide"] = "";
    const tr = document.createElement("tr");
    tr.append(...head.map((h, c) => cell("th", h, c)));
    table.createTHead().append(tr);
    const body = table.createTBody();
    for (const r of rows) {
      const row = document.createElement("tr");
      row.append(...r.map((t, c) => cell("td", t, c)));
      body.append(row);
    }
    md.append(table);
  }, { head: HEAD, rows: ROWS });
  return page.locator(".md table[data-test-wide]");
}

/** What a reader sees of the table: does it scroll, is any word split over two lines, how many lines the tallest cell holds. */
function readTable(table: Locator) {
  return table.evaluate((el) => {
    const split: string[] = [];
    for (const cell of el.querySelectorAll("th, td")) {
      const walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
        for (const m of (n.textContent ?? "").matchAll(/\S+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index);
          r.setEnd(n, m.index + m[0].length);
          if (new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size > 1) split.push(m[0]);
        }
      }
    }
    // lines of text in the tallest cell; row height over line height also counted the cell padding
    const lines = Math.max(...[...el.querySelectorAll("tbody td")].map((td) => {
      const r = document.createRange();
      r.selectNodeContents(td);
      return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size;
    }));
    return { wide: el.scrollWidth - el.clientWidth, split, lines };
  });
}

/** The after shot for the report: the changed part outlined in amber, with 24 px around it. */
async function shot(page: Page, part: Locator, info: TestInfo, name: string) {
  await part.evaluate((el) => { el.style.outline = "2px solid #f59e0b"; el.style.outlineOffset = "2px"; });
  const box = await part.boundingBox();
  const view = page.viewportSize();
  if (box === null || view === null) throw new Error(`${name} is not on screen`);
  const x = Math.max(0, box.x - 24), y = Math.max(0, box.y - 24);
  const clip = { x, y, width: Math.min(view.width - x, box.width + 48), height: Math.min(view.height - y, box.height + 48) };
  await page.screenshot({ path: info.outputPath(`${name}.png`), animations: "disabled", clip });
  await part.evaluate((el) => { el.style.outline = ""; el.style.outlineOffset = ""; });
}

const fades = (table: Locator) => table.evaluate((el) => {
  const s = getComputedStyle(el);
  return `${s.getPropertyValue("--fade-s")} | ${s.getPropertyValue("--fade-e")}`;
});
const CLEAR = "rgba(0, 0, 0, 0)";
const SOLID = "rgb(0, 0, 0)";

test.describe("a wide table in a reply", () => {
  test.use({ seed: "files" });
  // QA 2026-12-06: at 1440 the table crushed into the column with words cut mid-letter ("Tom at o");
  // at 720 it scrolled, but its rows grew to five lines and nothing said more columns were there.
  test("scrolls sideways in its own box at 1440 and 720, keeps every word whole, and fades the side with more", async ({ page, open, seededThread }, info) => {
    await open(`#thread=${seededThread ?? ""}`);
    await waitReady(page);
    const table = await addWideTable(page);
    for (const width of [1440, 720]) {
      await page.setViewportSize({ width, height: 900 });
      await table.evaluate((el) => { el.scrollLeft = 0; });
      await table.scrollIntoViewIfNeeded();
      const seen = await readTable(table);
      expect(seen.wide, `the table scrolls sideways at ${width}`).toBeGreaterThan(40);
      expect(seen.split, `words cut over two lines at ${width}`).toEqual([]);
      expect(seen.lines, `the tallest cell's lines at ${width}`).toBeLessThanOrEqual(3);
      await expect.poll(() => fades(table), `at the start only the right side fades (${width})`).toBe(`${SOLID} | ${CLEAR}`);
      await shot(page, table, info, `wide-table-${width}`);
      await table.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
      await expect.poll(() => fades(table), `at the end only the left side fades (${width})`).toBe(`${CLEAR} | ${SOLID}`);
    }
  });
});

// QA 2026-12-06: at 720 the default model's row read "Ge…  ✓ Default" beside an empty speed column.
test("Models at 720 keeps each installed model's name whole", async ({ page, open }, info) => {
  await page.setViewportSize({ width: 720, height: 900 });
  await open();
  await waitReady(page);
  // under 1024 px the sidebar, and Models in its footer, is a drawer
  await page.getByTestId("chat.header.open-threads").click();
  await openModels(page);
  const names = page.locator(".mp-row[data-dm] .mp-nmn");
  await expect(names).toHaveCount(3);
  const cut = await names.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent ?? ""));
  expect(cut, "names cut short").toEqual([]);
  await shot(page, page.locator(".mp-card").first(), info, "models-720");
});

test.describe("HTML drawn in a reply", () => {
  test.use({ seed: "files" });
  // QA 2026-12-06: the Code button showed only with the pointer on its own 24 px (the frame takes the
  // hover), and after switching, its tip changed to "Drawn" and stayed over the line above.
  test("shows its Code button at rest, and switching closes the tip; the way back is Preview", async ({ page, open, seededThread }, info) => {
    await open(`#thread=${seededThread ?? ""}`);
    await waitReady(page);
    const inline = page.getByTestId("chat.inline-html");
    await expect(inline).toHaveAttribute("data-fit", "");
    await page.mouse.move(2, 2);
    const code = inline.getByTestId("chat.inline-html.code");
    await expect.poll(() => code.evaluate((el) => getComputedStyle(el).opacity), "the Code button with the pointer elsewhere").toBe("1");
    await shot(page, inline, info, "inline-html-code-at-rest");
    await code.focus();
    const tip = page.locator("#tip");
    await expect(tip).toHaveText("Code");
    await page.keyboard.press("Enter");
    await expect(inline).toHaveAttribute("data-shown", "source");
    await expect(tip, "the tip closes on the switch").not.toHaveClass(/\bopen\b/);
    await expect(code).toHaveAttribute("aria-label", "Preview");
  });
});

// QA 2026-12-06: with no pictures, 1440 kept the inspector's divider and a blank right column.
test("empty Pictures at 1440 is the empty line alone, centred", async ({ page, open }, info) => {
  await open();
  await waitReady(page);
  await page.getByTestId("sidebar.foot.pictures").click();
  const empty = page.locator(".pics-empty p");
  await expect(empty).toBeVisible();
  await expect(page.locator(".pics-insp")).toHaveCount(0);
  const [line, body] = [await empty.boundingBox(), await page.locator(".pics-body").boundingBox()];
  if (line === null || body === null) throw new Error("Pictures is not on screen");
  expect(Math.abs(line.x + line.width / 2 - (body.x + body.width / 2)), "the line's centre from the screen's").toBeLessThanOrEqual(2);
  await shot(page, page.locator(".pics-body"), info, "pictures-empty-1440");
});

test.describe("the picker on a phone", () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, scenario: "long-name" });
  // QA 2026-12-06: a long name was cut to one line ("huihui_ai/gemma…") and a phone has no hover tip.
  test("a long model name takes two lines and its row keeps its height", async ({ page, open }, info) => {
    await open();
    await waitReady(page);
    await page.locator("#modelBtn").tap();
    await page.locator("#pkSearch").fill("heretic");
    const row = page.locator(`#picker .pk-r[data-m="${LONG_NAME}"]`);
    await expect(row).toBeVisible();
    const seen = await row.evaluate((el) => {
      const nm = el.querySelector<HTMLElement>(".pk-nm");
      if (nm === null) throw new Error("The row has no name");
      const r = document.createRange();
      r.selectNodeContents(nm);
      // lines a reader sees: a clamped name's later lines still have boxes, below the name's own
      const bottom = nm.getBoundingClientRect().bottom + 1;
      const shown = [...r.getClientRects()].filter((b) => b.bottom <= bottom);
      return { lines: new Set(shown.map((b) => Math.round(b.top))).size, row: el.getBoundingClientRect().height, sideways: nm.scrollWidth - nm.clientWidth };
    });
    expect(seen).toEqual({ lines: 2, row: 44, sideways: 0 });
    await shot(page, row, info, "picker-phone-long-name");
  });
});
