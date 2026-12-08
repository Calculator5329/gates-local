// One recorded run of one job: the app's server on a data folder of its own, a headless browser
// with the video on, the job driven the way a person would, and what happened written beside the
// clip as result.json. Every number in it was measured here or read from the app; one that was
// not measured is left out.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, type Browser, type Locator, type Page } from "@playwright/test";
import type { Message } from "@gates-local/contracts";
import { makeClip } from "./clip.ts";
import { cardCheck, copySeed, fileSettings, loadedModels, modelList, OFFER_ENGINE, round1, say, skipFirstRun, startServer, VIEW, webOrigin, type App, type Config } from "./stage.ts";

export interface FileSpec { name: string; content: string | Uint8Array }
/** A job's verdict. `why` says in plain words what a failed run got wrong; the board shows it under the clip. */
export interface Checked { pass: boolean; checks: Record<string, unknown>; why: string[] }
/** The lines that apply, from a list where each is a line or false. */
export const reasons = (...all: (string | false)[]): string[] => all.filter((l): l is string => l !== false);
export interface Step { name: string; state: string; summary: string; durationMs?: number | undefined }
export interface Card { name: string; kind: string; label: string }
export type End = "done" | "interrupted" | "failed" | "timed-out";

/** A reply once it has ended: what is on screen and what the app saved. */
export interface Reply {
  turn: Locator;
  ended: End;
  cards: readonly Card[];
  steps: readonly Step[];
  failLine: boolean;
  saved: Message | undefined;
}

export interface Job {
  id: string;
  title: string;
  /** A picture is made by the image engine alone, so it is recorded once, not once per model. */
  kind: "chat" | "picture";
  /** Files attached to the message. */
  attach: readonly FileSpec[];
  /** Files the chat's workspace holds before the first message. */
  workspace: readonly FileSpec[];
  /** What the person types. */
  prompt: string;
  /** The job changes model part way, so it needs a second one. */
  switches?: true;
  /**
   * Does the job and decides whether it worked, from what the app made and never from what the
   * model said about it. It leaves the screen where the clip should end.
   */
  drive: (take: Take) => Promise<Checked>;
}

const TURN = '[data-testid="chat.reply.turn"]';

/** The handles a job drives a run with. */
export class Take {
  readonly result: Record<string, unknown>;
  readonly marks: Record<string, number> = {};
  private began = 0;
  private sendAt: number | undefined;
  private doneAt: number | undefined;
  private fromAt: number | undefined;
  readonly config: Config;
  readonly app: App;
  readonly page: Page;
  readonly dir: string;
  readonly job: Job;
  readonly model: string;
  readonly other: string | undefined;

  constructor(o: { config: Config; app: App; page: Page; dir: string; job: Job; model: string; other: string | undefined; result: Record<string, unknown>; began: number }) {
    this.config = o.config; this.app = o.app; this.page = o.page; this.dir = o.dir; this.job = o.job;
    this.model = o.model; this.other = o.other; this.result = o.result; this.began = o.began;
  }

  /** A named moment, in seconds since the recording began. */
  mark(name: string): void { this.marks[name] = round1(Date.now() - this.began); }
  // The clock is the point here: the clip holds on a screen long enough to be read.
  hold(ms: number): Promise<void> { return delay(ms); }
  /** Where the trimmed clip starts: the app is up and the person is about to act. */
  start(): void { this.fromAt ??= Date.now(); this.mark("start"); }
  /** The job is done: the counter on the clip stops here. */
  done(): void { this.doneAt = Date.now(); if (this.sendAt !== undefined) this.result["secondsToDone"] = round1(this.doneAt - this.sendAt); this.mark("done"); }
  times() {
    const s = (at: number | undefined) => (at === undefined ? undefined : (at - this.began) / 1000);
    return { from: (s(this.fromAt) ?? 0) - 0.4, send: s(this.sendAt), done: s(this.doneAt) };
  }

  /** Attaches the job's files to the message being written. */
  async attach(): Promise<void> {
    if (this.job.attach.length === 0) return;
    const files = this.job.attach.map((f) => { const file = path.join(this.dir, f.name); writeFileSync(file, f.content); return file; });
    await this.page.getByTestId("chat.composer.attach-input").setInputFiles(files);
    for (const f of this.job.attach) await this.page.locator(".composer").getByText(f.name).first().waitFor({ timeout: 15_000 });
    this.mark("attached");
    await this.hold(800);
  }

