// Journey: Escape in the thread search. The first Escape clears the words and
// keeps the field, ready for the next search; with nothing left to clear, the
// next Escape hands the keys to the message box.
import { expect, test, waitReady } from "./fixtures.ts";

test("Escape in thread search clears and keeps the field, then a second Escape goes to the message box", async ({ page, open }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open();
  await waitReady(page);
  const input = page.locator("#searchIn");

  await page.keyboard.press("Control+k");
  await expect(input).toBeFocused();
  await page.keyboard.type("backup");
  await page.keyboard.press("Escape");
  await expect(input, "Esc clears the words").toHaveValue("");
  await expect(input, "and keeps the field for the next search").toBeFocused();

  await page.keyboard.type("trip");
  await expect(input, "typing goes straight back into the field").toHaveValue("trip");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("#ta"), "with nothing to clear, the message box takes the keys").toBeFocused();
  await page.keyboard.type("hi");
  await expect(page.locator("#ta")).toHaveValue("hi");
  await expect(input).toHaveValue("");
});
