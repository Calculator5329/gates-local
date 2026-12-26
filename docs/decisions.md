# Decisions

## 2026-12-25 · Several NVIDIA cards

The Settings chat panel uses the fit table's combined total and free memory
when chat can span cards. The process list covers them all. Picture setup
and the setup probe use the largest card, with ties going to the first one
reported, just like the free-memory check before a picture. The machine
report applies chat's margin on each card and checks picture tiers on one.

## 2026-12-25 · Keeping the requested look when a picture is too big

Someone who chose Pixel art or Characters gets a smaller suggestion only
when it keeps that look. A plain setup could fit but lose the style they
picked. For a first job with no file list, the app still reads ComfyUI
before judging fit because the available files decide which setup runs.

## 2026-12-25 · Planning a setup from a live reading

The JSON setup plan keeps the published tier for the computer's total memory.
It checks the tier's choices against free memory with the same margins used
for chat. It tries 16k context first, then 8k. On a CPU the plan turns
thinking off. For pictures it checks the Fast setup against free GPU
memory separately, since chat can unload before a picture. If the setup
does not fit, the plan says why and leaves pictures off. The byte total
covers model files, including every file the local engines could not verify.
No files are fetched or installed by the plan.

## 2026-12-25 · After an installed update goes back

**Default A, open to the owner.** If the installed app goes back to its old version, wait for a
release newer than the one that failed. This applies to automatic checks and manual downloads.
The notice says so once. Dismissing it leaves the failed version in the existing result record.
A new update writes its own result. This rule applies only to the copy running the restored
version and leaves an unsuccessful rollback's recovery instructions intact.

## 2026-12-25 · Package sizes

**Default, open to the owner.** Settings counts file bytes, including the Python bytecode the
install keeps. This lets the sizes shown before a download and the installed total use the same
unit. Each shared file counts once. The disk can allocate extra space for small files, and
compression can save space, so a block count from `du` can differ. The label says **in files**.

## 2026-12-25 · Which model starts a new chat

**Default, open to the owner.** With nothing in memory after a restart, a saved default comes
first. Otherwise the server tries the last model the person successfully picked or got a reply
from. A background load from typing does not count. The server keeps the name in the existing
model record, separate from permission to unload a model. The usual fit check still applies.

Models marks the saved choice **Default**. With none saved it marks the model a new chat would
use **New chats**. Removing that automatic choice leaves the default unset.

## 2026-12-25 · Order in the model picker

**Default, open to the owner.** The selected model stays first. The folder’s most recently
modified chat model follows it, unless that is already the selected model. The rest stay in
name order, including downloads. The folder supplies modification times, so a copy that keeps
its original date can still appear further down.

## 2026-12-25 · Downloads, the runtime and settings when something goes wrong

