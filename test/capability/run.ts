// The capability board: every job in jobs.ts recorded for real on local models, then drawn as
// one page. This loads real models onto the machine's card, so it is off unless asked for:
//
//   GATES_CAPABILITY=1 GATES_CAPABILITY_OLLAMA_URL=<the model runtime's address> \
//   GATES_CAPABILITY_MODELS=<model>,<model> GATES_CAPABILITY_OUT=<a folder outside the repo> \
//   node test/capability/run.ts
//
// docs/testing.md lists the rest of the settings. A model the runtime lacks is downloaded
// through the app's own model picker, and that download is recorded too. A run that finished is
// kept, so the same command carries on a set that was stopped; the board is drawn at the end
// from the result.json files.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { drawBoard, readFacts, type BoardFacts } from "./board.ts";
import { makeClip } from "./clip.ts";
import { JOBS, SHELVES } from "./jobs.ts";
import {
  cardCheck, cardWords, fileSettings, modelList, readConfig, ROOT, round1, say, seedPictures, seedShelves, skipFirstRun, slug, startServer, startWeb, Stop, stopChildren,
  takeLock, unloadAll, until, VIEW, webOrigin, type Config,
} from "./stage.ts";
import { launch, record, type Job } from "./take.ts";
import type { Browser } from "@playwright/test";

const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

/** The model as the app's own list has it, or undefined when the runtime does not hold it. */
async function installed(config: Config, dir: string, model: string): Promise<boolean> {
  const app = await startServer(config, path.join(dir, "probe"));
  try {
    await app.client.call("settings.update", fileSettings(config));
    return (await modelList(app, config, model)).some((m) => m.name === model);
  } finally { await app.stop(); }
}

/**
 * With a folder of model files set: what the app's own list and its picker say about each file,
 * written beside the board as model-files.json and model-files.png. Nothing is loaded.
 */
async function listFiles(config: Config, browser: Browser, board: string): Promise<void> {
  const app = await startServer(config, path.join(board, "probe"));
  const context = await browser.newContext({ viewport: VIEW });
  await context.addInitScript(skipFirstRun);
  try {
    await app.client.call("settings.update", fileSettings(config));
    const files = (await modelList(app, config)).filter((m) => m.runtime === "llama-server");
    const page = await context.newPage();
    await page.goto(`${webOrigin(config)}/?server=${encodeURIComponent(app.socketUrl)}`);
    await page.locator(".composer:not(.blocked)").waitFor({ timeout: 60_000 });
    await page.locator("#modelBtn").click();
    await page.locator("#picker .pk-r").first().waitFor({ timeout: 15_000 });
    const more = page.locator("#picker .pk-more");
    if (await more.count() > 0) await more.click();
    await delay(800);
    const rows = await page.locator("#picker .pk-r").evaluateAll((els) => els.map((el) => ({
      model: el.getAttribute("data-m"), words: (el.textContent ?? "").replace(/\s+/g, " ").trim(), off: el.getAttribute("aria-disabled") === "true",
    })));
    await page.screenshot({ path: path.join(board, "model-files.png") });
    writeFileSync(path.join(board, "model-files.json"), JSON.stringify({ list: files, picker: rows }, null, 2));
    say(`model files in the app's list: ${files.map((m) => m.name).join(", ") || "none"}`);
  } finally {
    await context.close();
    await app.stop();
  }
}

/**
 * Downloads a model the way a person would: the model picker, Download models, the model's row.
 * The whole download is recorded in real time, with the counter running from the click.
 */
