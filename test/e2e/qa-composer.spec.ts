// A refused attachment in a strip already wider than the composer: the bug it guards happened
// (2026-12-06), a 51 MB file's chip landed past the strip's right edge with nothing on screen
// saying why Send had gone grey.
import type { Page } from "@playwright/test";
import { expect, test, waitReady } from "./fixtures.ts";

async function chooseFiles(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.locator("#plusBtn").click();
  const chooser = page.waitForEvent("filechooser");
  await page.locator("#plusMenu [data-attach]").click();
  await (await chooser).setFiles(files);
}

test("a refused file added past the strip's edge is brought into view, marked apart, and named in Send's tip", async ({ page, open }) => {
  await open(); await waitReady(page);
  const good = Array.from({ length: 5 }, (_, i) => ({ name: `quarterly-report-draft-with-a-long-name-${i + 1}.txt`, mimeType: "text/plain", buffer: Buffer.from(`notes ${i + 1}\n`) }));
  await chooseFiles(page, good);
  const strip = page.getByTestId("chat.composer.form").locator(".att");
  await expect(strip.getByTestId("chat.attachment.file")).toHaveCount(5);
  await strip.evaluate((el) => { el.scrollLeft = 0; });
  expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth), "the strip overflows").toBe(true);

  // why: Playwright refuses a chooser buffer over 50 MB, so the big file is made in the page and dropped
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(51 * 1024 ** 2)], "ledger.bin", { type: "application/octet-stream" }));
    for (const type of ["dragenter", "dragover", "drop"]) window.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  const chip = strip.locator(".attachment.refused");
  await expect(chip).toContainText("over 50 MB");
  await expect(chip).toBeInViewport({ ratio: 1 });
  await expect(chip).toHaveCSS("border-top-style", "dashed");
  const send = page.getByTestId("chat.composer.send");
  await expect(send).toHaveAttribute("aria-disabled", "true");
  await expect(send).toHaveAttribute("data-tip", "Remove ledger.bin: over 50 MB");
});