**Decided (the coordinator's picks; the owner may change any of them):**

- A model download the app closed on is named at the next start and never resumes by itself. A
  lost network is tried again for about an hour; an Ollama that is gone is not.
- An unfinished model download is kept for a week. The app's own Ollama starts with
  `OLLAMA_NOPRUNE` only while its folder holds one touched in the last 7 days, because the same
  switch also stops its other clean-ups.
- The app notices Ollama ending and says so. Only Retry starts the app's own copy again. A system
  Ollama is watched by opening its port every 3 seconds, and comes back by itself.
- With no pick for a computer, first run offers the smallest listed model at the largest context it
  runs at, and that context becomes the default. `qwen3.5:2b` is the second pick on a computer with
  no GPU and 8 GB, which often reports 7.2 GiB, where the 4B does not run.
- A measured saving on a loaded model shrinks with the distance to the context asked about. A
  measured excess is kept whole.
- A vision projector goes to a model only on a match of name or header. When unsure, none is given.
- A setting this version cannot use falls back to its own default, and what the file held stays in
  it until that setting is changed or reset. Unknown keys are kept; retired ones are dropped.
- The desktop app keeps `logs/server.log`: about 1 MB and one older file. Text that an error quotes
  is left out, so a chat's words stay out of it.
- There is no Text size setting. The window's zoom keys do that, and Shortcuts lists them.
- A picture model download goes only into the five folders of models the app uses. A workflow's
  other folders show their files with no Download.
- A usage file that is whole but cannot be used now is never moved or changed; usage counts in
  memory until the next start. Only a damaged file is set aside.
- The usage chart always has three grid lines.

## 2026-12-23 · A price between two dollar signs stays text

**Decided:** a pair of single dollar signs in a reply is a price, drawn as typed, when it opens on an amount and holds a plain word ("$5 a month, or 50$"), or opens right after a digit on anything but a letter or a TeX mark ("5$/month and 10$/month"). A TeX mark (`\ ^ _ { }`) between them always makes it maths, and so does a sum with no words in it (`$2x + 3y = 7$`).

## 2026-12-23 · A saved list that cannot be read holds clean-up back

**Decided:** while a message's list of pictures or files cannot be read, no copy its own chat had is deleted, and the sweep of copies nobody has takes none; both go on once that message is gone. A chat deleted elsewhere still takes its own copies with it, less any whose name can still be made out in the damaged list.

## 2026-12-07 · Sending a message brings the chat to its end

**Decided (the coordinator's pick; waits on the owner):**

- A message sent from this window's composer brings the chat to its end, wherever the reader
  was, and the view follows the new reply from there. A message sent while a reply is still
  running (it waits its turn) does the same at the press, not when it starts. Before, the view stayed where it was when
  the reader had scrolled up (or a click on a picture had moved it up), so the message and its
  reply landed below the screen and a page the reply made was too far down to be read.
- Nothing else changes: a reader who scrolls up during the reply is left where they are, the
  120 px rule and the stricter rule after opening or closing something still hold, and a reply
  that starts with no send from this window (another window's send, a queued message going
  next, a retry) moves nothing.
- The window knows its own send as a record the server has not numbered yet (`rev` 0); every
  record the server sends is numbered from 1.

## 2026-12-06 · Attached files are in the shell's workspace, read-only; the card note goes

**Decided:**

- Each file attached anywhere in the chat is readable in shell commands at
  `/workspace/<its name>`, so a script that opens `sales.csv` finds it with no copy. It is
  mounted read-only for each command; the workspace folder on disk never holds it, so it never
  counts toward the workspace cap, never shows as a file card and is never in Apply. It stays at
  `/library/<id>` for the read tool, which also accepts `/workspace/<its name>`. A PDF is there as
  the PDF itself; the read tool still gives its text.
- Writing to that name fails out loud and never touches the attachment: in the shell it is a
  read-only file (writing, removing or renaming over it fails), and write and edit refuse the
  name and say to use another. The person's file only changes when they attach a new one.
- The name is decided when a message is sent, from every file attached in the chat so far,
  earliest first, so a name never moves to a later file. It is the file's own name made safe
  (slashes, backslashes and control characters become `-`; leading dots, dashes and spaces go;
  at most 200 bytes, the extension kept; `file` if nothing is left). A name an earlier
  attachment or a file already in the workspace holds is numbered on: the second `sales.csv`
  is `sales-2.csv`. The attached file's line tells the model the name it got.
- To mount over the name, each command makes an empty stand-in file there and removes it
  after. An empty file found at the name (left by a command the app was closed during) is taken
  back; any other file there stays the model's, and the attachment is then numbered around it.
- The shell tool's result carries only what the command printed. A note after it saying which
  files became cards was copied word for word into a reply by a local model; the shell tool's
  description already says a file left in `/workspace` is shown to the person, and the step's
  cards say which. A model's reply is never edited after the fact.

## 2026-12-06 · Files a shell command makes show as cards; Packages sizes are what the disk keeps

**Decided:**

- A file a shell command creates or changes in the chat's workspace shows under the reply as a
  file card, with the same Preview and Save as a file the write tool made. An image card opens
  the picture, as a written one does. The shell tool's description says a file left in
  /workspace reaches the person this way. (The note naming the shown files after the command's
  output was dropped the same day; see the entry above.)
- Only a command that finishes is looked at: one that fails or is stopped shows no cards.
- At most eight cards per command, top-level files first, then by name. The rest are counted:
  "+N" beside the cards.
- Not shown: anything under a name starting with a dot (`.venv`, `.cache`, `.env`), and anything
  in `node_modules`, `__pycache__`, `venv` or `site-packages`, since installs and caches fill
  these as a side effect. A file whose name is not UTF-8, or holds a backslash, is skipped,
  because a card could not open it by name.
- A file is "changed" when its size, modified time or inode differ from before the command. An
  untouched file shows no card. The workspace is listed by metadata only, before and after the
  command: no file is opened, no link is followed, and a file removed while it is listed is
  skipped. The workspace size cap is unchanged.
- An attached file is `/library/<id>`, a file and not a folder. The attachment line says so,
  and the read tool also accepts `/library/<id>/<the file's own name>`, the path models try
  first because the read tool's description teaches `/library/<source id>/<relative path>`.
- On Settings › Packages, every size counts what an install keeps, Python bytecode included:
  a cell's packages before it is on, and "if all on" with both runtimes. The pinned list
  carries each runtime's and wheel's size on disk, measured by the pin script installing
  everything once; a kept package shows its real size. With every shelf on, "if all on" equals
  the disk total (1,806 MB on Linux x86-64 for this list).
- The runtimes stay out of the cells. Each language's column header names its runtime and size,
  which come with that language's first shelf, and the grey part of the disk bar is named as
  the runtimes, both as tooltips.

## 2026-12-06 · Package shelves for the shell tool

**Decided:**

- The shell tool's sandbox stays without a network. Packages come from shelves the app keeps on
  disk: themed sets of Python and npm packages (Starter, Data, Documents, Web and apps, Tools),
  each switched on per language in Settings › Packages. Every shelf starts off, Starter included.
  There is no per-package approval: a package on no switched-on shelf is not available.
- The app brings its own Python 3.13 and Node 24 and uses them once a shelf of that language is
  on. Versions and sha256 checksums are pinned per app release in one list per platform in the
  repo, written by a script. There is no "check for newer".
- Only the app downloads, from the official indexes, when the owner switches a shelf on. Each
  file's size and checksum are checked before anything is unpacked; only prebuilt packages are
  listed and no install script ever runs. Shelves are mounted read-only.
- Inside the sandbox `pip install` and `npm install` answer from the switched-on shelves. A
  package on a switched-off shelf gets a message naming that shelf; one on no shelf gets a plain
  "not on any shelf". `pnpm`, `yarn`, `uv` and `conda` get the same plain message. npm does not
  install anything: the shelf's packages are already importable from every chat folder, so it
  says so and succeeds. That needs no writable layer, so any bubblewrap the shell tool already
  runs with works.
- With no shelf of a language on, the machine's own `python3` and `node` stay in the sandbox as
  before; `pip` and `npm` still answer from the shelves, so nothing installs from the machine.
- Switching a shelf off takes it out of the next command and frees its disk at once; a package
  another switched-on shelf also uses stays. Switching off during a download cancels it. A failed
  download keeps the files already checked, and Retry fetches only the rest. A download cut by
  closing the app shows as failed with Retry.
- The disk bar counts a package two switched-on shelves share once.
- Python bytecode is compiled once, at install, inside the same sandbox, because a read-only
  shelf cannot keep it and every command would otherwise recompile numpy and pandas.
- The packages a model asks for and does not get are counted (name and times) in a local file
  only. Nothing shows the count yet.
- Linux x86-64 only for now, since the shell tool is Linux only. The list is one file per
  platform and the store keeps one folder per platform, so Windows adds a list and its own
  runtimes, not a new layout.

## 2026-12-06 · Ollama's state stays in Settings while a folder model chats

**Decided:**

- When a folder model can chat, the thread shows no card about Ollama: not installed, not
  running, set to an address nothing answers, another program on its port, or its start
  failed. Before, each of these showed its card above the message box (amber for not
  installed and not running, red for the other two), although the chosen model ran without
  Ollama. Ollama's state stays on Settings › Runtime.
- The card comes back in the thread when the owner reaches for Ollama: an Ollama model is
  the chosen one, or a download was asked for and has not finished. A download in progress
  for the app's own Ollama still shows, since the owner started it.
- "Can chat" means the runtime is usable through the folder and the list holds at least one
  chat model, the same test first run uses for its found screen. An empty folder keeps the
  cards, since a first download needs Ollama.

## 2026-12-06 · The workspace cap follows file-change events

**Decided:**

- The shell's workspace cap is kept by listening to the workspace's file-change events
  (inotify) and keeping a running count, re-reading only the names that changed. When the
  count passes the cap, a full recount confirms it and the run is killed at once. The
  200 ms walk from the 2026-12-05 row stays as a backstop for events the kernel drops. It
  is still a soft cap, because writes already inside the kernel when the kill lands still
  finish.
- Measured on the development PC (btrfs on NVMe, 64 MiB cap, three runs each), MiB over the
  cap, before (200 ms walk only) and after:

  | Shape | Before | After |
  |---|---|---|
  | one writer, 1 MiB files | 89 to 161 | 1 |
  | four writers, 1 MiB files | 329 to 929 | 6 to 17 |
  | four writers, 64 KiB files | 79 to 102 | 2 |
  | sparse files | 508 to 522 | 1 to 2 |
  | four writers, nested folders | 106 to 232 | 5 to 6 |
  | thirty processes, one 60 MiB file each, all at once | 466 to 646 | 41 to 180 |
  | sixty processes, one 64 MiB file each with 4 MiB writes | 332 | 68 to 236 |

  The last two rows are the worst case: many processes each in the middle of a large write
  when the kill lands. On tmpfs the shell's 512 MiB memory cap stops those first, at about
  440 MiB over.
- Ruled out, each measured or tried: a write-bandwidth limit on the scope (io.max) does not
  slow buffered writes at all; a CPU quota did not shrink the overshoot; freezing the scope
  before the recount made it worse, since writers inside the kernel take up to 140 ms to
  freeze; btrfs quotas need root; a size-limited tmpfs is an exact cap but lives only as
  long as the sandbox, so the files would be copied in and merged back on every call.
- Reads in the count are synchronous. Many writers send events faster than the loop takes
  them, and an awaited read waits behind that whole queue (a 140 ms walk was measured).
- Names that are not valid UTF-8 are counted, by write and edit as well as the shell. The
  count used to read names as text, so such a file was skipped and the cap could be filled
  past with them.
- The stop message tells the model what to do: remove files with rm, and `du -sh
  /workspace/*` shows what takes the room.

## 2026-12-06 · A folder of model files works without Ollama

**Decided:**

- The app can chat when some runtime can: Ollama answers, or a models folder and a
  llama-server are both set in Settings › Runtime. Before, every check meant "Ollama
  answered", so with Ollama not installed, stopped, or set to an address nothing answers,
  the picker was empty and nothing could be sent although the folder's files would run.
- With Ollama down, the folder's models list, load, chat with tools and unload as usual.
  Ollama's own models are not listed. Anything only Ollama does says so plainly instead of
  failing oddly: a download says "Ollama is not running, so nothing can be downloaded", and
  loading an Ollama model says it needs Ollama, which is not running.
- First run: if the folder already holds a chat model, it shows the found screen headed
  "Model files · N chat models" and chatting starts from there. With no folder set, or a
  folder with no chat model, it shows the Ollama screen as before (install, start or
  retry), since a first download needs Ollama.
- Settings › Runtime names each runtime's state on its own row. The top row stays
  Ollama's, prefixed "Ollama ·" while the folder carries the chat, and a missing Ollama
  says "Your model files still run; downloads need Ollama". The Model files row gets its
  own dot and says how many GGUF files it found and that they run with or without Ollama.
  The Settings menu shows "Model files" for Runtime then, not "Not installed".
- Installing the app's own Ollama on first run is unchanged. At a true first run no folder
  is set yet, so there is nothing to choose between; once a folder is set and Ollama is not
  installed, the app does not install one unasked.
- A model file is named everywhere the way the picker names it: the file name without
  folder, quantization or `.gguf`. The file's own header name is not read; the model list
  carries no such field today.

## 2026-12-05 · A chat's model writes and runs code in a workspace of its own

**Decided:**

- Each chat has a workspace folder in the app's data folder (`workspaces/<chat id>`), made
  the first time a tool turn runs and kept between messages. Deleting the chat moves it to
  `archive/workspaces`; nothing is deleted.
- The model gets `write` and `edit` there on every system, and on Linux the shell runs with
  the workspace as its working folder, bound read-write with no set-uid and no device files.
  Everything else in the sandbox stays as it was: `/usr` and the Library read-only, no
  network. A script that needs a package from the internet fails; the model is told the
  sandbox has no network.
- The workspace holds at most 512 MiB and 10,000 entries. A write or edit past either is
  refused. The shell gets a per-file size limit of the room left, a watcher that stops the
  run when the total passes the cap, and a check after it. Before each run every workspace
  name of a file that also has a hard link outside gets its own copy; if any name is still
  linked out the shell does not run. A bind mount has no quota of its own, and a
  size-limited tmpfs or a loop file would have needed root or lost the files between
  messages.
- The shell's cap is kept by polling, every 200 ms, so it is a soft cap: a fast writer gets
  past it by what it writes in that time. Measured on the development PC (NVMe, 64 MiB cap,
  three runs each): one writer making 1 MiB files ended 89 to 244 MiB over, four writers
  735 to 929 MiB over, sparse files 581 to 606 MiB over. Once over, the call fails and the
  next one gets no room. If the watch cannot measure the workspace (a folder made
  unreadable, say), it stops the run and the call says so; the next call opens such folders
  again before it measures.
- A shell call runs for 30 seconds unless the model asks for more, up to 120 seconds, so a
  script that builds or tests something can finish; the whole tool part of a reply is still
  five minutes. The run has 512 MB of memory and 64 processes, so a fork bomb stops itself.
- Files leave the workspace two ways only, both the person's own action: Save on one file,
  and Apply on the whole workspace. Neither is a tool the model can call, and Apply is
  refused from the phone and while the chat's reply is running.
- Races are closed by taking turns, not by file handles (Node has no `openat`). Preview and
  Save answer busy while a call of the chat's reply runs (the whole reply until 2026-12-06;
  see "A file goes out between a reply's steps"). A reply's `write`, `edit` and `shell` calls
  run one at a time, and the reply counts as ended only once its shell's last process has
  gone. Apply holds the chat's workspace from its first read to its last write: a message
  sent meanwhile starts after it, and deleting the chat waits for it before archiving.
  What is left is another program of the person's own changing the picked folder during
  Apply, in the moment between Apply's last check of a file and its write; writing through
  directory handles is the next step if that ever matters.
- Apply copies into a folder the person picks after a list of what is new, changed (with a
  diff for text) and skipped. It writes only what the list showed: if the workspace or the
  folder changed since, it asks the person to look again. Just before each write it checks
  the folder's file again (size, time and contents); one changed since, or one that
  appeared where the list said new, is left as it is and named on the done screen. It never
  deletes a file and never writes through a link anywhere in the picked folder.
- Apply reads at most 512 MB of any file, on either side, and only regular files: a larger
  file or anything else is skipped and listed. Files are compared by a streamed digest and
  only text up to 256 KB is read whole for a diff.
- Hidden files and folders (a name starting with a dot, such as `.git` or `.env`) are not
  applied and are listed as skipped, since some of them run code in the folder they land in.
- A new file is written without the run permission even if the model made it executable.
  A changed file keeps the permissions it already had. The list marks a file as written
  without the run permission only when the model's file has it and the file Apply leaves
  will not.
- Links in the workspace are never applied. One pointing outside the workspace is listed as
  refused, one pointing inside as skipped. Only regular files are copied, so a hard link is
  copied as the file's own bytes.
- In the browser-only dev build, where there is no folder dialog, Apply takes a typed full
  path.

## 2026-12-05 · Model files run on one llama-server per model, started by the app

**Decided:**

- GGUF files in a folder chosen in Settings › Runtime show in the model picker beside
  Ollama's models, marked with a file icon. They run on llama-server, the program named
  in the setting beside it. A file's name, relative to the folder, is its model name.
- The app starts one llama-server for the model it loads, with that model's context size
  fixed at start, and stops it on unload, on a switch to another model, and when the app
  quits. At most one runs at a time, so the one-thing-in-GPU rule and the load gate hold
  as they do for Ollama. Its memory counts as the model's, not another program's.
- Router mode (one llama-server that loads and unloads models itself) was tried and not
  taken: its context size and flags are fixed when the router starts, not per model, and
  it picked a model file the app had not asked for. A single process per model loaded in
  6 s, held 5.3 GB for an 8 GB file at 8k context, gave every byte back on stop, and
  replied at 117 tokens per second.
- The app writes an ownership record for each llama-server it starts and stops only a
  process that record names exactly. A llama-server it did not start is left alone, and so
  is whisper.
- A model file's extra start flags are a list of separate arguments in its model
  settings, never a shell line, so nothing in them is run by a shell. They are not sent to
  the model as options.
- Chat goes through `/v1/chat/completions` with streaming. Native tool calls use the
  model's own template (`--jinja`); a model without tool support in its template gets the
  text tool block, as Ollama models do. Reasoning in the reply shows as thinking.
- The llama-server program is a path the person sets. Downloading a build of llama-server
  for them is the next step, not part of this one.

## 2026-12-05 · Files in and out of a chat

**Decided:**

- **Files out.** A tool step that carries a `file` (a `FileRef`: its path in the chat's
  workspace folder, its size and its kind) shows under the reply as a card: icon, name,
  type and size, Preview, Save. The server reads it at
  `/files/workspaces/<thread>/<path>`: the path must stay inside the folder, no part of it
  may be a symlink, and every file goes out as plain text except images and PDFs, under a
  `sandbox` policy, so a browser never runs a workspace file as a page on the app's origin.
- **Preview.** HTML runs only through the page route, under the page lockdown (since
  2026-12-06 under its card, not in the pop-up: see the addition below); markdown
  draws with the reply renderer; text and code show as text (the first 512 KB); images as
  themselves; PDFs drawn by pdf.js, up to 50 pages.
- **Save.** The desktop app saves through its own save dialog, which confirms before it
  replaces a file. The browser build downloads. A page in a reply gets the same Save beside
  its chip.
- **Inline HTML or a page.** A closed `html` block that is a whole document (it starts with a
  doctype or `<html>`) stays a page in the side panel. Any other closed `html` block of
  64 KB or less draws in the reply at reply width: sandboxed through the page route like a
  page, with the app's theme variables (colours, fonts, radii) set on its root. It holds
  160 px while it streams and until it loads, then takes its own height once, from a
  single number the frame posts after load; that number is the only thing the app accepts
  from it, and nothing goes back. A Code button shows its source. Bigger blocks stay code.
  The page instruction to the model is unchanged: it stays within its 96-token budget, so a
  model draws inline only when its HTML is a fragment.
- **Save as PDF.** HTML and markdown cards and page chips have Save as PDF in the desktop
  app: the page goes through the page route, a hidden window with its own in-memory session
  (sandboxed, no node, every other address refused) loads it, Electron prints it, the window
  closes, then the save dialog asks where. Markdown prints as the reply renderer draws it,
  without the app's buttons. The browser build has no Save as PDF button: it cannot print
  without the browser's own dialog, so the button is absent there.
- **PDF in.** An attached PDF reaches the model as its text, read by pdf.js once into a copy
  beside the attachment (500 pages at most). The attachment line names the page count, and
  says when a PDF has no text in it (a scan or pictures), which the read tool cannot see.

**Added 2026-12-06 · an HTML file draws in the reply and opens in the browser.** Owner's
words, to four questions with a pick on each: "yeah do all your picks/reccs".

1. An HTML file both draws in the reply and has one arrow on its card that opens it in the
   person's own browser.
2. In the browser the page runs as a normal file from the chat's workspace folder: it can
   save data and reach the internet.
3. In the reply it is drawn as soon as the file is written, not folded behind a click.
4. Images, PDFs, markdown and text keep the pop-up. File cards get no side panel.

- **In the reply.** The page sits under its card at reply width, in a box of one height
  from its first paint (480 px, 360 px on a phone), and scrolls inside it. It runs through
  the page route under the page lockdown, as the pop-up did: scripts, no network, no
  storage, nothing shared with the app. The box asks for the file and its one-time page
  address only when it is near the screen. The page appears when the step that wrote the
  file finishes, while the reply is still running (see "A file goes out between a reply's
  steps" below). After every later finished step, and at each reply's end, the file is
  read again and the page is replaced only if its text changed. There are no
  versions: the card shows the file as it is on disk. A file over 512 KB, or a window
  whose sandbox is off, shows the source as text in the same box. Clicking the card's name
  opens nothing; Save and Save as PDF stay on the card line (later the same day the card
  line became a bar on the page: see the last addition below).
- **Why the frame in the reply stays locked and the browser copy does not.** The reply's
  frame is inside the app's window, beside the chat, its files and the server's token, and
  it runs without anyone asking for it. A page there that could read storage or reach a
  network could carry the chat out. The browser copy is a separate program the person
  chose to send the file to with a click: a `file:` page there has no way to reach the
  app, and it is the same thing as saving the file and double-clicking it. The trade is
  the person's: the page then has what any local HTML file has.
- **The arrow.** The window sends the chat's id and the file's path inside the workspace,
  never a path on disk. The desktop app's main process builds the path under that chat's
  workspace folder and refuses unless every part is a plain name (no `..`, no drive, no
  backslash), no part of the way is a symlink, the real path is still inside that folder,
  the name ends `.html` or `.htm`, and it is a regular file. Only then does it hand the
  system one `file:` address. Nothing else in the app can open a `file:` address outside.
- **Browser and phone builds have no arrow.** A browser tab can reach the file only through
  the app's own address, where a model's page would run with the app's origin. So the
  arrow is absent there, the same way Save as PDF is; Save downloads the file, and the
  person opens the download.
- **A file goes out between a reply's steps (2026-12-06, later the same day).** The owner's
  pick was "drawn as soon as the file is written"; the first build drew it at the reply's
  end, because the server refused a chat's files for the whole of a running reply. With a
  local model a reply can run a minute past the write, and the box sat empty that long.
  - *Why the server refused.* It reads a file by checking each part of the path and then
    opening it, and Node cannot do the two as one step. A `write` or `edit` under way could
    leave a file half done, and a `shell` command under way could swap a folder for a link
    between the check and the open. The app closes that by taking turns, not by file
    handles ("Races are closed by taking turns", in the workspace decision above).
  - *What changed.* The turn is now one call, not one reply. A reply's `write`, `edit` and
    `shell` calls already run one at a time through one queue, and a `shell` call ends only
    when its last process has gone. A request for a file while one of those calls runs is
    still answered busy and reads nothing. A request between calls joins the same queue as
    one turn, so a call that starts during the read waits for the read to end. While the
    model is only writing words, nothing touches the folder, and the file goes out.
  - *Shell files too.* A file a `shell` command made goes out the same way, when that
    command has ended: the queue gives it the same finished moment a `write` has.
  - *In the window.* The page's box reads the file when its card appears, and again at
    every finished step and at the reply's end. A busy answer keeps what is drawn and waits
    for the next of those moments. The box has its one height from the first paint, so the
    page arriving moves nothing, mid-reply as at the end. Preview and Save follow the same
    rule: they work between a running reply's calls and are refused during one.
  - *Not changed.* Apply is still refused for the whole of a running reply, and a chat
    being deleted hands out nothing.

**Added 2026-12-06 · the file's name and buttons are a bar on its page.** Owner's words, on
the card that sat above the page as a pill with its own outline: "Shouldnt the file name
and type and size and download etc be more of a header? can we make it look better?" Four
picks followed:

1. A bar on top of the page. The file is one object, like a small window: the bar, a
   hairline, the page. Name and size on the left, buttons on the right.
2. Only the size stands beside the name ("budget.html 4 KB"): the name already says the
   type. Markdown, PDF and text cards keep "MD · 56 B".
3. A Code button in the bar flips the box to the file's HTML and back.
4. A picture a reply made is drawn in the reply under the same bar. A click on the picture
   still opens the pop-up.

- **One box.** One border and one radius at reply width; the bar and what is under it share
  them, and nothing inside has an outline of its own. The bar follows the page header:
  icon, name (cut with an ellipsis; the tip shows the full name only while it is cut), the
  size in the muted number style, then Code (HTML only), Save, Save as PDF (where the card
  had it) and the open arrow (desktop app, HTML only). Buttons are 30 px, 44 px on a touch
  screen or at phone width. The page under the bar keeps its one height (480 px, 360 px on a
  phone), so the bar adds to the object's height and nothing moves when the page arrives.
- **Code.** The same button as inline HTML: the same icons, pressed state and tip words
  ("Code", then "Preview"). The box shows the file's text in the pop-up's code style and
  scrolls inside. The frame stays in the box, hidden, while the code shows, so flipping
  back loads nothing again and the page keeps its state. When the page cannot run (a file
  over 512 KB, a window whose sandbox is off, or a refused page address) the box shows the
  code and the button is dimmed, not removed, so the bar never changes shape.
- **Pictures.** A png, jpg, gif, webp or svg file a reply made gets the same bar and the
  same fixed box. The picture is contained and centred and never drawn above its own
  size. Its bytes are read when the box is near the screen and at each finished step, the
  same way as an HTML file's text, and it is replaced only if the bytes changed. The
  picture is drawn from those bytes as an image, which is what lets an SVG show: the server
  still sends an SVG as plain text, the contracts still class it as code, and it is never
  put into the app's own page, so nothing in it runs. The window picks pictures by the
  file's ending. The pop-up draws the same bytes.
- **When a drawn file is read.** When its box comes near the screen, at each finished step
  of a running reply, and when a reply ends. Not when a reply starts: nothing has changed
  then, and that read met the reply's first call and was refused. The window asked for one
  file at a time, because the server refused a chat's file while it was reading another, so
  two drawn files in one chat used to refuse each other at every step (since 2026-12-07 the
  server lines reads up itself: see the addition below).
- **Not changed.** Markdown, PDF and text files keep the one-row card and the pop-up.
  Files the person attached are untouched. A picture from the image engine keeps its own
  card.

**Added 2026-12-07 · a drawn page's forms fire and its storage lasts while it is open.**
The coordinator's pick, awaiting the owner. On the first capability board a budget app a
model wrote drew in the reply and its Add button did nothing in 4 of 6 runs; the same file
worked when opened by itself. Two parts of the lock caused it: a sandbox without
`allow-forms` drops a submit before the `submit` event fires, so `<form onsubmit=...>`
never ran its handler; and a frame with no origin of its own throws on `localStorage`, so a
script that loads saved items on its first line stopped there.

- **Forms.** The frame's sandbox is `allow-scripts allow-forms`, in the page route's policy
  and in `PAGE_SANDBOX` alike. The policy keeps `form-action 'none'`: the page's handler
  runs, and a form still sends nothing. Measured in Chromium: a form with no `action`
  keeps its page when nothing cancels it, but one with an `action` (relative or another
  address) sent nothing and then left the frame on the browser's error page. So the
  route's head script also cancels every submit's default after the page's own handlers
  have run. With it, every kind probed (no action, a relative one, another address; GET
  and POST; a handler that forgets `preventDefault`) keeps the page and sends nothing. A
  script's `form.submit()` fires no submit event, so the listener does not cover it; the
  policy still refuses it, and whether the frame then keeps the page was not probed.
- **Storage.** The page route puts an in-memory `localStorage` and `sessionStorage` in the
  same nonce'd script that removes WebRTC, ahead of the page's own scripts. They have the
  methods of real storage and take items as properties too. They start empty each time the
  page is drawn and are gone when it is drawn again; nothing is written anywhere. They are
  added only to what the route serves, never to the file, so Code and Save show the page
  as the model wrote it.
- **Why this keeps the earlier reason.** The frame stays locked because a page beside the
  chat that could keep data or reach a network could carry the chat out. The stand-in
  holds only what the page itself put there, inside its own frame, for as long as it runs,
  and shares nothing with the app or other pages. `allow-same-origin` is still never
  added: with scripts on, it would give the page the server's real origin, its storage and
  cookies.
- **Not opened.** No pop-ups, top navigation, downloads or modals. Measured in Chromium:
  `alert` returns at once with nothing shown, `confirm` answers false, `prompt` answers
  null; `window.open` answers null; a download link does nothing; `document.cookie` and
  `indexedDB` throw; `navigator.clipboard.writeText` is refused when called without a
  click (with a click it was not probed).

**Added 2026-12-07 · a read waits behind another read; only a call makes it busy.** On a
busy test machine a drawn page or picture sometimes said it could not be opened, or never
appeared, for a file that was there. The server answered busy whenever anything was in the
chat's call queue, and a read is in that queue itself until its file handle is closed. The
window asked for the next file the moment the last one's bytes arrived, which on a slow
server is before that read had left the queue, so reads refused each other with no call
running. The refusal also carried no cross-origin header, so the window saw a failed
request, not a busy one, and said the file could not be opened.

- **What changed.** The server counts the reads it has put in a reply's queue, and answers
  busy only when the queue holds more than those reads: a `write`, `edit` or `shell` call
  running or waiting. Reads asked for at once all join the queue and go out one after the
  other. A call that starts during a read still waits for it, and a read while a call runs
  or waits is still answered busy and reads nothing, so the reason above (no check and open
  while a call can change the folder) holds unchanged.
- **The window asks when it needs to.** It no longer holds each request until the one
  before has arrived; the server lines reads up.
- **Busy and gone are told apart.** The busy (409) and missing (404) answers carry the same
  cross-origin header the file does. A busy answer keeps what is drawn; a missing file says
  it could not be opened.
- **A busy box is never left empty.** Busy now means a call is running or waiting. That
  call's end is a finished step, or the reply's end, and the reply ends only once its queue
  is empty, so the window always reads again after a busy answer. No retry timer.
- **"Near the screen" is measured against the chat.** The box asks for its file only once it
  is within 600 px of the visible chat. It measured that against the window with the
  observer's `scrollMargin`, and in the app's layout Chromium reported a box 30 px under
  the chat's lower edge as not near, so a page or picture that opened just below the
  visible part of a reply was never read until someone scrolled. The box now measures
  against the chat's own scrolling list, which saw the same box as near in the same run.
- **Not changed.** A read while a call runs is still a refused request, which the browser
  logs as an error. In the normal flow (a call ends, the window reads, the model writes
  words) no call is running when the window asks.

## 2026-11-20 · Usage is day bars, speed a range in the table

**Owner's words:** "how can we make the usage screen better", then "A" from three layouts.

**Decided:** the Usage pop-up shows one stacked bar a day (an hour on 24 h), dates under
the chart and token figures beside it, the hovered or arrowed day in a readout beside its
column, and a table that always holds the range's figures. The Tokens / Speed switch is
gone; each model's speed is a range in the table, from its slowest timed hour to its
fastest, with a dot at the range's figure.

## 2026-11-17 · Other programs' memory is freed only with a click

**Amends:** "2026-11-13 · One thing in GPU memory, one owner of it", where every idle
chat model was asked to leave "whoever loaded it" and a ComfyUI "whoever started it".

**Owner's words:** "q14 B". Option B as asked: "Free our own models automatically, ask
about anyone else's. When there isn't enough memory because of another program, show
'ComfyUI holds 9 GB [Free it]' with a 'don't ask again' option."

**Decided:**

- The memory owner still asks the app's own things to leave without a word: a chat
  model this app loaded (a send, `models.load`, a preload, recorded across one
  restart), every model in the Ollama the app started (it runs only what the app
  loaded), and the ComfyUI the app started.
- A model loaded by another client or before the app started, and a ComfyUI the app
  did not start, stay. They are measured like whisper and count as taken.
- When the request still does not fit, the refusal carries what they hold
  (`FitOffer.free`) and the composer shows one line: "ComfyUI holds 9 GB", a
  **Free it** button and a **Don't ask again** button.
- **Free it** (`memory.free`, allowed on the phone) sends the same unload or `/free`
  as before, inside the load gate. The send, held reply or preload then runs again
  in the usual order: measure, decide, load.
- **Don't ask again** saves `freeOthers` (Settings › Advanced › GPU memory; computer
  only, since the phone may not change settings). With it on, the owner asks other
  programs' memory to leave too, as on 11-13.
- A picture still frees a ComfyUI it runs on, whoever started it, since the job
  replaces its setup anyway. Other clients' chat models beside a picture stay and the
  picture's refusal names them.
- Whisper and every other GPU program are measured only, never touched.

## 2026-11-09 · Drafts belong to their conversation

Each thread keeps its own text, images and failed-send identity. The new-chat
screen has one separate slot, consumed when its first message is sent or queued.
Switching threads restores that thread's words with the caret at the end.
Sending clears only the source slot; a refused send restores its source thread,
even while another thread is open. A newer draft there puts the refused words
on hold in that thread's queue. Deleting a thread discards its draft too.

A queued edit belongs to the queued item's thread. The item keeps its place
while being edited. Cancel, removing the item, navigating to another chat, or
updating the item restores the draft that was there before editing; leaving
does not apply unfinished edits. The queue remains one ordered list.
If the queued row disappears after its words changed, those edited words remain
sendable and their pre-edit draft stays beneath them. Sending clears that copy
by revealing the earlier draft; reloading preserves both until then.

Startup merges saved slots individually in their saved order, followed by
drafts already edited in this window, including an empty queued editor with
a pre-edit backup. Memory wins for its own key;
it does not prevent other chats from recovering. A saved queued-edit marker
returns only with its restored slot in the open chat, when no different edit
is active. Otherwise that restored slot returns to its pre-edit draft, leaving
the queued row untouched. A global marker in another chat would make that
chat's composer update the wrong queued message.

Persist the 32 most recently edited nonempty draft slots and retain images
only in the newest two slots with images, including a queued editor's saved
draft. Older slots retain their text; a saved copy whose images are omitted
loses its retry identity because its content changed. Older images remain
in memory until this window closes. This bounds inactive attachment storage
without discarding the words of ordinary recent conversations. Each slot has
the existing eight-image limit. Queued attachments retain the existing queue
lifetime. The reload journey pastes 50,000 characters, types one more
character, reloads immediately, and requires all of those words to survive.
Legacy single records
use their saved thread, retry thread, queued-edit thread or current route,
in that order, falling back to the new-chat slot.

Typing notifies only draft subscribers. The textarea reads text; its action
controls and the header read the nonempty boolean. Drafts have no fields or
projection in the application store.

## 2026-11-09 · The phone is for chat only

The phone can read threads, send, stop, pick among the installed models,
dictate and see status. It cannot change settings, files, installed models,
sources or updates. Sending a message or making an image loads and unloads
models and the app's own image service exactly as it does from the computer.
Retry on the phone asks Ollama for its model list and looks for an Ollama that
came back; it starts and installs nothing. Every wire method has a required
`phone` row in the contracts table, and the server decides from that row
alone, so a new method cannot ship without a decision.

`settings.update` is denied whole. Chatting needs no saved setting: the model
pick, context size and thinking live in the page, and every writer is a
Settings screen. The client reads the same table and hides what would be
refused. Being on the phone listener decides this, not the window size.

## 2026-11-09 · Updates finish at server readiness and imports cannot be interrupted

Only the desktop listener may control updates. The phone listener exposes
status, with no preparation, commit, check, cancellation or global-dismiss
RPC. A committed handoff expires five seconds after its desktop connection
is lost if the app stays open. Server shutdown keeps admission closed.

Imports share admission and the confirmation activity list. A running
import blocks approval until it finishes. Shutdown cancels and joins its
worker before cleanup. The lifecycle includes background work after an RPC
returns a job id, through snapshot/registry persistence and cleanup.

Build completion is not update success. Keep the transaction and checkout
lock through first launch. The app acknowledges the exact target and launch
token only after its supervised server reports ready. Startup failure or a
60-second timeout stops that owned process tree, restores and builds the old
commit, and launches it once. The terminal updater verifies startup too.

The interrupted column is an idempotent nullable addition, without a new
schema version. Both earlier version-4 layouts remain readable, including
the image-card and interrupted-message variants. This preserves the
previous reader's version guard and ignores extra columns on rollback.

## 2026-11-08 · Update approval is a server reservation, not a renderer check

At confirmation, the server must re-fetch the target and compare the exact
target and activity snapshot the person saw. Changed work or a changed
target requires another confirmation. Successful preparation atomically
closes admission at the reply, image-job and model-download producers,
including calls from other clients and image tools. All clients see a
paused-work line. A failed or abandoned handoff releases admission.

Electron main must independently consume that reservation before starting
the updater, and carry the full checked commit to the detached command.
Cancellation authority transfers to main so a delayed renderer cancellation
cannot reopen admission after the updater has started. The bridge advertises
the approval protocol and uses a new IPC channel; older bridges cannot
silently ignore the target. The detached updater refuses a different target
without installing it, then reopens the old app for renewed approval. The
manual command keeps its existing latest-target behavior when no exact
target was supplied.

Unfinished assistant replies keep their text with a durable interrupted
marker. The database change adds a nullable column; older messages remain
readable as completed messages. The UI must label marked text as interrupted.
Later model requests exclude unfinished assistant messages, while retaining
the user questions and completed replies. This deliberately favors a fresh
answer over presenting an incomplete answer as authoritative context.

## 2026-11-08 · Visible desktop update control, existing transaction

Keep the clone updater rather than introducing packaged releases or
electron-updater. Follow T3's sidebar footer placement, actionable states
and restart confirmation. The desktop server owns one automatic check at
15 seconds and hourly thereafter; browsers and phones never schedule one.
Checks contact the clone's configured git remote with fetch and ls-remote.
"Check for updates automatically" defaults on and off prevents future
automatic git processes and network requests; an in-flight check finishes.
Nothing installs without a click. "Get every change, not only releases"
keeps its existing meaning. Source installs still close the window during
install/build; no predownload stage is added in this round.
## 2026-11-08 · Local dictation first, voice conversation designed next

**Decided:** add an optional whisper.cpp client, off until connected in
Settings. Click the composer microphone to start and stop, or use
Ctrl+Shift+Space; Esc cancels. Insert recognised text into the draft at the
cursor without sending it. Audio stays in memory. Admit microphone audio
only from the desktop client's own main frame. Whisper is an external
service Gates Local never manages.
**Next:** design voice conversation around local sentence-streamed CPU
Pocket TTS and cancellation by turn identity, inspired by Milo. No TTS or
automatic conversational send is implemented in this stage. Options and
measured-reference latency targets: `docs/design/voice.md`.
**Owner text (verbatim):** "next new featrure, integration with voice to text, and eventaully a voice to voice mode. take inspiration from our local milo project for some off this"

The rulings before 2026-11-07 (D1 to D8 and the media-vault ruling) live in
the incubator decisions file in the maintainer's private planning
workspace, which is not published. New decisions are appended here.

## 2026-11-07 · Promotion

**Decided:** promoted on Ethan's start in chat ("start dispatching
sub-agents for putting together the foundation", with Opus 5.5 high
sub-agents). Agent calls, with a veto: home `ai/gates-local`, manifest
category `ai`, agents fence `full`, a local git repository with no remote.
Toolchain pinned by the first install: pnpm 11.10, TypeScript 7.0, Vitest
5.1, oxlint 1.92, Effect 4.1, Electron 45.2 (Node 24.22).
**Why:** `ai/` holds the sibling GatesAI and local-ai-lab repos; `full`
because Ethan asked for agents on the foundation; no remote because a public
repository needs his explicit go.

