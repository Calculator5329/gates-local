/// <reference lib="dom" />
// Journey: the phone path. The real server with the fake Ollama opens its
// phone listener (GATES_LOCAL_WEB_LISTEN=unix:<path>) on an owner-only Unix
// socket; a browser cannot open one, so the stack puts a Tailscale Serve
// stand-in (serve-standin.ts) in front of it on a loopback port, rewriting
// headers as Serve does for a unix: backend (Host localhost, X-Forwarded-Host,
// the source in X-Forwarded-For, its own Tailscale-User-Login). The page
// loads through it at a phone viewport, finds the server on its own origin
// (the same-origin meta) and streams a reply. The upgrade needs Serve's shape
// and the exact Origin, so an open socket proves both reached it. A request
// Serve would stamp with the owner's login but that came from this machine
// (a local dial to its own Tailscale address) is refused.
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import type { Page } from "@playwright/test";
import { CONTROL_URL } from "./env.ts";
import { fakeComfy } from "./fake-comfy.ts";
import { expect, listButton, sendMessage, stack, test } from "./fixtures.ts";
import { numberedRoute } from "./numbered-route.ts";
import { painted } from "./waits.ts";

test.use({ viewport: { width: 412, height: 915 } });

let comfy: Awaited<ReturnType<typeof fakeComfy>> | undefined;
test.afterEach(async () => { await comfy?.close(); comfy = undefined; });