  /** Types a message at a person's pace and sends it. The first Send starts the clock. */
  async send(prompt: string): Promise<void> {
    await this.page.locator("#ta").pressSequentially(prompt, { delay: 22 });
    await this.hold(600);
    await this.page.locator("#ta").press("Enter");
    if (this.sendAt === undefined) { this.sendAt = Date.now(); this.mark("send"); }
  }

  turn(index: number): Locator { return this.page.locator(TURN).nth(index); }

  /** True once the reply at `index` has shown `atLeast` characters of its own words and is still writing. */
  async writing(index: number, atLeast: number): Promise<boolean> {
    const state = await this.page.waitForFunction(([sel, i, n]) => {
      const turn = document.querySelectorAll(sel)[i];
      if (turn === undefined) return false;
      if (turn.classList.contains("done") || turn.classList.contains("interrupted")) return "over";
      return Number(turn.getAttribute("data-revealed") ?? 0) >= n ? "writing" : false;
    }, [TURN, index, atLeast] as const, { polling: 50, timeout: this.config.replyLimitMs }).then((h) => h.jsonValue(), () => "over");
    return state === "writing";
  }

  /** Waits for the reply at `index` to end, however it ends. */
  async ended(index: number): Promise<End> {
    return this.page.waitForFunction(([sel, i]) => {
      const turn = document.querySelectorAll(sel)[i];
      if (turn === undefined) return i === 0 && document.querySelector('[data-testid="chat.reply.failed"]') !== null ? "failed" : false;
      if (turn.classList.contains("done")) return "done";
      if (turn.classList.contains("interrupted")) return "interrupted";
      return turn.querySelector('[data-testid="chat.reply.failed"]') !== null ? "failed" : false;
    }, [TURN, index] as const, { polling: 50, timeout: this.config.replyLimitMs }).then((h) => h.jsonValue(), (): End => "timed-out").then((v): End => (v === false ? "timed-out" : v));
  }

  async openSteps(turn: Locator): Promise<void> {
    const fold = turn.locator('[data-testid="chat.fold.toggle"]').first();
    if (await fold.count() > 0 && (await fold.getAttribute("aria-expanded")) !== "true") await fold.click();
    await this.hold(300);
  }

  /** The chat as the app saved it, also written beside the clip. */
  async savedThread() {
    const first = (await this.app.client.call("threads.list", {}))[0];
    if (first === undefined) return undefined;
    const got = await this.app.client.call("threads.get", { threadId: first.id });
    writeFileSync(path.join(this.dir, "thread.json"), JSON.stringify(got, null, 2));
    return got;
  }

  /** Reads an ended reply: its cards and red marks from the screen, its steps from the saved chat. */
  async read(index: number, ended: End): Promise<Reply> {
    const turn = this.turn(index);
    const saved = (await this.savedThread())?.messages.filter((m) => m.role === "assistant")[index];
    const steps: Step[] = (saved?.tools ?? []).map((t) => ({ name: t.name, state: t.state, summary: t.summary, durationMs: t.durationMs }));
    const cards: Card[] = [];
    for (const c of await turn.locator('[data-testid="chat.file"]').all()) {
      // a file drawn in the reply (a page, a picture) names itself in its bar, any other in its pill
      cards.push({ name: (await c.locator(".fc-n, .fd-id .t").first().innerText()).trim(), kind: (await c.getAttribute("data-kind")) ?? "", label: (await c.locator(".fc-m").innerText()).trim() });
    }
    const failLine = await this.page.locator('[data-testid="chat.reply.failed"]').count() > 0;
    if (failLine) this.result["failLineWords"] = await this.page.locator('[data-testid="chat.reply.failed"]').first().innerText();
    return { turn, ended, cards, steps, failLine, saved };
  }