## 2026-11-07 · Visual direction by GPT-image rounds

**Decided:** the look is chosen from generated mockups, not prose. Round 1 is
twelve divergent directions of one hero screen
(`~/.cache/gates-local-mockups/round-1/`); Ethan narrows them; round 2 shows
many screens under each kept direction. `apps/web` stays unstyled until a
pick lands.
**Owner text (voice-to-text, in chat):** “We can have a bunch of different
options and then once we narrow in on options we can show many different
screens under that option to even more narrow in on exactly how that entire
option feel.”

## 2026-11-07 · Round 1 rejected; round 2 is T3 Code-shaped HTML

**Decided:** all twelve round-1 looks are dropped. The layout follows T3
Code: sidebar, header, timeline, and the composer as the control centre. Fit,
GPU and runtime facts live in composer chips, popovers and banners, not in
permanent strips. Round 2 is two HTML design harnesses
(`docs/design/round-2-t3-faithful.html`, `docs/design/round-2-instrument.html`)
built from T3 Forge's real tokens and components (MIT). Each has switchers for
the open taste choices and covers seven screens.
**Why HTML, not images:** the polish Ethan found missing is exact spacing, type
and restraint. Image generation invents those every time, and an HTML harness
holds them. The images also failed because the prompts crammed every feature
onto one screen as chrome. A GPT-image round anchored on a T3 Code screenshot
is still available if he wants to compare.
**Owner text (voice-to-text, in chat):** “None of those look exactly right.
Like the layout is too basic and too messy and think more T 3 code-like and I
don't know, they just don't look polished at all.”

