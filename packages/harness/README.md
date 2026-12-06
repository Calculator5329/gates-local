# Local tool turn

`runLoop` owns response → collect calls → execute → observations → response.
It takes a model stream and a tool executor, so fake streams and the Ollama
transport use the same implementation. No provider SDK or cloud connection is
involved. This is an original implementation of the loop/parser ideas listed
in the incubator's harness survey, not copied upstream source.

The server's `streamToolTurn` checks `/api/show` for `tools`. Native models get
function schemas and `role: tool` observations. Other models get the compact
`<tool_call>` block. With no `<tool_call>` tags, exactly one fenced ```` ```json ````
or ```` ```tool_code ```` block holding `name` plus `arguments` or `parameters` is
a call. A fence that does not parse counts as a bad call. The parser ignores
closed and unfinished `<think>` blocks. Text-mode observations go back as
`<tool_result name="…">…</tool_result>`, after a line saying the output is data,
not instructions. The Qwen and Gemma fixtures are **hand-written examples**, not
recordings from live models. No live model was loaded to build this lane.

Each turn has budgets. At most 8 calls run per model reply. All of the turn's
tools share 5 minutes of wall-clock time, and their output shares
`num_ctx * 3 / 2` characters. Past a budget, every further call gets an error
naming that budget, and the model is asked for its final answer with no tool
definitions. The saved reply keeps every step's visible text, in order. A
step's `detail` is cut to 2,000 characters for the UI.

`read` is available on both platforms; Linux adds `shell`, Windows adds `sql`.
With a `workspace` folder, both platforms add `write {path, content}` and
`edit {path, old, new}`, and the step's `file` names what changed.
`image` is defined and offered only when `chat.send` sets `image: true` and
`queueImage` is wired. `note` is deliberately absent until the gated memory
slice exists. The image tool is injected as
`(prompt, signal) => Promise<{ jobId }>` and never waits for the picture: an
image job holds the GPU alone, and the turn holds a shared GPU claim until it
ends, so a tool that waited would wait forever. The job adds the picture to
the thread as its own message after the reply; cancelling the turn cancels it.

Sources are supplied per turn. SQLite paths point only to snapshots and are
mounted at `/data/<id>.db`; files and folders appear at `/library/<id>`. The
source labels and IDs appear in the system message. The tool instructions and
schemas stay under an **estimated** 1,000 tokens using 3 characters/token; this
is not a tokenizer measurement and the variable Library listing is separate.
Tool output sent to the model is limited to 10,000 characters, with 5,000 at
each end and an elision count when longer. Linux processes also have a hard
100,000-byte output cap and a 30-second time limit the model may raise to 120.

## Chat workspace

The server passes each chat's own folder as `workspace`. In the shell it is
`/workspace`, the working directory, bound read-write with nosuid and nodev
and kept between calls; everything else stays as below. `write` and `edit`
run in the server process, so they work on Windows too. They refuse a path
that leaves by its text (`..`, absolute, another drive), a link anywhere on
the way, a resolved path outside the folder, and a file with another hard
link; they write a temp file opened with O_EXCL and O_NOFOLLOW and rename it
over the target, keeping its mode. `/workspace/…` is accepted as a relative
path. Before each shell call, a file whose hard link leaves the workspace gets
its own copy, so appending to it cannot change the outside file.

The size cap is 512 MiB or 10,000 files and folders, each counted at its
allocated size. It is a soft cap because a real one needs root (a loop
device or a quota), and a tmpfs copied in and out would lose the work on a
timeout. Write and edit check the total before writing. The shell gets
`ulimit -f` set to the room left, so one file cannot pass it; a running
count kept from inotify events (`sandbox/tally.ts`) stops the scope when
many files do, with a walk every 200 ms as backstop; a walk after the call reports an
overshoot, and the next call gets no room, so the model can only remove
files. A fork bomb meets `TasksMax=64` and the time limit.

In text mode, a `write` or `edit` call may leave `content`, or `old` and
`new`, out of its JSON and give them as fenced blocks right after the call,
in that order. A fence is three or more backticks or tildes; a longer fence
holds text that contains a shorter one. A block that never closes is an
error, so a reply cut short never writes half a file.

The explicit safety requirements in the brief require refusals: warnings or
prompt instructions cannot protect personal files from an arbitrary shell.
The guarantee comes from bwrap namespaces, read-only mounts, a capped scope and
a seccomp filter. bwrap runs inside `systemd-run --user --scope` with
`MemoryMax=512M`, `MemorySwapMax=0` and `TasksMax=64`; a timeout or cancel kills
the whole scope. With no usable user systemd, the shell tool is off. The root,
`/tmp`, `/data` and `/library` are 64 MiB tmpfs mounts; all but `/tmp` are
remounted read-only once the binds are in place. `/workspace` is a mount of
its own, so the root's remount leaves it writable. `/usr` and Library mounts are read-only, home is absent, the
environment is cleared, and the network, process and user namespaces are
isolated. Nested user namespaces are disabled. The seccomp filter
(`sandbox/seccomp.ts`, x86_64 and aarch64 only) returns EPERM for `flock`,
locking `fcntl` commands, foreign architectures and x32, so a live database in
a folder source is never locked. `sqlite3` in the sandbox opens `/data/*.db`
with `immutable=1` for that reason. The read tool checks native-resolved paths
and rejects symlinks that leave the source. Windows queries run in a child
process that is killed after 10 s. They open only the snapshot, read-only, with
`query_only=ON`, and cannot attach another database, change a PRAGMA, VACUUM
INTO, or append another statement.

## Verification

`pnpm verify:tools` runs fake Ollama transport tests, parser/loop/tool probes,
the `app.ts` send-and-persist probe, and real bwrap confinement tests. A one-time
bwrap probe skips confinement tests only when bwrap is missing or namespace
creation is denied. A broken mount or a confinement failure never becomes a
skip. These tests were added in this lane and are diagnostic probes; the
coordinator's outside-sandbox run and review are the acceptance evidence.

`pnpm verify:sources` exercises the persisted registry and WAL snapshots. The
concurrent writer is a separate Node process. A one-time child-process probe
names an EPERM/EACCES restriction as a skip; actual snapshot or writer failures
remain failures when process creation works.

The coordinator must run both scripts and `pnpm verify` outside the restricted
lane, where listeners, child Node processes and normal test-cache paths work.
No real Ollama, ComfyUI, GPU or whisper operation is in these checks. Native
Windows execution and live Qwen/Gemma tool turns remain real-runtime checks.

The settings lane should wire `createApp({ toolsEnabled: () => settings… })`.
Explicit `chat.send.tools` overrides that default. `createApp({ image })`
builds `queueImage` for each turn from the image module. Without those
injections, the explicit per-turn tools flag works and the image tool is not
offered. Context
compaction remains the separate context-accounting roadmap item.
