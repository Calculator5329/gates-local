/// <reference lib="dom" />
import { build } from "esbuild";
import path from "node:path";
import type { State } from "../../apps/web/src/lib/store/store.ts";
import { appUrl } from "./env.ts";
import { expect, sendMessage, stack, test, waitReady } from "./fixtures.ts";
import { tap } from "./socket-tap.ts";
import { pick } from "./threads-support.ts";
import { STREAM_REPLY } from "../fake-ollama/stream-reply.ts";

declare global {
  interface Window {
    streamingProof: {
      timeline(patch: Partial<State>): void;
      markdown(text: string): string;
    };
  }
}

test.use({ video: process.env["GL_E2E_RECORD"] || process.env["GL_FLICKER_MEASURE"] ? "on" : "off", screenshot: "only-on-failure" });

async function proof(page: import("@playwright/test").Page) {
  const bundle = await build({
    stdin: { resolveDir: path.resolve("apps/web"), loader: "tsx", contents: `
      import './src/app/styles.css';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { Timeline } from './src/thread/Thread.tsx';
      import { Markdown } from './src/thread/markdown.tsx';
      import { reveal } from './src/thread/reveal.ts';
      import { setState } from './src/lib/store/store.ts';
      const root = createRoot(document.getElementById('proof'));
      window.streamingProof = {
        timeline(patch) { flushSync(() => { setState(patch); root.render(<Timeline threadId="proof" />); }); },
        markdown(text) {
          const shown = reveal(text, true);
          flushSync(() => root.render(<Markdown text={shown} live />));
          return shown;
        }
      };
    ` },
    outfile: test.info().outputPath("proof.js"),
    bundle: true, write: false, format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"development"' },
  });
  await page.goto("about:blank");
  await page.setContent('<main id="proof"></main>');
  for (const stylesheet of bundle.outputFiles.filter(file => file.path.endsWith(".css"))) await page.addStyleTag({ content: stylesheet.text });
  const script = bundle.outputFiles.find(file => file.path.endsWith(".js"));
  if (!script) throw new Error("The streaming proof bundle emitted no JavaScript");
  await page.addScriptTag({ content: script.text });
}

// Guards a shipped bug fix: an arriving image card replaced the live reply and lost its thinking.
test("an arriving image card preserves the live reply node, thinking and reveal", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await proof(page);
  const text = "The report total is 42. ".repeat(20);
  await page.evaluate(content => window.streamingProof.timeline({
    threadId: "proof", view: "thread", messages: { proof: [{ id: "user", threadId: "proof", role: "user", content: "A ship and a report", createdAt: 1 }] },
    turns: { proof: { threadId: "proof", turnId: "turn", userMessageId: "user", model: "model", startedAt: Date.now(), thinking: "Checking the report", text: content, tools: [] } },
  }), text);
  const reply = page.locator('.turn.a:not(:has([data-image-job]))');
  await expect(page.locator("[data-image-job]")).toHaveCount(0);
  await expect(reply.locator(".md")).toContainText("The report");
  await reply.locator(".think").click();
  await expect(reply.locator(".think")).toHaveAttribute("aria-expanded", "true");
  await page.screenshot({ path: info.outputPath("before-card-arrival.png"), animations: "disabled" });
  const node = await reply.elementHandle();
  const before = Number(await reply.getAttribute("data-revealed"));
  await page.evaluate(() => window.streamingProof.timeline({ messages: { proof: [
    { id: "user", threadId: "proof", role: "user", content: "A ship and a report", createdAt: 1 },
    { id: "image", threadId: "proof", role: "assistant", content: "a ship", createdAt: 2, imageJob: { jobId: "image", threadId: "proof", state: "queued" } },
  ] } }));
  expect(await node!.evaluate(el => el.isConnected), "the original reply DOM node survives card insertion").toBe(true);
  expect(await reply.evaluate((el, original) => el === original, node), "the same DOM node still owns the live reply").toBe(true);
  await expect(reply.locator(".think")).toHaveAttribute("aria-expanded", "true");
  expect(Number(await reply.getAttribute("data-revealed"))).toBeGreaterThanOrEqual(before);
  await expect(page.locator("[data-image-job]")).toBeVisible();
  await page.screenshot({ path: info.outputPath("card-arrival.png"), animations: "disabled" });
  expect(errors).toEqual([]);
});