async function download(config: Config, browser: Browser, board: string, model: string, commit: string): Promise<boolean> {
  const dir = path.join(board, "downloads", slug(model));
  if (existsSync(dir)) renameSync(dir, `${dir}-cut-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const result: Record<string, unknown> = { job: "download", model, startedAt: new Date().toISOString(), appCommit: commit, pass: false };
  const app = await startServer(config, path.join(dir, "data"));
  const context = await browser.newContext({ viewport: VIEW, recordVideo: { dir, size: VIEW } });
  await context.addInitScript(skipFirstRun);
  const page = await context.newPage();
  const began = Date.now();
  let from = 0, clicked: number | undefined, done: number | undefined;
  try {
    await page.goto(`${webOrigin(config)}/?server=${encodeURIComponent(app.socketUrl)}`);
    await page.locator(".composer:not(.blocked)").waitFor({ timeout: 60_000 });
    await delay(1200);
    from = Date.now();
    await page.locator("#modelBtn").click();
    await page.getByTestId("models.picker.download-models").click();
    const row = page.locator(`.mp-row[data-cat="${model}"]`).first();
    await row.waitFor({ timeout: 30_000 });
    await row.scrollIntoViewIfNeeded();
    result["rowWords"] = (await row.innerText()).replace(/\s+/g, " ").trim();
    await delay(1200);
    await row.locator('[data-testid="models.offered.download"], [data-testid="models.download.start"]').first().click();
    clicked = Date.now();
    let last = "";
    await until(`${model} to download`, 3 * 60 * 60_000, async () => {
      const pull = (await app.client.call("models.pulls", {})).find((p) => p.name === model);
      if (pull?.state === "error" || pull?.state === "cancelled") throw new Stop(`${pull.state}: ${pull.message ?? ""}`);
      const tenth = pull?.totalBytes ? `${Math.floor(pull.completedBytes / pull.totalBytes * 10) * 10}%` : "";
      if (tenth !== last) { last = tenth; say(`${model}: ${tenth}`); }
      return (await app.client.call("models.list", {})).models.some((m) => m.name === model);
    });
    done = Date.now();
    result["secondsToDone"] = round1(done - clicked);
    result["pass"] = true;
    await delay(4000);
  } catch (error) {
    result["scriptError"] = error instanceof Error ? error.message : String(error);
    say(`${model} was not downloaded: ${String(error)}`);
  }
  await page.screenshot({ path: path.join(dir, "final.png") }).catch(() => {});
  const video = page.video();
  await context.close();
  writeFileSync(path.join(dir, "server.log"), app.log.join("\n"));
  await app.stop();
  const webm = await video?.path();
  if (webm !== undefined && existsSync(webm) && clicked !== undefined) {
    const kept = path.join(dir, "clip.webm");
    renameSync(webm, kept);
    const s = (at: number) => (at - began) / 1000;
    const made = makeClip(kept, { from: s(from) - 0.4, send: s(clicked), done: done === undefined ? undefined : s(done) });
    result["clip"] = { mp4: "clip.mp4", webm: "clip.webm", mp4Seconds: made.mp4Seconds };
  }
  writeFileSync(path.join(dir, "result.json"), JSON.stringify(result, null, 2));
  return result["pass"] === true;
}

async function main(): Promise<number> {
  const config = readConfig(process.env);
  const commit = git("rev-parse", "--short", "HEAD");
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  // GATES_CAPABILITY_BOARD carries on a board begun earlier, on another day say.
  const board = path.resolve(process.env["GATES_CAPABILITY_BOARD"] || path.join(config.outRoot, `${date}-${commit}`));
  const seeds = path.join(config.outRoot, "seed");
  mkdirSync(board, { recursive: true });
  const wanted = (job: Job) => config.jobs.length === 0 || config.jobs.includes(job.id);
  const chat = JOBS.filter((j) => j.kind === "chat" && wanted(j));
  const pictures = JOBS.filter((j) => j.kind === "picture" && wanted(j));
  const notes: string[] = [];
  say(`board ${board}`);

  await startWeb(config);
  cardCheck(config);
  const browser = await launch(config);
  const unlock = await takeLock(config);
  // A board carried on keeps the commit and date it was begun at in its heading; every run's
  // result.json says which commit that run was recorded at.
  const begun = existsSync(path.join(board, "board.json")) ? readFacts(board) : undefined;
  let facts: BoardFacts = { commit: begun?.commit || commit, date: begun?.date || date, card: "", models: config.models };
  try {
    const probe = await startServer(config, path.join(board, "probe"));
    try { facts = { ...facts, card: cardWords(await probe.client.call("gpu.status", {})) }; } finally { await probe.stop(); }
    writeFileSync(path.join(board, "board.json"), JSON.stringify(facts, null, 2));

    const shelves = path.join(seeds, "shelves", "data");
    if (chat.length > 0) await seedShelves(config, shelves, SHELVES);

    if (config.modelFiles !== undefined && config.llamaServer !== undefined) await listFiles(config, browser, board);

    const held: string[] = [];
    for (const model of config.models) {
      if (await installed(config, board, model) || await download(config, browser, board, model, commit)) held.push(model);
      else notes.push(`${model} is not in the runtime and its download through the app did not finish; its column is empty`);
    }

    for (const model of held) {
      // the model a job switches to is the next column's
      const other = held[(held.indexOf(model) + 1) % held.length];
      for (const job of chat) {
        if (job.switches === true && (other === undefined || other === model)) { notes.push(`${job.id} needs two models`); continue; }
        for (let run = 1; run <= config.runs; run++) {
          const dir = path.join(board, "runs", job.id, slug(model), `r${run}`);
          // one model on the card at a time: whatever an earlier job left is asked to go first
          await unloadAll(config, model);
          await record({ config, browser, job, model, other: job.switches === true ? other : undefined, run, dir, commit, seed: shelves });
        }
      }
      await unloadAll(config);
    }

    if (pictures.length > 0) {
      const seed = path.join(seeds, "pictures", "data");
      await unloadAll(config);
      const ready = await seedPictures(config, seed).then(() => true, (error: unknown) => { notes.push(`pictures were not set up: ${error instanceof Error ? error.message : String(error)}`); return false; });
      for (const job of ready ? pictures : []) {
        for (let run = 1; run <= config.runs; run++) {
          await record({ config, browser, job, model: "", other: undefined, run, dir: path.join(board, "runs", job.id, "picture", `r${run}`), commit, seed });
        }
      }
    }
  } finally {
    await unloadAll(config).catch(() => {});
    unlock();
    await browser.close().catch(() => {});
    stopChildren();
  }
  if (notes.length > 0) writeFileSync(path.join(board, "notes.json"), JSON.stringify(notes, null, 2));
  for (const note of notes) say(`note: ${note}`);
  say(`board drawn: ${drawBoard(board, facts)}`);
  return 0;
}

main().then((code) => process.exit(code), (error: unknown) => {
  console.error(error);
  stopChildren();
  process.exit(1);
});