  /** Writes what the app itself says about a reply into the result: its steps, times and speed. */
  async note(reply: Reply): Promise<void> {
    const r = this.result;
    r["ended"] = reply.ended;
    r["toolCalls"] = reply.steps;
    r["fileCards"] = reply.cards;
    const saved = reply.saved;
    if (saved?.stats !== undefined) r["appStats"] = saved.stats;
    if (saved?.times !== undefined) {
      const t = saved.times;
      r["appTimes"] = {
        ...(t.readyAt === undefined ? {} : { secondsToModelReady: round1(t.readyAt - t.startedAt) }),
        ...(t.firstTokenAt === undefined ? {} : { secondsToFirstToken: round1(t.firstTokenAt - t.startedAt) }),
        ...(t.workMs === undefined ? {} : { workSeconds: round1(t.workMs) }),
        ended: t.ended.reason,
      };
    }
    if (saved?.model !== undefined) r["replyModel"] = saved.model;
    r["replyText"] = (saved?.content ?? "").slice(0, 1500);
    const meta = (await reply.turn.locator(".a-act .meta").first().innerText().catch(() => "")).trim();
    if (meta !== "") r["appMetaLine"] = meta;
    const speed = /(\d+(?:\.\d+)?)\s*tok\/s/.exec(meta);
    if (speed) r["appTokensPerSecond"] = Number(speed[1]);
  }

  /**
   * The whole of a one-question job: attach, type, send, wait for the reply to end, show its
   * time line and steps, and read it.
   */
  async ask(): Promise<Reply> {
    this.start();
    await this.attach();
    await this.send(this.job.prompt);
    const sent = Date.now();
    void this.page.waitForFunction((sel) => Number(document.querySelector(sel)?.getAttribute("data-revealed") ?? 0) > 0, TURN, { polling: 50, timeout: this.config.replyLimitMs })
      .then(() => { this.result["secondsToFirstWord"] = round1(Date.now() - sent); this.mark("firstWord"); }, () => {});
    const ended = await this.ended(0);
    if (ended !== "timed-out") this.done();
    await this.hold(1500);
    if (ended !== "timed-out") {
      // the reply's time and speed show on hover
      await this.turn(0).hover().catch(() => {});
      await this.hold(1500);
    }
    const reply = await this.read(0, ended);
    await this.note(reply);
    return reply;
  }

  /** Words every check shares: the reply ended by itself, with nothing red on it. */
  async clean(reply: Reply): Promise<{ ok: boolean; why: string[]; checks: Record<string, unknown> }> {
    const failedSteps = reply.steps.filter((s) => s.state === "error").length;
    const redOnScreen = await reply.turn.locator('.lv-bad, .wr-st[data-st="rej"]').count();
    const why = reasons(
      reply.ended === "timed-out" && "the reply ran out of time", reply.ended === "failed" && "the reply failed",
      reply.ended === "interrupted" && "the reply was stopped", reply.failLine && "the app showed a failure line",
    );
    return { ok: reply.ended === "done" && !reply.failLine, why, checks: { ended: reply.ended, failLine: reply.failLine, failedSteps, redOnScreen } };
  }
}

export interface Asked { config: Config; browser: Browser; job: Job; model: string; other: string | undefined; run: number; dir: string; commit: string; seed: string | undefined }

const finished = (dir: string): boolean => {
  const file = path.join(dir, "result.json");
  if (!existsSync(file)) return false;
  const got: unknown = JSON.parse(readFileSync(file, "utf8"));
  return typeof got === "object" && got !== null && "finished" in got && got.finished === true;
};