async function phoneReset(seed?: "design", image?: { comfyUrl: string }, more: Record<string, unknown> = {}): Promise<{ port: number; socket: string }> {
  const body = { scenario: "models", ...more, phone: true, seed, ...(image === undefined ? {} : { comfyUrl: image.comfyUrl, imageTool: true }) };
  const r = await fetch(`${CONTROL_URL}/reset`, { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`/reset: ${r.status} ${await r.text()}`);
  const { phonePort, phoneSocket } = (await r.json()) as { phonePort?: unknown; phoneSocket?: unknown };
  if (typeof phonePort !== "number" || typeof phoneSocket !== "string") throw new Error("the stack gave no phone port or socket");
  return { port: phonePort, socket: phoneSocket };
}

/** Status of GET / straight to the socket, past the stand-in. */
function direct(socketPath: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const r = request({ socketPath, path: "/", headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    r.on("error", reject);
    r.end();
  });
}

test("a phone loads the client through Serve's stand-in, sends a message and sees the streamed reply", async ({ page }) => {
  const { port, socket } = await phoneReset();
  expect(port < 5286 || port > 5289).toBe(true);
  const origin = `http://127.0.0.1:${port}`;

  // Without Serve's headers the socket refuses even the page.
  expect(await direct(socket, {})).toBe(403);

  // Serve's full shape with this machine as the source: loopback, and an
  // interface address (tailscale0's when it is up) as a local dial to the
  // desktop's own Serve URL would carry.
  const own = Object.values(networkInterfaces()).flatMap((list) => (list ?? []).filter((a) => !a.internal).map((a) => a.address));
  const selves = ["127.0.0.1", "::1", ...own.filter((a) => a.startsWith("100.")).slice(0, 1), ...own.slice(0, 1)];
  for (const self of selves) {
    const r = await fetch(`${origin}/`, { headers: { "x-standin-source": self } });
    expect(r.status, `source ${self}`).toBe(403);
  }
  expect((await fetch(`${origin}/`)).status, "the phone's own source").toBe(200);

  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  const sockets: string[] = [];
  page.on("websocket", (ws) => sockets.push(ws.url()));
  await page.addInitScript(() => localStorage.setItem("gates-local.first-run-done", "1"));

  await page.goto(`${origin}/`);
  expect(await page.locator('meta[name="gates-local-server"]').getAttribute("content")).toBe("same-origin");
  // Connected and Ollama ready: the composer is open and a healthy runtime puts no dot on the footer's Settings icon
  // (checked only once the composer is up, so an unmounted sidebar cannot pass it).
  await expect(page.locator(".composer:not(.blocked)")).toBeAttached({ timeout: 10_000 });
  // the drawer is closed, so match the mounted gear by its label rather than by role
  await expect(page.locator('.sb-foot button[aria-label="Settings"]')).toHaveCount(1);
  await expect(page.locator(".sb-foot .fdot")).toHaveCount(0);
  // the one socket, to the page's own address, naming its window
  const opened = sockets.map((u) => new URL(u));
  expect(opened.map((u) => `${u.origin}${u.pathname}`)).toEqual([`ws://127.0.0.1:${port}/ws`]);
  expect(opened[0]?.searchParams.get("window")).toMatch(/^[\w-]{8,64}$/);

  await sendMessage(page, "Hello from the phone");
  await expect(page.locator(".turn.a .md").last()).toContainText("You asked: Hello from the phone", { timeout: 10_000 });
  expect(errors, "console errors").toEqual([]);
});

/**
 * The controls each section must at least offer on a phone; a section at 0 shows only read-only rows there.
 * Tools has Read files' Library link (Run commands needs no Library): its switches change settings, which a phone cannot, so they are words there.
 */
const SETTINGS_SECTIONS = [["General", 0], ["Models", 3], ["Instructions", 2], ["Library", 0], ["Tools", 1], ["Image generation", 0], ["Runtime", 1], ["Advanced", 0], ["Shortcuts", 0]] as const;

/** Every method asked for, which requests are still unanswered, and which the server refused as computer-only. */
function watchRequests(page: Page): { asked: string[]; open: Map<string, string>; refused: string[] } {
  const asked: string[] = [];
  const open = new Map<string, string>();
  const refused: string[] = [];
  page.on("websocket", (ws) => {
    ws.on("framesent", ({ payload }) => {
      const { id, method } = JSON.parse(payload.toString()) as { id?: string; method?: string };
      if (id !== undefined && method !== undefined) { asked.push(method); open.set(id, method); }
    });
    ws.on("framereceived", ({ payload }) => {
      const { type, id, error } = JSON.parse(payload.toString()) as { type?: string; id?: string; error?: { code?: string } };
      if (type !== "response" || id === undefined) return;
      if (error?.code === "forbidden") refused.push(open.get(id) ?? id);
      open.delete(id);
    });
  });
  return { asked, open, refused };
}

/** Shows a section of Settings; `anew` leaves it first, so nothing opened in it is still open. */
async function showSection(page: Page, section: string, anew = false): Promise<void> {
  if ((await page.locator('[role="menu"]:visible').count()) > 0) await page.keyboard.press("Escape");
  const bar = page.locator(".set-bar h2");
  if (!anew && (await bar.isVisible()) && (await bar.textContent()) === section) return;
  const back = page.getByTestId("settings.shell.back");
  if (await back.isVisible()) await back.click();
  if (!(await page.locator(".set-list").isVisible())) {
    await page.getByTestId("chat.header.open-threads").click();
    await page.getByTestId("sidebar.foot.settings").click();
  }
  await listButton(page, section).click();
  await expect(bar).toHaveText(section);
}

/** What a tap can open over the rest: a menu, a warning, a "sure?" box or a dialog. The last one is on top. */
const topLayer = (page: Page) => page.locator(':is([role="menu"], [role="alertdialog"], .cfm, .mp-dlg):visible').last();
const inLayer = (page: Page) => topLayer(page).locator(":is(button, input):visible:not([disabled])");
/** Which layer is on top, or null. */
const layerName = async (page: Page) => (await topLayer(page).count()) === 0 ? null : topLayer(page).evaluate((el) => el.id || el.getAttribute("aria-label") || el.className);

/**
 * Taps everything in the layer `open` leaves on screen, each from a fresh `open`, and everything
 * in a layer such a tap opens in turn. Answers the words of each control it tapped.
 */
async function tapBehind(page: Page, open: () => Promise<void>): Promise<string[]> {
  await open();
  await painted(page);
  const name = await layerName(page);
  if (name === null) return [];
  const tapped: string[] = [];
  const count = await inLayer(page).count();
  for (let i = 0; i < count; i++) {
    const tap = async () => {
      await open();
      await expect.poll(() => layerName(page)).toBe(name);
      const control = inLayer(page).nth(i);
      tapped.push((await control.innerText()).split("\n")[0] || (await control.getAttribute("aria-label")) || name);
      // an item drawn as off still takes a finger's tap, which must write nothing either
      await control.click({ timeout: 5000, force: (await control.getAttribute("aria-disabled")) === "true" });
    };
    await tap();
    await painted(page);
    const next = await layerName(page);
    if (next !== null && next !== name) tapped.push(...await tapBehind(page, tap));
  }
  return [...new Set(tapped)];
}

/**
 * Taps every button and switch a section shows, once each from a clean section, then everything in
 * a menu or confirmation such a tap opens. Answers how many controls there were and what was behind them.
 * `waiting` holds the page's unanswered requests: a section's controls are counted once its reads are in.
 */
async function tapEverything(page: Page, section: string, atLeast: number, waiting: ReadonlyMap<string, string>): Promise<{ count: number; behind: string[] }> {
  const whole = async () => {
    await expect.poll(() => [...waiting.values()], { message: `what ${section} asked for` }).toEqual([]);
    await painted(page);
  };
  await showSection(page, section);
  await whole();
  const controls = page.locator('.set-in :is(button, [role="switch"]):visible:not([disabled])');
  await expect.poll(() => controls.count(), { message: `controls in ${section}` }).toBeGreaterThanOrEqual(atLeast);
  const count = await controls.count();
  const behind: string[] = [];
  for (let i = 0; i < count; i++) {
    behind.push(...await tapBehind(page, async () => {
      await showSection(page, section, true);
      await whole();
      await expect.poll(() => controls.count()).toBeGreaterThan(i);
      await controls.nth(i).click({ timeout: 5000 });
    }));
  }
  return { count, behind };
}

/** The chat with nothing open over it. */
async function bareChat(page: Page): Promise<void> {
  const back = page.getByTestId("settings.shell.back");
  if (await back.isVisible()) await back.click();
  const done = page.getByTestId("settings.shell.done");
  if (await done.isVisible()) await done.click();
  if ((await layerName(page)) !== null) await page.keyboard.press("Escape");
  await expect(topLayer(page)).toHaveCount(0);
  if (await page.locator("#app.drawer").count() > 0) await page.keyboard.press("Escape");
  await expect(page.locator("#app.drawer")).toHaveCount(0);
}

test("the phone reads, sends, stops and switches models, and nothing it offers is refused", async ({ page }) => {
  test.setTimeout(120_000);
  test.info().annotations.push({ type: "budget", description: "Every control of nine Settings sections tapped from a clean section, and everything in the menus they open." });
  // image generation set up on the computer, with Tools › Make images on
  comfy = await fakeComfy();
  const { port } = await phoneReset("design", { comfyUrl: comfy.url });
  const { open, refused } = watchRequests(page);
  await page.addInitScript(() => localStorage.setItem("gates-local.first-run-done", "1"));
  await page.goto(`http://127.0.0.1:${port}/`);
  await expect(page.locator(".composer:not(.blocked)")).toBeAttached({ timeout: 10_000 });

  // Open a thread from the drawer; its menu can rename but not delete.
  await page.getByTestId("chat.header.open-threads").click();
  await page.locator(".sb .sb-row .sb-thread").first().focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.locator("#threadMenu")).toHaveClass(/\bopen\b/);
  await expect(page.getByTestId("sidebar.thread-menu.rename")).toBeVisible();
  await expect(page.getByTestId("sidebar.thread-menu.delete")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.locator(".sb .sb-row .sb-thread").first().click();
  await expect(page.locator(".turn").first()).toBeVisible();

  // Send, then stop while the reply is still coming.
  await stack.scenario("slow-drip", { holdAfterTokens: 46 });
  const replies = await page.locator(".turn.a").count();
  await sendMessage(page, "Stop this one");
  await expect(page.locator(".turn.a").nth(replies).locator(".md")).not.toBeEmpty();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.locator(".turn.a .a-act.stop .s").last()).toHaveText(/^\d+ s$/);
  await stack.scenario("models");

  // Pick another installed model. Downloading a new one is not offered.
  await page.locator("#modelBtn").click();
  await expect(page.getByTestId("models.picker.download-models")).toHaveCount(0);
  await page.locator('#picker .pk-r[data-m="gemma4:12b"] .pk-select').click();
  await page.locator('#picker [data-ctx="32768"]').click();
  await expect(page.locator("#picker")).toBeHidden({ timeout: 10_000 });
  await expect(page.locator("#modelBtn")).toContainText("Gemma 4 12B");

  await page.getByTestId("chat.header.open-threads").click();
  await page.getByTestId("sidebar.foot.settings").click();
  await expect(page.locator(".set-list")).toBeVisible();

  await showSection(page, "Models");
  await expect(page.getByTestId("models.list.installed")).toBeVisible();
  await expect(page.getByTestId("models.offered.download")).toHaveCount(0);
  await expect(page.getByTestId("models.custom.name")).toHaveCount(0);
  await page.getByTestId("models.row-menu.open").first().click();
  await expect(page.getByTestId("models.row-menu.copy-name")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Use as default|Remove/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await showSection(page, "Library");
  await expect(page.locator(".set-in")).toContainText("Available on the computer.");

  // Tap every control the phone still shows, and what those open: a writer someone forgot to gate is refused here.
  const tapped: Record<string, unknown> = {};
  for (const [section, atLeast] of SETTINGS_SECTIONS) tapped[section] = await tapEverything(page, section, atLeast, open);
  expect(tapped["Models"], "the sweep reached inside a model's menu").toMatchObject({ behind: expect.arrayContaining([expect.stringMatching(/Ollama name|Copied|Couldn't copy/)]) });

  // Make images, turned on at the computer: the phone shows it on, with no switch to tap.
  await showSection(page, "Tools");
  const makeImages = page.locator('.set-in [data-tool="images"]');
  await expect(makeImages).toContainText("Make images");
  await expect(makeImages.locator(".sv")).toHaveText("On");
  await expect(makeImages.getByRole("switch")).toHaveCount(0);

  await expect.poll(() => [...open.values()], { message: "every request was answered" }).toEqual([]);
  expect(refused, "no control, menu item or confirmation the phone offers was refused").toEqual([]);
});

test("a chat's menus and the warning before a send stops another chat offer nothing the phone may not do", async ({ page }) => {
  test.info().annotations.push({ type: "budget", description: "Every item of three menus tapped from a bare chat, then one chat's reply stopped for another's." });
  const { port } = await phoneReset("design");
  const { asked, open, refused } = watchRequests(page);
  await page.addInitScript(() => localStorage.setItem("gates-local.first-run-done", "1"));
  await page.goto(`http://127.0.0.1:${port}/`);
  await expect(page.locator(".composer:not(.blocked)")).toBeAttached({ timeout: 10_000 });

  const threadMenu = async () => {
    await bareChat(page);
    await page.getByTestId("chat.header.open-threads").click();
    await page.locator(".sb .sb-row .sb-thread").first().focus();
    await page.keyboard.press("Shift+F10");
  };
  const composerMenu = (button: string) => async () => { await bareChat(page); await page.getByTestId(button).click(); };
  const tapped = {
    thread: await tapBehind(page, threadMenu),
    add: await tapBehind(page, composerMenu("chat.composer.add")),
    options: await tapBehind(page, composerMenu("chat.composer.options")),
  };
  expect(tapped.thread).toEqual(expect.arrayContaining(["Rename", "Export as Markdown"]));
  expect(tapped.add).toEqual(expect.arrayContaining(["Attach a file"]));
  expect(tapped.options).toEqual(expect.arrayContaining(["Thinking"]));
  await bareChat(page);

  // one chat answers on the bigger model; a send on the other must stop it, and says so first
  await stack.scenario("slow-drip", { holdAfterTokens: 46 });
  const pick = async (model: string) => {
    await page.locator("#modelBtn").click();
    await page.locator(`#picker .pk-r[data-m="${model}"] .pk-select`).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#picker")).toBeHidden();
  };
  await pick("gemma4:12b");
  await sendMessage(page, "Keep answering");
  await expect(page.locator(".turn.a .md").last()).not.toBeEmpty();
  await page.getByTestId("chat.header.new-thread").click();
  await pick("qwen3.5:9b");
  await sendMessage(page, "Take the memory");
  await page.getByTestId("chat.stop-warning.never").check();
  await page.getByTestId("chat.stop-warning.confirm").click();
  await expect(page.locator(".turn.u").last()).toContainText("Take the memory");

  expect(asked.filter((method) => method === "reply.send"), "both messages were sent").toHaveLength(2);
  await expect.poll(() => [...open.values()], { message: "every request was answered" }).toEqual([]);
  expect(refused, "nothing behind a second tap was refused").toEqual([]);
});

/** Runtime states a phone meets on its first screen, each with what it tells the person to do at the computer. */
const DOWN = [
  { name: "a runtime that failed", status: { state: "error", owner: "app", failure: "start", detail: "Ollama did not start." }, title: "Ollama didn't start", settings: "Didn't start", says: "Gates Local can't fix this from here. On the computer, press Retry in Gates Local." },
  { name: "no runtime answering", status: { state: "missing", owner: "none", detail: "Ollama isn't installed." }, title: "Ollama isn't installed", settings: "Not installed", says: "On the computer, install Ollama from ollama.com, then press Retry." },
] as const;
for (const { name, status, title, settings, says } of DOWN) {
  test(`${name}: the phone says what to do on the computer, and its Retry only looks again`, async ({ page }) => {
    const { port } = await phoneReset(undefined, undefined, { scenario: "wrong-service", runtimeMode: "system", controlledRuntimePorts: true });
    // the server looks for real and finds no Ollama; what it says of it is this state, which a fake cannot fail into
    await page.routeWebSocket(/\/ws\?/, (routed) => {
      const { page: ws, server } = numberedRoute(routed);
      const said = (v: unknown): unknown => typeof v !== "object" || v === null ? v
        : "baseUrl" in v && "state" in v ? { ...v, ...status }
        : "runtime" in v ? { ...v, runtime: said(v.runtime) } : v;
      server.onMessage((raw) => {
        const m = JSON.parse(raw.toString()) as Record<string, unknown>;
        ws.send(JSON.stringify("result" in m ? { ...m, result: said(m["result"]) } : "payload" in m ? { ...m, payload: said(m["payload"]) } : m));
      });
    });
    const { asked, open, refused } = watchRequests(page);
    await page.goto(`http://127.0.0.1:${port}/`);
    await expect(page.locator(".fr h1")).toHaveText(title);
    await expect(page.locator(".fr")).toContainText(says);
    await expect(page.getByTestId("first-run.cta.go")).toHaveText("Retry");

    const looks = () => asked.filter((method) => method === "runtime.discover").length;
    const before = looks();
    await page.getByTestId("first-run.cta.go").click();
    await expect.poll(looks, { message: "Retry looks for Ollama again" }).toBe(before + 1);
    // Settings › Runtime, the other way on from here, has no Retry or switch of its own
    await page.getByTestId("first-run.cta.link").click();
    await expect(page.locator(".set-bar h2")).toHaveText("Runtime");
    await expect(page.locator(".set-in")).toContainText(settings);
    await expect(page.getByTestId("settings.runtime.retry")).toHaveCount(0);
    await expect(page.getByTestId("settings.runtime.switch")).toHaveCount(0);

    await expect.poll(() => [...open.values()], { message: "every request was answered" }).toEqual([]);
    expect(asked, "the phone never asks the computer to start or repair a runtime").not.toContain("runtime.retry");
    expect(refused).toEqual([]);
  });
}
