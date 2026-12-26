// Settings › Packages: one grid, a shelf per row and a language per column, over a disk bar.
// Shelves download from the stack's throttled fake host (test/fake-packages.ts), never PyPI or npm.
// The Data shelf's Python wheel arrives altered the first time, so it fails with its reason and
// Retry finishes it. Switching off mid-download cancels it, and switching a shelf off frees its
// disk. Shots at 1440 and 360 go with the results.
import { expect, listButton, navButton, test, waitReady } from "./fixtures.ts";

test.skip(process.platform !== "linux", "Packages for the shell are Linux only for now");
test.use({ viewport: { width: 1440, height: 900 } });

test("a shelf downloads with progress, a bad file fails with Retry, and switching off frees the disk", async ({ page, open, browser }, info) => {
  test.setTimeout(60_000);
  await open();
  await waitReady(page);
  await page.keyboard.press("Control+Comma");
  await navButton(page, "Packages").click();
  await expect(page.locator(".set h1").first()).toHaveText("Packages");
  const disk = page.getByTestId("settings.packages.disk");
  const cell = (id: string) => page.getByTestId(`settings.packages.cell-${id}`);
  await expect(disk).toContainText("0 MB in files, 0 shelves on");
  await expect(page.locator(".pk-grid")).toContainText("in Web and apps");
  await expect(page.getByTestId("settings.packages.head-python"), "before any switch the runtime's size is named").toHaveAttribute("data-tip", /^Python 3\.\d+ runtime, \d+ MB, comes with the first shelf$/);

  await page.getByTestId("settings.packages.switch-starter-python").click();
  await expect(cell("starter-python"), "the runtime and the wheel take about two seconds at the fake's pace").toHaveAttribute("data-state", "downloading");
  await expect(cell("starter-python")).toHaveAttribute("data-state", "on", { timeout: 15_000 });
  await expect(disk).toContainText("1 shelf on");
  await expect(page.getByTestId("settings.packages.runtimes"), "the grey part of the bar is named").toHaveAttribute("data-tip", /^Runtimes: Python 3\.\d+, \d+ MB$/);
  await expect(disk).not.toContainText("0 MB in files");

  await page.getByTestId("settings.packages.switch-data-python").click();
  await expect(cell("data-python")).toHaveAttribute("data-state", "failed", { timeout: 15_000 });
  await expect(page.locator(".pk-why")).toHaveText("Python: pybeta-1.0-py3-none-any.whl did not match its checksum; nothing was installed.");
  await page.screenshot({ path: info.outputPath("packages-failed-1440.png") });
  await page.getByTestId("settings.packages.retry-data-python").click();
  await expect(cell("data-python")).toHaveAttribute("data-state", "on", { timeout: 15_000 });
  await expect(page.locator(".pk-why")).toHaveCount(0);
  await page.getByTestId("settings.packages.switch-web-node").click();
  await expect(cell("web-node")).toHaveAttribute("data-state", "on", { timeout: 15_000 });
  await expect(disk).toContainText("3 shelves on");
  await page.screenshot({ path: info.outputPath("packages-1440.png") });

  const before = await disk.locator("b").textContent();
  await page.getByTestId("settings.packages.switch-starter-node").click();
  await expect(cell("starter-node"), "TypeScript needs its own runtime, so this takes a few seconds").toHaveAttribute("data-state", "downloading");
  await page.getByTestId("settings.packages.switch-starter-node").click();
  await expect(cell("starter-node"), "switching off mid-download cancels it").toHaveAttribute("data-state", "off");
  await expect(disk.locator("b"), "and keeps nothing of it").toHaveText(before ?? "");
  await expect(disk).toContainText("3 shelves on");

  await page.getByTestId("settings.packages.switch-starter-python").click();
  await expect(cell("starter-python")).toHaveAttribute("data-state", "off");
  await expect(cell("data-python"), "the other Python shelf keeps the runtime and stays on").toHaveAttribute("data-state", "on");
  await expect(disk).toContainText("2 shelves on");
  await expect(disk.locator("b")).not.toHaveText(before ?? "");

  // why: a phone has its own Settings (drawer, list, page), which a resized desktop page never reaches
  const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  const small = await phone.newPage();
  await small.addInitScript(() => localStorage.setItem("gates-local.first-run-done", "1"));
  await small.goto(page.url());
  await waitReady(small);
  await small.getByTestId("chat.header.open-threads").tap();
  await expect(small.getByTestId("sidebar.foot.settings")).toBeInViewport();
  await small.getByTestId("sidebar.foot.settings").tap();
  await expect(listButton(small, "Packages"), "the list says how many are on").toContainText("2 on");
  await listButton(small, "Packages").tap();
  const grid = small.locator(".pk-grid");
  await expect(grid).toBeVisible();
  await expect(small.getByTestId("settings.packages.cell-data-python")).toHaveAttribute("data-state", "on");
  await small.locator(".set").evaluate((e) => Promise.all(e.getAnimations({ subtree: true }).map((a) => a.finished)));
  const overflow = await grid.evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(overflow, "the grid fits a phone's width").toBeLessThanOrEqual(0);
  await small.screenshot({ path: info.outputPath("packages-360.png"), fullPage: true });
  await phone.close();
});