## 2026-11-07 · Black and gray with green; a council hill climb picks the polish

**Decided:** the look is dark mode, black and gray, with green highlights. It
must work out of the box: a first-time user reaches a reply from a local model
without opening settings, and settings hold the further customization. This
overrides the round-2 brief's default accents (T3 blue, graphite and amber)
and its "avoid dark green" note; the generic-tells review still applies.
Polish is decided by a design council hill climb modeled on Theo's 2026-11-03
video: Claude Opus 5.5 and GPT-6.1 Sol score screenshots per category beside
professional alternatives each round, an implementer fixes the findings, and
the loop repeats until Gates Local scores at or above every reference
(`docs/design/council-rubric.md`). Ethan's replies to round screenshots
outrank any score.
**Owner text (voice-to-text, in chat):** “have the council evaluate the
overall design, professionalness, UI UX, in the same way as T3.GG did in a
recent video… comparing it to the scores and ratings of professional
alternatives to the app and then just autonomously iterating over and over to
improve.” And: “I was thinking kind of dark mode, black and gray, with maybe
some green highlights. Sleek and professional. Very easy and simple to use
right out of the box. Connects with local models very simply and easily. And
then you can go into settings and customize further in all the ways that
we've discussed. But you don't necessarily have to to have it working out of
the box.”

