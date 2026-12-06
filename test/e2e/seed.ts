// Threads the stack writes into a fresh data dir before the server starts,
// through the server's own store with its clock pinned, so relative times in
// the sidebar never move between runs.
//   seedLong   one thread of N alternating messages (the perf spec)
//   seedDesign the design's sidebar and its "Library: Effect Schema books"
//              thread (the screenshot rig)
//   seedReadme neutral demo threads for the README screenshots
//              (test/e2e/readme-shots.spec.ts)
//   seedUsage  seven days of three models' usage (test/e2e/usage.spec.ts)
//   seedFiles  a reply whose write steps made two files (test/e2e/files.spec.ts)
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { workspaceDir } from "../../apps/server/src/chat/workspace-files.ts";
import { openThreadStore } from "../../apps/server/src/threads/store.ts";
import type { NewMessage } from "../../apps/server/src/threads/types.ts";
import { openUsageStore } from "../../apps/server/src/usage/store.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;

const LONG_REPLY = [
  "Here is the short version.",
  "",
  "- **cron** reads its own `PATH`, not your shell's",
  "- set it at the top of the crontab, or use full paths",
  "",
  "```sh",
  "PATH=/usr/local/bin:/usr/bin:/bin",
  "```",
  "",
  "That covers most cases where a job runs by hand but not on schedule.",
].join("\n");

/** Opens the store with a clock the caller moves; returns both and a closer. */
function pinned(dbPath: string) {
  const clock = { now: 0 };
  const store = openThreadStore(dbPath, { now: () => clock.now });
  return { clock, store };
}

export function seedLong(dbPath: string, messages: number, endAt: number, title: string): string {
  const { clock, store } = pinned(dbPath);
  try {
    clock.now = endAt - messages * MIN;
    const t = store.createThread({ title });
    for (let i = 0; i < messages; i++) {
      const user = i % 2 === 0;
      clock.now += MIN;
      store.appendMessage({
        threadId: t.id,
        role: user ? "user" : "assistant",
        content: user ? `Question ${i / 2 + 1}: why does my cron job not find node?` : LONG_REPLY,
        createdAt: clock.now,
        ...(user ? {} : { model: "qwen3.5:9b", thinking: "Short question, plain answer.", stats: { promptTokens: 400 + i, completionTokens: 120, durationMs: 1500 } }),
      });
    }
    return t.id;
  } finally {
    store.close();
  }
}

type Turn = Omit<NewMessage, "threadId" | "createdAt"> & { readonly at: number };

const BOOKS_REPLY = [
  "Three books in `library.db` match:",
  "",
  "1. **Effect: Schema, Services and Layers** (2026)",
  "2. **Effect Schema in Practice** (2025)",
  "3. **Typed Boundaries with Effect** (2024)",
  "",
  "All three cover Effect Schema. *Typed Boundaries* treats it as one chapter; the other two are about it start to finish.",
].join("\n");

const START_REPLY =
  "Start with **Effect Schema in Practice** (2025). It assumes the least Effect background and its examples use the current `Schema` API. The 2026 book builds on it and goes further into services and layers.";

/** Content that must scroll in its own box or wrap on a phone (the mobile shots' long code block). */
const CODE_REPLY = [
  "Run this from the library folder. Every flag is spelled out so cron can run it unchanged:",
  "",
  "```sh",
  'sqlite3 -readonly -header -column library.db "select title, year, isbn, publisher from books where title like \'%Effect%\' order by year desc, title asc limit 20;"',
  "PATH=/usr/local/bin:/usr/bin:/bin node /srv/library/scripts/export-effect-books.mjs --format=markdown --out=/srv/library/notes/effect-books.md",
  "```",
  "",
  "| Title | Year | Publisher | Pages |",
  "| --- | --- | --- | --- |",
  "| Effect: Schema, Services and Layers | 2026 | Northwind Technical Press | 412 |",
  "| Effect Schema in Practice | 2025 | Independent | 288 |",
  "",
  "The schema docs are at https://effect.website/docs/schema/introduction/getting-started-with-effect-schema-and-the-current-api.",
].join("\n");