/** Records one run into `dir`. A run already finished there is kept, so a stopped set resumes. */
export async function record(o: Asked): Promise<boolean | "kept"> {
  if (finished(o.dir)) return "kept";
  const { config, job } = o;
  // a run that was cut short keeps what it left, under another name; the new try starts clean
  if (existsSync(o.dir)) renameSync(o.dir, `${o.dir}-cut-${Date.now()}`);
  const data = path.join(o.dir, "data");
  mkdirSync(o.dir, { recursive: true });
  const result: Record<string, unknown> = {
    job: job.id, title: job.title, ...(job.kind === "chat" ? { model: o.model } : {}), prompt: job.prompt, run: o.run,
    startedAt: new Date().toISOString(), appCommit: o.commit, pass: false, finished: false,
  };
  const save = () => writeFileSync(path.join(o.dir, "result.json"), JSON.stringify(result, null, 2));
  save();

  result["cardBefore"] = cardCheck(config);
  const before = await loadedModels(config);
  result["loadedBefore"] = before;
  if (job.kind === "chat") result["modelWasLoaded"] = before.includes(o.model);
  if (o.seed !== undefined) copySeed(o.seed, data);

  const app = await startServer(config, data, job.kind === "picture" && config.comfyUrl === undefined ? OFFER_ENGINE : {});
  let webm: string | undefined;
  let take: Take | undefined;
  try {
    let hash = "";
    if (job.kind === "chat") {
      const settings = await app.client.call("settings.update", { ...fileSettings(config), tools: true, defaultModel: o.model });
      result["numCtxSetting"] = settings.defaultNumCtx;
      const info = (await modelList(app, config, o.model)).find((m) => m.name === o.model);
      if (info === undefined) throw new Error(`${o.model} is not in the app's model list`);
      result["modelInfo"] = { family: info.family, parameterSize: info.parameterSize, quantization: info.quantization, sizeBytes: info.sizeBytes, runtime: info.runtime ?? "ollama", capabilities: info.capabilities };
    } else {
      await app.client.call("settings.update", { imageGen: true });
    }
    if (job.workspace.length > 0) {
      // The files are there before the first message, as if the person had been working in it.
      const thread = await app.client.call("threads.create", {});
      const workspace = path.join(data, "workspaces", thread.id);
      mkdirSync(workspace, { recursive: true });
      for (const f of job.workspace) writeFileSync(path.join(workspace, f.name), f.content);
      result["workspace"] = path.relative(o.dir, workspace);
      hash = `#thread=${thread.id}`;
    }
    const context = await o.browser.newContext({ viewport: VIEW, recordVideo: { dir: o.dir, size: VIEW } });
    await context.addInitScript(skipFirstRun);
    // what the browser itself complained about, in any page or frame: evidence for a failure
    const complaints: string[] = [];
    result["browserErrors"] = complaints;
    context.on("weberror", (e) => { if (complaints.length < 12) complaints.push(String(e.error()).slice(0, 300)); });
    context.on("console", (m) => { if (m.type() === "error" && complaints.length < 12) complaints.push(m.text().slice(0, 300)); });
    const page = await context.newPage();
    take = new Take({ config, app, page, dir: o.dir, job, model: o.model, other: o.other, result, began: Date.now() });
    await page.goto(`${webOrigin(config)}/?server=${encodeURIComponent(app.socketUrl)}${hash}`);
    await page.locator(".composer:not(.blocked)").waitFor({ timeout: 60_000 });
    take.mark("appReady");
    await take.hold(1200);
    if (job.kind === "chat") result["modelLabel"] = (await page.locator("#modelBtn").getAttribute("data-tipt")) ?? o.model;

    const checked = await job.drive(take);
    result["pass"] = checked.pass;
    result["checks"] = checked.checks;
    result["why"] = checked.pass ? [] : checked.why;
    await page.screenshot({ path: path.join(o.dir, "final.png") });
    take.mark("end");
    const video = page.video();
    await context.close();
    webm = await video?.path();
  } catch (error) {
    result["scriptError"] = error instanceof Error ? error.stack ?? error.message : String(error);
    say(`the run stopped in the script: ${String(error)}`);
    for (const context of o.browser.contexts()) await context.close().catch(() => {});
  } finally {
    writeFileSync(path.join(o.dir, "server.log"), app.log.join("\n"));
    await app.stop();
    result["loadedAfter"] = await loadedModels(config).catch(() => []);
  }

  if (webm !== undefined && existsSync(webm) && take !== undefined) {
    const kept = path.join(o.dir, "clip.webm");
    renameSync(webm, kept);
    const times = take.times();
    if (times.send !== undefined) {
      const made = makeClip(kept, { from: times.from, send: times.send, done: times.done });
      result["clip"] = { mp4: "clip.mp4", webm: "clip.webm", mp4Seconds: made.mp4Seconds, webmSeconds: made.webmSeconds, sendAtSeconds: round1((times.send - Math.max(0, times.from)) * 1000), marks: take.marks, marksCountFrom: "the start of clip.webm" };
    }
  }
  result["finished"] = result["scriptError"] === undefined;
  save();
  say(`${job.id} ${job.kind === "chat" ? o.model : "picture"} run ${o.run}: ${result["pass"] === true ? "PASS" : "FAIL"} in ${String(result["secondsToDone"] ?? "-")} s`);
  return result["pass"] === true;
}

export const launch = (config: Config): Promise<Browser> =>
  chromium.launch({ headless: true, ...(config.browser === undefined ? {} : { executablePath: config.browser }) });