## 2026-11-07 · The real app end to end, on Linux, then Windows

**Decided:** while the design council keeps climbing, build the real app to
the shell design (`docs/design/shell.html`, `shell.md`): the React client in
`apps/web`, end-to-end tests, performance budgets, seamless Ollama (find,
load, download, switch models) and GPU management, seamless ComfyUI,
approachable Settings, and personal databases and tool calls through the
Library. Linux on the maintainer's Linux machine first. Then Windows on a
Windows test machine with no NVIDIA GPU (Intel UHD 630, 16 GB), by a
delegate working on that machine. This lifts "Linux only in v1" in
`AGENTS.md`; macOS stays out.
**What Windows changes (agent calls, with a veto):** the Windows test
machine has no NVIDIA GPU, so models run on the CPU there; the GPU status
reports `vendor: "none"`, the fit check reads system memory, and the GPU
panel says so in plain words. Whisper does not run there. bwrap does not
exist on Windows, so the `shell` tool is off on Windows and `read` and `sql`
run in-process against read-only snapshots.
**Contracts:** the coordinator added the v2 method and push table (settings,
GPU status, catalog, downloads, Library sources, tool steps, images) before
the lanes started, so the client and the server lanes build against one
table. A method with no handler answers `not-implemented`.
**Owner text (voice-to-text, in chat):** “continue on the UI/UX scores and
council scores and like getting it up to as good as the best references. Also
making sure we have end to end tests and performance is great and that it's
seamless with Ollama and loading things in and managing GPU and seamless with
comfy UI and that the settings are very approachable and easy to understand
and configure and being able to hook into personal databases and tool calls
and stuff.You could also make sure it's working on Linux on this computer and
then if you have time, run a sub-agent on Jord y to get it working on that
Windows computer so it's working for both.”

