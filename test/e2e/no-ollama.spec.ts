// Journey: Ollama does not answer as Ollama (another program holds its port), and the owner sets a
// folder of GGUF files and a llama-server in Settings › Runtime. The folder then counts as a
// runtime: Runtime settings names Ollama's state and the folder's on their own rows, the message
// box opens, and the picker lists the folder's model. Shots of both screens go to the output.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { writeGguf } from "../../apps/server/src/runtime/gguf-fixture.ts";
import { expect, test } from "./fixtures.ts";

const FILE = "tiny-chat-Q4_K_M.gguf";

test.use({ scenario: "wrong-service", runtimeMode: "system", controlledRuntimePorts: true });

// Guards the no-Ollama gap: with Ollama down the picker was empty though the folder's files run (brief four-noollama, 2026-12-06).
test("with Ollama unreachable, a folder of model files lists in the picker and the message box opens", async ({ page, open }, info) => {
  const folder = info.outputPath("models");
  mkdirSync(folder, { recursive: true });
  writeGguf(path.join(folder, FILE), { "general.architecture": "fakearch", "fakearch.context_length": 32768, "tokenizer.chat_template": "{{ messages }}" });
  // listing reads only the file's header, so the llama-server here never has to run
  const server = info.outputPath("llama-server");
  writeFileSync(server, "#!/bin/sh\nexit 0\n");
  chmodSync(server, 0o755);

  await open();
  await expect(page.locator(".composer")).toHaveClass(/blocked/);
  await page.keyboard.press("Control+Comma");
  await page.getByTestId("settings.nav.open-runtime").click();
  for (const [id, value] of [["settings.runtime.model-files", folder], ["settings.runtime.llama-server", server]] as const) {
    const input = page.getByTestId(id);
    await input.fill(value);
    await input.press("Enter");
    await expect(input).toHaveValue(value);
  }
  await expect(page.locator(".stat").filter({ hasText: /^Ollama · / })).toBeVisible();
  await expect(page.getByText("1 GGUF file found. They run with or without Ollama.")).toBeVisible();
  await page.mouse.move(2, 2);
  await page.screenshot({ path: info.outputPath("noollama-runtime.png"), animations: "disabled" });
  await page.keyboard.press("Escape");

  await expect(page.locator(".composer")).not.toHaveClass(/blocked/);
  await page.locator("#modelBtn").click();
  await page.locator("#pkSearch").fill("tiny");
  const row = page.locator(`#picker .pk-r[data-m="${FILE}"]`);
  await expect(row.getByTestId("models.picker.file-model")).toHaveAccessibleName("Model file, runs on llama-server");
  await expect(row.getByTestId("models.picker.select")).toBeEnabled();
  await page.screenshot({ path: info.outputPath("noollama-picker.png"), animations: "disabled" });
});