// Guards a shipped bug fix: streamed text and pipe tables flashed out of view until they could render.
for (const [label, reply, witness] of [
  ["prose", "Use A | B for piping.\nOrdinary next line.", "Use A"],
  ["pipe table", "| Model | Size |\n| --- | --- |\n| Small | 2 |\n\nNext", "Model"],
  ["pipe-less table", "Use A | B\n-- | --\n1 | 2\n\nNext", "Use A"],
] as const) test(`every displayed frame keeps visible ${label}`, async ({ page }, info) => {
  await proof(page);
  const frames = await page.evaluate(async content => {
    const samples: { prefix: string; shown: string; text: string; tables: number }[] = [];
    for (let i = 1; i <= content.length; i++) {
      const prefix = content.slice(0, i);
      const shown = window.streamingProof.markdown(prefix);
      await new Promise(requestAnimationFrame);
      samples.push({ prefix, shown, text: document.querySelector(".md")?.textContent ?? "", tables: document.querySelectorAll(".md table").length });
    }
    return samples;
  }, reply);
  await info.attach("frames", { body: JSON.stringify(frames), contentType: "application/json" });
  let previous = "";
  for (const frame of frames) {
    expect(frame.shown.startsWith(previous), `retracted at ${JSON.stringify(frame.prefix)}`).toBe(true);
    if (frame.prefix.includes(witness)) expect(frame.text, `blank frame at ${JSON.stringify(frame.prefix)}`).toContain(witness);
    if (!frame.prefix.includes("--\n") && !frame.prefix.includes("--- |\n")) expect(frame.tables).toBe(0);
    previous = frame.shown;
  }
  if (label !== "prose") expect(frames.at(-1)!.tables).toBe(1);
  await page.screenshot({ path: info.outputPath(`${label.replaceAll(" ", "-")}.png`), animations: "disabled" });
});

// BUILD.md step 7: words carry their position, so a window that reloads mid-reply has each word once.
test("a reply reloaded three times while it is written shows each word written, once", async ({ page, open }) => {
  test.setTimeout(60_000);
  await open(); await waitReady(page);
  await pick(page, "qwen3.5:9b");
  // the long reply, about 7 s, held a little before its end so the words stop moving
  await stack.scenario("slow-drip", { longDrip: 1, tokenDelayMs: 8, holdAfterTokens: 820 });
  await sendMessage(page, "Write the long one");
  const reply = page.locator(".turn.a").last();
  const received = async () => Number(await reply.getAttribute("data-received"));
  // the fake sends exactly its first 820 words and waits there
  const written = (STREAM_REPLY.match(/\s*\S+/g) ?? []).slice(0, 820).join("");
  // reloads at a quarter, a half and three quarters of the way
  for (let i = 1; i <= 3; i++) {
    await expect.poll(received, { timeout: 20_000 }).toBeGreaterThan((written.length * i) / 4);
    await page.reload(); await waitReady(page);
  }
  await expect.poll(received, { timeout: 20_000, message: "the window has the words written, nothing twice and nothing missing" }).toBe(written.length);
});

// Guards two faults a test bench found: a reload as a reply began hid the chat's history until the
// next reload, and a reload mid-reply offered as "earlier" the turns already on screen.
test.describe("a chat with a history, reloaded around a reply", () => {
  test.use({ seed: 10 });
  test("shows every turn and offers none as earlier, whether the reply began during the reload or before it", async ({ page, open, context, seededThread }) => {
    const chat = `#thread=${seededThread ?? ""}`;
    const wire = await tap(page);
    await open(chat); await waitReady(page);
    const other = await context.newPage();
    await other.goto(appUrl(chat)); await waitReady(other);
    await stack.scenario("slow-drip", { longDrip: 1, tokenDelayMs: 8, holdAfterTokens: 60 });

    // the page has read the list of replies and not yet the chat when the question is saved
    wire.hold.add("threads.get");
    await page.reload();
    await expect.poll(() => wire.queued("threads.get"), { message: "the old history waits while the new question arrives" }).toBeGreaterThan(0);
    await sendMessage(other, "One more question");
    await expect(page.locator(".turn.u", { hasText: "One more question" })).toBeVisible();
    const reply = page.locator(".turn.a").last();
    await expect(reply).toHaveAttribute("data-received", /[1-9]/);
    expect(wire.release("threads.get")).toBeGreaterThan(0);
    await waitReady(page);
    const whole = async () => {
      await expect(page.locator(".turn.u")).toHaveCount(6);
      await expect(page.locator(".turn.a")).toHaveCount(6);
      await expect(page.getByTestId("chat.thread.earlier")).toHaveCount(0);
    };
    await whole();
    await expect(page.locator(".turn.u").first()).toContainText("Question 1:");

    // the reply is still being written: it waits at its 60th word
    await page.reload(); await waitReady(page);
    await expect(reply).toHaveAttribute("data-received", /[1-9]/);
    await whole();
    await other.close();
  });
});