## 2026-11-07 · Setup with an AI assistant, on any device

**Decided:** Gates Local ships a `setup/` folder that a coding agent (Claude
Code, Codex) can be pointed at: "look at this folder and set me up". The
agent reads the folder's `AGENTS.md` (`CLAUDE.md` points to it), runs the
app's own probe to read the device (OS, GPU vendor and memory, system
memory, disk, CPU, what is already installed), asks the app for a plan (the
best text model and context, the best image model or none, what downloads
and how big), shows the plan, and on the user's yes runs the app's own
install and download commands, then checks with one reply and, where images
are on, one image. The manual path stays: first run already installs Ollama
and one model by itself; the agent path adds what first run leaves out
(image generation, more models, Library sources, tuning).
**Any device:** the plan comes from the measured device, never one fixed
default. A device with no GPU gets text models sized to its system memory,
and image generation offered only as the smallest CPU-capable model with
its measured time per image, off unless the user says yes.
**The app does the deciding, the agent does the talking:** the probe, the
model choice and the installs are app commands with JSON output and tests
(`pnpm setup:probe`, `setup:plan`, `setup:apply`), so a fresh agent on any
machine gets the same answer and Settings can show the same plan with no
agent at all. The folder's instructions keep the agent to: run, show, ask,
apply, check, report.
**Models:** a dated tier table in the repo (text and image per hardware
tier, each with its source, download size, memory at 16k and license),
researched now and refreshed per release. An agent may suggest a newer
model it finds, and installs it only on the user's yes.
**Agent rules in the folder:** official sources and published checksums
only; sizes shown before any download; nothing system-wide without asking;
never stop a process the app did not start; on the maintainer's Linux
machine the GPU rules in `AGENTS.md` apply (whisper is never touched).
**Proof:** the Windows lane on the Windows test machine (no GPU) is the
first real test: a fresh agent there is pointed at the folder and sets the
app up.
**Owner text (voice-to-text, in chat):** “Also it'd be nice if in the setup
it had setup instructions in a way that like I could download it, install
it, and then like tell Claude code "hey look at this folder" and it could get
me set up with the best of models in terms of local image generation and
text like automatically. Like a Claude enabled setup if you don't want to do
it manually that'd be kind of cool and then work on any device even if it
doesn't have a GPU like it gets whatever is the best that your device can
handle.”

