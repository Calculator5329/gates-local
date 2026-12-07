// The board: one page drawn from the result.json files of a run folder, opened straight from
// disk. Rows are jobs, columns are models; a cell says how often the job worked and how long it
// took, and a click plays its clip. Nothing here is typed by hand, so a rerun redraws it.
//
//   node test/capability/board.ts <board folder>     draws it again from what is there
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { JOBS, NOT_JOBS } from "./jobs.ts";
import { slug } from "./stage.ts";

export interface BoardFacts { commit: string; date: string; card: string; models: readonly string[] }

interface Run { run: number; pass: boolean; seconds: number | undefined; speed: number | undefined; mp4: string | undefined; ended: string | undefined; failed: string[]; label: string | undefined; madeWith: string | undefined }
interface Cell { caption: string; runs: Run[]; shown: number; passes: number; seconds: number | undefined; speed: number | undefined; note: string | undefined }

const field = (o: unknown, key: string): unknown => (typeof o === "object" && o !== null && key in o ? (o as Record<string, unknown>)[key] : undefined);
const text = (v: unknown) => (typeof v === "string" ? v : undefined);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** The runs recorded for one cell, in order, read from their result.json files. */
function runsIn(dir: string, board: string): Run[] {
  if (!existsSync(dir)) return [];
  const runs: Run[] = [];
  for (const name of readdirSync(dir).filter((n) => /^r\d+$/.test(n)).toSorted((a, b) => Number(a.slice(1)) - Number(b.slice(1)))) {
    const file = path.join(dir, name, "result.json");
    if (!existsSync(file)) continue;
    const r: unknown = JSON.parse(readFileSync(file, "utf8"));
    const mp4 = path.join(dir, name, "clip.mp4");
    const why = field(r, "why");
    const failed = Array.isArray(why) ? why.filter((w): w is string => typeof w === "string") : [];
    const stopped = text(field(r, "scriptError"));
    if (stopped !== undefined) failed.push(`the script stopped: ${stopped.split("\n")[0]?.slice(0, 140) ?? ""}`);
    runs.push({
      run: Number(name.slice(1)), pass: field(r, "pass") === true, seconds: count(field(r, "secondsToDone")), speed: count(field(r, "appTokensPerSecond")),
      mp4: existsSync(mp4) ? path.relative(board, mp4).split(path.sep).join("/") : undefined, ended: text(field(r, "ended")), failed,
      label: text(field(r, "modelLabel")), madeWith: text(field(r, "madeWith")),
    });
  }
  return runs;
}

/** The recorded download of a model through the app's picker, when this board made one. */
function downloadOf(board: string, model: string): Run | undefined {
  const dir = path.join(board, "downloads", slug(model));
  const file = path.join(dir, "result.json");
  if (!existsSync(file) || !existsSync(path.join(dir, "clip.mp4"))) return undefined;
  const r: unknown = JSON.parse(readFileSync(file, "utf8"));
  const stopped = text(field(r, "scriptError"));
  return {
    run: 1, pass: field(r, "pass") === true, seconds: count(field(r, "secondsToDone")), speed: undefined,
    mp4: path.relative(board, path.join(dir, "clip.mp4")).split(path.sep).join("/"), ended: undefined,
    failed: stopped === undefined ? [] : [stopped.split("\n")[0]?.slice(0, 140) ?? ""], label: undefined, madeWith: undefined,
  };
}

/**
 * The run a cell shows: the middle one by time among those that passed; with none, the failure
 * that tells most, which is the one where the model finished and was still wrong, then the longest.
 */
function shownRun(runs: readonly Run[]): number {
  const by = (list: readonly Run[]) => list.toSorted((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity));
  const passes = by(runs.filter((r) => r.pass && r.mp4 !== undefined));
  const withClip = runs.filter((r) => r.mp4 !== undefined);
  const pick = passes[Math.floor((passes.length - 1) / 2)] ?? by(withClip.filter((r) => r.ended === "done")).at(-1) ?? by(withClip).at(-1) ?? runs[0];
  return pick === undefined ? 0 : runs.indexOf(pick);
}

function cellOf(caption: string, runs: Run[]): Cell {
  const shown = shownRun(runs);
  const passes = runs.filter((r) => r.pass).length;
  const at = runs[shown];
  return { caption, runs, shown, passes, seconds: passes > 0 ? at?.seconds : undefined, speed: passes > 0 ? at?.speed : undefined, note: at?.madeWith };
}

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const secs = (s: number) => (s < 10 ? s.toFixed(1) : String(Math.round(s)));
const PLAY = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 1l7 4-7 4z"/></svg>';
const DOWN = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1v6M2.5 4.5L5 7l2.5-2.5M1.5 9h7"/></svg>';