/** The design's sidebar (S-01): titles and ages relative to `now`; returns the open thread's id. With `code`, one more turn ends the thread (CODE_REPLY). */
export function seedDesign(dbPath: string, now: number, code = false): string {
  const at = dayClock(now);
  const older: [string, number][] = [
    ["Draft the drive-sync README", zoned(wallClock(now).y, 9, 21, 11, 0)],
    ["Whisper latency check", at(5, 10, 30)],
    ["Ollama 0.40 release notes", at(3, 9, 15)],
    ["Benchmark: qwen vs gemma at 32k", at(1, 16, 12)],
    ["Forge icon, take 3", now - 5 * HOUR],
    ["Fix the backup cron", now - 3 * HOUR],
  ];
  const model = "qwen3.5:9b";
  const turns: Turn[] = [
    { role: "user", content: "Which Effect Schema books are in the library?", at: now - 4 * MIN },
    {
      role: "assistant",
      content: BOOKS_REPLY,
      thinking: "The library is a SQLite file. Search titles for Effect Schema, read-only.",
      model,
      stats: { promptTokens: 1840, completionTokens: 96, durationMs: 4200 },
      tools: [{ callId: "c1", name: "shell", state: "done", summary: "Searched your library", detail: "sqlite3 -readonly library.db \"select title, year from books where title like '%Effect%'\"", durationMs: 42 }],
      at: now - 4 * MIN + 6000,
    },
    { role: "user", content: "Which one should I start with?", at: now - 2 * MIN - 3000 },
    { role: "assistant", content: START_REPLY, thinking: "Pick the most introductory one.", model, stats: { promptTokens: 2010, completionTokens: 58, durationMs: 1900 }, at: now - 2 * MIN },
  ];
  if (code) {
    turns.push(
      { role: "user", content: "Give me a command that exports them.", at: now - MIN },
      { role: "assistant", content: CODE_REPLY, model, stats: { promptTokens: 2120, completionTokens: 180, durationMs: 3100 }, at: now - MIN + 4000 },
    );
  }
  return writeThreads(dbPath, now, older, "Library: Effect Schema books", turns);
}

/**
 * The zone the seeded wall-clock times are in: the browser timezoneId of
 * shots.spec.ts and readme-shots.spec.ts. Never the seeding process's own
 * zone, so a host in any zone writes the same timestamps (seed.test.ts).
 */
const SEED_ZONE = "America/Chicago";
const zoneParts = new Intl.DateTimeFormat("en-US", {
  timeZone: SEED_ZONE, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
});