## 2026-11-07 · Models settings: installed, default, download

**Decided:** the Models page does three jobs and no others: the models on
this computer, the default model for new chats, and downloading new
models. No per-model character, system prompt or temperature there; system
prompts get their own home later, if wanted. The Milo character mode is
not supported for now. The layout starts from option A of the three shown
(tabs for "on this computer" and "download", a table of installed models)
and is refined for simplicity by one or two design council rounds before
the settings lane builds it.
**Agent calls, with a veto:** the context window leaves the Models page.
The model picker already sets it per chat; the default for new chats sits
under Advanced beside the GPU memory details.
**Owner text (voice-to-text, in chat):** “I would say remove the character
and system prompt stuff from models. Models should only be what models you
have installed, what's your default, and your ability to install new
models . I think that should be it. And then we can have somewhere else if
we want to do system prompts and stuff. And I was wrong to bring up the
Milo thing. We don't need to support that quite yet.” and “A ios closest
for models tabm but still needs refinement. simplicity and best UX are
priority. council session or two may help.”

## 2026-11-07 · Public repository: MIT, full history, as soon as possible

**Decided:** Gates Local becomes a public GitHub repository under
Calculator5329, MIT licensed ("Copyright (c) 2026 Ethan Gates", as in his
other MIT repositories), pushed with its full history rather than a fresh
snapshot. It goes up as soon as the publication audit has no open blocker
and the README with setup steps and screenshots has landed; Windows setup
follows from the Windows lane. This replaces the "no remote" part of the
promotion entry.
**Why full history is safe to consider:** the author address in the commit
metadata is already public through his other public repositories. The
audit reads every blob in every branch for secrets and private details
first; a finding that lives only in history comes back to Ethan before any
push.
**Owner text (voice-to-text, in chat):** “Let's do MIT for the license, and
I think we can push all 189 commits. And timing, let's just do it as soon
as possible.”

