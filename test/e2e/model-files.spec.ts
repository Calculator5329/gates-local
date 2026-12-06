// Journey: the owner points Settings › Runtime at a folder of GGUF files. The file shows in the
// model picker with its llama-server mark, becomes the chat's model when picked, and its Start
// flags save under Instructions › Per model. Listing reads only the file's header, so no
// llama-server program is needed here.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { writeGguf } from "../../apps/server/src/runtime/gguf-fixture.ts";
import { expect, test, waitReady } from "./fixtures.ts";

const FILE = "tiny-chat-Q4_K_M.gguf";

// Guards the first batch's gap: the folder-model picker had no browser check (brief four-followup, 2026-12-06).
test("a folder's model file lists in the picker, can be picked, and keeps its Start flags", async ({ page, open }) => {
  const folder = test.info().outputPath("models");
  mkdirSync(folder, { recursive: true });
  writeGguf(path.join(folder, FILE), { "general.architecture": "fakearch", "fakearch.context_length": 32768, "tokenizer.chat_template": "{{ messages }}" });

  await open();
  await waitReady(page);
  await page.keyboard.press("Control+Comma");
  await page.getByTestId("settings.nav.open-runtime").click();
  const files = page.getByTestId("settings.runtime.model-files");
  await files.fill(folder);
  await files.press("Enter");
  await expect(files).toHaveValue(folder);
  await page.keyboard.press("Escape");

  await page.locator("#modelBtn").click();
  await page.locator("#pkSearch").fill("tiny");
  const row = page.locator(`#picker .pk-r[data-m="${FILE}"]`);
  await expect(row.getByTestId("models.picker.file-model")).toHaveAccessibleName("Model file, runs on llama-server");
  await row.getByTestId("models.picker.select").click();
  await expect(page.locator("#picker")).toBeHidden();
  await expect(page.locator("#modelBtn")).toContainText(/tiny/i);

  await page.keyboard.press("Control+Comma");
  await page.getByTestId("settings.nav.open-instructions").click();
  await page.getByTestId("settings.instructions.scope-model").click();
  // the model is named as the picker names it, never by its folder path
  const shipsWith = page.getByTestId("settings.model-defaults.toggle");
  await expect(shipsWith).toHaveText("What tiny chat ships with");
  await shipsWith.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("followup-start-flags-after.png"), animations: "disabled" });
  const flags = page.getByTestId("settings.model.start-flags");
  await flags.fill("--fit off");
  await flags.press("Enter");
  await expect(flags).toHaveValue("--fit off");
  // a fresh Instructions screen shows the flags the server saved, not the typed text
  await page.keyboard.press("Escape");
  await waitReady(page);
  await page.keyboard.press("Control+Comma");
  await page.getByTestId("settings.nav.open-instructions").click();
  await page.getByTestId("settings.instructions.scope-model").click();
  await expect(page.getByTestId("settings.model.start-flags")).toHaveValue("--fit off");
});