/** SEED_ZONE's wall clock at instant `t`, as UTC fields: year, month (0-11), day, hour, minute, second. */
function wallClock(t: number) {
  const p = Object.fromEntries(zoneParts.formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return { y: p["year"]!, mo: p["month"]! - 1, d: p["day"]!, h: p["hour"]!, mi: p["minute"]!, s: p["second"]! };
}

/** How far SEED_ZONE's wall clock is ahead of UTC at instant `t`, in ms. */
function offsetAt(t: number): number {
  const w = wallClock(t);
  return Date.UTC(w.y, w.mo, w.d, w.h, w.mi, w.s) - t;
}

/** The instant SEED_ZONE shows as y-mo-d h:mi; days past the month's end roll over as in Date.UTC. */
function zoned(y: number, mo: number, d: number, h: number, mi: number): number {
  const asUtc = Date.UTC(y, mo, d, h, mi);
  // The offset at the guess can differ across a DST change; one more pass settles it.
  const first = asUtc - offsetAt(asUtc);
  return asUtc - offsetAt(first);
}

/** Midnight-relative times for a sidebar: `daysAgo` days before `now`'s day at h:m, in SEED_ZONE. */
function dayClock(now: number) {
  const day = wallClock(now);
  return (daysAgo: number, h: number, m: number) => zoned(day.y, day.mo, day.d - daysAgo, h, m);
}

/** One-message threads for the sidebar, then the open thread with its turns; returns the open thread's id. */
function writeThreads(dbPath: string, now: number, older: readonly (readonly [string, number])[], title: string, turns: readonly Turn[]): string {
  const { clock, store } = pinned(dbPath);
  try {
    for (const [name, t] of older) {
      clock.now = t;
      const th = store.createThread({ title: name });
      store.appendMessage({ threadId: th.id, role: "user", content: name, createdAt: t });
    }
    clock.now = turns[0]?.at ?? now;
    const main = store.createThread({ title });
    for (const { at: when, ...m } of turns) {
      clock.now = when;
      store.appendMessage({ ...m, threadId: main.id, createdAt: when });
    }
    return main.id;
  } finally {
    store.close();
  }
}

const DEBOUNCE_REPLY = [
  "A debounce waits until typing pauses before it searches. Each keystroke restarts a short timer:",
  "",
  "```ts",
  "function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number) {",
  "  let timer: ReturnType<typeof setTimeout> | undefined;",
  "  return (...args: A) => {",
  "    clearTimeout(timer);",
  "    timer = setTimeout(() => fn(...args), ms);",
  "  };",
  "}",
  "",
  "const search = debounce(loadResults, 300);",
  "```",
].join("\n");

const CLEAR_REPLY = "Each call cancels the previous keystroke's timer, so only the last one runs the search.";

/** Neutral demo threads for the README shots: ordinary titles, a code answer open. Returns the open thread's id. */
export function seedReadme(dbPath: string, now: number): string {
  const at = dayClock(now);
  const older: [string, number][] = [
    ["Summarize the CAP theorem", zoned(wallClock(now).y, 9, 21, 11, 0)],
    ["Regex for ISO 8601 dates", at(5, 10, 30)],
    ["Explain HTTP caching headers", at(3, 9, 15)],
    ["What is a B-tree?", at(1, 16, 12)],
    ["Weekly meal plan with leftovers", now - 5 * HOUR],
    ["Convert a CSV to JSON in Python", now - 3 * HOUR],
  ];
  const model = "qwen3.5:9b";
  const turns: Turn[] = [
    { role: "user", content: "How do I debounce a search box in TypeScript?", at: now - 4 * MIN },
    {
      role: "assistant",
      content: DEBOUNCE_REPLY,
      thinking: "A small generic helper and one usage line.",
      model,
      stats: { promptTokens: 620, completionTokens: 142, durationMs: 3100 },
      at: now - 4 * MIN + 6000,
    },
    { role: "user", content: "Why clear the timer before setting a new one?", at: now - 2 * MIN - 3000 },
    { role: "assistant", content: CLEAR_REPLY, model, stats: { promptTokens: 790, completionTokens: 18, durationMs: 600 }, at: now - 2 * MIN },
  ];
  return writeThreads(dbPath, now, older, "Debounce a search box", turns);
}

/** A step's saved detail as the harness writes it: the call as JSON, then the output the model got. */
const stepDetail = (name: string, input: Record<string, unknown>, output: string) => `${JSON.stringify({ name, input })}\n${output}`;

/** A command long enough to wrap in the opened call (work-fold.spec.ts). */
export const LONG_COMMAND = "sqlite3 -readonly -header -column /data/music.db \"select t.Name as track, al.Title as album, ar.Name as artist, g.Name as genre, t.Milliseconds / 1000 as seconds from tracks t join albums al on al.AlbumId = t.AlbumId join artists ar on ar.ArtistId = al.ArtistId join genres g on g.GenreId = t.GenreId order by ar.Name, al.Title, t.TrackId\"";
/** 300 lines of output, short enough that the harness kept every one. */
export const LONG_OUTPUT = Array.from({ length: 300 }, (_, i) => `${String(i + 1).padStart(3, "0")} Track ${i + 1}`).join("\n");

/**
 * Saved replies whose work folds into one chip (work-fold.spec.ts): the
 * owner's three-call turn with a recovered failure, a call with 300 lines
 * of output and a long command beside one with three lines, a reply with
 * no thinking whose only call failed, and a reply that only thought.
 */
export function seedWorkFold(dbPath: string, now: number): string {
  const model = "qwen3.5:9b";
  const music = "sqlite3 -readonly /data/music.db";
  const turns: Turn[] = [
    { role: "user", content: "Who is the top musician in the database?", at: now - 8 * MIN },
    {
      role: "assistant",
      content: "The top musician according to the database (based on the highest number of tracks) is **Iron Maiden**, with a total of 213 tracks.",
      thinking: "The library has a music database. Count the tracks per artist, read-only, and name the one with the most.",
      model,
      stats: { promptTokens: 2400, completionTokens: 34, durationMs: 2100 },
      tools: [
        { callId: "w1", name: "shell", state: "done", summary: "Searched your library", detail: stepDetail("shell", { command: `${music} ".tables"` }, "albums  artists  genres  tracks"), durationMs: 56 },
        { callId: "w2", name: "shell", state: "error", summary: "Tool could not finish", detail: stepDetail("shell", { command: `${music} "select artist, count(*) from tracks group by artist"` }, "Error: in prepare, no such column: artist"), durationMs: 12 },
        { callId: "w3", name: "shell", state: "done", summary: "Searched your library", detail: stepDetail("shell", { command: `${music} "select ar.Name, count(*) n from tracks t join albums al using (AlbumId) join artists ar using (ArtistId) group by ar.Name order by n desc limit 1"` }, "Iron Maiden|213"), durationMs: 21 },
      ],
      at: now - 8 * MIN + 18_000,
    },
    { role: "user", content: "List every track with its album and artist.", at: now - 6 * MIN },
    {
      role: "assistant",
      content: "There are 300 tracks; the list is in the first step above.",
      thinking: "One query joins the four tables; then count the lines.",
      model,
      stats: { promptTokens: 9800, completionTokens: 14, durationMs: 1400 },
      tools: [
        { callId: "w4", name: "shell", state: "done", summary: "Searched your library", detail: stepDetail("shell", { command: LONG_COMMAND }, LONG_OUTPUT), durationMs: 88 },
        { callId: "w5", name: "shell", state: "done", summary: "Searched your library", detail: stepDetail("shell", { command: `${music} "select count(*) from tracks"` }, "count(*)\n--------\n300"), durationMs: 9 },
      ],
      at: now - 6 * MIN + 9000,
    },
    { role: "user", content: "Open my notes file.", at: now - 4 * MIN },
    {
      role: "assistant",
      content: "I could not open your notes file: it is not in your Library.",
      model,
      stats: { promptTokens: 1200, completionTokens: 14, durationMs: 700 },
      tools: [{ callId: "w6", name: "read", state: "error", summary: "Tool could not finish", detail: stepDetail("read", { path: "~/notes.md" }, "Path is outside your Library; use /library/<source id>"), durationMs: 4 }],
      at: now - 4 * MIN + 3000,
    },
    { role: "user", content: "Which album should I start with?", at: now - 2 * MIN },
    { role: "assistant", content: "Start with **The Number of the Beast**.", thinking: "Pick the best-known album.", model, stats: { promptTokens: 1300, completionTokens: 9, durationMs: 500 }, at: now - 2 * MIN + 2000 },
  ];
  return writeThreads(dbPath, now, [], "Top musician in the music database", turns);
}

/** The markdown file the files seed's reply wrote (files.spec.ts). */
export const MADE_REPORT = "# Trip budget\n\n- Train: 84\n- Rooms: 310\n\n**Total: 394**\n";
/** The page the files seed's reply wrote. */
export const MADE_CHART = "<!doctype html><html><head><title>Costs</title></head><body><h1>Costs by day</h1><p>Day one costs the most.</p></body></html>";
/** A small HTML fragment in the reply's text, drawn inline. */
export const INLINE_FRAGMENT = '<div style="padding:12px;border:1px solid var(--border);color:var(--foreground)"><b>394</b> in total, <i>train and rooms</i></div>';

/** A done write step that made a file, as the tools record it. */
const made = (file: string, content: string, kind: "markdown" | "html", callId: string) => ({
  callId, name: "write", state: "done" as const, summary: `Wrote ${file}`, durationMs: 6,
  detail: stepDetail("write", { path: file, content }, `Wrote ${Buffer.byteLength(content)} bytes to ${file}`),
  file: { path: file, bytes: Buffer.byteLength(content), kind },
});

/**
 * A reply whose two write steps made files (files.spec.ts): a markdown
 * report and an HTML page, written into the thread's workspace folder the
 * way the tools leave them, with a small HTML fragment in the reply's text.
 */
export function seedFiles(dbPath: string, now: number): string {
  const model = "test-writer:3b";
  const turns: Turn[] = [
    { role: "user", content: "Write up the trip budget and a page with the daily costs.", at: now - 3 * MIN },
    {
      role: "assistant",
      content: ["The report and the page are below.", "", "```html", INLINE_FRAGMENT, "```", "", "Day one costs the most."].join("\n"),
      model,
      stats: { promptTokens: 1500, completionTokens: 120, durationMs: 1900 },
      tools: [made("report.md", MADE_REPORT, "markdown", "f1"), made("pages/chart.html", MADE_CHART, "html", "f2")],
      at: now - 3 * MIN + 12_000,
    },
  ];
  const threadId = writeThreads(dbPath, now, [], "Trip budget", turns);
  const dir = workspaceDir(path.dirname(dbPath), threadId);
  mkdirSync(path.join(dir, "pages"), { recursive: true });
  writeFileSync(path.join(dir, "report.md"), MADE_REPORT);
  writeFileSync(path.join(dir, "pages", "chart.html"), MADE_CHART);
  return threadId;
}

const DAY = 24 * HOUR;

/**
 * Three models over the last seven days, as the usage store records them:
 * [model, days ago used, decode tok/s, prompt size, days ago it ran at a tenth of that].
 * qwen3-vl's slow day makes its hours far apart, so its speed reads as a range.
 */
const USAGE_MODELS: readonly (readonly [string, readonly number[], number, number, readonly number[]])[] = [
  ["qwen3.5:9b", [0, 1, 2, 3, 4, 5, 6], 52, 1800, []],
  ["gemma4:12b", [1, 2, 4, 5], 34, 1200, []],
  ["qwen3-vl:8b", [0, 2, 3], 41, 900, [3]],
];

/**
 * The design's sidebar and, for the Usage pop-up (test/e2e/usage.spec.ts),
 * three models across seven days, three replies a day each, with decode and
 * prompt-reading times, through the server's own usage store with its clock
 * pinned. A model's missing days are empty in its bars. Days are UTC
 * calendar days, so a spec reading them sets timezoneId "UTC"; today's
 * replies fall in the part of today already gone. The server's one-time fill
 * from stored replies adds the threads' own replies on start.
 * Returns the open thread's id.
 */
export function seedUsage(dbPath: string, file: string, now: number): string {
  const id = seedDesign(dbPath, now);
  const clock = { now: 0 };
  const store = openUsageStore(file, { now: () => clock.now });
  const today = now - (now % DAY);
  try {
    for (const [model, days, fast, size, slow] of USAGE_MODELS) {
      for (const d of days) {
        const rate = slow.includes(d) ? fast / 10 : fast;
        const span = d === 0 ? now - today : DAY;
        for (const i of [0, 1, 2]) {
          clock.now = today - d * DAY + Math.floor((span * (i + 1)) / 4);
          const promptTokens = size * (1 + ((d * 7 + i * 3) % 5));
          const completionTokens = Math.round(promptTokens * (0.25 + (d % 3) * 0.1));
          const evalDurationMs = Math.round((completionTokens / (rate * (1 - (d % 4) * 0.06))) * 1000);
          const promptEvalDurationMs = Math.round((promptTokens / (rate * 18)) * 1000);
          store.record(model, { promptTokens, completionTokens, evalDurationMs, promptEvalDurationMs, durationMs: evalDurationMs + promptEvalDurationMs + 300 }, true);
        }
      }
    }
  } finally {
    store.close();
  }
  return id;
}
