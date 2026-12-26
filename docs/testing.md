# Testing

How to run the tests. What each feature's tests are, and where its code
lives, is in [the feature map](feature-map.md).

## Unit tests and the gate

`pnpm verify` runs typecheck, lint and `pnpm test` (every `*.test.ts`, with
Vitest). `pnpm build` builds the client and prints the bundle sizes. Both
must pass before a change lands. Focused sets:

```sh
pnpm verify:runtime   # settings, fit and runtime on the server
pnpm verify:image     # image generation on the server
pnpm verify:gpu       # GPU lease and readings
pnpm verify:tools     # the agent tools and the harness package
pnpm verify:sources   # Library sources
```

## Browser tests

`pnpm e2e` builds the client and runs the whole `e2e` project with one
worker. Name specs to run fewer: `pnpm e2e first-run.spec.ts`. The release
check runs the whole project.

`pnpm e2e:changed` reads your changed files against the feature map and lists
the specs they can touch and every spec it leaves out. A file that no one
feature owns, or that every screen shares, asks for every spec. Run the list
with `pnpm e2e $(pnpm -s e2e:changed --names)`.

- `GL_E2E_RECORD=1` keeps video and full traces of passing runs. Failure
  traces and explicit screenshots are kept by default.
- `GL_FLICKER_MEASURE=1` adds the six broad flicker recordings and two
  state-swap surveys in `flicker-swaps.spec.ts`.
- `pnpm e2e:timing` measures wall-clock against fixed budgets.
- `pnpm e2e:shots` and `pnpm shots:readme` take screenshots;
  `shots:readme` rewrites the images in `docs/screenshots`.

A run ends with one report: its time against the six-minute suite budget, what
setup cost, and each journey over ten seconds without a `budget` annotation
that says what work it needs. The report never fails the run.

