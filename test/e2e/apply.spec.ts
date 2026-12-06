/// <reference lib="dom" />
// Apply, one journey: a chat whose model wrote files shows the Apply button; the
// browser build takes a typed folder, lists what is new and changed with a diff,
// writes only that on confirm, and leaves the folder's other files alone.
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, waitReady } from "./fixtures.ts";
import { MADE_REPORT } from "./seed.ts";

test.use({ seed: "files" });

test("Apply lists new and changed files with a diff, then writes them into a typed folder", async ({ page, open }, info) => {
  const target = mkdtempSync(path.join(tmpdir(), "gl-apply-e2e-"));
  writeFileSync(path.join(target, "report.md"), MADE_REPORT.replace("Rooms: 310", "Rooms: 290"));
  writeFileSync(path.join(target, "notes.txt"), "mine\n");
  await open(); await waitReady(page);
  await page.locator(".sb-row", { hasText: "Trip budget" }).click();

  await test.step("the typed folder lists one new and one changed file, with the change as a diff", async () => {
    await page.getByTestId("workspace.apply.open").click();
    await page.getByTestId("workspace.apply.path").fill(target);
    await page.getByTestId("workspace.apply.list").click();
    const items = page.getByTestId("workspace.apply.item");
    await expect(items).toHaveCount(2);
    await expect(items.filter({ hasText: "pages/chart.html" })).toHaveAttribute("data-change", "new");
    const changed = items.filter({ hasText: "report.md" });
    await expect(changed).toHaveAttribute("data-change", "changed");
    await changed.locator("summary").click();
    await expect(changed.locator(".ap-diff")).toContainText("-- Rooms: 290");
    await expect(changed.locator(".ap-diff")).toContainText("+- Rooms: 310");
    await expect(page.getByTestId("workspace.apply.body")).toContainText("Nothing in the folder is deleted.");
    await page.getByTestId("ui.dialog.panel").screenshot({ path: info.outputPath("tools-apply.png") });
  });

  await test.step("confirm writes exactly the list and nothing else", async () => {
    await page.getByTestId("workspace.apply.confirm").click();
    await expect(page.getByTestId("workspace.apply.done")).toContainText("Wrote 2 files");
    expect(readFileSync(path.join(target, "report.md"), "utf8")).toBe(MADE_REPORT);
    expect(readdirSync(target).toSorted()).toEqual(["notes.txt", "pages", "report.md"]);
    expect(readFileSync(path.join(target, "notes.txt"), "utf8")).toBe("mine\n");
    await page.getByTestId("workspace.apply.close").click();
    await expect(page.getByTestId("ui.dialog.panel")).toHaveCount(0);
  });
});