## 2026-11-07 · Full history confirmed after the audit

The publication audit found no credentials in any of the 237 commits, but
history still holds what the current tree no longer does: a captured list
of the GPU's processes with home-folder paths, the full download name of a
local model, and commit messages that name the machine. Shown that list and
the choice between full history and a fresh one-commit snapshot (the
auditor's pick), Ethan chose full history. Trigger: a friend on Windows
wants to try the app, so the repository goes public now and the Windows
lane follows.
**Owner text (in chat):** “Hey my friend is on Windows and wants to try
this out so we need to make the repo Public”, then “Full history”.

## 2026-11-08 · Instructions uses layout A

**Decided:** build layout A now: shared instructions and a per-model view under
Settings. It will be design-iterated later. Stay close to existing Settings screens;
keep sections easy to move, controls stable across state changes, and explanations
in tooltips. Reset all clears the shared prompt and every per-model override.
**Direction recorded in chat:** "The owner picked layout A, and said it still needs
iteration and will be design-iterated later, so build A now without gold-plating it."

## 2026-11-09 · An unfinished reply is one row on disk, and Retry replaces it

**Decided:** a streaming reply is written as one assistant row marked interrupted:
its first words at once, then at most once a second. Every ending (finished, Stop,
runtime error) replaces that row in one transaction, so a crash loses at most about
a second of text and needs no recovery step or schema change. `threads.get` hides the
row of a turn still running, and prompts leave out every interrupted reply. Retry
names the question it repeats with `retryOf`; the server drops that question and the
unfinished rows after it when the new question is saved, so the thread never holds
the question twice. A Stop that lands with the last token keeps the finished reply;
that rule covers plain replies, and a tool turn saves the same race as interrupted
with every word kept.
**Owner text (in chat):** Stop must keep the partial reply (confirmed 2026-11-09).

## 2026-11-13 · One thing in GPU memory, one owner of it

**Decided:** one memory owner (`apps/server/src/gpu/memory.ts`) runs every request
for memory (a send, `models.load`, a preload, an image job) inside the load gate, in
order: ask everything else to leave, wait (bounded) until the runtime says it left,
take a new reading, decide from that reading alone, load. The planner no longer
guesses which idle models will leave, and the image job no longer keeps its own
unload list or credits ComfyUI's memory as free.

What may be asked to leave (amended 2026-11-17: other programs' memory only with a click):

- A chat model in the Ollama the app talks to, whoever loaded it, unless a running
  reply of this app uses it: an unload request (`keep_alive: 0`). Never a stop.
- A ComfyUI on this computer, whoever started it: `POST /free` with
  `unload_models` and `free_memory`, only while its queue is empty. While another
  job runs or waits nothing is sent, and a refusal says so. An external ComfyUI is
  never stopped, restarted or reconfigured; an app-started one is stopped only by
  its idle timer, as before.
- A same-setup image (preset and size) leaves nothing and is not refused; a
  changed setup frees the engine first, then measures.

Never touched: whisper and every other GPU program (measured only), and a running
reply's model. The resident thing and the handoff stage (leaving, measuring,
loading) are pushed as `memory.changed`.
**Owner text (in chat, 2026-11-13):** "It really should only allow you to have one
thing in memory at a time, and whatever model is in memory is the one that's
defaulting on the model picker bar thing."