/** Writes index.html into the board folder and returns its path. */
export function drawBoard(board: string, facts: BoardFacts): string {
  const cells: Cell[] = [];
  const labels = new Map<string, string>();
  const button = (cell: Cell, span: number): string => {
    if (cell.runs.length === 0) return `<div class="cell none" style="grid-column: span ${span}">not recorded yet</div>`;
    cells.push(cell);
    const edge = cell.passes === cell.runs.length ? "all" : cell.passes === 0 ? "zero" : "some";
    const parts = [
      `<b>${cell.passes}/${cell.runs.length}</b>`,
      cell.seconds === undefined ? "" : `<span>${secs(cell.seconds)} s</span>`,
      cell.speed === undefined ? "" : `<span class="dim">${Math.round(cell.speed)} tok/s</span>`,
      cell.note === undefined ? "" : `<span class="dim">${esc(cell.note)}</span>`,
    ].join("");
    const playable = cell.runs.some((r) => r.mp4 !== undefined);
    return `<button class="cell" data-edge="${edge}" style="grid-column: span ${span}" ${playable ? `data-cell="${cells.length - 1}"` : "disabled"} aria-label="${esc(cell.caption)}">${playable ? PLAY : ""}${parts}</button>`;
  };

  const rows: string[] = [];
  for (const job of JOBS) {
    const dir = path.join(board, "runs", job.id);
    let line: string;
    if (job.kind === "picture") {
      // the chat model plays no part in a picture, so its one cell spans the row
      line = button(cellOf(job.title, runsIn(path.join(dir, "picture"), board)), facts.models.length);
    } else {
      line = facts.models.map((model) => {
        const runs = runsIn(path.join(dir, slug(model)), board);
        const label = runs.find((r) => r.label !== undefined)?.label;
        if (label !== undefined && !labels.has(model)) labels.set(model, label);
        return button(cellOf(`${job.title} · ${label ?? labels.get(model) ?? model}`, runs), 1);
      }).join("");
    }
    rows.push(`<div class="job">${esc(job.title)}</div>${line}`);
  }
  for (const row of NOT_JOBS) rows.push(`<div class="job dim">${esc(row.title)}</div><div class="cell none" style="grid-column: span ${facts.models.length}">${row.why}</div>`);
  // A model this board downloaded through the app has that clip beside its name: an arrow and its seconds.
  const heads = facts.models.map((m) => {
    const name = labels.get(m) ?? m;
    const got = downloadOf(board, m);
    if (got === undefined) return `<div class="head">${esc(name)}</div>`;
    cells.push({ caption: `Download · ${name}`, runs: [got], shown: 0, passes: got.pass ? 1 : 0, seconds: got.seconds, speed: undefined, note: undefined });
    const took = got.seconds === undefined ? "" : `${secs(got.seconds)} s`;
    return `<div class="head">${esc(name)}<button class="get" data-cell="${cells.length - 1}" aria-label="${esc(`Download of ${name}`)}">${DOWN}${took}</button></div>`;
  }).join("");

  const page = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Capability board ${esc(facts.commit)}</title>
<style>
  :root { --bg: #0b0b0b; --panel: #121212; --fg: #e6e6e6; --dim: #8c8c8c; --line: #262626; --ok: #3ecf8e; --some: #e5a13a; --no: #e5484d; color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px 20px 48px; background: var(--bg); color: var(--fg); font: 14px/1.4 system-ui, sans-serif; font-variant-numeric: tabular-nums; }
  main { max-width: 980px; margin: 0 auto; }
  .facts { margin: 0 0 20px; color: var(--dim); font-size: 13px; }
  .grid { display: grid; grid-template-columns: minmax(180px, 1.3fr) repeat(${facts.models.length}, minmax(0, 1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); }
  .grid > * { background: var(--bg); padding: 12px 14px; min-height: 48px; display: flex; align-items: center; }
  .head { color: var(--dim); font-size: 12px; min-height: 0; padding-block: 8px; }
  .get { display: inline-flex; align-items: center; gap: 5px; margin-left: 12px; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
  .get:hover, .get:focus-visible { color: var(--fg); outline: 0; }
  .get svg { width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 1.2; }
  .dim { color: var(--dim); }
  .cell { gap: 12px; border: 0; border-left: 3px solid transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; flex-wrap: wrap; }
  .cell[data-edge="all"] { border-left-color: var(--ok); }
  .cell[data-edge="some"] { border-left-color: var(--some); }
  .cell[data-edge="zero"] { border-left-color: var(--no); }
  .cell:hover:enabled, .cell:focus-visible { background: var(--panel); outline: 0; }
  .cell:disabled { cursor: default; }
  .cell b { font-weight: 600; }
  .cell svg { width: 9px; height: 9px; fill: var(--dim); flex: none; }
  .cell.none { color: var(--dim); font-size: 12px; cursor: default; outline: 1px dashed var(--line); outline-offset: -6px; border-left: 0; }
  dialog { width: min(1040px, 100vw - 24px); padding: 0; border: 1px solid var(--line); background: var(--panel); color: var(--fg); }
  dialog::backdrop { background: rgb(0 0 0 / 0.72); }
  dialog video { display: block; width: 100%; aspect-ratio: 16 / 10; background: #000; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 10px 12px; flex-wrap: wrap; }
  .cap { margin-right: auto; }
  .chip { border: 1px solid var(--line); background: none; color: var(--fg); font: inherit; padding: 4px 9px; cursor: pointer; }
  .chip[data-pass="true"] i { color: var(--ok); }
  .chip[data-pass="false"] i { color: var(--no); }
  .chip i { font-style: normal; }
  .chip.on { border-color: var(--fg); }
  .why { flex-basis: 100%; color: var(--dim); font-size: 12px; }
  .why:empty { display: none; }
  @media (max-width: 640px) {
    body { padding: 16px 12px 40px; }
    .grid { grid-template-columns: repeat(${facts.models.length}, minmax(0, 1fr)); }
    .grid > .corner { display: none; }
    .job { grid-column: 1 / -1; min-height: 0; padding-block: 10px 6px; }
    .head { position: sticky; top: 0; }
  }
</style>
<main>
  <p class="facts">${esc(facts.commit)} · ${esc(facts.date)} · ${esc(facts.card)}</p>
  <div class="grid"><div class="head corner"></div>${heads}
${rows.join("\n")}
  </div>
</main>
<dialog id="player">
  <video controls playsinline></video>
  <div class="bar"><span class="cap"></span><span class="runs"></span><span class="why"></span></div>
</dialog>
<script type="application/json" id="cells">${JSON.stringify(cells).replace(/</g, "\\u003c")}</script>
<script>
  const cells = JSON.parse(document.getElementById("cells").textContent);
  const player = document.getElementById("player");
  const video = player.querySelector("video");
  const secs = (s) => (s < 10 ? s.toFixed(1) : String(Math.round(s)));
  function show(cell, at) {
    const run = cell.runs[at];
    if (run.mp4) { video.src = run.mp4; video.play().catch(() => {}); } else { video.removeAttribute("src"); video.load(); }
    player.querySelector(".why").textContent = run.pass ? "" : run.failed.join(" · ");
    player.querySelector(".runs").replaceChildren(...cell.runs.map((r, i) => {
      const chip = document.createElement("button");
      chip.className = i === at ? "chip on" : "chip";
      chip.dataset.pass = String(r.pass);
      chip.innerHTML = "<i>" + (r.pass ? "\\u2713" : "\\u2715") + "</i>" + (r.seconds === undefined ? "" : " " + secs(r.seconds) + " s");
      chip.disabled = !r.mp4;
      chip.onclick = () => show(cell, i);
      return chip;
    }));
  }
  for (const button of document.querySelectorAll("[data-cell]")) {
    button.onclick = () => {
      const cell = cells[Number(button.dataset.cell)];
      player.querySelector(".cap").textContent = cell.caption;
      show(cell, cell.shown);
      player.showModal();
    };
  }
  player.addEventListener("click", (e) => { if (e.target === player) player.close(); });
  player.addEventListener("close", () => { video.pause(); video.removeAttribute("src"); video.load(); });
</script>
</html>
`;
  const file = path.join(board, "index.html");
  writeFileSync(file, page);
  return file;
}

/** What `board.json` in a board folder holds: written by the run, read back to draw again. */
export function readFacts(board: string): BoardFacts {
  const got: unknown = JSON.parse(readFileSync(path.join(board, "board.json"), "utf8"));
  const models = field(got, "models");
  return {
    commit: text(field(got, "commit")) ?? "", date: text(field(got, "date")) ?? "", card: text(field(got, "card")) ?? "",
    models: Array.isArray(models) ? models.filter((m): m is string => typeof m === "string") : [],
  };
}

if (import.meta.main) {
  const board = process.argv[2];
  if (board === undefined) throw new Error("Name the board folder to draw again.");
  console.log(drawBoard(path.resolve(board), readFacts(path.resolve(board))));
}
