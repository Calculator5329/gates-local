/// <reference lib="dom" />
// Save as PDF in the desktop app: real Electron main, preload, built client and
// server; only the runtime/GPU are fakes and the save dialog answers by itself.
// A page and a markdown file a reply wrote print to PDF in main's hidden window.
// An HTML file is one box: a bar with its name and buttons, then its page. The
// bar's arrow asks the system to open that chat's own file (the opener is a
// stand-in; no browser starts).
import { execFile } from "node:child_process";
import { copyFile, readFile } from "node:fs/promises";
import { mkdtempSync, mkdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { _electron as electron } from "@playwright/test";
import { FAKE_URL, ROOT } from "./env.ts";
import { expect, test, waitReady } from "./fixtures.ts";
import { seedFiles } from "./seed.ts";

test.skip(process.platform === "linux" && !process.env["DISPLAY"], "no display: the desktop app needs an X server on Linux");

test.beforeAll(async () => {
  await promisify(execFile)("pnpm", ["--filter", "@gates-local/desktop", "build"], { cwd: ROOT });
});

test("desktop: a written page and a markdown file save as PDF through the save dialog", async ({ seededThread }, info) => {
  void seededThread;
  const work = mkdtempSync(path.join(tmpdir(), "gates-files-desktop-"));
  const data = path.join(work, "data");
  mkdirSync(data);
  const thread = seedFiles(path.join(data, "threads.sqlite"), Date.now());
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GATES_LOCAL_USER_DATA: path.join(work, "profile"),
    GATES_LOCAL_DATA_DIR: data,
    GATES_LOCAL_OLLAMA_URL: FAKE_URL,
    GATES_LOCAL_COMFY_URL: "http://127.0.0.1:1",
    GATES_LOCAL_OLLAMA_BINARY: "none",
    GATES_LOCAL_RUNTIME: "discover-only",
    GATES_LOCAL_NVIDIA_SMI: path.join(ROOT, `test/fake-ollama/nvidia-smi.${process.platform === "linux" ? "sh" : "ts"}`),
    GATES_LOCAL_MEMINFO: path.join(ROOT, "test/fake-ollama/meminfo.txt"),
    XDG_DATA_HOME: path.join(work, "xdg"),
  };
  for (const key of ["ELECTRON_RUN_AS_NODE", "GATES_LOCAL_WEB_URL", "GATES_LOCAL_WEB", "GATES_LOCAL_SERVER_ENTRY"]) delete env[key];
  const app = await electron.launch({
    executablePath: createRequire(path.join(ROOT, "apps/desktop/package.json"))("electron") as string,
    args: [path.join(ROOT, "apps/desktop"), "--ozone-platform=x11"],
    // Playwright turns Chromium's sandbox off unless asked; with it off a snippet shows as code
    chromiumSandbox: true,
    env: Object.fromEntries(Object.entries(env).flatMap(([key, value]) => value === undefined ? [] : [[key, value]])),
  });
  try {
    const page = await app.firstWindow();
    await page.waitForURL("gates-local://app/index.html");
    await page.evaluate((id) => {
      localStorage.setItem("gates-local.first-run-done", "1");
      location.hash = `thread=${id}`;
    }, thread);
    await page.reload();
    await waitReady(page);
    const cards = page.getByTestId("chat.file");
    await expect(cards).toHaveCount(2);
    // the drawn page under the chart's card pushes the snippet above the window; a frame off screen reports no height
    await page.getByTestId("chat.inline-html").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("chat.inline-html")).toHaveAttribute("data-fit", "");
    // the snippet draws on the reply's own background: the frame shares the app's colour scheme
    const frame = await page.getByTestId("chat.inline-html.frame").elementHandle();
    const inside = await frame?.contentFrame();
    if (!inside) throw new Error("The inline frame has no page");
    const scheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    expect(await inside.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(scheme);
    // the HTML file is drawn inside its own box, under the bar: the window's frame guard lets its page address in
    const file = cards.nth(1);
    await expect(file.getByTestId("chat.file.page.frame")).toBeVisible();
    await expect(file.getByTestId("chat.file.page.frame").contentFrame().getByRole("heading", { name: "Costs by day" })).toBeVisible();
    // the bar holds every button the desktop app has for an HTML file, above the page and inside the box
    const [whole, inner] = [await file.boundingBox(), await file.getByTestId("chat.file.page").boundingBox()];
    if (whole === null || inner === null) throw new Error("The file is not on screen");
    for (const id of ["chat.file.code", "chat.file.save", "chat.file.save-pdf", "chat.file.open"]) {
      const button = await file.getByTestId(id).boundingBox();
      if (button === null) throw new Error(`${id} is not on screen`);
      expect(button.y, id).toBeGreaterThanOrEqual(whole.y);
      expect(button.y + button.height, id).toBeLessThanOrEqual(inner.y);
      expect(button.x + button.width, id).toBeLessThanOrEqual(whole.x + whole.width);
    }
    // the arrow sends the chat and the file's name; main answers with that chat's own file
    await app.evaluate(({ shell }) => {
      shell.openExternal = (url) => { Reflect.set(globalThis, "openedOutside", url); return Promise.resolve(); };
    });
    await cards.nth(1).getByTestId("chat.file.open").click();
    const inWorkspace = pathToFileURL(path.join(realpathSync(data), "workspaces", thread, "pages", "chart.html")).href;
    await expect.poll(() => app.evaluate(() => Reflect.get(globalThis, "openedOutside") as unknown)).toBe(inWorkspace);
    for (const [n, name] of [[1, "files-save-as.pdf"], [0, "files-save-as-markdown.pdf"]] as const) {
      const to = path.join(work, name);
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath });
      }, to);
      await cards.nth(n).getByTestId("chat.file.save-pdf").click();
      // a whole PDF starts with its header and ends with its trailer
      await expect.poll(() => readFile(to).then((b) => { const s = b.toString("latin1"); return s.startsWith("%PDF-") && s.trimEnd().endsWith("%%EOF"); }, () => false), { timeout: 20_000 }).toBe(true);
      await copyFile(to, info.outputPath(name));
    }
    await page.screenshot({ path: info.outputPath("files-desktop.png") });
  } finally {
    await app.close();
  }
});