A browser test waits for what it expects to see, never for a length of time.
When no locator says it, `test/e2e/waits.ts` has three waits: `painted` (the
next frame is drawn), `settled` (fonts in, nothing easing) and `holds` (a
claim checked again and again through a span, such as "no tooltip past its
delay"). Only `holds` waits on the clock; lint `gates/no-wait-for-timeout`
refuses the clock anywhere else, including a hand-written disable.

## Whole on the first frame

`flicker-audit.spec.ts` checks the rule in `docs/design.md`: a surface
shows its full shape on its first frame. It slows every WebSocket answer,
push and code chunk by 600 ms, does one thing, and records every frame until
the page is quiet. `settings-cards-desktop.spec.ts` runs the same watch in
the desktop app (needs `--display`).

The probe is `test/e2e/flicker-probe.ts`. Two marks tell it what is
allowed:

- `data-skel`: a placeholder. Whatever replaces it is not a changed word,
  and anything that appears inside its box is not late. It must sit inside
  an `aria-busy` container and be `aria-hidden`, or the run says "loose
  placeholder".
- `data-wait`: a fixed-size slot for a wait that is long by nature (a fit
  check, a download). Its words may change; its box may not.

A finding names the step, the kind, the element and when, for example
`late .turn Your message arrived 625 ms and 37 frames after the first
frame`. Fix the surface, not the probe; widen the probe only when it
missed something real.

## Real-model smoke

On a Linux x64 test machine:

```sh
GATES_REAL_SMOKE=1 node test/e2e/real-smoke-run.ts
```

The setup caches a checksum-verified Ollama and `smollm2:135m` (about
271 MB), serves them on port 16195 and stops them at the end. `pnpm e2e`
leaves this spec out. To watch the missing-model failure, add
`GATES_REAL_SMOKE_MODEL=smollm2:missing-smoke-model`. Keep `real-ollama.log`,
the screenshot, the trace and `evidence.json` from a run.

## Capability board

A board of short clips: one row per job a person would bring (build a small
app, chart a spreadsheet, fix a failing test, read a PDF, make a picture,
stop and redo and switch model), one column per real model, three runs per
cell. It loads real models onto the machine's card, so it is off unless
asked for, and `pnpm e2e` never runs it. On a machine with a model runtime
and a graphics card:

```sh
GATES_CAPABILITY=1 \
GATES_CAPABILITY_OLLAMA_URL=<the model runtime's address> \
GATES_CAPABILITY_MODELS=gemma4:12b,qwen3.5:9b \
GATES_CAPABILITY_OUT=<a folder outside the repo> \
node test/capability/run.ts
```

It writes `<out>/<date>-<short commit>/index.html`, a page that opens from
disk. A cell shows passes of runs, the middle time from Send to done and the
app's own tokens per second; a click plays that cell's clip in place, and the
other runs are one click further. Every run keeps `clip.mp4` (real time, a
seconds counter from Send burned in), `clip.webm`, `final.png`, the saved
thread and `result.json`. A script decides each outcome and never takes the
model's word for it: it types expenses into the page the app drew, runs the
test itself, reads the picture's size. The jobs are in
`test/capability/jobs.ts`.

A model the runtime does not have is downloaded through the app's own model
picker, and that download is recorded as a clip in `downloads/`. Pictures
are set up once through the app's own setup (one large download) unless
`GATES_CAPABILITY_COMFY_URL` names an image engine that is already running.
A run that finished is kept, so the same command carries on a set that was
stopped. `node test/capability/board.ts <board folder>` redraws the page
from the `result.json` files without running anything.

How long a set takes: on 2026-12-08 one command recorded three columns (two
runtime models and one model file), three runs a cell, from an empty out
folder on a 16 GB card in 30 minutes. The 45 chat runs took 20.5 of them,
the one picture setup 7 (a 12 GB download at about 50 MB/s) and the three
picture runs 2.5. A second set into the same out folder skips the setup.
The log's last line carries the set's total time, and it has a line for
each run that stopped in the script, which a whole set should not have.

Other settings, all from the environment:

| Setting | What it does |
|---|---|
| `GATES_CAPABILITY_RUNS` | Runs per cell (3). |
| `GATES_CAPABILITY_JOBS` | Only these jobs, by id: `app,chart,fix,pdf,picture,switch`. |
| `GATES_CAPABILITY_BOARD` | Carry on this board folder instead of starting today's. |
| `GATES_CAPABILITY_LOCK` | A file to hold a lock on while models are loaded, on a machine other jobs share. |
| `GATES_CAPABILITY_STOP_IF` | A pattern; if a program on the card matches it, the run stops before loading anything. |
| `GATES_CAPABILITY_REPLY_MINUTES` | How long one reply may take (10). |
| `GATES_CAPABILITY_WEB_PORT` | The port the built window is served on (5296). |
| `GATES_CAPABILITY_MODEL_FILES`, `GATES_CAPABILITY_LLAMA_SERVER` | A folder of model files and the llama-server that runs them. With both set, a file's name in the app's list can be a column, and `model-files.json` records what the list says about each file. |
| `GATES_LOCAL_CHROMIUM` | The browser to record with. |
| `GL_E2E_PREBUILT=1` | Skip the build when the window is already built. |

It needs `ffmpeg` and `python3` on the path. The chat jobs of a two-model
set took 16 minutes on a 16 GB card once the models were downloaded; the
picture row has not been timed as part of a set yet, and the model-files
column has been written but not run.

## Desktop smoke

```sh
pnpm --filter @gates-local/desktop smoke
GL_DESKTOP_SMOKE_DISPLAY=1 pnpm --filter @gates-local/desktop smoke   # on a virtual X11 display
```

## Performance

`test/perf/` is a separate Playwright project, left out of `pnpm e2e`.
Timing never changes a verdict. [Measuring performance
changes](perf-method.md) explains the newer scorer, what one job can see,
and the climb steps.

Compare two commits on a browser machine, in one exclusive job:

```sh
pnpm perf:compare BASE_COMMIT CANDIDATE_COMMIT --rounds 5 --samples 3 --out perf-results
```

On a runner without Git history, prepare the inputs first, then run the
prepared copy in the job (900-second bound):

```sh
pnpm perf:compare --prepare BASE_COMMIT CANDIDATE_COMMIT --out perf-inputs
pnpm perf:compare --prepared perf-inputs --rounds 5 --samples 3 --out perf-results
```

- Always use a fresh output folder; never commit the inputs.
- `--self` compares the prepared base with itself.
- `--only` takes `priority` or any of
  `startup,send,threads,parallel,clipboard,voice,queue,reconnect,first-run,desktop-launch`.
  Desktop launch runs only when named.
- `--analyze SAVED_COMPARISON --out FRESH_DIRECTORY` re-scores saved rounds
  without a browser.
- `node test/perf/next-compare.ts --prepared INPUTS ...` runs the newer
  scorer with work counters and a CPU profile per action.
- `GL_PERF_PROFILE=1` on a direct journey writes a CPU profile per action.
  Never compare profiled readings.
- `node test/perf/desktop-profile.ts --out FRESH_DIRECTORY` captures a server
  CPU profile after building web and desktop.

`pnpm build`, the perf spec and the comparison share the soft gzip targets in
`test/bundle-size.ts`. Size warns and never blocks; never raise a target to
make a build pass.

### How `perf:compare` scores

`comparison.md` shows AB/BA paired-round changes. Noise is the larger of the
p95 change between same-build rounds and the sum of both builds' p95 sample
deviations, at least 2 ms or one count. A paired bootstrap gives a 95%
interval. A signal must beat the noise and have its interval on one side of
zero. Noise over 20% of the base and over 10 ms or one count is marked too
noisy. This is screening, not a significance test. The release check runs
four rounds of two samples against the newest stable release tag.

## Client ordering replays

`pnpm test` includes in-memory replays of two client sessions against one
scripted server: speech connection choices, messages crossing a reconnect,
Stop around a send acknowledgement, ordered settings and downloads. No
browser, socket or wall clock. The files are
`apps/web/src/thread/ordering-replay.test.ts`,
`apps/web/src/app/ordering-state.test.ts` and
`apps/web/src/composer/ordering-downloads.test.ts`.

To add a scenario, describe what the person does, what the server can
deliver, and what must stay true. Add named events with `after` constraints
only where the code requires an order, each with a short source comment.
Keep the button sequence separate from transport guarantees. Check the
visible message, connection choice or intended reply after each event.
Graphs with at most 64 orders are exhausted; larger ones run 64 fixed
schedules.

A failure prints its completed prefix and the full order. Paste its
`REPLAY_ORDER='[...]'` before the command to run just that order:

```sh
pnpm exec vitest run apps/web/src/thread/ordering-replay.test.ts -t 'speech preserves'
```

A new real bug stays as a named `it.fails` case until its fix lands.

- `REPLAY_ORDERED_SETTINGS=0` runs the settings replays against the older
  guards.
- `REPLAY_SESSION` points the replay at a cache copy of `session.ts`, to
  watch a guard's removal fail. Redirect only that copy's relative imports.
