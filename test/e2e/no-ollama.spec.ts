// Journey: Ollama does not answer as Ollama (another program holds its port), and the owner sets a
// folder of GGUF files and a llama-server in Settings › Runtime. The folder then counts as a
// runtime: Runtime settings names Ollama's state and the folder's on their own rows, the message
// box opens, and the picker lists the folder's model. Shots of both screens go to the output.
// Then from first run with the folder already set: its found screen, and the thread quiet about
// Ollama in each down state until a download is asked for.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@gates-local/contracts";
import { writeGguf } from "../../apps/server/src/runtime/gguf-fixture.ts";
import { SERVER_PORT, TOKEN } from "./env.ts";
import { expect, test } from "./fixtures.ts";
import { fakeRuntime, type Status } from "./runtime-fake.ts";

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

const down: Record<string, (r: Status) => Status> = {
  "not-installed": (r) => ({ ...r, state: "missing", owner: "none", detail: "Ollama isn't installed." }),
  "not-running": (r) => ({ ...r, state: "stopped", owner: "none", detail: "Ollama isn't running." }),
  // what the server reports for an address nothing answers on (no-ollama.test.ts)
  "unreachable": (r) => ({ ...r, state: "missing", owner: "none", baseUrl: "http://127.0.0.1:9", detail: "Nothing answers at http://127.0.0.1:9." }),
  "start-failed": (r) => ({ ...r, state: "error", owner: "app", failure: "start", detail: "Ollama did not start." }),
  "port-taken": (r) => ({ ...r, state: "wrong-service", owner: "none", detail: "A service on this port is not Ollama." }),
};

test.describe("from first run", () => {
  test.use({ skipFirstRun: false, allowedErrors: [/needs Ollama|Ollama is not running/] });

  // Guards brief four-cap, 2026-12-06: a red Ollama card sat behind the picker while a folder model chatted.
  test("with a folder set first run offers its model, and the thread names Ollama only once a download is asked for", async ({ page, open }, info) => {
    const folder = info.outputPath("models");
    mkdirSync(folder, { recursive: true });
    writeGguf(path.join(folder, FILE), { "general.architecture": "fakearch", "fakearch.context_length": 32768, "tokenizer.chat_template": "{{ messages }}" });
    const server = info.outputPath("llama-server");
    writeFileSync(server, "#!/bin/sh\nexit 0\n");
    chmodSync(server, 0o755);
    const client = createClient(new WebSocket(`ws://127.0.0.1:${SERVER_PORT}/?token=${TOKEN}`));
    try { await client.call("settings.update", { modelFilesFolder: folder, llamaServerPath: server }); } finally { client.close(); }
    const runtime = await fakeRuntime(page, undefined);
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), animations: "disabled" });

    await open();
    await expect(page.locator(".fr")).toContainText("Model files · 1 chat model");
    await expect(page.locator(".fr")).toContainText("tiny chat");
    await page.mouse.move(2, 2);
    await shot("firstrun-folder");
    await page.getByTestId("first-run.cta.go").click();
    await expect(page.locator(".composer")).not.toHaveClass(/blocked/);

    const banner = page.locator(".banner");
    // soft and short, so a run on the old code still shoots every state; ollama-quiet.test.ts holds the rule
    const none = { timeout: 1500 };
    await expect.soft(banner, "looking for Ollama").toHaveCount(0, none);
    await shot("quiet-looking");
    for (const [name, state] of Object.entries(down)) {
      runtime.set(state);
      await expect(page.locator(".composer")).not.toHaveClass(/blocked/);
      await expect.soft(banner, name).toHaveCount(0, none);
      await shot(`quiet-${name}`);
    }
    runtime.real();

    await page.locator("#modelBtn").click();
    await page.getByTestId("models.picker.download-models").click();
    await page.getByTestId("models.offered.download").first().click();
    // Guards a QA finding, 2026-12-06: a typed download the server took and then failed cleared the name and said nothing.
    const typedName = page.getByTestId("models.custom.name");
    await typedName.fill("qwen3.5:4b");
    await page.getByTestId("models.download.start").click();
    await expect(page.locator(".srow .act-err").filter({ hasText: "Ollama is not running" })).toBeVisible();
    await expect(typedName).toHaveValue("qwen3.5:4b");
    await page.keyboard.press("Escape");
    await expect(banner).toContainText("Another program is where Ollama should be");
    await page.mouse.move(2, 2);
    await shot("quiet-download-asked");
  });
});
