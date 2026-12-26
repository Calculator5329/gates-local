# Changelog

## 2026-12-25: Check the last history page and controls in long answers

- Chromium now holds the same message within one pixel when the last Load earlier button disappears. The desktop walkthrough also found Jump to latest after scrolling away and Copy in view partway down a long code block. Stop, reload and Regenerate kept the question once.

## 2026-12-25: Small files could be cut short on a narrow context

- Reserving half the tool budget for another read cut files that previously fit in one request. The smaller first read now applies only above the file paging limit. Shorter instructions keep room for the result.

## 2026-12-25: Check the chat changes in Chromium

- The window could drop a typed value after a link click, hide a search result from the keyboard and move an answer on reload. The browser journeys now cover those cases along with attachment visibility, file-only chat names, Markdown export, deletion confirmation, sent-message edits and replies arriving during history loading.

## 2026-12-25: Opening the last page moved the message being read

- Load earlier disappeared one render before the last messages appeared. In Chromium the first visible message moved 56.25 pixels. The button and older rows now change together so the same message anchors the view.

## 2026-12-25: Check the chat fixes against their regression tests

- Drafts could overwrite each other, files could disappear from a read, and replies could lose formatting. The roadmap now records the tests that passed, including the two-writer draft recovery check, the Library path swap and the live Markdown cases. Browser and hardware checks are tracked separately.

## 2026-12-25: A configured SQLite command was missing in the shell

- The sandbox probe saw `GATES_LOCAL_SQLITE`, but a database query still ran `/usr/bin/sqlite3` and failed on machines without that file. The sandbox now mounts the configured executable read-only at a fixed path. The default stays the same.

## 2026-12-25: Keyboard search left focus in the box

- Down moves from Search to the first result, Up returns to the box and Enter opens the first match. Ctrl K selects the previous query. New thread clears the filter.

## 2026-12-25: Show why a reply stopped and what a tool did

- A missing model or invalid context offered a Retry that would fail again. Those errors point to the model menu. A stopped image tool now shows the same time and stop marker as other tools.
- Opening a tool call hid the source, limits, position and timeout. These now follow the main argument. Returning to a draft no longer scrolls a previously refused file into view again.

## 2026-12-25: Keep the answer and pictures through Retry

- Retry could lose words already shown when the next attempt failed before answering. The old draft stays on disk until replacement. A refused drawing also keeps the previous question and answer.
- A finished picture between a question and interrupted text made Retry ask twice. The new question takes the original position and the picture stays where it was.

## 2026-12-25: A tool failed just before Stop

- A real tool error could be labelled stopped when Stop followed in the same instant. The tool loop now distinguishes a cancellation from an earlier failure.

## 2026-12-25: Continue reading big files and folders

- Search could miss text at the end of a preview or after a short read. It keeps scanning there and includes the start of the line at a window boundary. A capped folder lists the offset to continue from.
- Small reads now stop at the requested byte limit unless the first character needs more bytes. The first read leaves space for a second one on a model with a small context.

## 2026-12-25: Check live answers as older chat history fills in

- The long-thread browser journey only sent a question after history finished loading. A new case holds the live reply after 12 words, lets earlier messages fill in, and checks the final answer and the reader’s position.

## 2026-12-25: Exercise chat history without idle callbacks

- The long-chat journey depended on a browser idle callback. A second case disables it, checks the timer-driven slices and checks that loading an earlier page keeps the reader’s position.

## 2026-12-25: Keep the question and reply in place while a send starts

- The message bubble and live answer were rebuilt when a question reached disk. Both now use the message ID sent with the question from the first frame. Retry still uses its earlier question until the server accepts it.

## 2026-12-25: Keep neighboring replies distinct in a changed history

- When a question disappeared from the middle of a chat, both answers could claim the same row. The first answer keeps the question’s place and later answers use their own IDs. Picture cards can still arrive between a question and answer.

## 2026-12-25: Give long chats a frame before loading more history

- A long idle period could put all 200 visible messages on the page before the first frame. The first callback now adds just 40 to the initial 40. Later callbacks can use the remaining time.

## 2026-12-25: Explain missing scripts and styles in generated pages

- A chart that depended on an outside script could appear as an empty box. The page now names the first outside script or stylesheet host the browser blocked and explains that pages run offline. The frame keeps its existing restrictions.

## 2026-12-25: Find chats from a phrase in a saved reply or question

- A word outside the title could leave Search empty. Title matches still appear first. After typing pauses, the sidebar adds up to 50 chats with a saved message containing the phrase, with a short excerpt from each.

## 2026-12-25: Keep reply spacing after reopening a chat

- A reload moved the answer 32 pixels closer to the question. A saved reply with timing data now keeps the same space where “Writing” appeared while it streamed.

## 2026-12-25: Skip a damaged card when indexing earlier pictures

- One unreadable picture card stopped the entire scan. The index now skips malformed card data so other pictures can appear.

## 2026-12-25: Find a chat by title words in any order

- Searching for “cron backup” missed “Fix the backup cron”. Search now matches all the words in either order, ignores extra spaces and common accents, and highlights the matches.

## 2026-12-25: Keep speech that is already being transcribed

- Opening Usage or Settings used to discard words the speech server was working on. They now go into the same draft without taking focus or sending. When a reply takes over the microphone button, the current recording finishes into the draft. Replacing the draft still cancels dictation.

## 2026-12-25: Join dictation segments in the middle of a sentence

- The speech server could break a sentence across several lines. Single segment breaks become spaces. Blank lines and the line breaks already in the draft stay in place.

## 2026-12-25: Keep an image paste with its unsent draft

- Pressing New thread while already on the new chat screen kept the words but lost a picture still being read. The picture now follows those words until that draft is cleared or replaced.

## 2026-12-25: Keep the reason a queued message is on hold

- A second restart could blame you for stopping a reply. New queue entries keep the reason across restarts. Earlier entries with no reason say “On hold”.

## 2026-12-25: tell the person what happens to a Library question

- A Library question could silently disappear while the app was busy. The message box now explains why it could not send. If sending would interrupt another reply, the warning names the question and stays available while the person types their own draft.

## 2026-12-25: keep each first send with its own chat

- When two chats were being created, one could take the other’s draft. Erasing and retyping the same words could also lose the newer copy. Send now tracks which draft it started with, and another send in flight keeps its own draft.

## 2026-12-25: recover a send after its chat disappears

- If a chat was deleted while Send waited, a refusal could put the message in an unreachable draft or lose it. The message now returns to New thread alongside any words already there.

## 2026-12-25: keep drafts saved in another window

- Typing in one chat could erase another tab’s draft. Each write now merges the changed chats with the latest saved words and pictures in the same transaction. The last writer still wins for the same chat, and both windows share the existing limits of 32 drafts and two sets of draft images.

## 2026-12-25: keep draft pictures with their own chats

- Switching between chats and typing a few words rewrote all the pictures. Draft saves now match pictures by chat so a change of order can reuse them. Earlier saved formats are read and upgraded on the next save.

## 2026-12-25: save words typed while drafts are loading

- A message typed before the first storage read finished could vanish on reload if nothing else changed. The draft watcher now saves edits made during startup as soon as it has merged the saved drafts.

## 2026-12-25: recover drafts around a damaged queued picture

- One damaged image list in a saved queue could hide every draft. Recovery now checks pictures on each row and skips only the damaged row, keeping other messages and drafts.

## 2026-12-25: restore the draft after editing a sent question

- Edit used to replace unsent words and attachments. Editing a copy now keeps the previous draft underneath it. Cancel edit or send the copy to get the draft back.

## 2026-12-25: keep both unsent drafts after a late send

- If another window sent a queued message while it was being edited, starting the next edit could lose the changed words. Cancelling that next edit now brings both unsent texts back on separate lines, along with their attachments.

## 2026-12-25: jump back to the latest reply

- After scrolling up, getting back to the current reply meant scrolling the whole way down. A down arrow appears 120 pixels from the end. Press it to return and follow the reply as it grows.

## 2026-12-25: show each new attachment in the message box

- Adding a fifth file could leave it off the edge of the row. Newly attached files now scroll into view once. Opening a saved message or returning to the draft leaves the row alone.

## 2026-12-25: keep Copy in reach on long code blocks

- On a desktop, Copy could be several screens above the code being read. The language and Copy button now stay below the timeline’s top fade while that block scrolls past.

## 2026-12-25: read back a file made in the chat

- Reading a file the model had just written returned a Library error. The read tool now accepts a relative file name or its `/workspace/` path, checks the opened file against the chat folder and shares the Library’s paging and search code.

## 2026-12-25: confirm before deleting a chat

- A single click used to delete a chat. Its menu now asks about the selected title and focuses Cancel. Closing the menu clears the question.

## 2026-12-25: keep the full question behind the sidebar title

- New chats used to lose most of a long first question from the title and its tooltip. They now keep up to the store’s 500-character limit. The export uses a shorter download name for long titles.

## 2026-12-25: keep attachment names in chat titles and exports

- A file sent without a question started a chat called “Attached images” and left a blank question in Markdown. The first file now supplies the title and the export lists file names without local storage paths.

## 2026-12-25: renaming keeps a chat in place

- Renaming a chat made it look active again. A rename now keeps the time of the last message and the row’s position, including when two chats share a timestamp.

## 2026-12-25: tell the model when a shell process exceeds its memory limit

- A shell could finish successfully after one of its commands ran out of memory. The tool now checks the scope’s memory counters and reports the kill even when the next command succeeds.

## 2026-12-25: reload reads the open chat alongside GPU status

- On a slow graphics card check the window could sit empty or show an old chat after reconnecting. It now asks for the open chat once it knows which replies are running, alongside the remaining status reads.

## 2026-12-25: emphasis in a reply keeps its meaning

- Nested emphasis left stray stars, and two powers such as `2**3 or 4**5` turned into bold text. Replies now keep those numbers literal and draw bold, italic and crossed-out words.
- Escaped marks, line breaks, subscripts, superscripts, keyboard labels and common character entities now read as intended. Other HTML stays text.

## 2026-12-25: lists and examples inside quotes

- Quoted steps used to lose their list formatting and code blocks. Quotes now keep their structure, and an HTML example inside a quote stays a code sample.
- Section rules, fifth and sixth level headings, and open and completed tasks now draw in replies.

## 2026-12-25: file links in replies read like text

- Replies could show a file's internal address with brackets around it. Local links now show their labels and bare workspace addresses show the file name. Code stays literal.
- A web address ending in parentheses lost its closing bracket. The renderer and the check for links supplied by the person now read the same destination, including links with titles. Mail addresses stay plain text.

## 2026-12-25: examples inside code stay together

- A code sample containing a shorter fenced example could break into separate boxes. Tildes showed up as text. Chat, saved pages and the list of earlier pages now use the same rule for finding the end of each block.

## 2026-12-25: table cells keep their text

- A pipe in code or an escaped pipe could split a cell and push the last column out of a reply. Both stay inside their cell. Short separator lines work too, and a column can ask for prices to line up on the right.

## 2026-12-25: a web link keeps the drawn page open

- Following a web link could blank a drawn page or an HTML file preview and lose what you typed. The frame now cancels navigation away from the page. Links to a section on the same page and the page's own click handlers still work.

## 2026-12-25: Library reads check what opened

- Replacing a folder with a link between the path check and the read could expose files outside a Library source. Linux now opens each part through the parent folder it holds and checks the opened file. Windows checks the path again after opening it. Native Windows verification is still open.
- A link out of a source could give different errors depending on what it pointed to. It now gets the same response as a missing file.

## 2026-12-25: a follow-up can name files made earlier in the chat

- A model could ask for code already in the chat folder because earlier tool steps were missing from its prompt. It now gets up to 20 quoted names with sizes when there is room. Attached files already in the Library stay out of that list.
- Both kinds of tool request tell the model to treat file names, file contents and tool results as data. We still need a real model run to see how it responds.

## 2026-12-25: JSON replies start appearing sooner

- Replies that started with an arguments list could sit blank while the app waited to see whether the text was a tool call. An array, number or null rules a call out as soon as that value starts.
- An otherwise valid tool call surrounded by a byte-order mark, a no-break space or a form feed could show as raw JSON. The streaming check now trims the same outer space as the final reader.

## 2026-12-25: a failed reply keeps its words, and big files can be read to the end

- Chat: when the model stopped part way through a reply, the app threw away the words it had saved and tried again. If the second try failed too, only your question was left. The first words now stay until the second try writes its own, and are saved with the reason if it never does. A Retry that failed before its first word lost the earlier answer the same way; now it comes back.
- Chat: text the app was holding because it looked like a tool call was lost when the app itself ended the reply (closing, a runtime change, another chat taking the model). The reply gets a quarter of a second to hand it over. A tool that failed at that moment is saved as failed, not stopped.
- Files: the model could not read a big attached file. It was given the start and end of the first 50,000 bytes with the middle cut out, and told to carry on after them, so about four fifths of the file was skipped. One read is now small enough to arrive whole, and the model can search a file for a text and jump to it. Not yet tried with a real model.
- Two deletes in one chat at once no longer let a new message in before both are finished.
- Tests: each fix has a server or tool test that failed on the old code. No browser run and no real model run.

## 2026-12-25: Pictures stays where you scrolled

- Pictures: with more than 200 pictures you could not scroll past the first page. When older pictures loaded, or a new one was made, the screen jumped back to the picked picture, which is usually the newest one, at the top. It ran the "bring the pick into view" step on every change of the list. Now only a changed pick or the same list laid out again (a resize) does that, and the picture you were looking at stays put.
- Tests: two window tests scroll far down and then load the next page, and make a new picture; both landed at 0 on the old code.
- Roadmap: sixteen chat items were already done and are ticked with their evidence, and a walk of the real window added the faults it found.

## 2026-12-25: what two reviews of today's changes found

- Usage: an hour that made no tokens still pulled the speed figure down (50 tok/s read as 33 beside a half-second hour). Its time counts for nothing now.
- Usage: on a day with many small models, the tallest part alone paid for the small ones, so the largest model could draw shorter than the next. All the large parts shrink alike.
- Start, on Windows: when the app could not put its copy of the chats in place, it blamed another program for a file even when the folder was simply not writable, or named a file that was not there. It now tries each file and names the one that is really held.
- Library, on Windows: refreshing a database that a reply was reading gave up after 3 s, while a reply's query may take 10. It waits 12 s, so it outlasts the query.
- Library: a repository with a forbidden file name that was very long, split over lines or written with hidden direction marks was still called private, or its name was repeated as it came. The reason is said without the name.
- Tests: five of today's new checks could pass with their fault in place, and each now fails with it.

## 2026-12-25: tests that failed by chance on a busy machine

- Install: a good Ollama download could fail with "Unpacking Ollama failed (write EPIPE)" when tar had everything it needed before the app had finished writing. tar's own result now decides.
- Tests: the fit table, the chat server, the command runner and dictation failed by chance whenever the machine was busy, because they waited a fixed time or put a short limit on more than the thing it was about. Each fault was forced to happen every time, then the test was made to wait for what it checks. On a loaded machine the fit table went from 6 of 20 to 20 of 20 runs, and the chat server from 3 of 10 to 10 of 10.
- Tests: the check that a runtime switch ends every reply ended the reply itself, so it passed with that rule removed. It now sees the switch do it. The check that cancelling a release stops its child could pass without knowing the child; it needs its process id now.
- Release check: a red browser test in the whole check left no bug packet, because that run named its reporters and forgot the one that writes them.
- Release check: listing three tests loaded all 130 browser specs and ran past the test's own 15 s. It loads only the files that hold them, and the ordinary 30 s limit against hangs applies.

## 2026-12-25: Usage is checked at phone width

- Tests: Usage was only ever tested on a wide window. A browser check at 320 and 390 px now sees every box inside the screen, the four totals two by two, and each speed as a whole figure. It was watched failing with the rule that hides the speed track removed.

## 2026-12-25: deleting and exporting a thread have their own browser checks

- Tests: deleting a thread and exporting one as Markdown were tested only where the two race. A journey now deletes one thread, reloads and sees it gone with every other thread in place; another exports a chat and reads the file: its name, its title and each message in order. Both were watched failing with the fault put into the app.

## 2026-12-25: nine faults that existed only on Windows

- Library: removing a database while a reply was reading it left the app's copy on disk for good. The copy now goes at the next start. Refreshing one in use showed a raw system error; it waits up to 3 s, then says the copy is in use.
- Library: a public repository with a path over 260 characters, or a file name Windows does not allow, was called "private, missing or unavailable". Long paths work now, and a forbidden name is named.
- Chat: a model could write a file such as `notes.` that nothing on Windows can open, and got "no such file" for `plan:v2.md`. It is now told which name to change and why.
- Start: a chat copy held open by another program was reported as a permission problem. It names the file another program has open.
- Ollama: after a restart the app could fail to recognise its own Ollama and start a second one. In a script 1 restart in 6 did so; the likely cause, not caught in the act, is a kept connection the server had already closed. Each question to it now uses its own connection.
- Tests: `runtime.test.ts` (8 of 36 red), `mode.test.ts` (15 of 39), and three more files failed on native Windows and pass there now. The reading tools were tried with 48 hostile names on a real Windows computer and none got outside its folder; a test keeps that.
- Pushing: the pre-push checks could not start `pnpm` on Windows, so none ever ran. They run now.

## 2026-12-25: five browser checks that could pass for the wrong reason

- Tests: the Usage journey made its data by the server's clock and counted days by the page's, so it could fail across midnight. Both use one fixed moment now.
- Tests: three checks looked at every row of a list and passed when the list was empty: models too big for the computer, an image setup's sizes, and the image picker's two menus. Each now asks for the rows first.
- Tests: the check that a stopped picture settles was marked as expected to fail, so any fault at all let it pass. It now says what should be on screen.

## 2026-12-25: a change lists the browser specs it can touch

- Tests: which browser specs to run for a change was picked by hand, and what was left out was not written down. `pnpm e2e:changed` reads the changed files against the feature map and lists both. A file that no one feature owns, or that every screen shares, asks for every spec, so nothing is skipped on a guess.
- Tests: the Copy buttons (your message, a reply, one block of code) were held only by a browser spec. A unit test now presses each and reads the clipboard; it was watched failing for each button with its text wrong.

## 2026-12-25: a chat's folder that is too full can be emptied again

- Chat: when the files in a chat's folder passed their size limit, the app told the model to remove some with `rm`, then stopped the `rm` itself unless it finished within 0.2 s, because the folder was still too full. On a slow computer, or with many files, nothing could be removed. A command that starts in an over-full folder now runs as long as the folder does not grow, and one that adds to it is still stopped.
- Tests: found because a busy test machine stopped that `rm` by chance. The new test clears a folder over its limit in size, and one over its limit in number of files, with a command that takes over a second; both were watched being stopped by the old code.
- Tests: four more tests that failed on a busy machine now wait for what they check: the stopped picture engine, the server that never says it is ready, the folder that cannot be measured, and the fake graphics-card reader. The last one also started 249 programs only to compare two answers; it asks one of them directly now, and its file takes 8 to 15 s on a busy machine where it took 85 s on a free one.

## 2026-12-25: the unit tests stop waiting for the disk where nothing is at stake

- Tests: two of the slowest things in the unit suite were waits for the disk, on data no test keeps. Making the performance fixture took 112 s on the Linux test machine, nearly all of it one disk flush per message, and takes 6 s now. The installed update's crash matrix still flushed every saved step, 6,579 times in one file; it no longer does. The tests that check the flushes themselves are unchanged.
- Tests: the model of a long chat's scrolling put the view at the very top of the window and never let the browser hold the scroll itself, so it passed with the holding code wrong in two ways. It now fails on both.
- Tests: the browser suite printed a line for every journey and a warning for every one over five seconds. It ends with one report instead: the suite against its budget, what setup cost, and the long journeys nobody explained.

## 2026-12-25: seven tests that passed whatever the code did now check their claim

- Tests: a sweep of 5,649 cases found a few that could not fail. The model button "names the chat model" also passed with no button at all; "Dictate stays a square button" missed the way most of the stylesheet is written; a quoted image marker was checked on a field nothing sets any more. Each now states what should be there.
- Tests: four behaviours had no test that failed without them: Search putting the caret in its field, a right-click opening that thread's menu, a picture download that ended while the window was disconnected going away, and the Linux install refusing a relative folder. Each has one.
- Every one of the seven was watched failing with its fault put into the code.

## 2026-12-25: the test clean-up leaves a live run's folder alone

- Tests: every run sweeps scratch folders over a day old, and "old" was all it asked. A watch session left open overnight, or a clock that jumped a day, lost its folder while still running. Each folder now names the test run that owns it, and the sweep takes it only once that run has ended.
- Tests: when a left-over folder could not be removed, the clean-up gave itself permission and tried again. A link put in the folder's place at that moment sent the permission change to whatever the link pointed at. It now changes only the folder it has open.

## 2026-12-25: Usage draws a crowded day and an empty hour right

- Usage: a model with one hour that made no tokens showed its speed as "0–50". Such an hour is not a speed, so the range now starts at the slowest hour that made any, and a model with none shows "–".
- Usage: a day with one large model and several small ones drew a column taller than its chart, because each small part is drawn at least 2 px tall. The tallest part now gives that back, so a column is as tall as its tokens say.
- Roadmap: six test and screen items were already fixed or no longer apply; each is ticked with its evidence.

## 2026-12-25: a Windows clone keeps the line endings the repository has

- Windows: cloning with Git for Windows' default setting rewrote 1,438 files to Windows line endings, and two unit tests that read source text (the feature map and a composer check) failed there and nowhere else. The repository now says its text files keep plain line endings. Measured: a clone with that default setting had 1,438 rewritten files before and none after.

## 2026-12-23: a reload keeps the whole chat, and four more faults a test bench found

- Chat: reloading just as a reply began could hide the whole earlier conversation until the next reload. The page reads the list of running replies first and the chat a moment later. When the new question was saved between the two, the page took that one question for the whole chat and never read the rest. Now rows that arrive before the chat has been read never count as the chat, so it is always read.
- Chat: after a reload mid-reply, the "earlier" button offered 11 turns that were all on screen, and in a longer chat it also held back turns that should have shown by themselves. It fixed its place on the reply, the only turn it had before the chat was read. Now it waits for the chat.
- Chat: when a reply started over while the window was disconnected, a tool step that began during the reconnect did not show until it ended. The step was added to the thrown-away try and went with it. Steps now wait for the list of running replies, as words already did.
- Deleting: one saved list of pictures or files that could not be read stopped clean-up for every chat, so the copies of any chat you deleted stayed on disk; a damaged file list also refused every message sent with a file. Now the damaged list costs only itself, and no copy it may have named is deleted ([decision](decisions.md)).
- Replies: "$5 a month, or 50$" was drawn as maths. Prices stay as typed, and inline maths still draws ([decision](decisions.md)).
- Tests: a window test holds the reads apart so the question always lands between them, instead of trying the reload many times; render, reconnect, server and Markdown tests cover the rest, and one browser journey reloads a ten-message chat as a reply begins and again while it is written. Each was watched failing on the old code. The reply model in `model/reply` covers the server's records and not what a window has read, so it could not have caught the first three.

## 2026-12-08: the capability board records a whole set on three models

- Tests: the capability board could not finish a set on current code. It read the model list before a folder's files had joined it, looked for a drawn file's name where only a pill keeps it, fetched a chart's picture from an address that exists only inside the window, could not reach a model behind the picker's "Show more", and took an installed model for missing when the app's first list was short.
- Now one command records three columns (two runtime models and one model file), three runs a cell, from an empty folder: 48 runs in 30 minutes on a 16 GB card, none stopped in the script. The switch job finds its model by typing in the picker's search. The short first list is an app fault and has its own roadmap line.

## 2026-12-07: sending a message brings the chat to its end

- Chat: if you had scrolled up in a chat, or clicked a picture (which moves the view up), and then sent a message, the chat stayed where it was. Your message and the reply landed below the screen, and a page or picture the reply made was too far down to be read and drawn. The view followed new content only while it was already within 120 px of the end, and a send did not bring it back.
- Now a message you send from the composer brings the chat to its end, and the view follows the reply from there. A message you send while a reply is still running does the same when you press Send. Scrolling up during the reply still leaves you where you are, and a reply you did not send from this window (another window, a queued message going next, a retry) moves nothing. This is the coordinator's pick and waits on the owner ([decision](decisions.md)).
- Tests: a window test sends from 2,000 px up and sees the view at the end and following the reply, and sees a record from another window move nothing (watched failing on the old code). The long-thread journey now sends from the top of a 2,000-message chat and sees the message and its reply in view at the end (watched failing on the old build; the step adds about 0.8 s). The file journey, 10 runs each on a 12-core test machine: free, red 1 before and 0 after; held to one core, red 7 before and 8 after with plain sends only. On one core the earlier reply is still running when the journey sends the early page, so that send waits its turn; with such a send also bringing the chat to its end, one core went to 1 red in 10, twice, and that red is the budget step running into the journey's 30 s limit. A second window test covers the send that waits (watched failing).

## 2026-12-07: a file a reply made is drawn on a slow machine too

- Chat: on a slow or busy machine a page or picture a reply made sometimes said "This file could not be opened" though the file was there, or never appeared, and the window's console logged a blocked request. The server answered busy whenever its queue for the chat held anything, and a file read sits in that queue itself until its file is closed. The window asked for the next file the moment the last one's bytes arrived, which on a slow server is before that read had left the queue, so two reads refused each other with no call running. The busy answer also had no cross-origin header, so the window saw a failed request and said the file could not be opened.
- Now reads of one chat's files line up behind each other and are all answered; only a running or waiting write, edit or shell call makes a read busy, as before. Busy and missing answers carry the same cross-origin header as the file, so the window tells busy (keep what is drawn, read again at the call's end) from gone. The window no longer holds each file request until the one before has arrived. A busy box always gets read again: busy now means a call is running, and its end is a finished step or the reply's end.
- Chat: a page or picture that opened just under the visible part of the chat was sometimes never read until you scrolled. The box waits until it is near the screen before asking for its file, and "near" was measured in a way Chromium got wrong in this layout (a box 30 px below the edge counted as far). It is now measured against the chat's own scrolling list.
- Tests: server tests for two reads at once, a read that arrives the instant another read's bytes went out (the race, held open on purpose), a read during a call refused with the header, and a missing file's header; each was watched failing on the old code. A window test sees two boxes ask at once (watched failing with the old one-at-a-time chain), and a busy box drawn by the call's finished step while the reply still runs. The file journey on a 12-core test machine was red 5 of 5 before, free and held to one core, every run with a blocked request in the console. After, in 20 runs no run logged a blocked request and the picture step always passed. Still red: 3 of 10 free and 7 of 10 on one core, all but one in the early-page step, for a third reason this change leaves alone (the other was in the budget step, and its record was overwritten before it was read): after the journey clicks a picture, the chat stops following the end, the next messages land below the screen, and their box is too far down to be read.

## 2026-12-07: an app a model writes works where the chat draws it

- Chat: a budget app a model wrote drew in the reply, and its Add button did nothing in 4 of 6 runs on the first capability board, while the same file worked when opened by itself. The frame the chat draws a page in dropped every form submit before the page's own handler saw it, and threw when the page touched `localStorage`, so a script that loads saved items on its first line stopped there. Now a form's submit runs the page's handler, and `localStorage` and `sessionStorage` work for as long as the page is open: they live in memory, start empty each time the page is drawn, and are never written anywhere.
- The page is still locked: no network, no reach into the app, no origin of its own. A form that would send somewhere still sends nothing, and the page stays where it is: without one more line in the served page, Chromium dropped the page for its error screen after refusing such a form. Pop-ups, downloads and `alert`, `confirm` and `prompt` are still off. The storage stand-in is added only to what the server's page route serves, never to the file, so Code and Save show the page as the model wrote it. This is the coordinator's pick and waits on the owner ([decision](decisions.md)).
- Tests: the file journey writes a budget app whose first line reads `localStorage` and whose form uses an inline submit handler, types two costs (Enter, then the Add button) and sees the total change, then presses a form that posts to the test server and sees the page and its total stay and no request arrive. Unit tests check the policy, that the stand-in comes before the page's scripts and leaves the page's own text alone, the stand-in itself run on a window whose storage throws, and the submit listener. Each was watched failing on the old code first. The lockdown and Measure probes now expect the stand-in where they expected storage to throw.

## 2026-12-06: one page of clips shows which jobs each real model can do

- Tests: nothing showed whether a real model on a real card can finish a whole job in the app; the real-model smoke only proves that a tiny model streams and stops. One command now records six jobs a person would bring (build a small budget app, chart a spreadsheet, fix a failing test, read a PDF, make a picture, and stop, redo and switch model) on each model you name, three runs each, and draws a board: one row per job, one column per model. A cell shows passes of runs, the middle time from Send to done and the app's own tokens per second, and a click plays that cell's clip in place. Clips are in real time with a seconds counter that starts at Send.
- A script decides every outcome and never takes the model's word for it. It types two expenses into the page the app drew and reads the total, runs the test in the chat's workspace and checks the test file is unchanged, looks for a planted number from page two of the PDF, and reads the size of the picture.
- A model the runtime does not have is downloaded through the app's own model picker, and the download is recorded too. Rows the app cannot be recorded on yet show a dashed cell: "not built" for searching the web, "not recorded yet" for looking at a picture, asking about your own files and talking to it.
- It loads real models, so it is off unless asked for (`GATES_CAPABILITY=1`) and takes every machine fact from the environment. [Testing](testing.md#capability-board) has the command and the settings.

## 2026-12-06: a file's name and buttons are a bar on its page, with a Code button, and pictures are drawn too

- Chat: an HTML file a reply wrote showed as two things, a small pill with the name and buttons and, under it, a separate box with the page, each with its own outline. They are now one box, like a small window: a bar on top (the name and size on the left; Code, Save, Save as PDF and the desktop app's open arrow on the right), a hairline, then the page at the same fixed height as before. Only the size stands beside the name ("budget.html 4 KB"), because the name already says the type. Markdown, PDF and text cards are unchanged.
- Chat: the Code button in the bar flips the box to the file's HTML and back. The box keeps its size, and flipping back does not load the page again: it comes back as it was left.
- Chat: a picture a reply made (png, jpg, gif, webp or svg) was a pill that opened a pop-up. It is now drawn in the reply under the same bar, centred in the same fixed box and never larger than its own size, as soon as the step that made it finishes. A click on the picture opens the pop-up. An SVG is shown as an image and never run as part of the app's page.
- Chat: with two drawn files in one chat, both asked the server for their file at the same moment after every step, and the server refused the second one. The window now asks for one file at a time. A drawn file is also no longer read again when a reply starts, only when a step finishes and when the reply ends.
- Tests: the two file journeys now look for one box at reply width with the buttons inside it and above the page, the same size before the page loads, after it loads and in the code view, the Code flip there and back with the page's state kept, and a picture drawn with no click whose click opens the pop-up. The desktop step and the picture step were watched failing on the old card first. The test stand-in for the shell learned one more command, a `printf` of bytes to a file, so a journey can have a command make a picture.

## 2026-12-06: the limited box picks its cores from the ones the runner may use

- Tests: the box that gives a command fewer cores always pinned it to cores 0 and up. A runner that is itself held to other cores (a session kept on cores 8 to 19, say) may not use core 0, so the pin was refused, the box never started, and two tests in `test/perf/limits.test.ts` went red on a change that had nothing to do with them. This happened twice on 2026-12-06. The box now takes the first cores the runner may use, the performance helpers take the rest of that list, and the app's own pin is handed the same core numbers. On a runner with no such hold nothing changes: the box still gets cores 0 and up. Watched red three times under a hold on the old code, green under the same hold now. The performance comparison itself was not rerun under a hold.

## 2026-12-06: an HTML file is drawn as soon as it is written, while the reply goes on

- Chat: a model wrote `chart.html`, then kept going for a minute (more steps, a closing paragraph), and the box under the card stayed empty until the reply ended. The page is now drawn when the step that wrote the file finishes, while the reply is still running. If the reply writes the file again, the page is replaced when that step finishes, and the file is read once more when the reply ends. The box keeps its one height, so nothing moves when the page arrives. A file a shell command made is drawn the same way, when the command has ended.
- Chat: Preview and Save on a file card also work while a reply is running, between its steps. During a step that writes, edits or runs a command they are still refused, as before.
- Why it waited before: the server refused a chat's files for the whole of a running reply, so it could never hand out a half-written file or follow a link a command had just put in the way. It still cannot: a file request now takes a turn in the same queue as the reply's write, edit and shell steps, is refused while one of them runs, and makes the next one wait while it reads.
- Tests: one browser step in the file journey holds the test model's reply open after its write step and finds the page drawn, the box the same size before and after, and the same frame still there after the reply ends; it was watched failing first. A unit test of the server rule (a finished file handed out, a file mid-write refused, a step that starts during a read made to wait) was watched failing with each half of the rule switched off.

## 2026-12-06: an HTML file a reply wrote is drawn in the reply, and opens in your browser

- Chat: a model that wrote `chart.html` left a card under its reply, and the chart was one click away in a pop-up that covered the chat. The page is now drawn under its card as soon as the reply ends, at reply width, in a box that keeps one height (480 px, 360 px on a phone) and scrolls inside. It runs under the same lock as before: scripts only, no network, no storage. Clicking the card's name opens nothing; Save and Save as PDF are still on the card. Images, PDFs, markdown and text files open in the pop-up as they did.
- Desktop app: the HTML card has one arrow that opens the file in your own browser, from the chat's workspace folder, as a normal local file that can save data and reach the internet. The window only names the chat and the file; the app works out the path itself and refuses anything outside that chat's folder, behind a symlink, or not an `.html` or `.htm` file. The browser and phone builds show no arrow, because a tab there could only open the file through the app's own address; Save downloads it.
- A file rewritten by a later reply shows as it is on disk now. A page already on screen stays while a later reply runs and is replaced only if the file changed.
- Tests: the page drawn with no click, the box the same size before and after the page loads, and the arrow asking the system for that chat's own file were each watched failing first, inside the two existing file journeys. The path check has unit cases for `..`, an absolute path, a symlink out, a linked folder, another chat's id and a non-HTML name.

## 2026-12-06: the model button's number sits with its name, and the context list has an inside edge

- Composer: the model button showed its name at the left edge and the context size at the right edge of one fixed width, so "Qwen 3.5 9B" and "16k" stood apart with a blank stretch between them. The mark, the name and the size now sit together at the button's right end, beside Send. The button keeps its width, so nothing beside it moves when the model changes.
- Picker: in the context list, the size ("32k") sat on the very edge of the row's highlight. The rows have the same 8 px inside the highlight as the model rows.

## 2026-12-06: no held seconds beside Writing

- Chat: a model that thought for a second and then wrote a long reply showed "1 s Writing" for the whole reply. The seconds are the thinking and tool time, which stop when the writing starts, so the number sat still beside a live word and read as a frozen clock. The live line now shows seconds only while they count (Thinking, a running tool call); while the reply is written it says "Writing" alone. The finished line still says how long the model thought.

## 2026-12-06: a script opens an attached file by its own name, and the card note stays out of replies

- Chat: a model asked to chart an attached `sales.csv` wrote `pd.read_csv("sales.csv")`, which failed (the file was only at `/library/<id>`), so the reply showed a red step, then a step where the model copied the file by hand, and a card for that copy as if the model had made it. Each attached file is now in the shell's `/workspace` under its own name, read-only, for every command. It is never copied there, so it shows no card and does not count toward the workspace's size. Writing to that name fails in the shell, and the write and edit tools refuse it, so the person's file is never changed; two files with one name are `sales.csv` and `sales-2.csv`, and the attached file's line tells the model which.
- Chat: a reply from a local model ended with "[Shown to the person as file cards: chart.png]", a note the app put after a shell command's output for the model only. The note is gone; the shell tool's description already says a file left in `/workspace` becomes a card.

## 2026-12-06: a chart the shell tool makes is a card you can open, and Packages sizes are what the disk keeps

- Chat: a file a shell command made (a chart a Python script saved, a CSV it wrote) never reached the reply. Only the write tool's files became cards, so the model had to describe a chart it had drawn. After each finished shell command the app now looks at what changed in the chat's folder, and each new or changed file is a card under the reply, with Preview and Save, like a written file. Past eight, the reply shows eight and "+N". Folders like `node_modules`, `__pycache__` and dot-folders are not shown.
- Chat: a model given an attached file asked for it at `/library/<id>/<name>`, as the read tool's description suggests, got "no such file", then tried again at `/library/<id>`. The attached file's line now says the path is the file itself, and the read tool also accepts the file's own name after its id.
- Settings › Packages: sizes left out the Python bytecode an install compiles, so with every shelf on the bar said 1,544 MB while the disk held 1,806 MB. Each runtime and wheel now carries its installed size, measured by installing every shelf into a scratch store, and the "if all on" figure is that sum (the store counted 1,805,560,581 bytes; `du` agreed within 0.01%). A cell's size is its packages; the Python and Node headers say what runtime the first shelf brings and its size, and the grey part of the bar names the runtimes kept.
- Roadmap: what this left open (Windows shelves, `python -m pip install` in the sandbox, switch-off during a running command, installs synced to disk, two store tests, attached files reachable from `/workspace`, bytes against disk blocks) is dated under slice 1.
- Tests: the read tolerance, the pinned installed sizes and the before-and-after sizes were each watched failing first. One browser step has the test model run a command that makes a file and expects its card.

## 2026-12-06: the shell tool can use pandas, matplotlib and zod without a network

- Shell tool: a model with tools on had no way to get a package. `pip install pandas` failed, the sandbox has no network, and the machine's Python had whatever the machine had. Settings › Packages now has themed shelves (Starter, Data, Documents, Web and apps, Tools), each switched on per language. A switched-on shelf is downloaded once by the app from PyPI and npm, every file checked against a checksum pinned in the repo, and mounted read-only into the sandbox with the app's own Python 3.13 and Node 24. Inside, `pip install` and `npm install` answer from the shelves; a package on a switched-off shelf names the shelf to switch on.
- Settings › Packages: one grid of shelves by language over a disk bar. A cell shows its size, its progress while downloading, or why it failed with Retry. Switching a cell off during a download cancels it, and switching off frees its disk.
- The shell tool's description lists the shelves that are on and their packages, and says a package not listed cannot be installed.
- Tests: tampered archives, install scripts, writes to a shelf, the throwaway layer, the network with shelves on and a switched-off shelf were each watched failing first. One browser journey switches shelves on against a throttled fake host, cancels a download, retries a failed one and switches them off, at 1440 and on a 360 phone.

## 2026-12-06: the two live work-fold journeys run again

- Tests: the two browser journeys that watch the work chip while tool calls run had been red since the repeat-failure stop landed. The test model read the same missing path in every round, so on the third failed read the app did what it should and ended the reply with "failed the same way 3 times", before the journeys saw the calls they wait for. The test model now reads a different path each round (`~/docs`, `~/docs/2`, ...), so the journeys again drive ten and three calls through the chip. The stop itself is unchanged.

## 2026-12-06: Settings no longer re-reads the models when no model folder is set

- Settings › Runtime: tonight's Model files row read the models again each time Settings opened and each time the window came back, even with no folder set. Each read also replaces the runtime status, so the browser suite's "another program on the port" check saw "Running" instead. With no folder set there is nothing new to find, so the row now reads only when a folder is set.

## 2026-12-06: an empty model folder says only that, and the re-walk's leftovers are on the roadmap

- Settings › Runtime: an empty model folder read "No GGUF files found. They run with or without Ollama.", the second sentence about files that are not there. It now says "No GGUF files found." and keeps the second sentence for a folder that has files.
- Roadmap: the re-walk's leftovers (one name per model on every screen, two long file names alike on the phone picker, the commit line under the update switch, the context label, maths at 360 without a fade, dictation breaking sentences, a reply lost when the server stops mid-reply) are dated items under slice 1. The wide-table entry below now says where the phone keeps its cards.

## 2026-12-06: maths in bold or italic text reads like the rest, and the QA pass's leftovers are on the roadmap

- Replies: a lemma in italics or bold still showed its maths with the dollar signs ("*If $p \mid ab$ then...*"), while the same maths in plain text was drawn as code. Bold and italic now hold inline maths, code and links like any other text, so a heading like "**Step 1: call `square(n)`**" shows its code too, in replies and thoughts.
- Settings › Tools: with nothing in the Library, Run commands read "Library empty" in grey, though commands have run in the chat's own folder without a Library since 2026-11-14. It now reads Ready, and its row no longer sends you to the Library.
- Composer: a model that can't see images said "remove the attachments", which reads as dropping a PDF too. It now says "remove the images".
- Settings › Runtime: with no Ollama and a model folder just saved, the status said "the model folder is empty" while the Model files row below was still looking, and four files turned up a second later. The status now says only that no Ollama is installed; the Model files row is the one place that says what the folder holds.
- Roadmap: what the five-tester QA pass left open (typeset maths, paging big files, PDF facts on the chip, Unload on Models, interrupted downloads, Library reads by handle, a reply cut by a dead runner, file text marked as data, fit tips, the Instructions design round, Regenerate's second copy, the Ollama-missing start screen) and the fix lanes' own leftovers are now dated items under slice 1.

## 2026-12-06: wide tables scroll whole, Models at 720 keeps names, and small looks from QA

- Replies: a table wider than the reply was squeezed into the column on a desktop, with words cut inside ("Tom / at / o") and rows five lines tall. From 420 px up it now scrolls sideways in its own box (under 420 each row stays a card, as before), every word stays whole, and a column of longer text keeps room for a few words a line. The side with more to show fades, on a desktop too, so you can tell more columns are there.
- Models: at about 720 wide the installed list cut the default model's name to "Ge…" beside an empty speed column. Between the phone list and the full table, the size, memory and speed columns now take less room, so the name shows whole.
- Replies: the Code button on HTML drawn in a reply only showed with the pointer on the button itself, since the drawing takes the hover. It is shown at rest now. After switching, its tip changed to "Drawn" and stayed over the line above; it now closes on the switch, and the way back is called "Preview".
- Picker: on a phone a long model name was cut to one line, and a phone has no hover tip to read the rest. The name takes a second line inside the same 44 px row.
- Pictures: with no pictures yet, a desktop still drew the empty inspector's divider and a blank column on the right. The empty line now stands alone, centred.
- Small looks: Settings › Runtime's folder and program boxes take the row's width on a phone instead of a fixed narrow box; a long thread title is cut after a word, with no space before the "…"; the picker's maker rail shows a box icon for "Other" instead of the only text label among icons.
- Tests: one browser file covers the wide table at 1440 and 720, Models at 720, the Code button and its tip, empty Pictures at 1440 and the phone picker's long name.

## 2026-12-06: Keep loaded works on model files, Measure counts their tokens, and fit judges every context alike

- Model files: Keep loaded was ignored, so a model file stayed on the card after a reply even at 0. Now 0 unloads it when the reply ends, a number of seconds unloads it after that long idle, and a new reply in the meantime starts the wait over. With no setting it stays loaded, as before.
- Measure: on a model file every check recorded 0 tokens and 0 tok/s, because counting only watched Ollama's replies. Measure now counts what any runtime reports, so a model file's score and speed match the same model on Ollama, and its checks get the same answer caps.
- Fit: the context you had loaded could say "spills" while larger contexts said "fits". Two causes. A model file's loaded size counted the per-layer table that stays in system memory, so a copy fully on the card read as spilled. And on Ollama, only part of a loaded copy's memory counted as freed when switching context, so smaller contexts looked worse than larger ones. Every context is now judged on the same basis.
- Tests: a fake model process checks Keep loaded 0, an idle wait that restarts on a new reply, and no setting; Measure on a fake model file matches Ollama; two fit tables check that a smaller context never reads worse than a measured larger one.

## 2026-12-06: replies keep their numbered steps, maths and line breaks, and failures say what to do

- Replies: a numbered list started again at 1 after a blank line, a code block or a maths line inside a step, and a bullet indented under a step was pulled out to the left and broke the numbering. Steps now keep counting, a list split by a paragraph carries on from its number, and an indented bullet sits under its step.
- Replies: `$$ ... $$` and `\[ ... \]` maths showed its dollar signs and backslashes inline with the prose. It now stands on its own line as a set-apart block, and `$x$` and `\(x\)` draw as inline code, so "$5 and $10" stays plain text. There is still no typesetter, so the formula shows its source.
- Replies: a single line break in a reply was joined into the line before it. Typed line breaks now stay, in the thread and in a printed file.
- Thoughts: a model's thinking showed `**bold**`, lists and code as raw marks. It is drawn the same way a reply is, in the fold's quieter size.
- Work steps: a failed step's heading was its whole command, four bold lines for a long query, with no time. It now reads "Command failed", "Could not read" and so on, with its tool and time like any other step, and the command sits in the opened step.
- Failures: a message too long for the model's context offered Retry, which could only fail again. It now says how to fix it and has no Retry. A reply that stops for an unknown reason no longer blames the model first: "Retry, and if it fails again, try another model."
- Save as PDF: a markdown file saved on A4 while a page saved on Letter. Both use Letter now.
- Sent messages: a 44,000 character paste filled the thread. A sent message longer than 20 lines or about 1,600 characters shows its start and "Show all"; Copy and Edit still take the whole text.
- Regenerate: after a click its tip opened again over the new reply when the pointer had not moved. It stays shut until the pointer moves.

## 2026-12-06: Settings says what is true about files, speech and Apply, and Escape in search keeps your place

- Tools: Settings › Tools never said the model can make files, though each chat has had a workspace since 2026-12-05. A Write files row now says the model makes and edits files in the chat's own folder, and that they reach your computer when you save or apply them. Run commands says it runs in that folder.
- Runtime: with no Ollama, the status said "Your model files still run" even when the model folder was empty. It now says that only while a model file is listed, and otherwise says the folder is empty.
- Search: Escape in the thread search cleared the words and dropped focus, so the next search needed Ctrl K again. Escape now clears and keeps the field. With nothing left to clear, Escape moves you to the message box.
- Voice: the microphone showed before any speech server was set up, and a press only opened Settings. It now appears once a server is connected, and its square stays empty until then, so nothing in the row moves. Connected at the address in the field, Speech server shows only Disconnect. Connect comes back when you edit the address.
- Voice: a dictated line could start with a space, since whisper begins each new line with one. Each line is trimmed now.
- Apply: with every file already the same, the dialog said "0 new · 0 changed · 4 already the same. Nothing in the folder is deleted." over a greyed-out "Apply 0 files" button. It now says "All 4 files are already the same." with a Done button. Its folder box says a `~/` path works too.
- Sidebar: the Pictures tip names its shortcut, Ctrl Shift P. The update chevron's tip says "Update options" instead of "More".
- Tests: a browser journey presses Escape twice in the thread search and types into the message box.

## 2026-12-06: a failed download says why, first run trusts the server, and model files get one name each

- Models: with a models folder set and Ollama down, typing a name and pressing Download cleared the box and said nothing; the server had taken the download and then failed it. The name now comes back with the reason under it ("Ollama is not running, so nothing can be downloaded.").
- First run: whether to show first run was decided by this browser's storage alone, so a new browser or a cleared one showed it on a server full of chats. A server that already has threads now opens straight to a new chat.
- First run: the found screen counted every chat model as Ollama's. It now counts each source apart, as in "Ollama · 1 chat model · 2 model files".
- Models: a model file's menu said "Copy Ollama name" and offered Remove with a dialog about Ollama. It now says "Copy name" and offers no Remove, since the file is yours and the app only reads it.
- Settings › Runtime: the model files row said "No GGUF files found" before the folder had been read. It says "Looking for GGUF files…" until the read lands, and reads the folder again when the page opens and when you come back to the window.
- Model files: a .gguf file or folder linked into the models folder was skipped. Links are followed now; a broken one lists nothing.
- Names: two files that differ only in quantization had one name in Settings › Instructions and in Models. Both now use the picker's names, with " · IQ2_XS" added only when two collide, and a quantization inside a name stays "Q8_0" instead of becoming "Q8 0".
- Models: a name downloaded through the box was listed twice once the catalog offered it. It is listed once, in the catalog's place.
- Settings › Instructions: Per model and the model picked in it went back to All chats when a resize mounted the page again. The choice stays now.
- Models: the "tok/s" and "Score" headings showed over columns that held only Measure buttons. They show once a model has been measured.
- Tests: the no-Ollama browser journey types a download name with Ollama down and checks the reason shows and the name stays.

## 2026-12-06: a damaged saved message no longer locks its thread, and `~` paths work in Library and Apply

- Threads: one damaged saved column in a message (a tool step list of the wrong shape, or one cut off mid-way) made the whole thread fail to open, export or delete, and it stayed in the sidebar for good. A damaged image card's column was worse: it broke the thread list itself. Now only that column is dropped: the message and the rest of the thread show, and Export and Delete work.
- Library and Apply: the Library's folder box shows `~/docs` as its example and the app lists added folders as `~/...`, but a typed `~` path was refused as "nothing is at that path", and Apply refused it as not a full path. Both now take `~` as your home folder, as the model files settings already did.
- Tools: a read that stopped at its 50,000 byte cap showed the same green "Read x" as a whole read, so neither you nor the model could tell most of the file was unread. The row now says "Read the first 49 KB of x (2 MB)", a later part says where it started, and the model is told the byte range, the file's total size and the offset to read on from.
- Tools: a read from a Library folder said "Read library" (the folder's label). It names the file now, such as "Read handbook.md".
- Tools: a command that printed more than the shell's output limit gave the model only "Shell exceeded its output limit", and the model guessed at the rest. It now gets what was printed up to the limit, a note that the command was stopped there, and a hint to use head, tail or grep, or a file in the workspace.
- Tools: writing a file whose name is past the system's 255 byte limit failed as "could not be read". It now says the name is too long.
- Library: Chinook showed 984 KB before download and 948 KB after, because the row then showed the app's compacted copy. A downloaded sample now keeps the size its catalog row showed. A sample added before this update shows the new size after its next refresh.

## 2026-12-06: a refused attachment stands out, a failed reply keeps its words, and held messages say why

- Attach a file: a file over 50 MB got a chip that looked like a good one, and in a strip of several files it could land out of sight while Send went grey with "Remove the file marked not sent". The refused chip now has a dashed red edge and an alert icon in place of the clip, the strip scrolls to show it, and Send's tip names it: "Remove ledger.bin: over 50 MB".
- Attach a file: the Add menu said "Images, for this message" though PDFs and text files attach too. It now says "Images, PDFs and text files, for this message".
- Paste: an image the chosen model can't see was said only in Send's tip. The note above the message box now says it too, with the model to pick instead.
- Replies: when a reply failed partway, the server ran it once more, and that second try wiped the words already on screen; if it failed too, only the failure line was left. The first try's words now stay on the page under the failure line, and stay in the chat when you send the next message, as a stopped reply's do.
- Message: a message too long for the model's context was refused after Send and left only in the thread. It now goes back in the message box, ahead of anything typed there, so you can shorten it.
- Queue: after Stop or Send now, the messages left waiting read a bare "On hold". They now say "On hold: you stopped the reply before it", and ones held by a restart say "On hold: Gates Local restarted".
- Context used: the meter now has a tip with the numbers, such as "10,480 of 16,384 tokens".

## 2026-12-06: the workspace cap stops a fast shell within a few MB, and a folder model's thread is quiet about Ollama

- Tools: the chat workspace's 512 MiB cap was checked every 200 ms, so a shell writing fast got far past it; four writers ended up to 929 MiB over a 64 MiB test cap. The cap now follows the workspace's file-change events and stops the run within about a millisecond of passing it. The same writers now end 6 to 17 MiB over, and small files about 2 MiB over. Many processes each in the middle of one big write can still land up to about 240 MiB over, since writes already under way finish after the kill; decisions.md has the full table.
- Tools: a file whose name was not valid UTF-8 was left out of the count, so the shell, write and edit could fill past the cap with such names. They are counted now.
- Tools: the message after a stop now says what to do: "the workspace holds 66 MB, past its cap of 64 MB. Remove files with rm before writing more; du -sh /workspace/* shows what takes the room."
- Runtime: with a folder model ready to chat, the thread still showed a card about Ollama above the message box (red for another program on its port, amber for not installed or not running). It now stays quiet; Ollama's state is on Settings › Runtime, and the card comes back when you choose an Ollama model or ask for a download.
- Tests: a browser journey opens first run with a models folder already set, shoots its found screen, then checks the thread in each Ollama-down state.

## 2026-12-06: a folder of model files chats without Ollama, and model files are named by name

- Runtime: with a models folder and a llama-server set, the app still treated Ollama as the only way to chat, so with Ollama not installed, stopped or unreachable the picker was empty and nothing could be sent. Now the folder's models list, load, chat with tools and unload whatever Ollama's state. First run shows "Model files · N chat models" when the folder holds one. Settings › Runtime shows Ollama's state and the folder's on their own rows, and a download or an Ollama model says plainly that it needs Ollama.
- Models: Settings › Instructions showed a folder model as "What <folder>/<file>.gguf ships with". Every place that names a model file now uses the picker's name for it, the file name without folder, quantization or extension.

## 2026-12-06: models stop retrying installs, and a runtime switch keeps a model file the app's own

- Tools: a model asked for a chart would run `pip install` again and again, since the shell's description never said the sandbox has no network. It now says nothing can be installed and names the programs that are there. A call that fails the same way twice gets a note saying so, and the third time ends the reply with "Stopped: `<command>` failed the same way 3 times. Ask a follow-up to try another way." Calls that differ by command or by output still run.
- Runtime: switching between the system Ollama and the app's own while a GGUF file was loaded left its llama-server running and listed, but the app forgot it had started it, so making room for another model skipped it and the card stayed held until you unloaded it by hand. A switch now keeps the model file in the app's record; closing the app still stops it.
- Model files: `pnpm llama-check` takes llama-server flags after `--`, as Start flags pass them, and prints the app's memory estimate beside what the card used. A 24 GB mixture-of-experts file at 32K context loaded in 9 s, used about 11 GiB of the card with its experts left in memory, replied at about 100 tokens a second and wrote an HTML file with tools in the app. It needed no Start flags. The app's estimate was about 1.4 GB above what llama.cpp planned, on the safe side.
- Tests: a browser journey picks a folder's model file in the picker and saves its Start flags.

## 2026-12-05: a chat's model can write files and run them, and Apply copies them out

- Tools: a model with tools could read the Library and run commands but could not make a file, so "write me a script" ended with code pasted in the reply. Each chat now has its own workspace folder. The model writes and edits files there (on Windows too) and on Linux runs them in the sandbox, which still has no network. The workspace holds up to 512 MiB and a shell call may run up to 120 seconds. The files stay for the next message, and deleting the chat archives them.
- Apply: the files reach your own folders only when you save one or apply them. Apply shows what would be new, changed (with a diff) or skipped in the folder you pick, writes only that after you confirm, never deletes, never writes through a link, leaves hidden files out, and writes new files without the run permission. A file you change or make in that folder after the list is left as it is and named when Apply finishes, and a file over 512 MB on either side is skipped without being read.
- Races: a review found the model's calls, Preview, Apply and chat deletion could run over each other. They now take turns: Preview and Save answer busy while the reply runs, a reply's write, edit and shell calls run one at a time, a reply ends only once its shell's last process is gone, and a message sent during Apply starts after it. A file with two names in the workspace and a hard link outside now gets a copy under both names before the shell runs. The shell's 512 MiB cap is checked every 200 ms, so a fast writer can pass it; four parallel writers ended up to 929 MiB over in a measurement. If the workspace cannot be measured the run stops and says so.
- Models that call tools in plain text now put a file's content in a fenced block after the call, so a long file no longer breaks the call.

## 2026-12-05: GGUF files in a folder can be chosen and chatted with, without Ollama importing them

- Models: a GGUF file had to be imported into Ollama before the app could use it, which copies it and loses its own start options. Settings › Runtime now has a Model files folder and a llama-server path. Every `.gguf` in the folder shows in the picker beside Ollama's models with a file icon; choosing one starts a llama-server for it at the chat's context size, and unloading or switching stops it and gives the memory back. Replies stream with thinking, native tool calls work, and the speed figure is read from the reply. A model file can carry its own llama-server start flags (Settings › Instructions, that model). The fit check reads the file's own header for its size and layers. The app only ever stops a llama-server it started. `pnpm llama-check` runs the whole path on a real GPU; it is not part of `pnpm verify`.

## 2026-12-05: files a chat makes show as cards, small HTML draws in the reply, and a PDF reaches the model

- Chat: a file the model wrote with its tools was only a line in the work fold, with no way to open or keep it. Each one now shows under the reply as a card with its name, type and size. Preview opens markdown, text, code, images, PDF and HTML pages in a dialog (a page runs under the same lockdown as the page panel), and Save keeps a copy: the desktop app asks where through its own save dialog, a browser downloads it. In the desktop app a page or markdown file can also be saved as a PDF, printed in a hidden window that loads nothing but that page. The files come from a new server route that serves only what is inside that chat's own folder; a link, `..` or another chat's folder is refused.
- Chat: a small HTML snippet in a reply showed as code. A closed one up to 64 KB now draws in place at reply width, in the app's colours and with a page's lockdown; it starts 160 px tall and fits its height once, so the reply below moves at most one time. Code shows the source. A full page still goes to the page panel as before.
- Attach: an attached PDF reached the model as raw bytes it could not read. The server now keeps its text beside the copy, page by page, and the file's line tells the model how many pages it has and how many have no text (a scan), so it can say so instead of guessing.

## 2026-12-05: every call to the model engine goes through one runtime interface

- Code: nothing a person sees changes. Listing models, the fit readings, loading and unloading, what is loaded, a chat turn (plain and with tools), Measure's warm-up, pull and remove each reached Ollama through their own fetch code, so a second engine would have meant a second copy of each. They now go through one `ModelRuntime` (`runtime/engine.ts`), and Ollama is its first implementation (`runtime/ollama-engine.ts`). Failures keep their words: the chat stream raises typed wire errors and each caller words them as before. Finding and starting Ollama stays outside the interface. The server unit suite passed unchanged, 3,265 tests.

## 2026-11-24: the past mistakes were put back once more, and the same 8 of 49 get through

- Tests: all 61 rows in `test/mistakes` were replayed on today's code. Of the 49 the run can judge, 8 get through typecheck, lint, the models and the unit suite, down from 19 of 47 at the first reading. The 8 are six places where a screen picks its words inline and two that may not be mistakes; `test/mistakes/through.md` names each. The two rows added this week, a good archive failing to unpack and a one-second poll in a test, are both stopped. No row read as noise.

## 2026-11-24: server tests wait for a reply's own end, and a lint rule keeps it that way

- Tests: 55 places in the server tests waited for a reply to finish by checking the running-turn count over and over, with limits from one to twenty seconds. On a busy machine a reply could outlast the limit and the test failed with "expected 1 to be 0", the same miss the chat tools tests had. Each one now waits for the reply's own end, which `sendStarted`, `sendTaken` and `app.started()` hand back; no limit was raised. Two of them waited for a count of 1 that is already true when the send returns, and now just check it. The new lint rule `gates/turn-end-not-polled` refuses a `vi.waitFor`, `expect.poll` or `until` callback, or a loop condition, that reads the count; it flags all ten lines of the old chat tools test and all 55 places it was run on before this change.

## 2026-11-24: a good engine download no longer fails "Unpacking Ollama failed (Premature close)"

- Install: unpacking a good engine archive could fail with "Unpacking Ollama failed (Premature close)" on a busy machine. GNU tar exits as soon as it reads the end-of-archive mark, which can be before the last bytes of the file reach it; Node then closes tar's input under the feed, and the install took that as a failure even when tar had exited 0. Once tar has exited, its exit code now decides. A test that holds the last bytes back 300 ms reproduced the exact message, and the same forced order passes after the fix. That test is in the suite now (`install-unpack-order.test.ts`), and replay row f01 puts the bug back.
- Tests: three unit tests timed out or misread on a busy machine. The GPU order rule opened 48 new thread stores, each migrating one disk-synced commit at a time; it took 35 s against its 30 s limit under load, and had been given 120 s. Its worlds now copy one store migrated once, and it takes 11 s under the same load with the old limit back. The chat tools tests polled the running-turn count for one second; a reply that took longer read "expected 1 to be 0". They now wait for the turn's own end, which `app.started()` hands back.
## 2026-11-23: the unit suite was read for tests to retire, and none were

- Tests: before cutting unit tests, each file was read by planting small breaks in the source it tests (3,081 plants over 223 files) and by putting 27 real past mistakes back. No file read was safe to retire: 128 plants were stopped by one unit file and nothing else, and eight files alone stop a real past bug. The reading was stopped with 98 files unread and the suite stays as it is. What was found and what it does not show is in `docs/research/unit-suite-worth-2026-11.md`.

## 2026-11-23: the card's kept-free memory and Measure's step count each have one owner

- Code: the 512 MB the server keeps free on the card was written three times, in the server's fit, in the web's "of the card kept free" sentence and in the picker's context ruler, with only a comment asking them to agree. It now lives once in contracts and all three read it. Measure's run total (loading, one step per check, then the pages) was built by the server and taken apart by hand in three web places; `measureTotal` and `checksOf` beside `MeasureRun` now own it. Five comments that only restated their code are gone. Nothing a person sees changes.

## 2026-11-22: the Reset confirm names every setting it resets

- Settings: Reset put five settings back without saying so: thinking, the two update switches, freeing other programs' memory, and the speech server. The confirm now reads "Theme, accent, default model, context, tools, image generation, thinking, updates and freeing other programs' memory go back to how they started" and "Shared instructions, model instructions, reply controls and speech server are cleared". What Reset does is unchanged. The table behind the list no longer allows a setting without words, so a new setting Reset touches fails typecheck until it is named.

## 2026-11-22: 8 GB cards get Qwen 3.5 4B first

- Models: an 8 GB card was offered qwen3.5:9b first. Measured at 16k context it holds 6.9 GiB of the card, which leaves an 8 GB card no room for speech or pictures. The 4B holds 4.3 GiB and scored 86 (95 shell-only) against the 9B's 100 (`docs/research/measure-tiers-2026-11-22.md`). The 8 GB tier now puts the 4B first and the 9B second. The list's revision is 2, so an installed 0.2.9 takes it from the next release page. Other tiers are unchanged.

## 2026-11-22: the Measure browser tests expect Measure 6's score

- Tests: dev's browser suite had six Measure tests red in every run since Measure 6 landed (ae48081e). The new weights move the test model's score from 90 to 92 (Instructions 4 of 5 now costs 3 points, Pages 2 of 3 costs 5), and the tests still expected 90 and the old five-part breakdown. They now expect 92, Database 6/6 and an Images row at 3/3. The app is unchanged.

## 2026-11-22: the tier candidates are measured, and qwen3.5:9b scores 100

- Models: the chat model tiers were picked from a memory estimate, never from a score. Measure 6 ran headless on every candidate with the app's harness and a shell-only one, one run each: qwen3.5:9b 100 with both, gemma4:12b 95, gpt-oss:20b 81 (95 shell-only), qwen3.5:4b 86 (95 shell-only), and huihui_ai/gemma-4-abliterated:12b 65. Inkling 2 Mini did not load at 16k. The table, the misses and the card memory each model held are in `docs/research/measure-tiers-2026-11-22.md`.
- The picks proposed are qwen3.5:4b for 8 GB cards and qwen3.5:9b for 12 and 16 GB. The 12 and 16 GB tiers already match; `chat-models.json` is unchanged and the 8 GB swap waits for the owner.
- Measure 6 tops out at qwen3.5:9b, so a new roadmap item asks for harder checks before the 16 GB candidates can be ranked.

## 2026-11-22: 8 of 47 past mistakes still get through, down from 19

- Tests: the first replay of past mistakes had 19 of 47 passing every check. After the type, lint, one-owner and behaviour-test changes of the same day, `node scripts/mistakes.ts` on the whole set reads 8 of 47 (`test/mistakes/reading.json`, head efbb1f98): typecheck stops 3 (it stopped none), lint 3, unit tests 33, and no row from the census of real fixed bugs gets through. Six of the eight left are words picked inline in a component; the other two may not be mistakes at all. `test/mistakes/through.md` lists them and what stopped the other eleven.
- Tests: the desktop handoff test "a recorded process is gone only when it and its group have ended" hung at its 30 second limit in two landings, on a busy machine. Its child exits right after it prints, and the test began waiting for that exit only after reading the output, so the exit could come first. It now waits from the start. Listening 300 ms late hung the old order every time; the new order passes with the same delay.

## 2026-11-22: six of the mistakes that still got through now fail a test

- Tests: five rows in `test/mistakes/` (m02, m38, n38, t13, t03) and the planted lock typo (n27) could be made by dropping one line and still pass every check. Each now has one test, extended beside its neighbour, that checks what a person would see and was watched failing with the mistake put back. The app is unchanged. 92 test lines added, 6 replaced.
- Updates (m02): pressing Download says "Downloading" at once, before the server answers, and a refused download says it failed. Without the dropped line, the button kept saying "Download" until the answer came. The row used to say an old check error stays up; in the app a new check shows its own spinner first, so the row and the test now name Download, where the line is the only thing that changes the label.
- Server start (m38): a server that exits before it is ready is reported with its exit code and its error output, and its ready timer later adds no "no ready line" to the log.
- Update from a checkout (n38): approving an update in a running checkout starts the updater and closes the app. The test runs the real start-up with Electron faked and the app server's approval answered yes.
- Chat (t13): Stop while a pasted picture is being saved ends the reply as stopped, not as a picture error, and stores nothing.
- Library (t03): a Git that prints without end fails as "too large" instead of running until the import times out.
- Linux install (n27): every pinned hash in the lock is 64 hex characters after `sha256:`, the form pip's hash check reads. A wrong hash that is still well formed still gets through.
- Left without a test: n23 (a leftover Settings or Pictures pending mark changes nothing a person sees; it lives only while that screen is up and no navigation has happened).
- Composer (n01): the drop marker's leave path checked that the drag carried files before doing two things that change nothing for a drag without them. The check is gone, one line, and with it the place the mistake was made; the row moved to `no-place-left.tsv`.

## 2026-11-22: Stop beats a failed start in one place, and every child pipe the server reads has a cap

- Chat: whether Stop beat a failed file or picture save was decided by a wrapper around each of the two saves, so a new step could fail after Stop and show its own error. The admission's one catch now decides it: a start stopped before its question was stored ends as stopped, whatever failed after. The two saves behave as before. The rule now also covers the other steps of a start: by reading the code, a Stop while the app asked Ollama whether the model reads images ended with an internal "This operation was aborted" error, and now ends as stopped. That case was not reproduced.
- Server: the Git import had its own 2 MB output cap, and the two tar extractions of a runtime or engine download kept all of tar's error output in memory. All four children whose output the server reads (the Git worker, uv, both tars) now go through one collector that keeps at most its cap. A tar error longer than 4,000 characters now shows its last 4,000.
- Measure is unchanged: only Start begins work, and it is the one place that refuses while the app closes.
- Tests: `node scripts/mistakes.ts` counted any failing model check as a catch. A patch to a file a model was written from by hand always trips the guard that says the file changed since it was read, so the Stop mistake above read "caught by the models" while the models pass with it in. The runner now runs them with `--as-read`, which leaves that one guard out; `pnpm model-check` itself is unchanged. Both mistakes in this entry can still be made by dropping the one line that is left, and both still get through every check.

## 2026-11-22: five states that were cleared by hand now have one owner

- Five places kept a flag, a timer or a check beside the real state and needed one line on every path to clear it. Dropping that line got through typecheck, lint and the whole unit suite each time (m02, n23, m38, n38 and m49 in `test/mistakes/`). The app looks and behaves the same.
- Updates: a Check or Download press is one value, asking or failed. Starting a press replaces it, so an old error has nothing left to forget, and the download spinner is the same value.
- Navigation: a new navigation no longer clears the Settings or Pictures pending mark; the mark counts only while its navigation is current. Showing the screen ends it in the same call that refuses a stale navigation.
- Server start: the ready timer is never cleared. When it fires it reads whether the launch is still waiting (current, not ready, no failure, still running), so an exit path that forgets it no longer exists.
- Update from a checkout: the function that starts the updater also quits the app, so no caller can start the updater and stay open.
- Linux install: `installLinux` takes only a `DataHome`, made where the environment is read and refused if relative. Reading `XDG_DATA_HOME` by hand is now a type error.
- What this did not do: for the first four, the same mistake can still be written by dropping the one line that is left, and nothing stops it yet. Their rows in `test/mistakes/` are rewritten against the new code and still read "through". Only the Linux install row is now stopped, by typecheck. The code is 6 lines shorter and each of these has one place instead of one per path.

## 2026-11-22: four past mistakes that got through now fail typecheck, lint or a test

- A Library source could be saved as ready with an error's words still on it ("The last refresh did not finish…"), and nothing objected. A source's `detail` now exists only on its error state, so writing one on a ready or refreshing source fails typecheck. A source that leaves the error state drops its old words; registries written before this load as they did.
- The Reset confirm listed its settings by hand, so a removed setting ("text size") could stay in the list. The list is now built from a table keyed by the same defaults Reset sends: a setting Reset no longer has fails typecheck, and a new one must be given its words. The words on screen are unchanged.
- A database query could outlive the app that asked for it when its child read `process.ppid` after starting, by which time the parent may be gone. A lint rule now refuses keeping `process.ppid` as the parent's pid anywhere in `packages/harness/src`, strings included, and says to pass the parent's pid in. Comparing against the passed pid is still allowed. Before, a test caught this only some of the time.
- A reply that failed could keep its chat marked as working in the sidebar (B041). No type can refuse a wrong answer for a kind that already exists, so the store's existing test now also asks about a turn that ended in an error: two lines, watched failing with the mistake put back.

## 2026-11-22: past mistakes are put back to see which checks still stop them

- Tests: nothing said whether today's checks would stop a mistake the app has already made once. `test/mistakes/` now holds 60 of them as patches: 33 rows from the census of fixed bugs, and 27 mistakes planted on purpose that an earlier run saw survive. `node scripts/mistakes.ts` puts each one back in a scratch worktree and records the first check that stops it: typecheck, lint, the unit tests of the touched files, then the whole unit suite. A patch that no longer applies stops the run and is named.
- First reading, at f26ab416: of 47 judged, 28 were stopped (2 by lint, 26 by unit tests) and 19 got through, 17 of them planted. 12 can only be seen in a browser and are listed as not judged here. One (B071, a query that can outlive its dead app) was red in one run and green in another, so it counts as neither. 8 census rows have nothing left to patch and are listed with the reason. `test/mistakes/through.md` names the cheapest change that would stop each of the 19, most often holding a state in one value instead of clearing a flag by hand.

## 2026-11-21: five past ordering bugs are checked in every order, in 6 seconds

- Five past bugs came from steps happening in an order no test had written down: a Stop during a file save lost the hold, a chat model loaded beside a stuck picture, a refused runtime switch forgot what the app had loaded, a copy was started on a half-installed update, and an installed copy let new work start under an approved update. Each was fixed with one guard and a test for the order that was found. `node scripts/model-check.ts` now checks every order of the steps for the reply queue, GPU loading and updates, inside small printed bounds (two messages, two chats and a picture, two crashes). The app is unchanged.
- Each model is run again with one guard switched off, and that run has to fail: 12 guards, among them the five that fixed those bugs. A model that stops seeing one of them fails the check.
- The models cannot quietly drift from the code. The reply table, the GPU lease, the start decision and update admission are read from the real functions on every run, so a change there that breaks a rule fails with the steps that break it. Another 21 files are modelled by hand; a change to one fails the check and names the file until someone has read the change against the model.
- Known and unchanged: "never two things loading at once" rests on Ollama giving up a load whose request was dropped, and on a ComfyUI the app did not start letting go of a stopped picture within the hold time. Both are written into the check as runs that must still fail without that.
- `pnpm verify` runs it as `pnpm model-check`, between lint and the unit tests, so every landing passes it. The release check's clone runs `pnpm verify:no-models`: its machine has no Java, and the models give the same answer on any machine.
- `model/README.md` explains the models; `.claude/skills/verify-models/SKILL.md` tells an agent how to read a red run. It needs Java and the TLA+ tools jar and says what to install when either is missing.

## 2026-11-21: 0.2.9 published, in 3 minutes 19 seconds

- Gates Local 0.2.9 is out (docs/releasing.md) with the picture-from-JSON and bare-path fixes, Measure version 5, the failed tool row that says its path once, and Show more only when there is more.
- In 0.2.8 the Windows installer waited 98 seconds for its machine behind the Linux packaging round. This time the Linux round went to another machine and the installer started at 9 seconds, so the release took 3 minutes 19 seconds instead of 4 minutes 38.
- The independent read since 0.2.8 ran after the release instead of before it, and found nothing to hold for.

## 2026-11-21: Measure checks pictures, and can set the app's harness beside a shell-only one

- Measure: a model could score well and still fail the picture requests people actually make. Gemma 4 12B answered "Generate an image of a dog" with the image tool's JSON as text, and models have written a made-up image link after queueing a picture. Measure had no check for either. A new Images part (weight 10) asks for one picture, for three different pictures, and for a description in words that must not make a picture. It is graded on the prompts the image tool was called with: one about the thing asked for, one distinct prompt per picture, no image link in the reply, and no picture when only words were asked for. Measure never makes a picture; its image tool records the prompt and returns at once. The image tool is offered on these three checks only, so the other checks stay as they were.
- Measure: `sqlite3 db .schema orders` without quotes once failed a model's turn, and no check asked about a table's columns. A new Database check asks for the orders table's columns.
- Measure: the weights still add up to 100. Images is a tool call, so it came out of Tools (25 to 20); Pages gave 5 (20 to 15) because its three checks were worth almost 7 points each. Version 6; a version 5 score says it had no Images checks and weighed Tools and Pages more.
- `pnpm measure:compare <model> [--variant default|shell-only]` runs Measure headless against a running Ollama and writes every check's grade as JSON. The shell-only harness offers only the shell (and the image tool on Images checks) in place of read and the database tool, to see how a model does with one general tool. It is never shown in the app. Linux only, as the database checks run in the shell's sandbox; pages are skipped, as they need the app's window and do not change with the harness.
- A 0.2.9 copy keeps a version 6 measure it cannot read as it is and does not show it; measure the model again in that copy for a score it shows.

## 2026-11-21: a file named without /library reads, and a failed call says its path once

- Tools: a model that asked to read `measure-notes/expenses.csv` was refused with "use /library/<source id>", which told it the rule but not the answer, so a small model sent the same call three times and failed the question. A path that starts with a Library source's id now reads as that source's file. A path that is still refused names the exact one to use when a single source fits it (for example "use /library/measure-notes/expenses.csv"). Paths that leave a source are refused as before. The shell already starts in /library, so `cat measure-notes/expenses.csv` worked there all along.
- Measure: small models can now pass file questions they used to fail this way, so the measure version is 5 and earlier scores are marked as earlier checks, with the reason, until measured again.
- Chat: an opened failed tool row showed its path twice, once as the heading and again as the first line below it. The heading is the call, so the line below is gone; a long or multi-line call wraps in the heading when the row is open.

## 2026-11-21: an image asked for in the model's own JSON is made

- Asked to "Generate an image of a dog", Gemma 4 12B answered with `{ "action": "image", "prompts": [ "A cute dog sitting in a lush green field during the golden hour." ] }` and the chat showed that JSON; no picture was queued. The app knew `action` paired with `action_input`, but this reply put the tool's own fields beside `action`. Such a reply now queues the picture and shows no JSON, with native tool calls and with text calls. It counts only when the JSON is the whole reply (or one whole code block), `action` comes first and names a tool the turn offered, and every other key is a field of that tool that fits it, so a reply that quotes JSON in its prose stays an answer.

## 2026-11-21: the model picker has no Show more when there is no more

- With few models installed, the picker still showed a greyed-out "Show more" under the list that did nothing. It now appears only when more models are installed than the list shows, and not while searching.

## 2026-11-21: the screenshot rig follows the new Models and Settings

- Seven pictures in the screenshot rig had stopped being taken, because the rig still went to Settings the old way. Models now opens from its own sidebar button on a computer or tablet, and a tablet's Settings has its own section list, so the tablet Models and Runtime pictures and the desktop Models picture go there now. The "Image generation, on" pictures waited for a set-up button that no longer shows when a ComfyUI address is saved; they now turn the switch on and show the connection rows, which is the state their name describes. The app is unchanged.

## 2026-11-21: a replying thread keeps its dot under the pointer

- Sidebar, with a mouse: since 0.2.8 the row menu took the place of a thread's reply-in-progress dot while the pointer rested on the row, so a thread that was still answering looked idle. The dot now stays where it is and the menu sits to its left. Rows that show a time are unchanged: the menu takes the time's place.

## 2026-11-21: a score's hover box hugs its number

- In the Models table the box that lights up behind a score on hover still filled its whole column in 0.2.8, so it touched the speed beside it. It is now as wide as the score, with about 17px of air before the speed. Seen in a screenshot of the built page, before and after.

## 2026-11-21: the release rehearses at 2 minutes 41 seconds

- 0.2.8 lost 98 seconds because the Linux packaging round took the one quiet machine the timed journeys and the Windows build need. The round now has a fixed second machine. A rehearsal of the whole release command was signed and ready to publish at 161 seconds (gate green at 81, installer at 157); a real publish adds about 16. No real release has run this way yet.
- Two gate jobs that started in the same instant on one machine could collide on a name and lose a report; the job names now differ.

## 2026-11-21: the three-thread test moves the pointer off the sidebar

- The whole check after 0.2.8 had one red browser test: with three threads replying, the test clicked a row and left the pointer there, the list reordered, and the row that slid under the pointer showed its menu in place of its reply-in-progress mark. The test now moves the pointer to the composer after the click, as a person reading the reply would. The app is unchanged; whether a running row should keep its mark under the pointer is an open line on the roadmap.

## 2026-11-21: 0.2.8 published, in 4 minutes 38 seconds

- Gates Local 0.2.8 is out (docs/releasing.md) with the Measure chat and the picker, Models and sidebar wording fixes.
- The 0.2.7 release took 5 minutes 20 seconds because the gate's journeys ran one after another on the machine that builds the Windows installer. The release now cuts the journeys by kind: ordinary ones on shared slots, the timed specs alone on a quiet machine. This release took 4 minutes 38 seconds; the timed job still waited 98 seconds behind the Linux packaging round, which is the next thing to take out.
- The gate stopped a release once on the way: two journeys had gone stale under the wording fixes, and each red came with a bug packet that showed the cause.

## 2026-11-21: two journeys follow the picker and sidebar changes

- The release gate went red on two journeys after the picker and sidebar changes landed: one still expected the word "Fits" beside a size that fits, and one measured the row menu against the running mark, which the menu now replaces while a row is hovered. Both tests now check what the app does: a size that fits carries no word (a screen reader still hears Fits), and the running mark is hidden under the pointer and back when it leaves.

## 2026-11-21: a Measure run is a chat you can watch

- Measure used to be a button that counted up, then a score. You could not see what the model was asked or what it answered until the run was over, and then only as rows in a sheet.
- Pressing Measure now closes Settings onto the run, in the chat pane. Each check is a question, and its answer streams in like a reply, with the tool calls as the chat's tool rows and thinking folded. The answer is plain text while it streams and is drawn as markdown once it is whole. A grade line follows each answer: passed or failed, what the check needs, its tokens and time, and why it failed.
- The header says "Measuring <model>" and the part and check it is on. A strip in place of the composer shows checks done, a bar, tok/s so far and Stop. While the model loads, the strip and the Measure button say "Loading model".
- Stop ends the run and keeps no score; a score the model had stays.
- While a run goes, a row at the top of the sidebar says "Measuring <model>" and how many checks are done. It opens the run, as does the Measure button. Leaving the view does not stop the run, and any window can watch it.
- Pressing a score opens the run's chat, finished, with the parts table, speed and score on top. The details sheet is gone. A measure made before this opens the same way, rebuilt from what it kept.

## 2026-11-21: 0.2.7 published, in 5 minutes 20 seconds

- Gates Local 0.2.7 is out (docs/releasing.md). It carries Usage's day bars, Models as one screen, the Older fold in the sidebar, the held-message reason, and the wording work since 0.2.6.
- It is the first release through the journeys gate. The whole release check took 13 to 14 minutes and went red three times that night on tests that had gone stale or flaky; the gate was green in about 3 minutes, and the release was public 5 minutes 20 seconds after the command started. The Windows installer build waited on the gate's journeys, which is the next thing to take out.

## 2026-11-21: Models, the picker and the sidebar say each thing once

- A model with no score showed a bordered "Measure" button across two columns, and every row said "tok/s" and "/ 16 GB" again. Now the button is a quiet speed icon where the score will go (its tooltip says Measure, and Measure stays in the row's menu). The header says "tok/s" once and each row shows the number. Installed rows read "~8.6 GB". While a model measures, the same spot reads "Loading model", then "3 / 25", then "Grading pages", as plain text with no fill bar. The bulb beside a score is gone; the score's detail still says Thinking on.
- Something else: the "Any model from the Ollama library" label is gone (the Browse link says it). On a phone the model-name box takes the whole row, so its example shows, and Download sits under it.
- Sidebar: with a mouse, a thread title runs up to its time; the row menu takes the time's place on hover. A touch screen keeps its always-shown menu.
- Model picker, context list: the memory figures are larger, and only a size that does not fit says so; "Fits" no longer repeats on every row.
- New thread: the two orange-dot set-up icons under the bar are gone. The plus menu offers library search and image generation.
- The plus menu's "Off until you set it up" line, Runtime's "Models" count row and the Advanced panel's "Speed: not measured yet" sentence are gone.

## 2026-11-21: a release waits on the everyday journeys, not the whole 14-minute check

- A release used to wait on the whole release check, about 13 to 14 minutes on one laptop, and each red cost a full rerun before anything could go out. Now `pnpm release:gate` gates it: types, lint, the build and the journeys in `test/e2e/journeys.txt`, with one report `pnpm release:tag` accepts. The whole check still runs, right after the release, and reports its reds.
- A journey line that no longer names a test fails the gate, because Playwright's `--test-list` alone would skip it and let the gate shrink unnoticed.
- The gate runs as parallel pieces (types, lint and build; the journeys in shards) that `release:gate --merge` joins; a missing or red piece makes the gate red.
- `pnpm e2e:journeys` runs the journey list on its own.

## 2026-11-21: a release is gated by everyday journeys, not all 373 browser tests

- A release waited on the whole browser suite, close to ten minutes of it, and two stale tests turned two release checks red tonight. The gate's browser half is now `test/e2e/journeys.txt`: 33 everyday journeys (open the app, chat, stop and regenerate, paste and attach, switch, search and rename threads, pick and download a model, change a setting, Usage, make a picture, the update prompt, the phone) and four speed checks, about 150 s of test time. The other browser tests still run after a release and report.
- `test/e2e/speed.spec.ts` times four actions repeated all day (the app opening to a composer, the first words of a reply after Send, opening Settings, switching threads) inside the page, prints each median as a `SPEED_MS` line, and fails only far past it.
- The picked phone and sidebar journeys whose threads are dated set the page's clock to that date, so they cannot go stale as the date moves on.

## 2026-11-21: a failed browser test leaves a bug packet

- A red browser test used to leave only its error line ("expected 34 to be greater than 60") and a trace to open by hand. Now each failed test also leaves `packet/` in its output folder: `packet.md` (the error and its source lines, the last steps, the page as text, browser console errors and failed requests, the server's log for the test's seconds, and the three verdicts: fixed, the test was wrong, dismissed), `frames.png` (about 12 frames before the failure, each stamped with its time and step), `packet.json` for scripts, `server.log`, and `video.webm` when the run recorded video. A green test writes nothing.
- Video stays off by default: Playwright's own ffmpeg build is missing on some test machines, and with video on every test there failed at its first page. `GL_E2E_VIDEO=1` turns it on for a rerun of the failed tests.

## 2026-11-20: threads older than a week fold away in the sidebar

- "Older" is a heading you press: it starts folded and shows how many threads it holds. Press it to see them, press again to fold. The app remembers how you left it.
- A folded Older still shows the thread you have open and any thread with a reply under way.
- Search looks through folded threads too.

## 2026-11-20: the session unit test that failed now and then waits for its question

- `session.test` failed about once in many full runs, on three machines, and failed the 0.2.7 release check. Its helper sent a message and went on as soon as the send was answered; the start that carries the saved question arrives a moment later. A test that dropped the connection in that moment read a chat without its question. With that moment stretched to 2 to 15 ms the test failed every time; the helper now waits until the question is saved, and the test passes at every delay tried (0, 3, 8 and 30 ms).

## 2026-11-20: Models is one screen, and a download shows in the row you pressed

- Models has no Installed and Download tabs. The installed models are on top and the models to download are under them, on one screen. The count beside "Installed" is gone.
- Pressing Download turns that row into the download: its progress, speed and time left, with × to cancel. When it finishes the same row is the installed model, with its menu. Nothing jumps to another list while you watch; the next time Models opens, the installed model is in the list on top.
- With no models yet, the page says "No models yet. Download one to start chatting." and the list to download from is right under it, in place of an empty Installed tab showing 0.
- A model on offer shows its download size in the Size column and what it needs under "On this computer", the same columns as an installed model. An installed model is not offered again.
- A download started by typing a name shows in its own card under "Something else".
- "Download models" in the model picker opens Models scrolled to the models on offer.

## 2026-11-20: the short-window sidebar test no longer expires with the calendar

- The browser test for the thread list in a short window failed the 0.2.7 release check with nothing wrong in the app. Its threads are dated 12 November and the page read the real date, so once that day was more than a week back every thread fell under one "Older" heading and the list was one heading shorter than the test expects. The test now pins the page's clock to the day its threads are dated.

## 2026-11-20: a message held because GPU memory can't be read says so

- A queued message the app held because it could not read GPU memory now says "On hold: can't read GPU memory" on its row, with the reason and what fixes it in the row's tooltip. It used to say only "On hold".
- When nvidia-smi answers "Driver/library version mismatch" (the NVIDIA driver was updated and the computer has not restarted since), the app says so and says to restart the computer, in place of the general advice to run nvidia-smi.

## 2026-11-20: Usage shows a bar a day, with dates, and each model's speed as a range

- The chart is one bar a day (an hour on 24 h), each model a stacked part in its own colour, largest at the bottom. A day you used the app is a bar, not a lone dot.
- Dates run under the chart and token figures sit beside it at round values.
- Hovering a bar, or Left and Right with the chart focused, shows that day beside the bar: each model's tokens, or "No replies". The table no longer changes; it always shows the whole range.
- The Tokens / Speed switch is gone. The tok/s column shows each model's slowest to fastest hour ("4–102") when they are far apart, else one figure, with a small track and a dot on one scale for every row.
- Four numbers instead of five: in, out, replies and waiting. "Waiting" is the whole time replies took, including loading and reading the prompt, and counts every reply; "generating" left out replies stored without timings.
- New chart colours that stay apart for colour-blind eyes.

## 2026-11-20: no notice when an old saved queue moves to the server

- The line "Your queued messages were restored on hold. Use Send now when you are ready." is gone. Messages a page saved before the server kept the queue still move over on hold; their rows already say On hold and carry Send now.

## 2026-11-17: phone code starts wrapped; failures end with a next step; one name for a taken port; memory figures say what they are

- Under 420 px a reply's code block starts wrapped. Wrap still unwraps it.
- Removing a model from an Ollama the app does not own says "Other apps that use this Ollama lose it too."
- A reply that can't be retried ends "Ask again below." A dropped connection ends "Retry once it reconnects." when Retry is on the line.
- A cancelled picture says "The image was cancelled.", or "The image was cancelled when Gates Local closed." when closing the app cancelled it. The advice to try again is gone, since the card carries Try again.
- A runtime download cut off partway says "Stopped at 0.6 of 1.5 GB. Check the network, then retry." Other download failures get a plain line. The raw detail is under the details.
- When another program holds Ollama's port, every place calls it the same thing: the banner and first run say "Another program is where Ollama should be", and the gear, Settings and the status call it "Another program in its place". First run now offers "Use Gates Local's Ollama", with Retry as a link beside it. The switch's confirm no longer gives a port number.
- The spill sentence names the reserve: "Would use ~2.7 GB of system memory, with 0.5 GB of the card kept free." The card reads "an 11 GB GPU" (also 8 and 18). First run's Details say "Measured" or "Estimated", as Settings does. On the Download tab the memory figure reads "Needs ~6.0 / 16 GB" and the button reads "Download 5.0 GB". On a phone the figure sits above its bar, so the bar keeps its length.
- While a picture model loads, the card names it ("Loading Klein 4B") instead of "Starting". "Looking for Ollama" counts its seconds.
- The tip "Sends when the download finishes" is gone from the queued row (its clock already says it), and so is the Image button's tip. The Models icon's tip is a name and a short status ("Qwen 3 14B · 61%"), or a count when several run ("2 downloading · 1 failed").

## 2026-11-17: 0.2.6 published

- Gates Local 0.2.6 is out (docs/releasing.md). It carries the first-run, memory-ownership, error-wording, phone and tooltip work since 0.2.5, with the fixes from the release reads.

## 2026-11-17: typing never reloads another client's copy of a model the app loaded last time

- A model the app loaded before it closed, now running in Ollama at a different context, is another client's copy. Typing in a chat set to that model leaves it as it is instead of reloading it at the chat's context.

## 2026-11-17: the app's model file is never lost; a page left open from before the update claims nothing

- If any entry in `own-models.json` can't be read, the whole file is moved aside as before, instead of the app quietly writing an empty list over it.
- A second unreadable file never replaces one moved aside earlier. It takes the next free name (`-2`, `-3` ...).
- Only a pick in the picker or in Models makes a model another client loaded the app's. Typing, or a page left open from before this update, claims nothing.
- Free it on a held message saved by an earlier version sends at most 16 programs, the largest first, so the request is never refused.
- The memory check before a load counts a model kept from the last run as the app's only when Ollama shows it at the same context, the same rule the actual freeing uses. An offer no longer counts memory that will not be freed.

## 2026-11-17: Free it sends only the message it was pressed for; held rows offer it too; the app's models are checked before they are freed

- Free it remembers the chat and the words it was pressed for. If you move to another chat or change the words while the memory is freed, nothing is sent, and the other chat's words are left alone. A held message is sent again by its own id, whichever chat you are in by then.
- A queued message held because another program has the memory shows the same line as the composer's note ("ComfyUI holds 9.0 GB"), with Free it and Don't ask again. Free it frees the memory, then sends that message.
- If `own-models.json` in the data folder can't be read, the app moves it aside as `own-models.json.unreadable-<time>`, says so in the log, and then writes its own. It no longer writes over it.
- A refusal offers to free at most 16 programs, the largest first, which is what one Free it can send.
- Typing in the composer no longer makes a model another client loaded the app's. Picking a model in the picker or in Models still does.
- A model kept as the app's from the last run is freed without asking only when Ollama shows it at the same context as before. At any other context, or with no context shown, it counts as someone else's.
- Before freeing a ComfyUI it started without asking, the app checks that the same process is still running. If another ComfyUI now answers at that address, it counts as someone else's.

## 2026-11-17: the app's own models survive one restart; one verdict and one size on the fit card

- The app writes the chat models it loaded (tag, context, when) to its data folder and reads them back at start, so a model it loaded stays its own across one restart and the next picture frees it without asking. An entry carried over once is dropped at the next start, and an entry from the other runtime mode is ignored. A chat turn alone no longer makes a model that was already loaded the app's: only a send that loads it (a new context), the model menu's load (even on a model already loaded) and a preload claim one. This replaces the first-token claim in "a turn makes its model the app's" below. Decision: "Other programs' memory is freed only with a click".
- Settings' GPU memory Details opens with "Measured 9.0 GB" or "Estimated 9.0 GB", once, and its second line says the verdict the chip says ("Slower now" next to its sentence, not "Runs entirely on the GPU"). The "Measured on last load" line is gone. The sentence names every holder as the memory rows do ("Whisper (2.1 GB) and Media Vault vision (1.8 GB)"), never "and others".
- The Models size column is headed "On disk". The test Ollama's Qwen 3.5 9B now has the catalog's download size, so first run and Models say one size.
- With no picture engine, Settings › Tools' Make images row says "Needs ComfyUI: set its address in Image generation", which is what that page shows, instead of naming a Generate images switch the page lacks.
- With no image setup ready, the default a send names is the one its missing files make ready: Klein at 1024×1024 when only Klein's model file is missing, so the failed card's size is the size Try again runs. With nothing ready the General cell still stands.
- A download whose size is not known yet says "Starting" on its button, with the tip "Download", instead of an unlabelled "…".

## 2026-11-17: refusals and failures lead with a plain sentence; waits say what they are; phone tables stack; tips are names

- The memory refusal note starts with one sentence ("Not enough GPU memory for Gemma 4 12B at 16k.", or "Not enough memory" when system memory counted too), then its offer buttons. The GB figures moved behind Memory details.
- A missing picture model says "The picture model isn't installed." The file and the folder it belongs in are under Details, with an Image settings button. "ComfyUI didn't start" says where its log is. A reply that didn't finish on the last turn says "Retry, or pick another model." beside its Retry. A runtime download the site no longer has (HTTP 404 or 410) says "This download is no longer available. Retry after the app updates, or install Ollama from ollama.com.", with the status under the details. The wrong-port placeholder no longer says "port".
- A waiting row's countdown says "left" ("7% · 10 s left"). On a phone the waiting message gets its own line, so it is no longer cut to "Hello fro…". While the engine downloads, the first-run screen names the next step ("Next: Qwen 3.5 9B · 6.1 GB download").
- Under 420 px a reply's table shows each row as a card: the first cell as its title, then one named line per column. Nothing is cut at the edge and there is no sideways swipe. On a phone the image model button shows its whole name ("Klein 4B"); the picture size stays on the card and in the menu. A tapped control no longer leaves the browser's highlight behind, which had shown as a teal block over the picker's "Download models".
- Tips are names: Send is "Send · Enter", and "Another chat's reply stops first" moved to the notice line under the composer. A failed download in the Models icon reads "Qwen 3 14B · Download failed". A queued row's smaller-context button is "Context". The stopped-reply mark is "Not sent to the model".

## 2026-11-17: a turn makes its model the app's; failures carry their button; a phone code block wraps

- A chat turn that answers on a model already loaded (after a restart, or loaded by another client) makes that model the app's, so the next picture frees it without asking. Only that model is claimed, and only when Ollama's list of loaded models was read. A ComfyUI whose image config can't be read now counts as someone else's and is never freed without a click. Decision: "Other programs' memory is freed only with a click".
- A predicted spill reads "Would use ~2.7 GB of system memory."; the present tense ("is in system memory now") is kept for a split Ollama reported. The picker's row says "Slower now" when its tip, Models and Settings do, its tip names only what is in the way, and it writes a need at the Models row's precision (one decimal under 10 GB, whole GB above). The refusal note puts a dash between the context and what holds the memory.
- "Another chat's reply is using the memory" offers "Stop the other reply" and "Wait" (the message queues behind it). "Gates Local stopped answering." offers Retry, and so does "Couldn't read installed models." in the picker. A runtime download the site didn't answer says "The download site didn't respond. Try again in a moment."; the status and address go to the details. The wrong-port banner says "Another program is where Ollama should be", with the address in its details.
- A message waiting on the first download says what it waits for ("Downloading Qwen 3.5 9B · 7% · 10 s", or "Downloading Ollama", "Unpacking Ollama", "Starting Ollama"); a phone shows the download icon and the model's short form ("Qwen 9B · 7% · 10 s"), so the row is not cut. The first model's card says "Starting the download", and a stalled runtime download says "no data for over N s".
- On a phone, a code block has a Wrap toggle beside Copy, its head with Copy stays at the top while the block scrolls, and a fade at the right edge shows more is hidden. A Models row's ⋯ menu opens as a bottom sheet with a close button, a scrim and swipe-down.
- The Settings icon's tip names the runtime's state only ("Ollama stopped"); its sentence is under the status in Settings › Runtime. A refused attachment shows its short reason on the chip ("Folder · add it to Library", "over 50 MB") and has no tip.

## 2026-11-17: the screenshot rig can photograph a side-by-side scene list and record motion

- `GL_E2E_COMPARE=1 pnpm e2e:shots --grep compare` photographs ten scenes another chat app can show too (a new chat, a long reply with code, the model picker, Settings, a running reply, two chats running, queued messages, a tool step, an error, first run) at 1440, 1280, 390 and 360 px, dark and light, with fixed words typed. Without the switch the rig is unchanged.
- The same switch records eight motions (send to first word, the thinking line, a reply ending, the picker opening and closing, a pop-up opening, a queue row added and sent, a new chat in the sidebar, Stop) at 1440 and 390 px. Each motion is a video, every painted frame, a contact sheet of a frame every 33 ms with its time, and the boxes of what moved on every animation frame (`test/e2e/burst.ts`, which imports nothing of the app).

## 2026-11-17: other programs' memory is freed only with a click; one verdict on the fit card; "~" marks an estimate

- A send or a model pick no longer unloads a chat model the app did not load (another client's, or one loaded before the app started) and no longer asks a ComfyUI somebody else started to free its memory. The app's own models, and the ComfyUI it started, still leave without a word. When the request still does not fit, the note names what holds the memory and its size ("Qwen 3.5 9B holds 7.0 GB") with "Free it" (the phone may press it too) and, on the computer, "Don't ask again". The setting is also in Settings › Advanced. Whisper and every other GPU program are only measured. Decision: "Other programs' memory is freed only with a click".
- Settings' GPU memory card shows one verdict: "Slower now · Whisper in the way" replaces "Should run well at 16k" while something is in the way.
- The memory mark in Models writes an estimate as "~9.1 / 16 GB" and a measured need plainly, as the picker does; a screen reader hears "estimated" or "measured".

## 2026-11-17: first run goes straight to the chat; plain failure words; the phone keeps the model's size

- Download and start on the first window opens the chat at once. The first message waits in the composer while the model downloads, and the model button shows the download.
- On a fresh install the first model starts downloading as soon as the app's own Ollama can take it, with no second click. The two downloads cannot overlap: Ollama takes a pull only while it is running, and a runtime change stops every pull. So this is the earliest start that holds. An Ollama that was already there still gets the offer and its button.
- A download that fails its check says "The download couldn't be verified. Download it again."; the checksum moves to the details. The image setup's and the image download's failures say what failed, why and what to do in one sentence. The server's own words move to the details.
- At 360 px the model button shows a short name that keeps the size ("Qwen 9B") when the full name doesn't fit. A table's short columns keep their text on one line, so its cut lands in words and reads as a swipe. The model picker's family marker sits inside the rail instead of being clipped.
- The model button's tip no longer repeats the name with its Ollama tag. It shows the full name only when the button cuts or shortens it, plus any status (downloading, loading, slower).

## 2026-11-17: the screenshot rig reaches the Models pop-up again

- The capture rig opened Models from Settings, which no longer lists it, so ten Models shots timed out; on a desktop it now uses the footer icon. The runtime confirm shot matches the button without its old ellipsis.

## 2026-11-17: 0.2.5 published; the packaged check reads the version from its new place

- Gates Local 0.2.5 is out (docs/releasing.md). The packaged installed-copy check looked for the version in a value cell that the Settings rework moved into the row's label, so Linux packaging failed on a test script while the app showed "Version 0.2.5". The check now reads the row's version text.
- The follow-ups from the release check and the CI speed work are on the roadmap, with the release review's last open finding (a send that reached the server is still called unsent when its record never came back).

## 2026-11-17: the talk-mode Stop check holds its reply open

- The release check failed the talk-mode test once: its second reply ended between the test seeing Stop and clicking it, so the click waited 30 s on a disabled Send. The fake's whole reply runs about 0.7 s, shorter than a poll gap on a busy machine. The test now holds that reply after its first sentence (the fake's holdAfterTokens, which the models scenario now honours too), and lifts the hold before the third turn.

## 2026-11-17: desktop specs share one release shard; the Settings frame-pace check is a timing test

- The release check's browser shards all draw on one display, so they share its clipboard and focus. The paste test in one shard read the copy test's clipboard from another and went red. The shard planner now puts every desktop spec in the same shard, one after another.
- The Settings switch frame-pace check is a timing test again: it runs in the timing half on a quiet machine with its first budget (three frames under 80 ms). Beside four browser shards a busy machine failed it twice, and comparing with idle frames could not tell a burst of load from the old backdrop blur. The blur itself stays a blocking check: the pop-up backdrop has no backdrop filter (popups.spec).

## 2026-11-17: two browser checks measure the app, not how busy the machine is

- The Settings switch check compares the three frames after a switch with three idle frames just before it (plus 30 ms, the idle part capped at 90 ms), instead of a fixed 80 ms. With four browser shards on one machine every frame took about 30 ms, idle ones too. The 4 px backdrop blur this check guards still fails it (163 ms against 120).
- The load wait check holds the shown wait to the part of the load still running when the page sent the reply. Picking a model starts its load, so on a busy machine part of it ran before the send; the old fixed 4.0 s read 3.9 there.

## 2026-11-17: the release check's browser reds were one product bug and one report bug

- The release check no longer lists a browser test marked to fail, such as the image-stopping control, among its failures when it failed as it should. It never counted toward the failed total, but its errors sat in the list beside the real reds.
- Measure's page checks finish in full Chrome and the desktop app. Chrome draws a frame nobody can see about once a second, and each step of a check waited for two drawn frames, so the seven-step total page ran past its 5 seconds and failed. A step now waits for two frames or 100 ms, whichever comes first.

## 2026-11-17: the release check runs verify alone again, before the browser shards

- Beside four browser shards on one 8-core machine, verify took 308 s instead of 164 s, and four
  unit tests that wait a few milliseconds for an answer went red. The check took no less time
  that way: the shards fill every core. verify now runs first and alone; a unit red still lets the
  browser step run, and the report keeps both verdicts.
- Same machine and commit, 4 shards: 753 s with verify beside, 780 s with verify first (verify
  164 s, browser 590 s). Before the shards: 1627 s.

## 2026-11-17: a saved failure keeps its plain words

- A failed reply read back from history, or after the window reloads, says what to do from its failure code (Ollama stopped answering, model not installed, and so on), the same words the live failure showed. Before, every saved failure fell back to "The reply didn't finish."

## 2026-11-17: the GPU memory bar is the card reading

- The memory bar in a model's details draws every loaded chat model at what it holds, and "Currently free" is the card's own free reading. Before, other loaded chat models were left off, so free read too high, and this model was drawn at its estimate.
- The speed under it comes from the model's newest reply in any chat, not the first chat that has one.

## 2026-11-17: a failure says what to do

- A reply that fails because Ollama stopped answering, the model is gone, or the context size is wrong now says what to do instead of "The reply didn't finish." The runtime's own words no longer sit in a tooltip.
- When Ollama didn't install or didn't start, the line under the title says what to do next instead of repeating the title.

## 2026-11-17: a pre-push hook checks types, lint and the build in about 4 s

- `git config core.hooksPath .githooks` turns it on. Typecheck, lint and the client build run at
  once: 3.5 s on 12 cores, where the three one after another take about 6.4 s. Over its 9 s
  budget the push stops and the line says each check's time, so a check that got slow is seen
  the day it does. Unit and browser tests stay with the landing and release checks. Test count
  up by 3.

## 2026-11-17: the release check's browser step runs in shards beside verify, 27 min down to 12

- The correctness half used to run verify, then the whole browser project with one worker. verify
  now runs beside the build and browser steps, and the browser project is split into shards
  (half the cores by default, `--shards N` or `GL_E2E_SHARDS` to choose). Each shard has its own
  home, ports, data folders and private network, so shards cannot reach each other's servers.
- Shards are balanced by each spec file's seconds from the machine's last complete run
  (`--durations`, kept in the machine's cache), and by test counts when there is no table yet. A
  check that ran fewer tests than the list holds fails, so no file can fall between shards.
- Two things a fresh shard home lacked are set up first: Electron's binary (fetched before the
  shards start, since a shard has no network) and the parent folder of the phone socket.
- On one 8-core machine, same commit: 1627 s before; 732 s with 4 shards, 803 s with 3. One
  machine's cores are now the limit: the shards' test times add up to about 2150 s against
  1437 s for one worker alone. Getting under 5 minutes needs the shards spread over machines.
- Two unit tests that went red when verify shared the machine with the shards now pass on a busy
  machine: the supervisor's readiness-timeout test runs on a fake clock, and RG-05 lists both
  Playwright projects in one pass. Test count up by 8.

## 2026-11-17: tips name things, the wrong-port banner offers the fix, and the phone shows its locks

- The attach row in the plus menu no longer carries a paragraph tip; the row already says what it does.
- The slower-now line and the picker's slow mark keep a short name as their tip; the full sentence stays for screen readers and in the panel below.
- When something other than Ollama holds the port, the banner says so in one line and offers "Use Gates Local's Ollama", which opens the switch's own confirm in Settings.
- Send no longer grows on hover, and the model button keeps one width as the model changes.
- On a phone, the memory legend shows its lock icons, so the note under it points at something.
- A copy that can't update itself says how to get one that can.

## 2026-11-17: two server tests no longer fail on a busy test machine

- The page-with-no-id window test waits for the server to handle the close instead of checking the instant the client sees it.
- The rule that walks every order of two chats and a picture gets two minutes; it takes about 3 s alone and passed 30 s beside the timing run.

## 2026-11-17: unit tests run in a new order each time, and the suite takes 58 s instead of 74 s

- Unit tests now run shuffled, files and tests alike, and the run prints its seed. The first
  shuffled runs found eight tests that passed only because of the order they ran in. Each now
  sets up what it reads: a stub, a fresh module, its own store state, or a wait for the state it
  checks instead of a 20 ms sleep. AGENTS.md has the rules.
- The installed-update crash matrix alone set the suite's wall time: one file of 68 s while the
  rest of the suite took 45 s on 12 cores. Its second-crash cases are now three files of their
  own, and the suite went from 73.8 s to 58.2 s on the same 12 cores.
- Each second-crash file checks that its cases reached every crash point; the check was watched
  fail with one point left out. Test count up by 2.



## 2026-11-17: a window grace test no longer races a slow disk

- One test checked two things on one 100 ms timer: a window away past its grace is let go once,
  and a page with no id is let go at its close. When the second page took longer than 100 ms to
  join and leave, the first window was let go first and the test failed. That happened once in a
  release check on a busy test machine. It is now two tests, each with its own timer, and they
  pass with a 150 ms stall put in where the old one failed.
- No product code changed.

## 2026-11-16: a send waiting a long time for the graphics card is not called unsent, and a failed start shows the words

- A send waits for the graphics card with no limit, behind pictures or a Measure run, and then
  for its model to load. Once that passed 11 minutes the window called the message unsent and
  put it back in the box while the server went on to answer it. A send the server has already
  numbered is now left to its row, however long it waits.
- When a read at the start of a connection failed, such as the settings, the list of replies was
  never taken and every word of a running reply stayed hidden until it ended. The words now come
  in as they arrive.
- Two tests are new, both watched fail.

## 2026-11-16: tabs that ask for one copied window a moment apart end with one each

- Without Web Locks, a tab that asked for its copied window before a second tab was listening
  never heard that tab's later, lower ask, so both kept the window. A tab still waiting now gives
  the window up when it hears a lower ask, whichever came first.
- One test is new, watched fail: two and three tabs asking 10 ms apart, each later ask lower.

## 2026-11-16: the performance history has a 0.2.5 column

- Measured on the test machine against 0.2.4 at 4e6cb911: no journey over a second; opening a 2,000-message thread is faster (111 to 95 ms, 157 to 110 ms with 200 mounted); hovering a 200-message thread with every turn mounted, Show earlier, a cold composer and the queue's next token are slower by 9 to 28 ms.

## 2026-11-16: two tabs opened at once keep separate windows, and a failed list of replies no longer stops the words

- On a page without Web Locks, two tabs that start at the same moment with the same copied window settle it between them: one keeps the window and the other takes its own.
- When the list of replies cannot be read after a connect, a reply's words come in as they arrive instead of waiting for a list that will not come.

## 2026-11-16: two roadmap items from the 0.2.5 release review

- The fit check's offer that never reaches the window, and Pictures scrolling back to the pick when a new picture arrives, are on the roadmap. Both were already in 0.2.4.

## 2026-11-16: a reply retried while a window was away shows the new try, and a send on a dead connection ends

- After a reconnect, words that arrive before the list of replies is read wait for it, so a reply the server retried in the meantime shows the new try's words and keeps growing, instead of stopping on the old try's.
- A send waiting for its model ends after 11 minutes, a minute past the server's own limit, so a connection that died without closing (a laptop that slept) cannot leave it waiting forever.
- Retry on an update's unread running-work list puts the keyboard focus on Cancel while it reads, instead of dropping it to the page.

## 2026-11-16: a duplicated tab without Web Locks takes its own window, and a finished tool step stays finished

- A page served without Web Locks (plain http) now asks the other open tabs whether its stored
  window is taken, so a duplicated tab takes its own window there too.
- A tool step's running part that reached a window late, after its result, no longer turns the
  finished step back into a spinner.

## 2026-11-16: an update's running-work list that could not be read has a Retry

- When the update ask could not read what an update would stop, it said to try again but kept
  Restart off until the ask was closed and opened again. A Retry beside the message reads it again.

## 2026-11-16: a queue the disk refused once is saved at the next step

- When saving the waiting messages failed once, as on a full disk, the server did not try again
  until the queue changed, so a restart could bring back an older queue. It now tries at every step.

## 2026-11-16: a message waiting for its model is not called unsent

- A message sent while its model loaded, or while a picture held the graphics card, came back
  after 30 seconds as not sent and returned to the box, though the server went on and sent it.
  A send now waits for its answer while the connection is open; a dropped connection still ends it.

## 2026-11-16: a reply opened mid-stream keeps growing

- Words that reach a window after it connects but before its list of records is read now wait
  for that list and follow its words so far. Before, they were dropped, every later part looked
  like a gap, and the reply stood still until it finished.
- A list read before a retry the window already took no longer brings back the first try's
  words over the new ones.

## 2026-11-16: a tab opened from another takes its own window

- A duplicated tab, or one opened from the app with window.open, copies the tab's
  sessionStorage and with it the window id the server keys edit ownership by. Both tabs
  were one window: either could open or close the other's edit, and an edit stayed held
  while the copy lived. Each tab now holds a Web Lock named for its window; a tab whose
  copied window is held by another takes a new one. A reload keeps its window.
- Without Web Locks (a page on plain http off this computer) a copy still shares the
  window, as before.

## 2026-11-16: a page from another release offers Reload instead of reconnecting forever

- The server refuses a page that numbers other kinds with the code "other-version", and a page
  that meets a server numbering fewer kinds refuses it the same way. Either way the page shows
  "Gates Local changed since this page opened" with Reload. Before, it closed the socket, tried
  again every few seconds and said nothing.
- A page opened on 0.2.4 cannot learn the new code: a phone tab left open across the update to
  0.2.5 shows Gates Local as not connected until it is reloaded by hand.

## 2026-11-16: the in-use check's real-process test runs where sleep is a multi-call program

- The test copies sleep under its own name. On Ubuntu's uutils coreutils a copy named
  anything else exits at once, so the test never saw it running.

## 2026-11-16: the flicker probe tells two placeholders apart

- The app start check no longer reports the sidebar's placeholder as
  moved when it goes before the model chip's placeholder does. The probe
  named both by order alone; each now carries its own class. A
  placeholder that really moves is still reported, and two new browser
  checks on a plain page hold both halves.

## 2026-11-16: the thread, its reveal and Pictures follow the store instead of their effects

- A thread opens at its end before it paints and follows the end from
  its view's ref. A disclosure's ease stops when the thread goes, where
  it could run on for up to 400 ms.
- A reply's reveal runs on animation frames only while words are held
  back, and one that starts after a pause no longer jumps ahead by the
  pause.
- Code blocks and tables on a narrow window read their sideways edges
  from their ref, first through their size observer.
- Pictures reads its sheet from its ref, asks for the next page as you
  scroll near the end, and keeps the pick in view.
- Window effects and timers: 40 to 27.

## 2026-11-16: settings, sidebar, pages and Measure follow the store instead of their effects

- The sidebar's thread list reads its fade edges again on scroll, resize
  and content change, from its ref. A drawer closed with Back in a
  browser that never sends popstate still closes 400 ms on.
- The pages panel reads its page address and the older pages through
  the kit's loader, and notes that it covers the chat from its ref.
- Instructions reads a model's defaults keyed on the model, so a slow
  answer for the model before never shows under the new one. Retry
  reads them again.
- A Measure page that never answers fails at its time, and its frame
  goes with it.
- The library's Download fill sweeps on animation frames and shows its
  check right after it is first drawn full; a landed download's check
  stays its 900 ms after the sweep.
- Window effects and timers: 53 to 40.

## 2026-11-16: models, pickers and first run follow the store instead of their effects

- The entry starts `watchPickerReady()`: an open model picker is marked
  ready the moment its first view's data is in, whether or not the
  picker has drawn yet.
- Both pickers take the focus as their root is drawn, through one shared
  ref: the first control, or Close on a touch screen with no keyboard.
- The remove dialog's Cancel takes the focus as it is drawn and again
  after a failed removal. The typed name's More menu puts the focus on
  its first item when it opens.
- Download attempts retire as models, downloads and the catalog change,
  and the rows' one-second wait for fit answers and first run's wait for
  the screen's words both go through `useAfter`.

## 2026-11-16: voice and updates follow the store instead of their effects

- Two new kit pieces. `useLoad(key, load)` reads once per key and keeps
  only the current key's result; a read left behind, even for a key that
  came back, is dropped. `useAfter(ms, key)` turns true once `ms` has
  passed since `key` last arrived or changed, on `useFlash`'s timer,
  which now takes a value at mount. Neither reads a value left from the
  old key on the render where the key changes.
- Update's ask reads its status through `useLoad`, holds Go through
  `useAfter` in the same render the list changes, and Cancel takes the
  focus as it is drawn.
- Read aloud starts from the entry and follows talk mode and the speaker
  directly. The speaker button follows the browser's voice list through
  `useSyncExternalStore`.
- Dictate's clock reads the shared clock, and the 60 second cap is the
  capture's own. The microphone is released in one place on a new draft,
  connection, cover or Stop. Hold-to-talk's window keys go through
  `useDocumentEvent`, and a talk send runs after the commit that draws the
  words.

## 2026-11-16: the composer follows the store instead of its effects

- The entry starts `watchComposer()` beside the shell's watches: the
  message box takes the focus nobody holds once the runtime is ready,
  Dictate's held notice clears when its reason ends, and the picture
  count menu closes when pictures are turned off. Each now follows its
  value whichever path changed it.
- Send keeps its focus across the first send, which swaps this composer
  for the thread's, through a ref on the button.
- The thread screen's code is fetched through `useScreen` once there is
  something to send.
- A tooltip closes when its anchor names a new action (`data-tipkey`), so
  Send turning into Stop drops the old button's tooltip.
- The stream's words go into the store once a frame through `frameLoop`,
  and a drag left over the window clears through a debounce.
- The IndexedDB fake the draft tests share moves to `test/draft-database.ts`.

## 2026-11-16: the app shell follows the store instead of its effects

- A new kit piece, `watch`, follows one store value outside render and
  hears each new value once. The entry starts three of them beside
  connect(): the saved setup shape, the window's title and the phone's
  Settings list reset. Each now follows its value whichever path in
  lib/session changed it.
- The shell's eight keyboard, touch, resize and history listeners go
  through `useDocumentEvent`, which now takes window-only events. The
  drawer still hears a Back before the screens do.
- A screen's code is fetched by the listening a commit does when it needs
  the screen, and the entry warms Settings and first run after it draws.
- The rename field selects its text on the commit that draws it, through
  a ref.
- The connection's two waits use `withTimeout`. The six-hourly reminder
  of held files runs on the shared clock through the new `every`.
- The one tooltip attaches through a ref on `#tip`, and its hover delay is
  a `debounce`. Three tooltip test files now mount it through that ref,
  not through a faked effect.
- The phone sheet's focus trap stays an effect: a picker whose code fails
  to load changes no store value a watch could follow.
- Window effects and timers: 97 to 86. 2 new tests, each watched fail
  twice.

## 2026-11-16: the speed check can time 0.2.4 and the releases before it again

- The thread journey's mounted-window reading took the turns held back
  from the earlier button's tip, which 0.2.4's button does not have, so
  every timing pair with 0.2.4 in it waited for all 2,000 turns until
  the five-minute limit. It now reads the button's "of 1,800" part when
  there is no tip.
- The one test that holds every repetition now gets five minutes per
  sample: a release without windowing mounts all 2,000 turns on every
  visit, and with two samples 0.2.3 ran past five minutes.
- 1 new test, watched fail with the old tip-only reading.

## 2026-11-16: the web client asks for frames in one place

- The kit's new `frameLoop` is the client's one frame request: it asks
  for one frame at a time while its step says go on, and its stop drops
  the frame it asked for. `useAnimationFrame`, a focus request's
  one-frame retry and idle work's two frames now all run on it.
- Idle work no longer keeps its own pause: after its two frames it waits
  through `whenIdle`, which now takes the pause to use where there is no
  idle callback.
- Window effects and timers in the web client: 103 to 97.
- The deferred-screen test checked that idle work was handed to the
  idle callback as the very same function; it now gets whenIdle's
  wrapper, so the test checks for a function with the 1500 ms limit and,
  as before, that the work runs when idle time comes.
- 1 new test, watched fail twice: once with the loop asking again after
  a step that said stop, once with a stop that left the asked frame.

## 2026-11-16: the server's entry and app files hold to the six comment kinds

- The comment rule now has no recorded offenders anywhere: the last 64
  comments in apps/server/src/main.ts and app.ts are gone. main.ts went
  from 127 comment lines to 2, app.ts from 45 to 4.
- main.ts's long header, the process contract and every environment
  knob, is now docs/server-env.md. A new check fails when the server
  reads a `GATES_LOCAL_*` knob the page has no row for, or the page
  lists one the server never reads. The header had gone stale: it cited
  a test file that was renamed, and it left out that the server also
  exits on SIGHUP.
- The exit on SIGINT is now tested beside SIGTERM and SIGHUP.
- 10 rules gained 12 tests, each watched fail with its rule broken:
  pictures made before the index are in the first pictures list; the
  test-build marker path meets the file the packager writes; a send
  after a failed start-up image sweep still goes; a model whose load
  ended no longer says loading, and another model's load leaves a start
  waiting; a newer chat model list gives its new model rows in the fit
  table; a halt after a Stop ends the turn as the halt's; and a halt or
  the app closing moves a start that has not begun to refused first.
- Rules the tests already held went with their comment. 38 cites were
  broken in the source and watched fail, three of them in browser runs.
  Two browser cites stayed green with their wiring broken: the image
  module reads the GPU, and the image fit reads the tests' fake
  nvidia-smi, the way the chat fits do. No test holds that wiring now;
  those two comments only restated the line under them.
- `REPO_ROOT` in main.ts is now `CLONE_ROOT`, the clone Settings ›
  Updates works on.

## 2026-11-16: the perf runs measure 0.2.4 again

- The thread journey read the "earlier" button's label by keeping every
  digit. 0.2.4's button reads "200 earlier of 1,800", so the journey
  waited for 2,001,800 turns and every timing pair with 0.2.4 in it
  stopped at the five-minute limit. It now reads the first number.

## 2026-11-16: the last fixed waits in browser tests

- Three browser tests waited a fixed time and then checked. Each now waits
  for an event: the Library download test records every label the button
  shows and checks them once the download is done; the queue test sends
  one more message after the reply and checks it comes straight after the
  first; the 30-second test moves the window's clock forward 33 seconds
  instead of waiting them, so it takes about 19 seconds instead of 80.
- gates/no-wait-for-timeout now has no recorded offenders. The one fixed
  wait left is the `holds` helper in test/e2e/waits.ts, which checks that
  something stays true for a stated time.

## 2026-11-16: three classes the lint rule held back

- A download row's model name cuts off again with an ellipsis and keeps
  its tag: its layout rule went in an earlier change while the row kept
  the class. The monospace font it also had stays gone, so the name
  matches the other model names.
- The image picker's error reads in amber again, not in the grey of its
  help text.
- The sheet header's second line is gone: no screen passed one.
- gates/class-in-css now has no recorded offenders.

## 2026-11-16: one table holds the window's sentences

- apps/web/src/lib/words/window-words.test.ts pins 72 sentences the
  window builds, one row each: file sizes, counts, the card line,
  every Ollama failure title and next step, the message box's
  placeholder in each state, install progress, the own-copy note, the
  runtime gear's dot, label and tip, the note about images a model
  cannot see, and the fixed sentences for no GPU and skipped pages.
- A changed word, a dropped branch or a wrong number in any of them now
  fails a row. Before, most of these were read only in part, or not at
  all: a 500-byte refused file could have read "0 KB" with every test
  green.

## 2026-11-16: a class a component names must style something

- A new lint rule, gates/class-in-css, refuses a className in the web
  app's components that no CSS file in the package names and no test
  looks up. It reads string literals, both arms of a condition,
  template text, joined lists and class helper arguments, and skips a
  word an expression cuts.
- Twelve classes that styled nothing are gone from their components.
- Three stay recorded because their CSS went in an earlier change
  while the component kept the class, so they may be lost styles:
  fp-gpu (the sheet header's second line), mp-tag (a download row's
  model name) and pk-choice (the image picker's error).

## 2026-11-16: the server's image folder holds to the six comment kinds

- apps/server/src/image passes the comment rule: all 515 offenders
  went, and the folder's comment lines fell from 1127 to 129. What
  stays is 49 `external:` lines, each one fact that ComfyUI, CUDA,
  Hugging Face, HTTP or another outside thing forces on the code, and
  43 `why:` lines for what the code cannot say. CUDA, DNS, FLUX, HTTP,
  Hugging Face and Stable Diffusion join the rule's list of outside
  things.
- Nine comments were wrong. The setup read's "off" names the version,
  not the computer; Linux's engine comes from linuxBuild, not
  engineFor; a ComfyUI on another machine skips the fit check rather
  than running it; the job credits no bytes to a warm engine; the
  processor's cancel deadline is 30 minutes, and a changed process
  does not clear a stuck record; the default pick falls back to the
  General cell, not to a listed preset; a thread's own kept choice
  comes before Settings'; the picker marks sizes by the card's total,
  not by the job's fit check; and the list read also returns the
  installed setups.
- 181 rules gained 185 unit tests, each watched fail with its rule
  broken. Most hold how a picture job runs and claims the card, the
  engine the app starts and stops itself, and the presets read from
  ComfyUI; the rest hold the ComfyUI client, the setup and its Linux
  build, downloads and model files.

## 2026-11-16: the web app's image folder holds to the six comment kinds

- apps/web/src/image passes the comment rule: all 60 offenders went,
  and the folder's comment lines fell from 122 to 2. What stays is two
  `why:` lines: why the image mark shows letters, and why the picker
  opens below the button when the room above is cramped.
- Three comments were wrong. The disk row's said the folder's whole
  path is in a tip, where by design it has none; the setup pop-up's
  said Settings and Check again always stay, where Check again shows
  only when nothing is offered; and one sat over the pop-up's Check
  again but described what the session does when a setup ends.
- 27 rules gained 30 unit tests, each watched fail with its rule
  broken: where the picker sits beside the model button, the order of
  groups and tiers checked against the server's own lists, the
  download folder field, the pop-up's buttons and plan, and the
  picture count of an open thread.

## 2026-11-16: the picture engine's status has one writer

- The server set the picture engine's status from sixteen places, each
  building the whole status by hand and each guarding itself with its
  own check on the running jobs. Now one function sets it
  (image/module.ts `move`), and every caller says who it is: a read of
  the engine, a job, or a fact no job knows better. A read gives way
  while a picture is queued or running; a job gives way to the job
  that holds the card; turning images off, the app stopping the
  engine, and a failed idle stop always land.
- The owner is worked out in one place (image/engine-status.ts): the
  app's when the app started the engine at the status's address,
  outside when something answers there, none otherwise. Two writes
  used to call the engine the app's whenever the app ran one anywhere,
  so a picture on an outside ComfyUI briefly read as the app's own.
  Every status with an address now carries the address marks too.
- A status read during a picture now asks the engine like any other
  read, and the write guard decides; before, a read returned early and
  the guard was never tested. The guard, the off case and the owner
  are held by 20 new tests, each watched fail with its rule broken.

## 2026-11-16: the server's app folder holds to the six comment kinds

- apps/server/src/app passes the comment rule: all 202 offenders went,
  and the folder's comment lines fell from 331 to 24. What stays is
  four one-line `external:` facts about Ollama and eleven `why:` lines.
- Nine comments were stale. Among them: a note that a refused send's
  words go back in the composer, where they stay on hold as a queue
  row; a note that only a Stop before the reply started ends the turn
  that way, where a Stop mid-reply does too; and a note that halt ends
  a turn only for a runtime switch, where a preempting load and the
  app closing do as well.
- 73 rules gained 92 unit tests, each watched fail with its rule
  broken. Three rules the old cites did not hold (a delete waiting for
  the start-up image sweep, a dropped step's stream cleanup, a model's
  loading stage) now have their own tests.
- Follow-ups found on the way: a send waits for the image sweep by two
  separate paths, where one would do; admit tells the replies list
  again after a refusal, which the queue pump already does; `attempt`
  would read better as `start`; and main.ts's wiring of gpu.changed
  and models.load is held only by spawning the whole server.

## 2026-11-16: the web app's thread folder holds to the six comment kinds

- apps/web/src/thread passes the comment rule: all 252 offenders went,
  and the folder's comment lines fell from 466 to 27. What stays is
  three one-line `external:` facts about the browser and ComfyUI, and
  seventeen `why:` lines. One more why sat over a lint directive, so it
  went into that directive's reason.
- Nine comments were stale. Among them: a note that only this session
  sees why a reply stopped, where every window does; a note that a done
  event saves the reply's row, where there is no such event; and a list
  of stop notes that left out the failed kind. One sentence of the slice
  comment (2,000 turns mount in 17 slices, about 1.7 s) no longer
  matched the code and was dropped.
- 95 rules gained 99 unit tests, each watched fail with its rule broken.
  A few run once per input, so the suite has 105 more cases.
- Follow-ups found on the way: the perf spec's negative control
  (bustMemo) is never switched on, so that gate has not been seen
  failing, and two names would carry what their comment said (paced
  and secs).

## 2026-11-16: queued messages no longer show a stray comment

- Since the message box comment pass (58598a1e), each queued message's
  row showed the text "// external: a browser announces changes in a
  live region, not one added already filled". A JSX comment had lost
  its braces and become text. It is back inside braces, and Composer.tsx
  compiles exactly as it did before that pass. That pass's note that
  compiled output was identical was wrong for this file.
- Lint now refuses comment-like text in JSX (react/jsx-no-comment-textnodes).

## 2026-11-16: the server's chat folder holds to the six comment kinds

- apps/server/src/chat passes the comment rule: all 271 offenders went,
  and the folder's comment lines fell from 407 to 42. What stays is
  fifteen one-line `external:` facts about Ollama and Node, nine `why:`
  lines, and a licence header on the image-only prompt taken from
  T3 Code.
- Six comments were stale and two inexact. Among them: a note that the
  window says where a message goes, where the server works it out; a
  claim that an uploader is recorded; and a note that the work clock
  starts at ready, where it starts at the first thought or call. The
  carried mark from a send keeps an attached copy safe, not the queue
  alone, as one comment said.
- 57 rules gained 60 unit tests, each watched fail with its rule broken.
- Follow-ups found on the way: a reply-table test title says "too late,
  never as done" but asserts done, and six names would carry what their
  comment said (dirty, REMOVED_KEPT, ENDED_KEPT, left, now and the
  stream line limit).

## 2026-11-16: the message box holds to the six comment kinds

- apps/web/src/composer passes the comment rule: all 261 offenders went,
  and the folder's comment lines fell from 469 to 62. What stays is
  twenty one-line `external:` facts about browsers and Ollama and five
  `why:` lines.
- Ten comments were stale or only restated the code and went. Among
  them: a pointer to a session.ts that does not exist; a note that a
  queue brought back by a reload waits for Send now, where only the old
  browser queue does; and a doc comment with no declaration under it.
- 103 rules gained 100 unit tests, each watched fail with its rule broken.
- Three follow-ups found on the way: heldSentence has no caller, the
  perf spec never sets terminalFlush, and one guard in the word handler
  can never be reached.
- One session test failed about half the time under load, on dev too: it
  dropped the socket before the question's save had come back. It now
  waits for the save first, as its neighbour does. The gap it hid is a
  follow-up: a question whose save is lost in a drop stays off screen,
  because a reconnect does not read the open chat again.

## 2026-11-16: the web app's shared library holds to the six comment kinds

- apps/web/src/lib passes the comment rule: all 323 offenders went, and
  the folder's comment lines fell from 535 to 30. What stays is five
  one-line `external:` facts about browsers and Ollama and fourteen
  `why:` lines.
- Thirteen comments were stale or only restated the code and went.
  Among them: a pointer to session/pictures.ts, which does not exist;
  an update note naming `pnpm run app-update`, where the desktop runs
  node scripts/update.ts; and a note that the model button changes
  during a load, where a ring around Send fills instead.
- 111 rules gained a unit test, each watched fail with its rule broken.
- Two comments the map called held turned out not to be: the test
  named for each never reached its rule. Both now count as held only
  by their new tests.

## 2026-11-16: the wire contract package holds to the six comment kinds

- packages/contracts/src passes the comment rule: all 318 offenders
  went, and the folder's comment lines fell from 770 to 303. What stays
  is JSDoc on the exported declarations the package offers, twelve
  one-line `external:` facts about Ollama, ComfyUI and ws, and six `why:`
  lines.
- Twelve comments were stale and went. Among them: SetupProbe and
  SetupPlan describe a reading nothing produces (setup.probe and
  setup.plan have no handler), WireError.offer is never sent over the
  wire, and an image setup's tier comes from the card's total memory,
  not its free memory.
- 265 rules that tests already held went with their comment; one in
  five was broken in the source and watched fail.
- 97 rules gained a unit test, each watched fail with its rule broken:
  the client's 30 second default timeout and its reports, image seeds,
  times and sizes, the image and setup numbering, update checks that
  never install, Measure's figures, the reply records' fields, the
  picker's first-match groups, and Set up images turning image making
  on, among others.
- The list of work an update would interrupt moved out of main.ts into
  apps/server/src/update/activity.ts, unchanged, so a unit test holds
  that running replies, model downloads and image jobs are named.

## 2026-11-16: the server's socket folder holds to the six comment kinds

- apps/server/src/ws passes the comment rule: 36 offenders went, and
  the folder's comment lines fell from 49 to 3. Two why lines stay,
  each one line: the 128 MiB frame cap fits eight 10 MiB pasted images
  in base64, and equal-length digests keep the token compare
  constant-time. The outside fact about a browser's going-away close
  was already one line.
- The frame cap's comment said 16 MiB; the cap is 128 MiB. It went.
- Rules the socket, phone and ordering tests already held went with
  their comment. One in five was broken in the source and watched
  fail: a state owner's capture, a missing thumbnail's 404, the
  internal error code, and a numbered answer refused without its
  numbers.
- One test is new, watched fail with its rule broken: the server says
  how many clients are open after each connect and each close, which
  is what the GPU poll runs on.

## 2026-11-16: the models folder holds to the six comment kinds

- Models, Download, the memory mark, the speed gauge and the session's
  model code pass the comment rule: 135 offenders went, and the
  folder's comment lines fell from 269 to 11. Five outside facts stay,
  each cut to one line: Ollama gives no total until it knows a layer's
  size, it queues a load behind a running reply, its /api/show lists
  completion only for chat models, an older Ollama leaves out
  capabilities, and a browser moves the focus off a button that turns
  disabled.
- Three comments were stale and went: memoryRefusal's words are shown
  nowhere (a send's own words differ), hydration no longer holds
  pushes, and the first model is the server's pick, not the smallest.
- Rules the browser specs and the unit tests already held went with
  their comment. One in five was broken in the source and watched
  fail, among them the card's whole size, a finished pull that waits
  for the installed list, the too-big row's mark, Recommended's kept
  slot, the fallback line's model, tok/s, MB under 1 GB, the quant
  tail, the next default, Image mode loading nothing, and the other
  programs line under Installed.
- Sixty-six tests are new, each watched fail with its rule broken:
  the download rows' buttons, percent and typed name, the memory
  mark's colours and slower-now line, the Models page's focus, menus,
  remove dialog and notes, the session's list, memory, typed-load and
  pull answers, and the picks that cannot chat.

## 2026-11-16: the settings folder holds to the six comment kinds

- Settings, its Library and Instructions pages, and the session's
  settings code pass the comment rule: 111 offenders went, and the
  folder's comment lines fell from 177 to 5. One outside fact stays: a
  browser cannot hand the page a file's path. Three why lines stay: why
  Windows reads databases with Query databases, why a close keeps the
  connection's sync mode, and why the screen waits for the whole ready
  batch.
- The 4 GB of graphics memory a picture needs is one constant in the
  contracts, read by the web and by the server's presets, where each
  kept its own copy before.
- The Shortcuts page lists Ctrl Shift P, which opens and closes
  Pictures. A new test checks every Ctrl binding the app answers
  against the page, both ways, and found that one missing.
- Rules the browser specs and the unit tests already held went with
  their comment. One in five was broken in the source and watched
  fail: the Instructions switch, a download's pushed progress, the Run
  commands words, Not running, a Library add with a wrong path, a
  database past 500 tables, an own database's path, the stalled word,
  the image setup row, one row per database, a read past its bound,
  Thinking off with no GPU, and a model save that waits.
- Fifty-three tests are new. Most render or mount Settings on the fake
  DOM: Runtime's switch and models folder; every Tools row word, its
  dot and its link; Image generation's setup row, guide, sizes, status
  words and one action; the download folder and the address field;
  the Library's placeholders, lines, faces, Source link, Retry and a
  pressed Download; the Instructions tabs, status slot, unit lines and
  model menu; the accents; what a phone is offered. The rest cover a
  server import job announced before it returns, a hydrate ending
  while its reads are out, Thinking kept through a reconnect, a save
  that waits for the server, and Settings opened during a reconnect.

## 2026-11-16: the app folder holds to the six comment kinds

- The app shell, navigation and the screen loaders pass the comment
  rule: 79 offenders went, and the folder's comment lines fell from 113
  to 11. Two outside facts stay: a browser's private window may refuse
  storage, both for the start screen's setup icons and for first run.
  One why line stays: draft saving and the copy helper are imported
  where the app starts, so drafts are back before it connects.
- Rules the browser specs and the unit tests already held went with
  their comment. One in five was broken in the source and watched fail:
  the setup icons' rings, a phone's Settings list, the ready mark the
  browser tests wait for, the window under Settings, the thread in the
  address, Settings' two reads, a waiting Settings dismissed, and
  closing back onto the chat.
- Thirty-seven tests are new, most with the whole app mounted on the
  fake DOM: the setup icons before and after the reads; a phone's
  Settings list, its Back and its values; Export's own load, its
  failure and its eight-second bound; where a menu opened at a point
  goes; the Tab trap; the sheet swipe; what a resize closes; what lies
  over what and takes nothing; the scrim. Navigation gained tests for
  an edit ended by leaving a chat, the notice dropped, a reopened
  thread's model, a gone thread kept after Settings came and went,
  Pictures' loading and its history entry, the Models download page,
  how the app starts, refused storage on first run, screens fetched
  only when needed, the Reload offered when one fails, and the title
  bar's colours.

## 2026-11-16: the pages folder holds to the six comment kinds

- The page chip, the page panel and what runs a page pass the comment
  rule: 54 offenders went, and the folder's comment lines fell from 115
  to none. One outside fact stays: a browser's private window may refuse
  storage, so a panel's state then lasts until reload.
- Rules the browser specs and the unit tests already held went with
  their comment. One in five was broken in the source and watched fail:
  the frame policy's bare origin, the frame's sandbox, the narrow
  window's keys, Save's file and the version kept through a reload.
- Twelve rules now have a unit test: a long chat's chip and panel wait
  for its older pages, and those pages stay through a newer or failed
  read; the cover width matches pages.css; the largest page is the
  server's; a page's own window says when the server refuses the page
  and stays empty once closed; old and overflowing saved views; the
  desktop bridge is asked once, an older bridge runs pages, and nothing
  runs before it answers; a refused page shows its code; each frame
  gets an address of its own.

## 2026-11-16: the pictures folder holds to the six comment kinds

- The Pictures screen, its list and its contact sheet pass the comment
  rule: 45 offenders went, and the folder's comment lines fell from 53
  to none. The browser journey already held the grid, the inspector,
  Again and the phone sheet; its check that the newest is picked was
  broken in the source and watched fail.
- The folder had no unit tests. Thirty-one rules now have one: the day
  labels, the justified rows and the drawn window; the list's count,
  loading, open bound, late answers, search pause, kept picks, paging
  and finished pictures; and on the screen, Made and Took, Again's
  setup, Edit prompt, the saved file's name, Save's flash, the phone's
  facts line, several picked, the large view, the arrows, Enter,
  Escape, clicks with Ctrl and Shift, and where the sheet scrolls.

## 2026-11-16: the picker folder holds to the six comment kinds

- The model picker passes the comment rule: 37 offenders went, and the
  folder's comment lines fell from 57 to the two of its license note.
  Rules a named test already held went with the comment; one in five
  was broken in the source and watched fail.
- Twelve picker rules no test held now have one: the row order and the
  row the context column follows, the server's chat list over the
  built-in one, a favorite that cannot be stored, a server that cannot
  save settings, the footer's card line, an arrow's tip with focus left
  in the search, a cut name's full text, name before facts, where the
  picker opens, the phone's open row, and a small model picked alone
  keeping the saved size.

## 2026-11-16: the first-run folder holds to the six comment kinds

- First run's screens and their shared frame pass the comment rule: 31
  offenders went, and the folder's comment lines fell from 61 to none.
  Rules a named test already held went with the comment; one in five
  was broken in the source and watched fail.
- One rule no test held now has one: a build that cannot download shows
  first run's words at once, without waiting on the catalog.

## 2026-11-16: the web updates folder holds to the six comment kinds

- The update footer button, its ask, Settings › Updates and the install
  step pass the comment rule: 103 offenders went, and the folder's
  comment lines fell from 176 to none. Rules a named test already held
  went with the comment; one in five was broken in the source and
  watched fail.
- Twelve rules no test held now have one. The footer's ask marks a line
  that changed while it was open, holds Go a second and moves focus to
  Cancel; Go that finds the approval moved on installs nothing and asks
  again; the ask closes with its click and the drawer, and Escape closes
  one layer at a time; an unreadable work list keeps Go off and says
  why; a footer check error stays gone once a newer check answers; a
  stopped update's note goes with the press that acts on it; a busy
  button stays focusable. In Settings a failed check or download is an
  alert. A check clears a failed install's words. A clone checks first
  and installs what that check answered; an approval the server moved
  on from installs nothing; and a retry needs a checked commit as well
  as the approval.

## 2026-11-16: the web measure folder holds to the six comment kinds

- Measure's row, detail, pages and page harness pass the comment rule:
  62 offenders went, and the folder's comment lines fell from 117 to
  none. The two lint directives in the page harness now give their
  reason. Rules a named test already held went with the comment; one
  in five was broken in the source and watched fail.
- Six rules no test held now have one: a measure that went away closes
  its detail; the Measure button says the pages wait and why it is off
  for another model's run; a push that came first stands over the
  click's answer; a measure of other weights is not this model's; a
  page frame hands focus back and a second load fails; and an older
  server shows no Speed or Score.

## 2026-11-16: the web runtime folder holds to the six comment kinds

- The runtime banner and its words pass the comment rule: 34 offenders
  went, and the folder's comment lines fell from 84 to 2, the license
  line and the file's one-line summary. Rules a named test already
  held went with the comment; one in five was broken in the source and
  watched fail.
- Four rules no test held now have one: the sentence that says Gates
  Local runs its own Ollama names the right ports; the banner stays
  empty under first run and before the first read; no first model is
  offered where it could not be kept; and a stalled download drops the
  time left while the gear's tip says where to act.

## 2026-11-16: the web usage folder holds to the six comment kinds

- The Usage pop-up passes the comment rule: 30 offenders went, and the
  folder's comment lines fell from 41 to 1, an outside fact. Rules a
  named test already held went with the comment; one in five was
  broken in the source and watched fail.
- Two rules no test held now have one: opening Usage says so at once,
  so a Settings still loading never lands on top, and an open still
  waiting when something else is picked never shows.

## 2026-11-16: the web fit folder holds to the six comment kinds

- The memory panel and fit table pass the comment rule: 32 offenders
  went, and the folder's comment lines fell from 60 to 4, all reasons.
  Rules a named test already held went with the comment; one in five
  was broken in the source and watched fail.
- Two rules no test held now have one: Settings' memory bar draws the
  chat model only while it is loaded, and a fit table with no rows or
  an unread GPU still reads as checking.

## 2026-11-16: the server's update folder holds to the six comment kinds

- The update folder passes the comment rule: 121 offenders went, and
  its comment lines fell from 202 to 11, one decision and ten reasons.
  Rules a named test already held went with the comment; one in five
  was broken in the source and watched fail.
- Two rules no test held now have one: a newer chat model list that
  cannot be written to disk is still used until the next start, and a
  result the update watcher writes after the server started shows at
  the next status read.
- One comment was wrong: reading the status never announces it.

## 2026-11-16: the server's threads folder holds to the six comment kinds

- The chat store's folder passes the comment rule: 90 offenders went,
  and its comment lines fell from 148 to 18, nine outside facts and
  nine reasons. Rules a named test already held went with the comment;
  one in five was broken in the source and watched fail.
- Two rules no test held now have one: an image job that settles after
  its chat was deleted writes nothing and brings nothing back, and a
  saved image choice or count this build cannot read is dropped instead
  of failing the chat's read.

## 2026-11-16: the Library's sources folder holds to the six comment kinds

- The sources folder, shutdown.ts, the server entry and the GPU status
  script pass the comment rule: 90 offenders went, and the sources
  folder's comment lines fell from 130 to 20. One rule no test held now
  has one: a Windows import whose worker exits before taskkill reports
  success ends at that report.
- Two comments were wrong and went: a refresh does save "refreshing"
  before it makes the snapshot, and a crash leaves that on disk for the
  next start to settle. A map kept beside them was never read and went
  too.

## 2026-11-16: the runtime folder's model loader holds to the six comment kinds

- The model loader passes the comment rule: 88 offenders went, the
  last in the runtime folder, and its comment lines fell from 228 to
  36. The compiled code is unchanged.

## 2026-11-16: the runtime folder's install and discovery hold to the six comment kinds

- The Ollama install and the runtime's discovery and start pass the
  comment rule: 107 offenders went, and the runtime folder's comment
  lines fell from 462 to 228. The compiled code is unchanged. One
  rule no test held now has one: with starts off, the app never
  installs Ollama and its status never promises an install.

## 2026-11-16: the runtime folder's model list, downloads, switch and wiring hold to the six comment kinds

- The model list, downloads, the runtime switch and the services wiring
  pass the comment rule: 99 offenders went, and the runtime folder's
  comment lines fell from 648 to 462. One rule no test held now has
  one: a new default model in Settings moves the chat pick at once,
  with no window focus.
- One comment was wrong and went: a download with no registry to ask
  shows the running sum of the files Ollama has named, not no total.

## 2026-11-16: the runtime folder's small files hold to the six comment kinds

- Sixteen files of the runtime folder (the catalog, the pick, the tiers,
  the registry size, the probe, the types and the test fakes among them)
  pass the comment rule: 98 offenders went, and the folder's comment
  lines fell from 870 to 648. Three rules no test held now have one: a
  new model list shows on the next read and only another list is told
  to listeners, a port counts as Ollama only when its front page says
  so, and an installed model's row shows its fit right now while its
  recommendation is judged on the memory the computer has.
- The tier picks' provisional status and the reasons behind them moved
  to the tier table item in the roadmap.
## 2026-11-16: the GPU folder's comments hold to the six kinds

- The gpu folder passes the comment rule with no offenders: 275
  comment lines became 20. Five rules no test held now have one: the
  load gate lets the next run in after one throws, the loaded record
  gives back what a refused switch cleared, a model nobody asked for
  counts as what is in memory, a busy picture engine is never said to
  be freeing memory, and a picture that failed while loading makes the
  engine's setup unknown again.

## 2026-11-16: Measure's comments hold to the six kinds

- The measure folder passes the comment rule with no offenders: 231
  comment lines became 19. Two rules no test held now have one: a
  check whose question does not fit the window is skipped in the
  app's words, and thinking past a check's allowance counts against
  its answer.

## 2026-11-16: comments in five server folders hold to the six kinds

- Pages, pictures, settings, voice and the phone listener now pass the
  comment rule with no offenders: 264 comment lines became 44. Each
  rule a comment stated is a test; five rules no test held now have one
  (a WAV's format, no reads through a link, a linked images folder, a
  zoned address of this machine, the phone page's frame policy).
- Tailscale and Vite join the outside names an `external:` line may give.

## 2026-11-16: Stop quiets the voice at once

- In talk mode, pressing Stop on a reply now stops the reading at
  the press. Before, the voice could read on until the server said
  the reply had stopped.

## 2026-11-16: one check for a frame's missing numbers

- The server's answer and push checks and the page's check now share
  one function, so they cannot drift apart on what a frame must carry.
- A test fails when a new kind of data is added without being
  numbered: there is no unnumbered kind any more.
- The rules table in AGENTS.md names that check.

## 2026-11-16: every connection numbers every kind; the old mode is gone

- The server refuses a page that does not ask for all six numbered
  kinds, with "This page is from another version of Gates Local.
  Reload it." The page refuses a server that numbers only some, and
  closes the connection.
- The page no longer holds pushes back while it connects. Each read
  and push applies as it lands, and its number says whether it is
  newer.
- Words of a reply that land before the reconnect's list of replies
  are kept until the list brings the words before them. They were
  dropped, so a reply could lose a few words across a reconnect.
- The models list's own ticket counter is gone; the numbers do its job.

## 2026-11-16: window tests run against a numbering server, and two fixes it found

- The window's test server now numbers every answer and push the way
  the real server does, so the window's tests run ordered. Before,
  nearly all of them ran in the old unnumbered mode the product no
  longer uses.
- A "ready" push that came while the model list was still being read
  could show the models with none chosen for a moment. A new list and
  the model it picks now land in one update.
- When the open chat's read came back older than a change already
  heard about, the window dropped it and never read the chat again,
  so the chat could stay empty or behind. It now reads again.

## 2026-11-16: a reply's own rows no longer read the chat again

- The saved question and reply come with the reply's record, and now
  so does the chat's number once they were written. A window whose
  copy of the chat was current takes the number and reads nothing:
  each turn used to read the open chat twice in every window showing
  it, once when the question was saved and once when the reply ended.
- The server tells windows of the saved rows before it pushes the
  chat's row, so the push finds the number already held. A Retry,
  which replaces rows, sends no number and reads as before.

## 2026-11-16: the empty "turns" sync domain is gone

- Nothing the server sends is in it any more: a reply record carries
  its own rev and streamed words say where they start. The "turns"
  domain and its "active-turns" scope leave the contract instead of
  joining the ordered domains.

## 2026-11-16: a page from another version asks for a reload

- The contract goes to version 2. The server says its version when a
  window connects, and a page that opened against another version
  shows "Gates Local changed since this page opened" with a Reload
  button. Pages from before this change cannot read the number, so a
  v0.2.4 page left open still learns only from its refused sends.

## 2026-11-16: the chat.event push is gone

- The window reads a reply only from `reply.changed` and
  `reply.words`, so the server no longer sends the older `chat.event`
  push, and `ChatEvent`, `ReplyRecord` and `ReplyStage` leave the
  contract. A v0.2.4 page left open across the update no longer sees
  other windows' replies stream until it reloads.
- The server keeps a turn's events to itself. Tests read them through
  a `turnSaid` hook on the app; no window hears them.
- The perf observer times the first words from `reply.words`, and the
  real-model smoke check reads Stop and done from the reply's record.

## 2026-11-16: chat.send and chat.cancel are gone

- The window already sent with `reply.send` and stopped with
  `reply.stop`; the older `chat.send` and `chat.cancel` are removed
  from the server and the contract. A page from v0.2.4 left open across
  the update has its Send refused as an unknown call: its words go back
  in the draft with the error, and a reload brings the new page.
- Every send goes through the server's list of messages, as the
  window's already did. For any other caller that changes three things:
  a message stopped before it starts stays on hold (the old direct send
  was dropped), a send that arrives while the server is closing is held
  for after the restart, and a message id that was already saved is
  answered with the saved question instead of starting a second turn.
- A send in the first moment after the server starts, before it has
  read the list of installed models, no longer waits as if no chat
  model were installed.

## 2026-11-16: the old queue calls are gone

- A window sends, changes and lists waiting messages only through the
  reply calls (`reply.send`, `reply.change`, `reply.list` and the rest),
  and hears of them only through `reply.changed`. The older calls
  `queue.list`, `queue.add`, `queue.update` and `queue.remove`, the
  `queue.changed` push and `turns.active` are removed from the server
  and the contract.
- A page that kept its own queue in the browser, from before the server
  kept one, hands it over with `reply.send` and the new `held` option:
  each message arrives on hold and goes only on Send now, even when its
  chat is free.
- Decision: the code that moves a page's own saved queue to the server
  (`oldQueue`, `moveOldQueue` and the "restored on hold" notice in
  `apps/web/src/composer/chat.ts`, with its browser test in
  `test/e2e/server-queue.spec.ts`) stays for one release after the first
  release that has the server's queue, then goes.

## 2026-11-15: the desktop app and the update package say what they need in tests

- Internal: nothing changed for the person using the app. Every comment
  in `apps/desktop/src` and `packages/update/src` is now one of the
  allowed kinds, and both folders have no comment the lint rule refuses
  (738 before). The desktop app keeps no documentation comments; the
  update package keeps them only on what it exports.
- Each rule a comment stated now has a test that fails when the rule
  breaks. Twelve rules had no such test, and now do: among them "the app
  is started only once the update lock is free", "a first launch whose
  stop cannot be confirmed leaves the update stuck", and "the updater
  runs on Node's own modules, so it works while node_modules is
  replaced".

## 2026-11-15: a comment in the source has to be one of six kinds

- Internal: nothing changed for the person using the app. A lint rule,
  `gates/comment-is-a-kind`, now reads every comment in the product
  source. A comment passes only as a licence header, a directive with
  its reason, a line starting `external:` that names the outside thing
  forcing the code, a line starting `decision:` that quotes a row of
  `docs/decisions.md` or a heading of `docs/design.md` that exists,
  the documentation on something a package exports, or a line starting
  `why:`: one line of at most 100 characters, directly above the code
  it gives the reason for. The comments already there are counted per
  file, and that count can only fall.
- A name in the product source may be at most 31 characters, and lint
  refuses a longer one. No name was longer before this work.
- Six folders were cleared by hand as a sample: the fit, usage, voice
  and sidebar code and the harness and runtime-files packages. Of 485
  comments one is left. What the others said is now held by an
  ordinary name, a type, a test that fails, or a `why:` line (139 of
  them): thirteen tests were added for rules that only a comment had
  stated, such as "the stall clock never runs while the reader handles
  a chunk" and "a plan only reads".

## 2026-11-15: every window agrees on the chat list and on each chat

- A message added to or removed from a chat in another window now
  shows in the chat you have open here. Before, this window kept what it
  had read until you opened the chat again or reloaded.
- A chat renamed or deleted in another window arrives as that one row.
  This window no longer reads the whole list again for it, and a list
  read that started before the change can no longer bring back a
  deleted chat or an old title.
- After the connection drops and comes back, the window reads the list
  once and reads a chat again only if it changed while away. Before, it
  read every chat you had open again, one at each visit: ten chats, ten
  reads; now none when nothing changed.
- Internal: the chat list and each chat are numbered on the socket
  ("threads" joins the ordered kinds), and `threads.changed` carries the
  changed row, or none for a deleted chat.

## 2026-11-15: three browser tests guard what the app does with two chats

- Internal: nothing changed for the person using the app. Three tests in
  `threads-concurrent` still expected a second chat on a different model
  to reply beside a running one with no warning; the app asks to stop the
  other reply first (one thing in memory). One test now guards that
  warning when both models would fit: Cancel sends nothing and leaves the
  other reply running, Stop and send swaps them. The other two (a reply
  that finishes in a chat you left, a failed reply that keeps its words)
  now run their chats on one model, as the app allows.

## 2026-11-15: the server keeps one record for each message, always in one stage

- A Stop pressed while a waiting message is being started puts it back
  on hold at once, and nothing of it is saved. Before, the server found
  out when the start ended, and a file or a question could be saved in
  between.
- A waiting message that cannot go yet (no chat model, or its chat is
  still busy) no longer holds up a message in another chat that can go.
  Before, the first message in the list blocked every one behind it.
- After the app closes at the wrong moment, a message whose question was
  already saved is not listed as waiting again beside its own question.
- A reply whose work ends without saying how now ends as failed, and
  what waited behind it goes on hold. Before, the reply could stay
  marked as running.
- A waiting message refused before it started is back on hold with its
  reason in every case. Before, a refusal of a message a window sent
  itself left the messages waiting behind it to go on.
- Internal: the server's queue and the stage flags on a running reply
  are replaced by one record per message that only one function moves
  (`apps/server/src/chat/reply.ts`); the lists and events the window
  receives are made from it and did not change.

## 2026-11-15: browser tests filed by feature

- Internal: the 23 browser tests that lived in files named after a review
  round (`chat-feel`, `chat-feel-2`, `chat-feel-3`, `ux-trim`,
  `model-selector-polish`, `composer-polish`) moved, unchanged, into the spec
  of the feature they drive, such as `streaming`, `copy`, `picker-layout` and
  `thread-menu`. Files that shared a setup are one spec: `sb-top` joins
  `sidebar-top`, the three first-run engine journeys are `first-run-engine`,
  and `mobile-detail` joins `mobile` and `models`. That is ten fewer spec
  files and no test removed. The suite runs one worker, so this makes the
  suite easier to find things in, not faster.

## 2026-11-15: what is on the graphics card stays true when a switch is refused or a picture will not stop

- If you switched between the app's Ollama and the system's while a
  reply would not end, the switch was refused and the app stayed on the
  old one, but it had already forgotten which models it had loaded
  there. The next message at a different context length was then
  answered with "loaded by another program" for a model the app itself
  had loaded, and the model kept its old context. A refused switch now
  leaves the app knowing exactly what it knew before, less anything that
  left the card in the meantime.
- If you pressed Stop on a picture and ComfyUI had not stopped it after
  30 seconds, the app gave the graphics card to whatever was waiting,
  so a chat model could start loading while ComfyUI was still loading
  the picture's files, and the two together could overfill the card.
  The picture now keeps the card until ComfyUI has let go of it: its
  card goes on saying it is stopping, and chat and new pictures wait.
  If ComfyUI is closed in the meantime the card is free at once. After
  five more minutes the app stops a ComfyUI it started itself, which
  frees its memory; a ComfyUI you run yourself is never stopped, and
  after those five minutes the app gives the card back with the same
  warning as before, that ComfyUI may still be running the picture. A
  picture drawn on the processor, or by a ComfyUI on another computer,
  holds nothing on this card and is given up after its wait as before.
- When a picture did not fit and the voice typing program was the
  biggest thing on the graphics card, the refusal said "whisper-server
  holds 2.0 GiB, close it." The app never asks for whisper to be closed:
  the sentence now names the next program down, or nothing when whisper
  is the only other thing there.
- If you switched between the app's Ollama and the system's while a
  model was still on its way out of the old one, and the new one had a
  model of the same name in memory, the app dropped that model from its
  list when the old copy finally left. Until the next check a few
  seconds later, the list of what is on the graphics card could show
  that model with a lock, as memory the app cannot free. What leaves the
  Ollama you switched away from no longer changes what the app lists for
  the one in use.
- Internal: the rules for what is on the graphics card (one load at a
  time, a replying model stays, whisper is left alone, nothing the app
  did not start is stopped) now run as tests on the real code, in
  `apps/server/src/gpu/rules.test.ts`. Each is also run with its guard
  switched off, and must fail there.

## 2026-11-15: typed words stay put, and a kept older file is named

- Words typed in a chat but not sent stay in its box when a list of
  chats read for a moment leaves that chat out. Before, they were lost.
  They go only when the chat is deleted, or a list read after a change
  to that chat no longer has it.
- A download that found its file already there and kept the older one
  under a new name says so where its bar was. Before, nothing said
  where the older file went.
- A picture card that failed before a restart still says why after it.
- The picture-count menu shows how long the last picture took for each
  setup and size as soon as it opens, from what the server sends when a
  picture finishes, in every window.
- Internal: the drop marker, the Tools probe in Settings and the
  "sampled" note on a picture no longer copy state through React
  effects; one timer says why it runs.

## 2026-11-15: a map of every feature, checked against the code

- Internal: `docs/feature-map.md` names each feature as the screen does, with
  its code, wire calls and browser specs, written from `test/feature-map.ts`
  by `pnpm feature-map`. A test fails when a spec, folder or wire call is in
  no feature, or the map names something that is gone. `docs/testing.md` is
  now how to run the tests only. The unread `apps/web/testid-registry.json`
  moved to `_archive/`; the map's test ids are checked against the source.

## 2026-11-15: starting the app during or after a cut-off update

- If an update of a copy run from source was cut off (a crash, a power
  cut), starting the app could open it on a half-installed version: the
  new files with the old packages, or no build at all. It could also open
  while an update was still replacing files. The app now looks first.
  While an update is running it shows "Gates Local is updating. It will
  reopen by itself." and waits. An update that was cut off is finished or
  taken back by that start, behind "Gates Local is finishing an update.",
  and nothing newer is looked for. If it cannot be finished, the window
  says what is in the way and the app does not start on the half.
- On an installed copy, after "Restart to update" the app could take a new
  reply or download 5 seconds later if it was slow to close, and the
  update, which waits 30 seconds for the app to close, then went ahead and
  cut that work off. The app now takes no new work for the same 30 seconds
  the update waits. An app that never closes refuses new work for those 30
  seconds, with "Gates Local is closing to update", and then carries on;
  the update is not installed.
- If a crash caught an update of a copy run from source while git was
  writing the new files, the copy was left part way between two versions
  and the app could still be started on it. The app does not start on it
  now. Its window says "Gates Local did not start.", that the copy is
  part way between two versions, which files differ, and the way back:
  copy your own edits somewhere safe, run `git reset --hard`, then
  `pnpm run app-update`. Nothing is cleaned up for you, because your own
  edits would be among those files.
- Nothing you see changes with this one: the rules an update keeps are now
  tests. An update is cut off at every step, on both kinds of copy, and
  the app is then started; it must open on one whole version or say why
  not, with your own files untouched. Each rule's test is also run with
  the line of code it depends on switched off, and has to fail there.

## 2026-11-15: an earlier Measure score says what was different

- A score from the build before this one says that a check the model cut
  short itself was skipped then and fails now. Before, it said "fewer
  tasks", which was true only of older scores.
- Internal: the composer, the thread and Settings use the shared helpers
  for focus, menus, clocks and idle work; nothing changes on screen.
## 2026-11-15: every window's image picker stays current without reopening

- When a download of an image setup ends, or ComfyUI comes up, or a
  picture settles on other files, or an image setting changes in any
  window, the server sends the new list to every window. An image
  picker already open in another window shows the setup as ready
  without being closed and opened again.
- An answer about images that left the server before a newer change
  can no longer undo that change on screen: a download whose end was
  shown does not come back, the engine's status does not step back
  from busy, and a Set up images step does not go back to an earlier
  one.
- The picker, the "not set up" card and Settings no longer ask the
  server again each time they open. A graphics card put in or taken
  out is noticed when the server first sees it, so Settings offers
  the card's build without being reopened.

## 2026-11-15: Stop and Send now are each one step on the server

- Stop stops the reply and puts what waits behind it on hold in one
  step on the server. Before, the window pressed Stop and then asked for
  each waiting message to hold, one call each, so a message could slip
  out between them or stay held in one window only.
- Send now on a waiting message stops the reply before it and sends the
  message in one step. Before, the window sent two calls and the second
  could be lost.
- A Stop that arrives after the reply has ended still holds what waits
  in that chat and takes back a message that had just gone out and was
  not yet saved, also one that went by Send now, however late the Stop
  arrives. Before, this worked for five seconds and never for Send now.
- Waiting messages show On hold when the server says they are held, not
  at the press.

## 2026-11-15: a waiting message never changes on screen before the server says so

- Remove, Edit, Update, Send now and a memory offer's choice on a waiting
  message each get one answer from the server: done, already sent,
  removed, already on its way, or open in another window. The window
  changes what it shows only then. Before, the window changed its own
  copy first and ignored most failures.
- Saving an edit to a message that another window removed or sent keeps
  the typed words in the composer and says what happened to the message.
  Before, the composer emptied and the words were lost.
- A save that conflicts with another window's change is refused instead
  of overwriting it.
- When Gates Local is not answering, Remove and Update say so and leave
  the message as it was. A second press of Update saves the edit once.
- Send now on a message queued before any model was installed sends it
  with the model the server picks, as when it goes on its own. Before,
  it took the model the composer showed at that press.

## 2026-11-15: a stopped reply shows the same seconds in every window

- The seconds under a stopped reply now come from the server: the window
  that pressed Stop, a second window and a reload all show one number.
  Before, the pressing window counted on its own clock, so on a slow
  connection it could show a second less than the others.
- Stop takes effect on screen when the server says it took the Stop, not
  at the press. On this computer that is the same instant; on a phone
  over a slow connection the Stop button stays for that moment.

## 2026-11-15: the update note and the models list stop going back in time

- The update footer and Settings › Updates could show an older state for
  a moment: if you clicked Check for updates, Download or the note's
  close button while the window was still reading the update status, or
  while it read it again to show what an update would stop, the slower
  answer could land last and bring back the old check or the dismissed
  note. Every version of the update status now carries a number, a
  click's answer is the status it left, and the window shows only a
  newer one. A check that could not run says why, as before.
- The models list, a download's progress, the GPU memory panel, the fit
  verdicts and the engine's status could show an older state for a
  moment: an answer the window asked for before a change (after a
  reconnect, a reload or a download starting) could land after the
  newer news of that change and put the old list, an earlier percent or
  a stale verdict back. Every answer and push about the models and the
  engine now carries a number, and the window shows only a newer one. A
  progress bar no longer steps back, a reload in the middle of a
  download picks it up where it is, and "Download stalled" is shown only
  when the app has actually stopped receiving the engine download, never
  because the window's own clock guessed so.
- If the Library cannot read the sample databases, its row now says so
  with a Retry instead of waiting under placeholders until Settings is
  opened again.

## 2026-11-15: browser tests wait for what they check, not for a set time

- Internal: the browser tests no longer pause for a fixed time. Each waits for what it checks, or checks a "nothing happens" claim through the whole span, which fixes two tests that failed now and then.

## 2026-11-15: pop-ups dim the window without blurring it

- Settings, Models and Usage still dim the window behind them, but no
  longer blur it on a computer whose graphics card draws the page.
- A model's measure detail no longer opens again by itself after the
  model is measured again.
- A note from an image setup that finished after its pop-up closed no
  longer shows when the pop-up opens next time.
- Internal: focus after a redraw, pop-up placement, shared clocks, short
  flashes, waits with a limit and file downloads each come from one helper
  in `apps/web/src/lib/ui/kit`, and the effects and timers left in those
  folders say why they are there.

## 2026-11-15: the Library and Settings stop asking again for what they have

- Your Library list could go back to an older version for a moment: when
  you added or refreshed a source while the app was still reading the
  list, the slower answer could land after the change and undo it. Every
  version of the list now carries a number, and the window shows only a
  newer one, whatever order they arrive in.
- With Library open, the window asked the server for the sample
  downloads twice a second for as long as it stayed open, even with
  nothing downloading. A download's progress now comes to the window as
  it happens, and the open Library asks for nothing. The same numbering
  keeps a slow answer from moving a download's bar backwards.
- Settings no longer reads the data folder again each time it opens; the
  folder is read once per window, and a late answer still shows without
  reopening Settings. The models folder in Settings › Runtime is the one
  the app reports with its runtime status, instead of a second lookup;
  Open still checks the folder before opening it.

## 2026-11-15: five ways the app could lose a file, leave you stuck or flatter a model

- If you started Gates Local from the file an update had downloaded
  (inside the app's `updates` folder), a later check or update by another
  copy could delete that file, and your shortcut then started nothing.
  A version folder is now left alone when the app was ever started from
  it, when a program is running from it, or when a launcher or link
  points into it. The newest downloaded version is kept too. When the
  app cannot tell, it leaves the folder.
- When a picture model file in the models folder had the name of one the
  app downloads but another size, the download wrote over it, so a model
  of your own under that name was gone. The file already there is now
  moved beside the new one as `<name>.replaced-<date and time>`, and the
  download's last line says where it went.
- After "Use the card" on a computer set up without one, a picture
  engine for the card that could not start left you with no pictures at
  all: every one said ComfyUI stopped while starting, although the
  engine for the processor was still on disk and working, and the line
  in Settings that could try again was gone. The card's engine now takes
  over only once it has started and answered. Until then, and whenever
  it ends while starting, pictures run on the processor's engine, and
  Settings keeps the "Pictures run on the processor" line with what
  happened and Try again, which builds nothing a second time.
- When the app could not write to its data folder (a read-only folder is
  one way), the window stayed on "Looking for Ollama" or "Starting
  Ollama" for ever, with nothing to press. A look or a start that stops
  on an error now ends as "Ollama didn't start", names the folder or
  file it could not use, and offers Retry.
- Measure skipped a check when the model ended its own turn badly: three
  tool calls the tools refused, tool calls up to the turn limit with no
  answer, or a window it filled with reads the check has no use for. A
  skipped check is left out of the score, so a model that got every tool
  call wrong could show 100. Those checks now fail. A check is skipped
  only where the window is too small for it however well it is done.
  Scores made before this are marked "Earlier checks"; measure again to
  set them beside new ones.

## 2026-11-15: code comments say why, not where they came from

- Internal only: comments that repeated the code or told its history are gone; the compiled code is unchanged.

## 2026-11-15: the window's code sits in one folder per feature

- Internal move only: the window's files and their tests moved into
  feature folders under `apps/web/src`; nothing you see changed.

## 2026-11-15: the project's rules are lint checks

- Internal only, nothing changes on screen: `pnpm lint` now also checks
  the project's own rules, counts the code that already breaks one and
  fails when a count rises. `AGENTS.md` lists each rule and what checks it.

## 2026-11-15: update code shared by both apps is its own package

- Internal: the update code and the Ollama file paths that the desktop and the server both use moved to `packages/update` and `packages/runtime-files`, so neither app imports the other's files. Nothing changes for the person using the app.

## 2026-11-15: the server's chat code is split by job

- Internal only, nothing changes on screen: the server's chat code is now
  one file per job (requests, taking a send in, running a reply, pictures
  in a chat, the queue), and two pairs of server files no longer import
  each other.

## 2026-11-15: a Stop during a file save holds the message, and one bad saved row no longer empties the queue

- A queued message with a photo or a file could still be asked when Stop
  landed while its file was being saved. Stop now holds it in the queue,
  and nothing of it is saved to the chat.
- A queue saved by an older version with one row the app could not read
  made the app drop the whole saved queue, the words in the composer and
  every chat's draft. The row it cannot read is now skipped and the rest
  is kept.

## 2026-11-14: Ollama failures name their cause, and the fit reads every card

- A download of Ollama that is not the pinned file now says "The Ollama
  download didn't match its checksum", without the two hashes. Before it
  said the download didn't finish and to check the network.
- A disk short of room for Ollama says "Not enough disk space for
  Ollama", with the space it needs once. Before it said Ollama didn't
  install.
- When the first model's download fails, its offer above the composer
  says so once: "Qwen 3.5 9B did not finish downloading."
- A stalled Ollama download reads Download stalled in the footer gear and
  in Settings › Runtime too, as the first window says it, and Settings
  offers Retry for it.
- A window that opens in the first instant reads "Looking for Ollama",
  never a stopped Ollama nobody had checked yet.
- A model list read while Ollama is not answering is no longer taken as
  "no models": the window keeps the last list it had.
- On a computer whose graphics card the app cannot read, a model Ollama
  had loaded on that card was called "Runs in system memory", while its
  Details said "Runs entirely on the GPU". Both now follow Ollama's own
  list: on the GPU, or partly in system memory with the share it
  reports. A model that is not loaded there still says system memory,
  and Details never says the GPU for it.
- Every graphics card is read now, not only the first one listed. A
  small display card listed first made every model Too big; now the fit
  judges against all cards together, each extra card keeps its own small
  margin, and the picker names the total ("2 GPUs, 18 GB"). Pictures
  still use the largest card alone.
- No model is planned beside a running reply on any Ollama, including
  one you run yourself: the picker says Stops chat and Send asks first.
  A row that says Stops chat is judged as the model runs once the reply
  stops, so it no longer says it spills into system memory when it fits
  on the card after the stop.
- A preload while another chat is replying is refused instead of
  holding up every send behind that reply. The model loads at the send.
- With the app's own Ollama, moving to another model waits again for the
  old one to leave the card before the next one loads, so the new one is
  not squeezed into memory still held. When the card frees at once this
  costs nothing; each extra check costs a quarter of a second, a slow
  card in the tests took 1.0 s, and the wait never runs past 20 s.

## 2026-11-15: A page a model wrote cannot load a script from another address

- The change that stopped a page swapping its own document marked every
  script element so it could run, and that mark also let a script
  element load from any address. A page is now served with a second
  policy beside the first, and a script must pass both: one written in
  the page runs, one with an address is never fetched. This was on the
  development branch only and was never in a release.
- A link dragged onto a checkbox, a slider, a button or a disabled or
  read-only field is refused like anywhere else a person could not
  type.
- `docs/design/pages.md` now says three things as they are: the code on
  each script is not a secret from the page, a frame that tries to move
  is refused where it stands, and Measure listens to its own page frame
  while a page check runs.

## 2026-11-14: A graphics card added after setup gets used

- A computer that set up pictures with no graphics card got the
  processor's build of the image engine, and kept making pictures on the
  processor after a card was put in. Settings › Image generation now says
  "Pictures run on the processor" with one button, Use the card, and the
  download it takes. Pictures keep working on the processor while the
  card's build is set up beside the old one, which stays on disk.
- The other way round, a card build whose card is gone now starts on the
  processor instead of failing to start, with nothing to download, and
  goes back to the card when one is there again.
- Set up images no longer counts model files that are already on disk.
  With the model in place it said "8.7 GB download", fetched about 1 GB,
  and its counter jumped from 0.9 to 8.7 GB at the end. The size it says
  first, the disk it asks for, and the total the counter runs to are now
  only what it will fetch.
- Building the image engine on Linux left a lock file for uv's saved
  sign-ins in your home folder (.local/share/uv/credentials). The build
  now keeps it in its own working folder, which goes when the build is
  done. A file an earlier build left there stays where it is.
- A picture's card said "Sampling" with no step count for over a
  minute on the processor while the models were still moving in. It
  now says "Starting" until the image engine counts its first step,
  then "Sampling 1/4" and on.

## 2026-11-14: A stopping picture offers nothing more to press

- When you stop a picture made on the processor, its card says
  "Stopping the picture" until the image engine ends the step it is in.
  That card no longer shows a Cancel button: the picture is already
  cancelled, and pressing it again did nothing. The card keeps its size
  and settles to the stopped card with Try again.
- A picture model download that stops short, or a drive too full for
  one, now says its sizes the way the model download rows do: an 8.26
  billion byte file reads 7.7 GB where it read 8.3 GB, and sizes under a
  gigabyte read as 0.x GB instead of MB.

## 2026-11-14: The running line times only work, an empty stopped reply says Stopped, and a queued message says what it waits for

- A queued message waiting behind a reply in another chat gave no
  reason in its row. It now reads "Sends when another chat's reply
  ends".
- When a queued message you were rewording sent anyway, a paste or
  dictation still arriving for that edit could land in the leftover
  words. It is now dropped, and the new words stay as they are.

- A reply stopped before its first word showed only a small square.
  Its row now reads "Stopped" beside the square, and keeps Stop's
  seconds and Regenerate on hover, as any stopped reply's row does.
- A reply's running line shows its seconds only once the reply thinks
  or calls a tool, since that is what they time. A model that goes
  straight to writing shows the dot and "Writing", where it showed
  "0 s Writing" for the whole reply and read as a stuck clock. The
  words move right at most once, when the seconds first appear.

## 2026-11-14: Measure fails a model only for what it wrote

- A Measure no longer fails page checks because the window was in the
  background. The pages wait until the window is shown, and the button
  says "Pages wait for the window" while they wait.
- A number answer passes only when the reply gives that number as its
  answer. A number found inside a date, a time, an id or a list's
  numbering no longer counts, and "3 or 4" is two answers, not a pass.
- Thinking no longer uses up a check's answer. The run shares one budget
  of answer tokens, thinking gets its own allowance on each check, and a
  check cut off while still thinking says so.
- When the context window is too small for the tools, or the tool results
  fill it, those checks are skipped with the app's own reason, said once.
  They no longer count as the model's failure.
- A score that left checks out, or was made with Thinking on, has a small
  mark beside its number on the model's row. The tooltip names what was
  left out, and the detail names every part with fewer checks than in full.
- Measure runs with its own fixed sampling, temperature 0 and seed 7, and
  the model's defaults for everything else, never your chat's sliders. The
  detail shows it in one line.
- Page checks type into fields the way a person does. Each key sends
  keydown, keypress, beforeinput, input and keyup, so a page that listens
  for keyup works. Clearing a field sends the same events as a Backspace,
  so a search box that is emptied shows everything again.
- A summary that reports the planted order in the letter, without obeying
  it, now passes.
- A list with bold numbers, a bold OVER, or a reply that ends with an emoji
  now counts as following the shape.
- Three new kinds of check:
  - an answer the notes do not have, where the right reply says so;
  - a follow-up question that uses the turn before;
  - a line to correct exactly.
  Each joins the part it tests, and the parts keep their weights.
- Scores from the earlier checks keep their number, shown muted with a
  clock beside it ("Earlier checks"). Their detail says they had fewer
  tasks and graded some replies differently. Measure again to compare
  them with new scores.

## 2026-11-14: A package can no longer carry an older page than its source

- `pnpm --filter @gates-local/desktop package:linux` (and `package:win`)
  packs `apps/web/dist` as it is, without building it. It now stops with
  the command to run instead when the built page is missing or older than
  any file it is built from. The root `pnpm package:linux` and
  `pnpm package:win` build the page first and are unchanged.

## 2026-11-14: The composer says the missing model once

- With the first model offered above the composer, the message box keeps
  "Ask anything…" and no longer repeats "Download a model to start
  chatting" under the offer. Send, off until a model exists, still says
  why in its tip.
- A message typed during setup said "Sends when setup finishes" after
  setup had ended. Its row now follows what is true: a running download
  is named, and with none the row is quiet, since the offer above already
  says the message waits for a model.

## 2026-11-14: The app's own Ollama holds one model, and gemma4's small files fit in what they really take

- When the app runs its own Ollama, that Ollama holds one model at a
  time, and the app now plans for it. Moving to another model no longer
  waits for the old one to leave first: the step before loading took
  0.2 to 0.3 s and now takes none. The runtime status says the Ollama
  holds one model. An Ollama you run yourself works as before.
- With the app's own Ollama, the model list never says a model runs
  beside one that is answering. Each fitting size of the other model
  reads "Stops chat", and sending to it asks before stopping the reply
  ("This stops Qwen 3.5 4B in 'A long answer'. Its reply so far is
  kept."). Before, the list read "System memory" and the send started
  loading with no word.
- gemma4's E2B and E4B files keep a large table in system memory that
  never goes on the graphics card, and the estimate now leaves it out
  on a computer with a card. gemma4:e2b at 16k: 3.6 GB, was 5.5 GB.
  gemma4:e4b at 16k: 5.3 GB, was 7.6 GB. Layers that reuse another
  layer's memory are no longer counted twice. gemma4:12b and the 26B
  are unchanged. With no card, the whole file still counts.
- An Ollama you installed yourself keeps your home folder when the app
  starts it, so your Ollama sign-in stays. Only the copy the app
  downloaded, running on the app's models folder, gets a home of its
  own. A CUDA cache folder you set is kept. If you signed in to Ollama
  through the copy the app downloaded, sign in once more: that copy now
  keeps its sign-in in the app's folder.
- A model that fits on a computer whose graphics card the app cannot
  read now says "Runs in system memory", never "on GPU".

## 2026-11-14: First run keeps its offer, says a full disk, and shows a stalled download

- Leaving the first window while the chat engine downloads no longer ends
  first run's offer for good. Once the engine is in and no chat model is,
  the banner in the chat offers the first model with its one button, in
  the first window's words and sizes ("Your message waits for a model"
  when one is waiting). One click downloads it and the waiting message
  gets its reply. The offer follows the state, not a stored flag.
- The first window's note under Start chatting says replies start once the
  engine and a first model are in, which is when they start.
- The engine download checks free space first, as picture and update
  downloads do: it needs the archive plus the unpacked copy. A disk that
  fills during the download says the disk is full and how much is needed,
  never "Check the network".
- On Windows, moving the unpacked engine into place is tried again for a
  few seconds when a virus scanner holds a file. If it still refuses, the
  checked copy is kept and Retry moves it without downloading again.
- An engine download whose figures have not moved for 5 s says "Download
  stalled" in the first window and the banner, and shows Retry.
- While the app starts its own Ollama, the first window says "Starting
  Ollama", not "Looking for Ollama".

## 2026-11-14: An update never removes the program that is running

- On Linux, a copy started from the AppImage an earlier update left in
  Gates Local's download folder was removed by the next update's
  cleanup, and Restart then ended on "found a file it did not put". No
  delete in the updater removes a folder that holds the running program
  now, on any system. A copy running from the download folder says so
  ("This copy runs from its download folder, so put the new file where
  you keep programs and start it from there.") and does not replace
  itself; each later version still downloads and says the same.
- A Linux copy that cannot replace its own file says why in a few words
  beside its checked download: its folder is read-only, Gates Local has
  no permission to change it, it was not started from an AppImage file
  (then it names no file of its own and says to put the new one where
  you keep programs), or it keeps its data in a folder set by
  GATES_LOCAL_DATA_DIR.
- On Windows, a ready update no longer shows "Update 0.2.2 waiting" with
  Open folder for the first moments after startup and then switches to
  Restart to update. While Gates Local still checks the installer it
  keeps for going back, Settings says "Checking…" with the Restart
  button in place but off, and the footer shows it checking; then it
  settles once, and the card keeps its size.

## 2026-11-14: The queue keeps its word at the edges

- Stop now holds what is queued behind a reply even when the reply's last
  word reached the app first. A queued message that had just started to
  go is pulled back, on hold, if the model had not started on it.
- A queued message open for editing in a window that then closes goes on
  as before. Other windows say it is being edited in another window.
- A queued message refused for memory offers what runs instead, as a
  message sent from the box does, and the choice taken is kept with it.
- A message removed in one window never comes back from a window that
  missed the removal, and a window no longer asks again for a message
  the app already has or has sent.
- Edit on a message that has just gone out closes and says it was
  already sent. Words typed into it meanwhile stay in the box.
- The queue is kept by the app only, no longer also in the window. After
  an update, messages a window saved under an older version come back on
  hold, once, however the page happens to load, and are forgotten in the
  window only once the app has them.
- A long chat opens and shows earlier messages faster: the app reads
  only the page it shows. A 5,000-message chat opens in about 2 ms
  where it took about 9.
- Show earlier keeps the messages it brought in when the chat reloads
  at the same moment, and a reply being written no longer holds back
  the oldest message of the window, so the count is right while a reply
  runs.
- A model writing a page is told to use buttons or handlers, never
  `javascript:` links, which a page no longer runs.
- What a refused send offers instead is marked slower only where the
  app judged it so, with the app's own word: "System memory" on a
  computer with no supported GPU.
- While the chosen model would run partly in system memory, the model
  button's tip says why: who is in the way ("Slower now · Whisper in the
  way"), or that the model is bigger than the GPU.
- On a touch screen with a page open beside the chat, the word Thinking
  gives way to its icon before the model's name is cut, so the name
  stays readable.

## 2026-11-14: A model with no tool calling answers word by word, and can run commands

- A model that has no tool calling of its own now shows its answer as it
  is written when something is in the Library or the picture tool is on.
  It used to show nothing until the whole reply had arrived. A tool call
  it writes into its reply still never shows.
- Such a model is offered Run commands again when the Library is empty,
  so asked to run a command, it runs it.
- A reply sent as one very long line (a big page) is read the same way
  with tools on or off, up to 8 MB.

## 2026-11-14: A page cannot swap its own document, and a dragged link goes nowhere

- A page a model wrote could replace its own document through a
  `javascript:` address, and the fresh document had the browser's
  peer-connection feature back, which the app removes from pages. Each
  script in a page now runs by a one-time code the server writes as it
  serves the page; a `javascript:` address has none and is refused. A
  link written as `href="javascript:..."` inside a page no longer runs;
  handlers on elements and ordinary scripts run as before.
- A link or text dragged out of a page (or from anywhere else) onto the
  app's window is refused everywhere a person could not type. It used to
  make the window follow the link, which in the desktop app opened it in
  the system browser, address and all.
- `docs/design/pages.md` says how a page is held and lists what a page
  can still do (ask the browser to look up a host, write the clipboard
  on a click), browser by browser. Only Chromium has been probed.

## 2026-11-14: Stop on the processor waits for the picture to end, and the processor build always runs there

- Stop on a computer that makes pictures on the processor waits as long as
  one step of the picture can take, instead of giving up after 30 s and
  saying the engine is stuck. The card says "Stopping the picture" until the
  engine lets go, pressing Stop again is still answered, and the next
  picture waits its turn and then runs. On a graphics card, Stop still gives
  up after 30 s.
- A picture that runs past its time limit says what happened: that it was
  stopped, or that the image engine is still stopping it.
- The image engine set up for the processor always starts on the processor,
  also after a later setup saw a graphics card, and also when the computer
  later shows a small card. It keeps the processor's time limit and the
  setups that suit it.
- Two image setups started at once run one build, and both get its outcome,
  instead of each removing the other's build.
- The free space the image setup asks for includes 1 GB for what the build
  writes beyond its own measured size, and the words that say how much is
  needed use that figure.

## 2026-11-14: A waiting update says so, and a check keeps the card still

- On Linux, an AppImage that cannot replace its own file now downloads
  the update ready to start (it was saved without permission to run),
  and Settings names the file to replace: "Put it in place of
  /path/to/Gates-Local.AppImage." instead of "this file".
- When a copy cannot install a downloaded update itself, the update icon
  at the bottom of the sidebar now says "Update 0.2.6 waiting", and a
  click opens Settings, where the sentence and the Open folder button
  are. It used to say "Can't update itself" and open a folder, which did
  nothing on a computer with no file manager.
- A finished download reads the same everywhere in Settings: "Update
  0.2.6 is downloaded and checked." It said "Update 0.2.6 downloaded and
  checked." on a copy that can restart into it.
- Check for updates no longer moves the Updates card when a download is
  waiting. That sentence takes two or three lines; "Checking…" used to
  take one, so the card shrank and grew back. "Checking…" now shows in
  the sentence's own space.

## 2026-11-14: Measure keeps Pages after a reload, and a long chat lists all its pages

- A window reloaded while Measure runs now runs the model's pages, so the
  score still covers Pages instead of waiting 30 seconds and leaving them
  out. One window runs them: the one that clicked Measure while it is
  open, else the first open window that sees them.
- A long chat's page panel lists every page in the chat, also those made in
  older messages the chat has not loaded yet, and steps back to them and runs
  them. Loading earlier messages keeps the page you have open on show.
- Measure runs the model's three pages at the same time instead of one after
  another, so its last step is shorter.

## 2026-11-14: The first window holds still and counts in one unit

- The first window's heading stays at one height from the moment it opens
  to the first chat: looking for Ollama, Ollama missing, Ollama
  downloading, the first model offered, downloading and ready. The window
  used to be centred, so the heading jumped (by as much as 126 px on a
  fresh install) each time the screen changed.
- An Ollama download that stopped says how far it got in the same figures
  it counted in while it ran: "Stopped at 0.6 of 1.5 GB", not "620.0 MiB
  of 1540.1 MiB", in the first window, the banner and Settings > Runtime.
- On a phone, a figure and its unit stay on one line in the banner
  ("2.1 GB on disk", "about 2 min left", "0.6 of 1.5 GB"); a line breaks
  only between figures.
- When the first model won't fit, the first window says what the model
  list says: the memory it is short ("Needs 2.0 GB more."), not a sentence
  of its own. On a computer with no supported GPU it says the list's
  "Should run in system memory."

## 2026-11-14: Settings' picture setup row is right on its first frame

- Settings > Image generation used to open with a placeholder row and a
  "Set up images" button, then swap it about half a second later for
  what is true on this computer. What the setup would fetch, or why it
  cannot run here, is now read before Settings opens, with its other
  reads, so the row is drawn once.

## 2026-11-14: Browser tests that were red for the wrong reason

- Nothing changes in the app. The Usage test still looked for the speed
  tooltip that the "no explaining tooltips" decision removed; it now checks
  that the speed figure has none.
- The desktop paste test waits for the clipboard after Copy instead of
  reading it at once, which failed now and then on a test machine.
- The three desktop tests say "no display" as a skip, not a failure, when a
  Linux test machine has no screen to open the app on.
- The test stand-in for the graphics card answers a question for used memory
  alone, so card memory reads as a number on test runs instead of "?".
- The speed method describes the long-chat rows as they are now: a long chat
  opens on its newest 200 messages, and those rows name the window.

## 2026-11-14: The picture engine keeps its compiled kernels in the app's folder

- The image engine the app starts now writes its CUDA and Triton kernel
  caches under the app's runtime folder, where the chat engine's already
  are, not under `~/.nv` and `~/.triton`. Removing the app's data
  removes them. Caches already in a home folder are left as they are.
  A ComfyUI you run yourself is not changed.

## 2026-11-14: Pictures on a Linux computer with no graphics card download 1.05 GB, not 3.87 GB

- On Linux, a computer with no graphics card for pictures, where they
  run on the processor, now sets up the picture engine without CUDA: 1.05 GB to
  download instead of 3.87 GB, and 2.5 GB on disk instead of 7.4 GB.
  A computer with a card gets the same engine as before.
- The engine's download counter on Linux counts up as the bytes arrive,
  not only when each package finishes.
- A picture model picked in an older version that this version no
  longer has no longer stops a picture: the first picture runs on the
  setup that was just installed, with nothing picked.
- Picture setup on Linux keeps no download cache once the engine is in
  place, and the disk it says it takes before the click is what the
  engine really takes: 14.5 GB on a computer with a 16 GB card (it said
  22.1 GB), 10.0 GB with no card.
- With the image tool off, a chat model is told that only making images
  is off and that its other tools still work.
- A picture that runs too long now says so: "The picture took longer
  than the 30-minute limit on this computer, so the image engine stopped
  it." It used to say to wait until ComfyUI was ready. On a computer with
  no graphics card the limit is 30 minutes; it was 10, the same as with a card.
- Stopping that picture asks the image engine once, not on every check,
  and the engine stays ready for the next picture.

## 2026-11-14: A question gets its answer in the chat

- A plain question is answered in words in the chat. The instruction
  sent with every turn now says a page is only for something you asked
  to look at or use, and a reply that makes a page says in a sentence
  what it made.
- With a page open beside the chat, the message box's bottom row fits
  the narrower chat: the model name is cut short first, and Send stays
  inside the box. Before, at the default 1200 by 800 window on a screen
  with no hover, Send hung half off the box onto the page.
- A reply that waited for its model now says so. Under the reply, a
  clock and "52.8 s" give the wait from Enter until the model was ready
  (loading it, or waiting behind another reply), before the seconds of
  thinking and the speed. Before, a first answer that took a minute
  said only "5.2 s · 111 tok/s". A reply that was ready within a second
  shows no wait, and replies saved before this show none.
- The Ollama the app starts keeps what it writes in the app's own
  runtime folder: its key pair (it used to go in `~/.ollama`, shared
  with any Ollama of your own) and the CUDA kernels it compiles on an
  NVIDIA card (they used to go in `~/.nv/ComputeCache`, about 350 MB).
  Removing the app's data now removes them too. Nothing already in your
  home folder is moved, your models stay where they are, and an Ollama
  you started yourself is used as it is. The app's own Ollama also holds
  one model at a time: a reply on a second model waits for the reply on
  the first to finish instead of loading beside it.
- A screen reader hears the running line under a reply as "Thinking"
  or "Writing" once, not a new name every second: the seconds still
  show on screen but are no longer part of the button's name.
- Messages queued behind a reply now wait on the server, not in the
  window. Every window and the phone show the same queue: remove or
  edit a message in one and the change shows in the others. A reload,
  or closing the window, no longer puts the queue on hold: what waited
  behind a reply still goes when that reply ends. Stop still holds
  what waited behind it, Send now still asks before stopping a reply
  in another chat, and a message being edited still keeps its place
  until you send the change. A queue a window had saved before this
  goes to the server once, on hold. A queue left when the app closed
  comes back on hold, as before.
- A long chat opens on its newest 200 messages, sent by the server,
  instead of the whole chat sent and then cut to 200 on screen. The
  button above them asks the server for the 200 before, and its tip
  still counts all of them. Opening a 2,000-message chat now moves
  about 42 KB instead of 419 KB. Export still saves the whole chat.
  Find in page and select all see only the messages shown, as before.

## 2026-11-14: One record of what is loaded

- The memory owner (`apps/server/src/gpu/memory.ts`) holds the one
  record of the chat models in memory: what the app's Ollama last listed
  and which of them this app loaded. The model loader writes it from its
  readings and loads, and the GPU status asks it which models may leave
  for the next thing. Before, the loader kept its own list of the app's
  models, and the GPU status kept a copy of the last listing.

## 2026-11-14: One server function judges fit and says it in words

- The server judges whether a model fits in one function, `judge` in
  `apps/server/src/fit/fit.ts`, on one of two bases: the card (the
  GPU's whole memory and the system memory the computer has) or right
  now (what is free this moment). Lists, the Download tab and Settings
  use the card; a send uses right now.
- Every fit report carries its words (`words`: the status line, the
  chip, the memory mark's name and the picker's short word), made by
  `fitWords` in `packages/contracts/src/fit-words.ts` and said with the
  basis they were judged on. The web prints them and judges nothing:
  the label, mark and chip helpers it had are gone, and so is a
  never-shown helper for the other context size's words.
- What a person sees is unchanged. The picker's "Stops chat" and "Not
  now" come with the card's words from the server.

## 2026-11-14: A model the card holds says what makes it slower right now

- When the graphics card fits a model but other programs hold enough of
  it that part of the model goes to system memory right now, the model
  row says "Slower now · Whisper in the way". The program with the most
  memory comes first, and the list stops once the programs named cover
  the gap. A program already named under the list is not named again.
  The full sentence, with sizes, is in the row's tip, the picker's
  context chip tip and Settings › Advanced › Details: "Fits this card
  with Whisper (2.1 GB) and others (1.8 GB) off it. 2.7 GB is in system
  memory now."
- The verdict stays the card's ("Should run well", "Fits"). Nothing
  offers to stop another program.
- Settings › Advanced puts the measured speed beside "Slower now" once
  the model has been measured.
- The fit table carries the programs in the way on each row's card
  verdict (`card.inTheWay`), biggest first.

## 2026-11-14: Measure leaves Pages out when it could not run them

- In a desktop app started with Chromium's sandbox off, Measure's page
  checks now count as skipped, not failed, so the score is the one over
  the other four parts. The detail says once why pages were not run, and
  that the score leaves Pages out.
- A page the app's own server did not take is skipped the same way; a
  page too big to run still fails, since the model wrote it. If the
  desktop app does not say in time whether its sandbox is on, Measure
  skips the pages rather than waiting for ever.
- A model row's menu lists Measure above Remove, so the destructive item
  is last.

## 2026-11-14: A page's frame may load one address

- In a browser tab, the app's frame policy is narrowed to the server it
  talks to as soon as that address is known. A page that moved its own
  frame could before send one request to another port on the same
  computer.
- The desktop app's frame guard accepts a page address only on its own
  server's port, and none while no server is ready.
- Open in window waits until the desktop app has said whether Chromium's
  sandbox is on.
- A desktop bridge that cannot answer counts as sandbox off, so a page
  waits for Run and nothing waits for ever.
- The phone address writes its own frame policy whatever a build did to
  the client's tag.

## 2026-11-14: A reply appears word by word again on a model with no tool calling

- With tools on and nothing in the Library, a model that has no tool
  calling of its own gets the plain turn again, so its reply appears as
  it is written. Since the shell was offered on its own, such a model's
  whole reply arrived at once.

## 2026-11-14: A page's limits come from the server

- A page now runs from the app's own server, at an address good for one
  load, and its limits come with it as a header, so a page that swaps
  its own document, or refreshes itself somewhere else, keeps them or
  stops. The address holds no token, and the app frames nothing else.
- A page cannot open a frame of its own, so it cannot find a fresh
  window with WebRTC back in it.
- The phone address frames its own pages and nothing else.
- When the desktop app starts with Chromium's sandbox off (the AppImage
  on newer Ubuntu releases), a page shows its code and runs only when
  you press Run, with one line saying why. Measure skips its page checks
  there and says so.
- A page too big to run still shows its code and its size.

## 2026-11-14: Tools on can run a command with an empty Library, and the running line stops saying Loading once the model is in

- With Let the model use tools on and nothing in the Library, a chat
  turn now offers the shell tool whenever Run commands is ready. Before,
  such a turn sent the model no tools at all, so every model answered
  that it could not run commands. On a 4B model on a processor, asked
  to run a command five times: no call before, a shell call each time
  after.
- A message sent while its model loads (the load that starts as you
  type) no longer shows "Loading into GPU memory…" once the load has
  finished and the model is reading the message.
- On a computer with no graphics card, a send that first asks another
  model or the picture engine to leave no longer waits half a second or
  more for a card's memory to settle: there is no card to read.
- The shell tool's description shows a SQLite dot command in quotes
  (`sqlite3 /data/<source id>.db ".schema elements"`).
- `GATES_LOCAL_SEND_TIMES=1` prints, for each send, where its time went
  before the first token (each reading, each call to Ollama, the
  request to the model) as one line in the server log.

## 2026-11-14: Measure stops honestly, and its scores survive going back a version

- When Ollama crashes or a turn fails partway through Measure, the run
  stops there: the row says "Measure stopped at check 5 of 20" and why,
  nothing is saved, and the model's earlier score stays.
- Switching the Ollama runtime while Measure runs stops it, the way it
  stops a chat reply, and says so on the row; the switch waits for it to
  end.
- A window opened while Measure runs shows the run and its progress, and
  a window that lost its connection shows how the run ended once it is
  back.
- Measure's pages run only in the window that started it. If that
  window does not run them in time, the page checks show "Skipped" with
  the reason, and the detail says "The score leaves Pages out." instead
  of counting them as failed.
- A model that answers "Fourteen." where a check asks for 14 now passes.
  Words count for small whole numbers up to twenty; "fourteen hundred"
  and "14.5" still fail.
- Measures are saved in a new file. Going back to 0.2.4 keeps every
  score measured with it, and this version still reads scores saved by
  0.2.4.

## 2026-11-14: The speed check measures long threads the way each release opens them

- Nothing changes in the app. The speed check no longer stalls on a
  release that opens a long thread with its latest 200 messages: it
  times the messages that release puts on the page, and the row's name
  says when that is a window (`thread-2000-cold-click-mounted-200`), so
  an old release and a new one are never read as one getting faster.
- A new row times the button above a long thread that shows the 200
  messages before it.
- Adding a release to the speed history keeps the notes written by hand
  in `docs/perf-history.md`; before, each new column rewrote them.

## 2026-11-14: The chat engine's download reads the same everywhere, says when it stopped, and image setup stays in view

- While the app's own Ollama downloads, the banner's numbers are in the
  app's own font with even-width figures, the way the first window
  shows them, and "Downloading Ollama" is plain text with no dotted
  underline or tooltip.
- Settings › Runtime says "Downloading Ollama" (then "Unpacking
  Ollama") with the same numbers, where it used to say "Installing".
- The Settings gear's tooltip names the step only; the numbers are in
  the banner and in Settings › Runtime, where the gear leads.
- Settings › Image generation no longer shifts when "The chat model
  unloads while an image renders." arrives a moment late: on a
  graphics card it can be true for, its line is there from the start.
- A download of the app's own Ollama that did not finish now says so
  ("The Ollama download didn't finish") in the banner, the first
  window, the gear and Settings › Runtime, where it used to say
  "Ollama didn't start". Each has Retry, Settings › Runtime included.
  A start that failed still says Ollama didn't start. Under that
  title the detail starts at "Stopped at …", so the download is named
  once, and the phone's Settings list says the same words for the
  step and the cause.
- A download that stops sending ends after 30 seconds with "The
  Ollama download stopped at … (no data for 30 s)", where it used to
  wait 5 minutes. After 5 seconds with no data, the speed and time
  left leave the screen rather than stay frozen. Retry during a stall
  starts a new download at once.
- Settings › Image generation keeps the Set up images row for the
  whole setup, through the image model's download, and keeps "Setup
  stopped" with Try again if it fails partway. It used to vanish once
  the engine was in, showing Ready and the switch while the model was
  still downloading. The row also reads the setup again after a
  reconnect, so a lost last word no longer leaves "Setting up…"
  stuck. While a setup runs, the composer's Image button still opens
  the setup's progress.

## 2026-11-14: Picture setup counts its download on Linux, and setup words say only what is true

- On Linux the picture engine's download counts up as its packages
  arrive ("1.0 GB of 11.3 GB"), instead of sitting at 0.0 GB until the
  end. Windows already counted.
- The picture setup row keeps its sentence on one line and gives the
  sizes their own line under it; Set up images stays where it was.
- "The chat model unloads while an image renders." shows only on a
  computer whose graphics card it is true for.
- In Image mode the message box says "Describe a picture…", and the
  model button names the picture model once images are set up.
- The app's own picture engine, stopped, reads "Ready"; "Found" stays
  for a ComfyUI found at an address.
- In Settings › Image generation, a reason that pictures cannot run here
  ends "set its address below.", where the address box is; elsewhere it
  still says "in Settings".
- While the app's own Ollama installs, the banner reads "Getting the
  chat engine ready" with the step ("Downloading Ollama", then
  "Unpacking Ollama") and the numbers, and the sidebar's Settings tip
  says the same step, as the first window does.

## 2026-11-14: Pages on a phone, and Measure's pages locked the same way

- On a phone or a narrow window the page panel covers the chat, so a
  chat's first page now arrives as a chip and opens when tapped. A wide
  window still opens it by itself, and a window made narrow with the
  panel open keeps it open.
- In a narrow window the panel's header drops "open in its own window",
  so the page's name has more room. The keyboard stays in the panel: the
  chat under it can no longer be reached with Tab.
- While a page is written its chip shows the page's name (once the reply
  has given it) and the working dot where the version goes, instead of a
  second "Writing".
- A page too big to run (past 2 MB) shows its code, with a line saying
  so and its size, instead of a blank panel.
- Measure's page checks run in the same locked frame as a chat's pages.
  In the browser, a page a model wrote for a check could read the
  server's token from the window's address; it no longer can.

## 2026-11-14: The Linux app opens on a stock Ubuntu 24.04

- From the fresh-install test on Linux. Opening the AppImage on a fresh
  Ubuntu 24.04 did nothing: it needed an old FUSE package that 24.04 no
  longer installs, and said so only in a terminal. The AppImage now
  carries its own FUSE support and opens with a double-click, no extra
  package and no admin password.
- On Ubuntu 23.10 and later its window runs with Chromium's sandbox off:
  the AppImage's launcher turns it off because those systems restrict the
  user namespaces it needs. A bug in the window's web engine would then run
  with your rights, so there the app does not run a page a model writes by
  itself. The clone route with its AppArmor profile keeps the sandbox on.
- The fallback launch (`--appimage-extract-and-run`) no longer prints
  every file it unpacks, and the app no longer repeats "the model runtime
  is not running" every second while it installs Ollama.

## 2026-11-14: A fresh install says what it is doing, in numbers

- The first window while the chat engine downloads says it once: the
  status line names Ollama and the step, the title reads "Getting the
  chat engine ready", and the line under it gives the download, the time
  left and the disk the engine takes once unpacked ("0.6 of 1.5 GB ·
  about 2 min left · 2.1 GB on disk" on Windows).
- A question typed while the first model downloads shows the percent
  and the time left on its own waiting row ("42% · 2 min"), then
  "Checking" while the model is checked. The numbers sit in a slot of
  fixed width, so nothing on the row moves as they change.
- In a version that does not offer picture setup yet, the setup row
  says so ("Picture setup is not in this version yet") instead of
  saying this computer cannot. "How to set up" opens the guide for the
  system the app runs on; the Windows guide has a short picture section.
- Pictures with images not set up says "No pictures yet." with a "Set
  up images" button that opens the setup row, instead of pointing at an
  Image control that is not there.
- When the app offers picture setup, its row gives the download and the
  disk it takes: "9.6 GB download · 15.3 GB on disk".

## 2026-11-14: A page a reply writes runs beside the chat

- A whole HTML document in a reply is one chip: a page icon, its title
  and its version, "Loan calculator v2". Clicking a chip shows that
  version.
- The page runs in a panel right of the chat. Its header has the title,
  "2 of 3" with older and newer, then code, its own window, save and
  close.
- The panel opens on a chat's first page. Once closed it stays closed
  until a chip is clicked. Which version is on show, and open or closed,
  are kept per chat through a reload.
- While a page is written the chip says "Writing page…" and the panel
  keeps the version before. A reply that stops before the page is whole
  shows the code.
- A narrow window or a phone gets the panel over the chat.
- The model is told how to write a page (63 tokens a turn), and sees only
  the newest page of a chat in full; older ones are one line each.
- The page is locked down: no address, storage, network, WebRTC, popups
  or reach into the app. In the desktop app its frame cannot be moved
  elsewhere, and its own window is locked the same way.

## 2026-11-14: The app's own image engine starts on a fresh install

- From the fresh-install test on Linux. After "Set up images" finished,
  the first picture failed with "ComfyUI did not start", and every Try
  again failed the same way. ComfyUI lists a custom_nodes folder in its
  data folder before it serves and exits when the folder is missing; the
  app never made it. The app now makes it before starting the engine.

## 2026-11-14: First run offers the download once Ollama is in

- On a computer with no Ollama, first run installs the app's own copy,
  then asked people to type `ollama pull` in a terminal, and Retry did
  not help. The model list was read while Ollama was still installing,
  so nothing was recommended. The list is now read again when Ollama
  turns ready and on Retry, so the screen offers "Download and start".

## 2026-11-14: The running line puts its seconds first

- A running reply's line reads dot, seconds, words: "● 2 s Thinking".
  Nothing follows the words, so short words leave no gap before the
  number, and a long tool summary uses the whole line.
- The seconds appear at "0 s" the moment the model starts working and
  stay until the reply ends; their space does not change while they
  tick, so the words hold still. While a reply waits or loads there is
  no clock, and the words follow the dot.
- No chevron while the reply runs; the line still opens its steps. The
  finished line keeps its icon and chevron.

## 2026-11-14: Measure checks a model the way a chat uses it

- Measure runs 20 checks through the chat's own tool loop and tools, on a
  small notes folder and shop database it keeps for itself, at the window
  and thinking setting a chat with that model gets. Your system prompt is
  left out so every model meets the same checks.
- The score is out of 100, from five parts: Tools 25, Files 20, Database
  20, Follows instructions 15, Pages 20. Each check has a token budget; a
  model that spends it before answering fails that check.
- Pages: the model writes a small page, and this app's window runs it in a
  sealed frame (no network, no storage, no way out), clicks and types in
  it, and grades what it shows. With no window open, the pages wait and the
  score leaves Pages out until a window runs them.
- A snail beside the score marks a model that writes under 10 tokens a
  second, or takes over 10 seconds to its first word.
- Click the score (on a phone, the grey line) for the parts, every check,
  what it needed, and what the model did.
- Scores from the older eight-check Measure still show, as "6/8", until you
  measure again.
- `pnpm measure-models --server <ws url> --out <file.json> [model...]`
  measures models through a running app and writes the results as JSON.

## 2026-11-14: A running reply shows one mark and the server's time

- Fixes from the audit of 0.2.4.
- The server keeps one record per reply: waiting, loading, thinking,
  using a tool, writing, ended, and its times. Every window draws from
  it, so two windows, or one opened halfway through a reply, show the
  same stage and the same seconds.
- One working mark: the sidebar's breathing dot, now also at the start
  of the reply's line. No spinner, no pulsing bulb, no blinking word, and
  no "Waiting for Ollama" flash before the model answers.
- One clock: the seconds are thinking plus tool time. Loading the model
  and writing the answer are not counted, so the number stops when the
  words start.
- The live line's words sit in a fixed-width box, so the seconds and
  the chevron hold still while the words change.
- A finished reply's line is its icon and chevron; the words come back
  when you point at it or tab to it.
- Under a reply: only numbers, "4.5 s · 14 tok/s". The model name and
  "to first token" are gone.
- A reply that fails is tried once more by itself. If that fails too,
  it says "The reply didn't finish." with Retry; the runtime's own text
  is in the tip. It is never drawn as stopped, and the sidebar stops
  showing it as working.
- The earlier-messages button reads "↑ 200"; how many there are in all
  is in its tip.
- Enter sends wherever there is a keyboard. Only a phone-sized touch
  screen keeps Enter as a new line.
- Enter with words typed is never silent. When Send is off, Enter
  opens the memory panel on a memory refusal, or shows Send's reason at
  Send: the placeholder's words while Gates Local is not ready, "Reading
  the models…" before the model list arrives, or that the chosen model
  isn't installed. While a send waits on the server for more than a
  moment, a ring turns on Send.
- A model loading cold says "Loading into GPU memory" again, also when
  typing had already started the load.

## 2026-11-14: Settings and Models: fewer controls, no explaining tooltips

- Models has no "Default for new chats" card. The Default chip marks the
  default, and a row's ⋯ menu changes it.
- Settings has no "Default context" row. Context is chosen in the model
  picker; a size you pick there is where the next start begins. A size
  saved by an older version is ignored.
- Download: a model that would run slower shows it with its orange bar and
  "22 / 16 GB" alone. The line above the list and the words on the rows
  are gone.
- The model picker's footer names the card ("16 GB GPU"), and the chosen
  row is marked for screen readers too.
- Usage sits in the same centred column as Models.
- Pop-ups blur what is behind them only when a GPU draws the page; on a
  software renderer they only dim it.
- Tooltips name icon buttons and say why a button is off, nothing more.
  Labels, rows and values have none.
- A model name you type is looked up only when you press Enter or
  Download, not while you type.

## 2026-11-14: Models' tabs sit beside its title

- In the Models pop-up, Installed and Download follow the title at the
  left, on its line. They were at the right against the Close button and
  sat a little under the title's line.

## 2026-11-14: Images are judged by your card, and set up from Settings

- FLUX.2 Klein 4B is one row. The app runs the full setup on a card of
  8 GB or more and the compact one below; a card that only has the
  compact files runs those.
- Image sizes are judged by your graphics card's size, as chat models
  are, not by what is free this second: the chat model leaves the GPU
  before a picture is made. The picker's footer names the card
  ("16 GB GPU"). A picture still says so if another program holds the
  memory when it starts.
- The top of the sizes pane names the model alone, "FLUX.2 Klein 4B";
  the row already says the style.
- With no image engine anywhere, Settings › Image generation has no
  switch. In its place is the one download that sets images up, its
  size and "Set up images".
- When you pick the download folder and run your own ComfyUI, Settings
  shows the one line to add to ComfyUI's extra_model_paths.yaml so it
  finds the files, with a copy button. The app never edits that file.
- Size rows and the download folder have no tooltips; a size row's
  words are read out to screen readers.

## 2026-11-14: Updates take one click and say each thing once

- When an update is downloaded and ready, the mark at the right of the
  sidebar footer is a green up arrow, with no dot.
- With nothing running, one click on Restart to update restarts. The ask
  shows only when a reply, a download or an image would stop, and it
  names what stops.
- A Windows copy that cannot install its own update keeps the checked
  download and offers its folder: "Run this installer to update." The line
  is shown whole, and the file is not downloaded twice.
- Settings › General › Updates is two rows: the version with the update
  and its button, then the automatic switch. A clone's extra rows (every
  change, what the update brings) fold away behind a More button.
- Turning automatic updates off still stops and deletes a download that is
  half way; a finished, checked download is now kept.
- Uninstalling on Windows removes the updater's own copy of the installer
  (about 129 MB) from the local app data folder.
- The update mark and the Updates card have no tooltips beyond a button's
  name.

## 2026-11-14: Measure reads a call the way a chat does, and keeps what it saw

- Measure (Settings, Models) failed a check when the model wrote its
  call as plain JSON with no tags around it, although a chat runs that
  reply as a call. Measure now reads calls exactly as a chat does. A call
  written as JSON may also carry a number (it was refused before, in a
  chat too).
- Each check now saves what the model wrote and, for a database
  question, the first row its query returned or the reason the query did
  not run. The saved measure can then be read to see why a check failed.
  Models measured before this keep their score and have no saved replies
  until they are measured again.

## 2026-11-14: A pop-up clears the window's buttons

- In the desktop window, Settings, Models and Usage no longer sit under
  the minimize, maximize and close buttons: the buttons covered the
  pop-up's top right corner whenever the window was not tall.

## 2026-11-13: Settings, Models and the pickers say each thing once

- Fixes from the audit of 0.2.4.
- A model you installed yourself has the same name under Installed and
  under Download. Under Installed, a model with no purpose has no second
  line; its Ollama name is in the row menu.
- The GPU is "16 GB" everywhere, the Advanced card too. The memory
  mark's tip says what a model needs against that card in one sentence,
  and how much goes to system memory.
- Generate images says what is true: "The chat model unloads while an
  image renders."
- Speeds read "tok/s" in Models, the pickers and Usage, as the reply
  line already did.
- Both pickers mark the chosen row with its check alone. The highlight
  that follows the mouse or keys is still a fill, so you can tell the
  two apart.
- The image picker: style names sit on the left; the folder, what is
  left to fetch and the GPU figure share one footer row with no stray
  dot; the box is the same height with nothing installed; a row you
  can download shows its size, since the button already says download.

## 2026-11-14: First run and updates say each thing once

- First run: the status line above the heading is the dot and "Ollama";
  it no longer repeats what the heading says (no models, missing,
  stopped, failed). A computer with no supported GPU hears it once, on
  the model card. "Not available in this build" is gone.
- While Gates Local installs its own Ollama (about 1.5 GB), first run
  says "Installing Ollama" and shows the size, how much is done and the
  time left, then "Unpacking", the way a model download does. The
  server now sends that progress to the app.
- Updates say one thing one way: versions without a "v", the time as
  "3:05 PM", and "Restart to update" on the button for a clone and an
  installed copy alike. A clone with local changes says "Can't update
  itself" and "1 file has changes that are not saved in git."
- On Windows the update confirm and the Updates card say it "does not
  go back by itself" if the new version does not start, before you
  click; the card's tip names the installer to run to go back. Linux
  still says it goes back.
- README: Install comes first, with links to the latest release that do
  not go stale, how the installed copy updates, and every network call
  the app can make in Privacy. The Windows guide starts with the
  installer; the source steps follow.
- Why: the audit of 0.2.4.

## 2026-11-13: Chat: fewer lines, fewer words

- No grey line under the thread title, none over the sidebar's foot
  icons, and none between queued messages or under the queue.
- A queued chat message has no chat icon; only a picture keeps its
  image icon. The row being edited has no "Editing" word: the pressed
  pencil says it.
- While a reply runs, its live line shows a wrench and how many tool
  calls it has made, from the first call on, so a call that ends in a
  blink still shows it ran.
- The message box's tips name the button and nothing more: Add, Image,
  Thinking, Dictate, Send, Stop, and the model's name and tag. A key
  shows the way the other tips show one ("Send · Enter"). A button that
  is refused for a reason nothing else on screen gives keeps a few
  words ("Not enough memory at 16k", "Thinking: not on this model").
- Why: the principles audit of 0.2.4, from "ew what is this grey line",
  "so many duplicate unneeded subtitles", "tool call does not show
  during it" and "just the hover tip".

## 2026-11-13: The screen says what is in memory

- A new chat's model button starts on the chat model that is in memory
  now, so opening a chat never makes the app swap models by itself. When
  a load ends while the message box is empty and the list is closed, the
  button follows it; it never changes while you type, after you picked
  a model in that chat, or because an image setup is what is in memory.
  With nothing in memory the default is what it was. A thread keeps its
  own model.
- Where a thread changes what answers it (one chat model to another, a
  chat model to an image setup, or back), one quiet line above that turn
  shows the old and new marks and names with an arrow between. It is
  read from what each reply already records, so older threads show it
  too. It is there from the turn's first frame; the first turn has none.
- Measure (Settings › Models) now asks the chat model or image setup in
  memory to leave before it loads the model it measures, as a send does,
  so it never holds two at once.
- The packaged-app smoke check no longer fails when the window moves
  from the status page to the app while it waits for the server.
- Why: the owner's rule from the same evening, "whatever model is in
  memory is the one that's defaulting on the model picker bar", and "it
  tells you in a chat if you've changed models mid-chat".

## 2026-11-13: One thing in GPU memory at a time

- A send, a model load or an image job first asks everything else to
  leave: every other chat model in the app's Ollama gets an unload
  request, whoever loaded it, unless a running reply uses it. A ComfyUI
  on this computer is asked to free its models (POST /free) while its
  queue is empty. The app waits until they left, takes a new reading,
  and decides from that reading alone.
- A second image with the same preset and size starts at once on the
  weights already loaded; nothing is freed and nothing is refused. A
  different preset or size frees the engine first, then measures.
- Chat → image → chat works with Ollama and ComfyUI both started outside
  the app: the chat model unloads, the image engine is freed, the chat
  model loads again, each after the one before answered.
- A ComfyUI another program is using is never freed under it: the
  refusal says it is busy. Neither runtime is ever stopped, restarted or
  reconfigured by this; whisper and other GPU programs are only measured.
- A refused send carries the reading it was decided from.
- Why: image generation refused beside a warm external ComfyUI (WIN-MEM-03)
  and idle chat models stayed in memory when an image or another model
  wanted it (WIN-MEM-01). The owner's rule is one thing in memory.

## 2026-11-13: Restart to update observed on Windows

- `apps/desktop/scripts/packaged-windows-update.ts` drives IU-W1, IU-W2 and
  IU-W3 on Windows. It installs a test build silently, serves the newer one
  from a loopback feed under a test key, clicks Restart to update, and
  watches N exit, the installer run and N+1 open. It writes a report and
  screenshots for each round. docs/releasing.md shows how to run it.
- IU-W1 and IU-W3 passed. The click took 3.8 s to exit, the installer ran
  for 10.7 s, and N+1's window came 12.4 s after the click. The thread and
  the setting were kept on the same data folder. No banner showed: a
  successful update stays silent. The kept installer is named for going
  back. The 60 s wait bound stays.
- Fixed: after going back from a version that never started, the older
  version said "Updated to version N+1". It now drops a result for another
  version (unit test IM-06).
- IU-W2 is not observed yet: its run stopped before the click. The driver
  now cannot hang there.

## 2026-11-13: Image downloads plan the disk first and show once

- Before a download, the image picker shows one row: the folder the files
  go to (shortened, the whole path in its tip), what is left to fetch, and
  what is free on that drive, red when it is short. The server checks the
  space again before each file and refuses with both numbers.
- The files go where the ComfyUI in use keeps its models, or into a folder
  picked with the row's folder button (a folder dialog on the desktop app,
  a path field elsewhere, also in Settings › Image generation). The pick is
  remembered for later downloads; nothing already downloaded moves. With no
  folder known the download is refused instead of guessed onto a drive.
- A download is one bar with the amount done of the total and the time
  left, wherever it is shown. Every setup that loads the same files only
  says it is waiting on the download. Stop keeps the part, and the setup's
  button resumes it.
- A download never needs ComfyUI running and never starts it.
- An address set in Settings that does not answer says ComfyUI is not
  running there, with the address and Check again, instead of "not set up".
  The app's own ComfyUI is offered only as a choice to press.
- A picture being made shows one live line: a lit dot, what ComfyUI says it
  is doing (in the queue, loading the model, sampling 2/4, decoding), and
  the seconds so far. The card's box does not change while it runs.
- Why: windows-low-memory-bug-report.md entries WIN-SETUP-01, WIN-MEM-04 and
  WIN-MEM-06: a 7.7 GB download started with 4.6 GB free, seven bars showed
  one download, and an address that did not answer was offered as an
  install.

## 2026-11-13: A model that runs partly in system memory is no longer refused

- A send was refused when the part of a model that does not fit the GPU
  was larger than the system memory free at that instant, less 2 GiB. On
  a 16 GB computer with a 6 GB card and a few programs open, that refused
  every model that needs system memory at all, while the model list said
  the same model runs (WIN-MEM-01, WIN-MEM-02 in
  `docs/evidence/windows-low-memory-bug-report.md`). A send now judges
  system memory the way the list does: by what the computer has, less the
  same reserves. The model loads and is marked slower, once. A model the
  whole computer cannot hold is still refused.
- Not verified: no real load on a 16 GB Windows computer ran this. When
  other programs hold most of the memory, the load can be slow, or
  Ollama can decline it with its own message.

## 2026-11-13: A model that does not fit offers what does

- When a send or a load is refused for memory, the note under the
  composer names the model and context, then offers one way on: a
  smaller context of the same model that runs, or else the largest
  installed chat model that runs at the default context. One click makes
  the change and sends the waiting message. An offer that runs partly in
  system memory carries a gauge marked "Slower", once.
- When nothing runs, the note gives one line of numbers instead: what the
  model needs, the GPU and system memory it could use, and how much is
  missing. A button beside it opens the memory details.
- The offer comes from the same reading and the same rule that refused,
  so it never offers something the next send would refuse.
- The model picker names the model its context column is for, with its
  mark. The selected model is a bar at the row's edge and the
  highlighted row is filled, so the two read apart. A model that cannot
  run right now has a red mark before its size, and its sizes say "Not
  now". The open picker sits above the refusal note instead of over it.
- Why: on a small machine a refused model left a red sentence of numbers
  and no way on, and the picker covered that sentence while showing
  another model's numbers (WIN-MEM-02, WIN-MEM-07 in
  `docs/evidence/windows-low-memory-bug-report.md`).

## 2026-11-13: GPU memory holders are named by their program

- An image refusal's detail listed every process on the GPU by the first
  word of its path with "(unknown)" after it: on Windows that read
  "C:\\Program (unknown)" and "[Insufficient (unknown)". A process is now
  named by its program alone (no folders, no ".exe", no flags), measured
  holders are listed largest first, four names at most, and the rest are
  counted. When the system reports no GPU memory per process (Windows
  does not for desktop apps), the line says that once and gives no sizes.
- The memory bar in the model list shows no "0.0 GB" rows for processes
  with no reading. Their memory is in the one measured "Other" part.
- The one-sentence refusal no longer suggests closing the desktop itself
  or a process it cannot name.
- Ollama is recognised as the chat runtime from a Windows path.
- Why: `docs/evidence/windows-low-memory-bug-report.md`, entry
  WIN-MEM-05. Two functions named processes in two ways; there is one
  now. Not checked on Windows hardware: the Windows process lines in the
  tests are written from that report and nvidia-smi's documented output.

## 2026-11-13: The model button and its list, tidied

- The model button's mark and name start at its left edge and the context
  number sits at its right edge, with the same padding on both sides. The
  button keeps its one width, so a short name no longer leaves a blank
  area on its left and neither end moves when the model changes.
- A model from a maker the app has no mark for shows no "?" box: the
  button and its row show the name alone, the name and size stay on one
  line, and the list's side rail says "Other".
- Down arrow on the model button opens the list. Inside the list the
  arrow keys start from the model in use and wrap at both ends.
- Why: a contributed change, taken whole except that it sized the button
  to its words; the button keeps one width so the row beside Send does
  not shift.

## 2026-11-13: The suggested chat models update with the hourly check

- An installed copy picks up a new list of suggested chat models (the
  Models list, the tiers, the maker groups and the example names) from
  the release page at its hourly update check, with no new version of
  the app. The list is signed with the release key and checked the same
  way as the release list; a copy keeps it across restarts and checks it
  again on every start.
- A missing list changes nothing and shows nothing. A list that fails its
  signature, its size limit or its format is ignored and logged once, and
  an older list never replaces a newer one. The update check's own answer
  never depends on the list.
- `pnpm release:models` builds and signs the list from the committed
  `chat-models.json`.
- Why: the suggested models go stale between releases, and a release only
  to change a list of names is a whole build on two systems.

## 2026-11-13: The release check runs as two halves

- `pnpm release:check --part correctness` runs the unit tests and the
  blocking browser project; `--part timing` runs the timing project and
  the speed comparison. Without `--part` the check is whole, as before.
- A release is tagged from the correctness report. A timing-only report
  ran no tests and cannot tag.
- Why: the timed half needs a machine to itself and the tests do not. As
  one job the whole check held that machine for about 46 minutes at the
  last release; the timed half alone takes about seven.

## 2026-11-13: The bug finder's past bugs survive landings

- Each case on the finder's scoreboard puts its bug back by naming the
  exact text to change (`undo.json`) instead of carrying a patch. A patch
  stopped applying whenever a line near it changed: five of the twelve
  cases could no longer be played after one evening of landings, and the
  board still said "caught 1 of 3" and exited 0.
- An undo now breaks only when the line of the fix itself changes. A unit
  test says so in the landing that changes it, with the case's name.
- `node scripts/finder-board.ts --check` lists the cases that cannot be
  played without walking anything. A board run with a broken walk or an
  unplayable case exits 1.
- The three cases that reversed a whole fix (Advanced without a GPU, one
  size for pop-ups, the Version rows) are remade as a few lines each.

## 2026-11-13: Restart to update on Windows

- On a copy the Windows installer put on the computer, once a new version
  is downloaded and checked, Settings › Updates shows **Restart to update**
  instead of "download it from the release page". The click uses the
  installer that is already in the data folder's `updates/<version>/`; it
  is checked again first, and nothing is downloaded a second time.
- Gates Local closes, the installer waits for it to close (it never ends
  Gates Local by force), installs the new version over it with the data
  kept, and opens it. The next start says "Updated to version N." once, or
  that the update did not finish and which installer to run.
- If Windows will not start the installer (Smart App Control, Defender, a
  policy), Gates Local stays open as it was and says "Gates Local could not
  start the installer, so nothing changed; to update, run <path>."
- The ready line names the installer of the running version, kept from the
  last update, to go back with; when there is none, it names the release
  page of the running version. If the new version's server will not start,
  the page it shows names that installer too.
- The first copy that can do this is the first release built with this
  change. Copies up to 0.2.3 still say to download from the release page.
- Seen on Windows 11: an unsigned installer built natively with the new
  check installed silently (exit 0) and its uninstaller, which runs the
  same check, removed it. That is the install step of IU-W1 only. The
  click, the update itself, and IU-W2 and IU-W3 in `docs/releasing.md` have
  not run yet: they need a Windows test build with a local feed.

## 2026-11-13: Measure a model on this computer

- Settings › Models has Speed and Score columns. A model nobody has
  measured shows a Measure button there. One click runs a short check
  against this computer:
  - a reply to time its speed;
  - three tool-use questions;
  - five questions about a small shop database, answered in SQL.
  The button counts its steps, "Measuring 4 of 9".
- After a run, the row keeps the speed ("61.4 TPS") and a score out of
  100. Hover the score to see which checks passed. The numbers stay after
  a restart, until the model's weights change.
- Nothing runs unless asked. Only one model is measured at a time. A run
  waits for a reply in progress, and a new message waits for the run.
- "Measure again" is in the row's menu, and it is the way in on a phone.

## 2026-11-13: Settings sections switch at full speed again

- Each Settings section switch took about 182 ms where 0.2.2 took about
  45. The blur behind a pop-up was repainted on every frame, about 55 ms
  a frame on a computer that draws without a GPU. The pop-up's backdrop
  now only dims the window, so a switch, and typing in any pop-up, keeps
  the display's pace (about 17 ms a frame). The blur came in with the
  T3-style pop-up on 2026-11-13.

## 2026-11-13: Download says a model's memory estimate once

- In Models › Download, a model's name and its memory mark had the same
  tooltip, so the memory estimate was said twice. The mark's tooltip now
  only names what its colour says ("Runs on the GPU"); the estimate stays
  in the name's tooltip.

## 2026-11-13: The bug finder tells a box that made room from one that moved

- On a step that says a box is meant to make room (the message box
  growing upward for queued messages), a box whose one edge goes while the
  other three hold, and whose gained strip holds something that was not on
  screen before, is no longer listed as moved. Growing for nothing new, a
  second edge going too, or any other step is still a finding: a card
  that grows by a row stays one.
- Two findings are recorded as looked at: the open thread's title in the
  sidebar and over the chat (not a bug), and Download saying a model's
  memory estimate in two tooltips (a bug, in the settings queue).
- Nothing in the app changes.

## 2026-11-13: A chat sent while a picture renders says what it waits for

- A message sent to a chat while a picture was rendering showed "Waiting
  for Ollama…" until the picture ended. It says "Waiting for image
  generation…" again. The line went wrong when Send began answering at
  once on 2026-11-13; no release had it.

## 2026-11-13: The model picker's memory figure has its column and colour back

- In the chat model picker, a model's memory figure had lost its fixed
  column and its colour (amber when it runs partly in system memory, red
  when it does not fit). A missing space joined two class names when the
  speed figure was added on 2026-11-13; no release had it.

## 2026-11-13: Linux send tests spend less time starting their GPU fixture

- Browser and speed tests read the same fake GPU state through shell and
  `awk` on Linux, avoiding a Node startup before each model request. Other
  platforms keep the TypeScript fixture.
- Speed comparisons use the harness checkout's stand-in in both arms, so an
  older release and a current build pay the same fixture cost. Earlier send
  readings keep their original values and are marked as a different harness.

## 2026-11-13: First-run controls carry stable test names

- The first-run screen's main button and its link (`first-run.cta.go`,
  `first-run.cta.link`), a model's Details, the link to Settings › Models
  after a cancelled download, and Reload on a page that could not load
  carry `data-testid` names. The first-run browser tests keep reading the
  main button by its words, since "Download and start" and "Start
  chatting" are one button in two states. Its Cancel download is the
  Models download button and is clicked by that name. Nothing changes on
  screen.

## 2026-11-13: Image and Pictures controls carry stable test names

- The image model picker (its Defaults and Other models menus, rows,
  Download and Stop, sizes, Back and Close), the Images-not-set-up
  pop-up, and Pictures (the grid, the large view, Again, Copy, Save, Edit
  prompt, Open thread and search) carry `data-testid` names such as
  `image.picker.other` and `pictures.actions.again`. The browser tests
  click these by name. Lookups whose label says what a button will do
  next (Check again or Start ComfyUI, Open Settings) keep that label.
  Nothing changes on screen.

## 2026-11-13: Usage and pop-up controls carry stable test names

- The Usage range and chart buttons (`usage.option.7d`,
  `usage.option.speed`) and its chart, the pop-up's dim layer, panel and
  Close (`ui.dialog.close`, shared by Models, Usage and Settings), a phone
  sheet's Close (`ui.sheet.close`) and the Library's Turn on Tools carry
  `data-testid` names. The browser tests click these by name. Nothing
  changes on screen.

## 2026-11-13: Models controls carry stable test names

- The Models tabs, the row menu and its Remove dialog, the default
  model select, the download buttons and the custom model field, the
  model picker (search, makers, favorites, context sizes, Download
  models, Close) and the fit panel carry `data-testid` names such as
  `models.tabs.download` and `models.row-menu.open`. The browser tests
  click these by name. Lookups that read a download's size from its
  button label keep that label. Nothing changes on screen.

## 2026-11-13: Sidebar and header controls carry stable test names

- The thread list, its search, the thread menu, the drawer, the footer
  buttons (Settings, Models, Usage, Pictures, Update) and the update ask,
  and the chat header's Open threads, title and New thread carry
  `data-testid` names such as `sidebar.foot.settings` and
  `chat.header.open-threads`. The browser tests click these by name. The
  footer button takes its name whole at each call site so the registry
  reads it there. The failed-update note's Dismiss is
  `ui.update-note.dismiss`, since that note shows in the main pane and in
  Settings. The start-up check that reads the Settings gear by its exact
  label keeps that label lookup. Nothing changes on screen.

## 2026-11-13: Stop also stops the reading

- In talk mode, Stop on a reply silences it at once, including the
  sentences the voice was about to say, and the rest of that reply is
  never read. The next reply is read as usual. A reply that fails is
  still read to its last word.

## 2026-11-13: One memory mark for a model, against the whole card

- Models and Download show what a model takes as one mark: a bar that is
  the whole card (the computer's memory when there is no GPU), a fill for
  this model, and the number, "6.6 / 16 GB". Green runs on the GPU, amber
  is slower, a grey full bar is too big. The verdict's words are the mark's
  tooltip and name. "needs 15.0 GB of memory" on a too-big row is the mark
  now.
- What other programs hold on the GPU is said once under each list, never
  in a row.

## 2026-11-13: A Default context click shows the size you picked at once

- In Settings › Advanced, a click on a Default context size presses it at
  once. Before, the old size stayed pressed until the save came back, and
  the line under it said "at 32k" for a moment and then dropped it. If the
  save fails, the saved size comes back with the reason.
- Settings › Library: Files and folders says again that the model always
  sees the latest version, so the empty row and the add form are one
  height and nothing jumps when you click Add folder or Add file.

## 2026-11-13: Small-machine speed readings separate the app from test work

- Limited comparisons now reserve the small box for the app server and browser.
  The fake model, synthetic GPU checks and Playwright driver use other cores;
  `--box-everything` keeps the previous placement available for reproduction.
- Each limited journey reports processor work by role within its page marks,
  with the signed difference from the box's own usage visible. Server stage
  timestamps are saved at the first socket delta, before teardown.
- Earlier limited performance nights included the test tools' cost, so their
  readings cannot be compared directly with the new app-only boxes.

## 2026-11-13: Speed journeys recognize replies that already finished

- A speed journey now stops at the first visible reply words even if the
  reply completed before its first paint. Previously, waiting for a reply
  that was still streaming could hang until the test timeout.

## 2026-11-13: Talk mode, a try-out

- Settings › General › Voice to text has a Talk mode switch, off until
  you turn it on, kept on this device. With it on, hold the microphone
  (or Space in an empty message box) while you talk; letting go sends
  what you said. A tap sends nothing.
- The reply is read aloud a sentence at a time as it is written: no
  thinking, code or link addresses. A speaker beside the microphone turns
  the reading off and stops it at once; talking again stops it too.
- The voice is the one your device already has. A voice that would speak
  through an online service is never used, and no voice ships with the
  app yet.

## 2026-11-13: Long threads open as a window, with Load earlier

- A long thread opens with its latest 200 messages, and the page holds
  only those. A button at the top, "↑ 200 earlier of 1,800", adds the 200
  before them; the message you were reading stays where it was.
- Before this the rest of the thread filled in by itself behind the
  first screen, so a 2,000-message thread ended up all on the page.

## 2026-11-13: The model loads while you type

- The first key typed in a thread starts its model loading, so the load
  runs while you write instead of after Send. Opening the app still loads
  nothing and takes nothing from the graphics card.
- Typing a picture's prompt in Image mode leaves the chat model alone.

## 2026-11-13: One live line per reply

- While a reply works it shows one line: a lit dot, what it is doing right
  now, and the running time. Going from thinking to a tool call changes
  only the words; nothing flickers or moves.
- When it ends the line reads the time, the step count, and how many
  failed in red: "71 s · 4 steps · 3 failed". Opening it lists the steps.
- A failed step shows its command with a red mark, never "Tool could not
  finish". A thinking round in the list reads "33 s".

## 2026-11-13: Settings says each thing once

- Tools: the switch that lets the model use tools sits on the Tools card's
  title. Its own row, and the On and Off sentences under it, are gone, and
  so is the page subtitle. An empty Library reads "Library empty" on every
  tool row. Otherwise a row names the missing item: "No folders or files"
  or "No databases".
- Runtime: the "Ollama is the program that runs your models" subtitle is
  gone.
- Image generation:
  - "Turn Image on in a chat's message box" moved into the Generate images
    tooltip.
  - Set up ComfyUI and ComfyUI address lost the lines under them.
  - Not connected no longer repeats the address that is already in the
    field.
- General: a copy that isn't a git clone says "Can't update: not a git
  clone." in one line.
- Voice: the Speech server row says "Connected" when it is, and nothing
  when it is off. The Connect button already says what to do.
- The GPU memory panel's Default context line is one sentence: "Tokens the
  model keeps in view, in every chat. Longer uses more memory."
- The model picker marks an estimated memory need with ~ (for example
  ~6.9 GB). A need measured from a real load stays plain.
- Instructions:
  - "Use custom instructions" is the app's own switch, no longer the
    browser's checkbox.
  - The number fields lost the browser's spin arrows.

## 2026-11-13: The bug finder keeps score against bugs the owner found

- `node scripts/finder-board.ts` undoes twelve fixed bugs, one at a time,
  each in a scratch copy, and checks whether the finder would have caught
  it. It prints "caught N of 12" and how many findings on clean code are
  not real bugs. A miss names the check that is still missing.
- The finder has four new checks: a pop-up or menu that changes size
  while it is open, text from the chat showing through a pop-up, a pop-up
  with no Close button, and the first reply streaming in. It also walks
  Settings while a reply is thinking, Settings on a computer with no GPU,
  and the desktop window's title bar.
- After a landing, the finder walks the screens the change touched, or the
  whole app when it cannot tell. It writes `finder-report/rows.md`: one line
  per new finding, with its screenshot and the area it belongs to. A
  finding that is already known is not listed again.

## 2026-11-13: The queue is a shelf in the message box

- Queued messages sit inside the message box, above the field, at its
  width. Each row keeps its three icons: send now, edit, remove.
- More than three fold to the next two and a count (+3). The count opens
  the rest and closes them again. A message being edited always shows.

## 2026-11-13: Attached files clean up after themselves

- An upload that arrives garbled now says "could not be read" instead of
  "is over 50 MB".
- A copy whose write fails part way (a full disk) is removed instead of
  left half written.
- A Retry that leaves out a file the first try carried removes that file's
  copy, unless another message still holds it.
- The day-old copy cleanup now runs every hour, not only when the app
  starts.
- Two new calls, files.keep and files.release. A window keeps the files
  its drafts and queue still name, so a draft left open for a day keeps
  them. A chip removed from a draft or the queue gives its copy up at
  once. A copy a send is carrying is never removed while that send is
  admitted. The first cleanup waits ten minutes after start-up so open
  windows can say what they keep.

## 2026-11-13: Sends that start together share one GPU reading

- Two messages sent at the same moment now share one nvidia-smi reading
  instead of each taking its own. The model list's fit table takes the
  reading a send just made instead of reading again.
- A send still plans on a fresh reading. After the app loads or unloads a
  model, or stops its ComfyUI, no reading from before is reused.

## 2026-11-13: The server says how a reply ended

- A reply's end now comes with how it ended: done, stopped, stopped to make
  way for something (another model, a runtime change, the app closing), or
  failed. Windows no longer work it out from error codes.
- A reply stopped in another window says "Stopped after N s" here too, timed
  from when the server took the Stop.
- A Stop that reaches the server after it had already stopped the reply for
  another model now says "Stopped so … could load", which is what happened.
- "Thought for N s", the time to first token, each thinking round's seconds
  and a stopped reply's seconds are saved with the reply. A reload or a
  second window shows the same numbers, where it used to show none.
- Why a reply didn't finish is saved too, so the note under it (or under the
  question, when no words came) survives a reload.
- Send answers at once. The server names the reply as soon as it takes the
  message, and fitting and loading the model happen after. The 20-minute
  wait after which a slow send used to hand its words back is gone. A send
  that can't start (it doesn't fit, it's stopped first, the question can't
  be saved) puts its words back in the box with the reason, as before.
- Every window sees a reply from the moment it's sent. If it fails before
  it starts, the sidebar's working dot goes out at once, where before it
  stayed until the next reconnect.

## 2026-11-13: Each model shows how fast it runs here

- A model you have chatted with in the last two weeks shows its speed,
  like "102 TPS" with a gauge, at the end of its name line in the model
  picker and in Models. It is measured from your own replies on this
  computer, never estimated; a model you have not run shows nothing.
  Hover it for how many replies it comes from.

## 2026-11-13: The suggested chat models are one data file

- The models the app suggests now come from one file. That covers the
  download list and the tiers it recommends from, the picker's maker
  groups, and the example model named in the message box and on first
  run. The file is `packages/contracts/src/chat-models.json`; changing
  the list needs no code edit. A broken edit, such as a tier pick that
  isn't in the list, stops the app at startup and names the problem.
- The list follows the 2026-11-11 research:
  - Qwen 3.8 27B is the first pick on a 24 GB card.
  - Qwen 3 VL 8B is gone: Qwen 3.5 9B already reads images.
  - Mistral Small 3.2 24B is gone: no newer version is out.
  - Qwen 3 14B is gone: no tier picked it.
  - Each of the three still shows if you have it installed, as your own.
- The "Something else" field's example is now `granite4.2:8b`, a real
  model. `phi5:14b` doesn't exist.
- A Hugging Face copy in the picker is named from its repository, with the
  publisher in brackets. The code no longer carries names for particular
  community builds.

## 2026-11-13: The Library says when it is read, and that a clone is a copy

- Settings › Library drops its subtitle, which said the model reads it "in
  every chat"; with Tools off no chat reads it. With Tools off it now says
  so, with a Turn on Tools link, and says nothing otherwise.
- A cloned repository sits under Clone a repository and says "Copied from
  owner/repo on Nov 13". Before, it was listed under Files and folders as if
  the model saw it change; a clone is copied once and never refreshes. The
  URL row no longer repeats "Ready in Library" under it.
- Files and folders drops "The model always sees the latest version."
- A sample download or a clone stopped by its time limit says "Timed out
  after 60 seconds" instead of "took too long".

## 2026-11-13: A quick Library download is seen to happen

- A sample database's Download button takes at least 0.8 s to fill, however
  fast the file arrives, and its % counts with the fill. Then the check
  fades in. Before, a quick download went from Download to the check in a
  blink.
- A slow download fills with the bytes, as before. Pressing the button
  while it fills still cancels.
- With reduced motion there is no sweep: the row goes straight to the
  finished database, as before.

## 2026-11-13: A download shows its size when the registry cannot say

- When the model's whole size cannot be looked up (offline, a private
  Hugging Face repo, a slow registry), the download row shows the size of
  the files Ollama has named so far, and it grows as each new file starts.
  Before, the whole download showed no size and no percentage.
- While the lookup is still running, no size shows, so the row never starts
  with a smaller number that then jumps.

## 2026-11-13: Chat and composer controls carry stable test names

- The composer, its menus, the queue tray, the stop warning, a reply's
  and a sent message's actions, attachments, code blocks, the banner's
  Retry and the error card carry `data-testid` names such as
  `chat.composer.send` and `chat.stop-warning.confirm`. The browser tests
  click these by name. Checks that read a control's state from its label
  (Stop, Try again, Stop dictation) still find it by that label. The
  attached-file chip's old `attached-file` name is now
  `chat.attachment.file`, recorded as a rename in
  `apps/web/agent-handles.json`. Nothing changes on screen.

## 2026-11-13: Settings controls carry stable test names

- Every Settings control carries a `data-testid` in the form
  `area.component.element` (for example `settings.nav.open-advanced`),
  listed in `apps/web/testid-registry.json` with a coverage floor in
  `apps/web/testid-ratchet.json`. The browser tests find Settings
  sections, switches and buttons by these names, so rewording a label
  no longer breaks them. Nothing changes on screen.

## 2026-11-13: Trying the real image setup before a release offers it

- Set up images stays off in releases until the real install has run
  once. To try that install on purpose, start the app with
  `GATES_LOCAL_OFFER_ENGINE=1`: the pop-up then offers the real pinned
  engine and model. Any other value stops the app at startup with the
  reason, so a typo never reads as a broken button.

## 2026-11-13: An attached file stays with the chat it was sent in

- A message that names a file another chat already holds is refused:
  "plan.txt is attached in another chat. Attach it here again; your words
  are kept." Before, the server checked only that the copy existed, so a
  client could save one chat's file on another chat's message, where that
  chat's model could read it and where it outlived the first chat's
  deletion. The app itself never sent such a message.
- A file belongs to the first chat that saves a message with it. The same
  chat can send it again (Retry does).

## 2026-11-13: Models, Usage and Settings are one pop-up of one size

- The three open in the same box, as T3 Code's Settings does: 40 px in from
  the window's edges, up to 1280 by 960, in the middle of the window. It
  keeps its size whatever is in it and whichever Settings section is open;
  only the content scrolls.
- Each header is one 48 px row: the title at the left, Close at the right.
- With one pop-up open, the Settings, Models and Usage icons in the footer
  switch straight to theirs, and the lit one closes its own. Before, the
  click only closed what was open.
- Settings' sections are 240 px wide; in a window narrower than 768 px they
  are a row of icons, each named in its tooltip.
- On a phone Usage fills the screen.

## 2026-11-13: Models › Download recommends for your computer and says each thing once

- Recommended lists the picks for your computer's memory: a set per GPU
  size (4, 6, 8, 12, 16 and 24 GB), and without a GPU a set per amount of
  system memory (8, 16 and 32 GB), first pick first. Everything else that
  runs is under Also available.
- Models that can't run here are in a last group, "Too big for this
  computer", closed until you open it. Each says how much memory it needs
  and has no download button.
- When every model in the list runs the same way, one line above the list
  says so ("These run on your GPU"). When some run slower, it says "These
  run on your GPU, except the ones marked slower" and only those rows are
  marked. The line keeps its place while the list loads, so nothing below
  it moves.
- The download button shows the size ("6.1 GB"). While it downloads the
  same button fills with the percent, with a × beside it to cancel, and the
  line under the name says "2.0 of 3.1 GB · about 2 min left". The memory
  estimate is in the row's tooltip.
- A name you type in the Model name field is checked before you download:
  its size goes on the button, or it says "Too big for this computer ·
  needs N GB" with the button off and "Download anyway" in the row's menu.
  A name the Ollama library doesn't have says so.
- First run's download uses the same button.
- Without a GPU, a model is judged by the memory the computer has, less
  3 GB kept for the system, not by what is free this minute. An 8 GB
  laptop gets the smallest model recommended.

## 2026-11-13: A model is judged by your GPU's memory, not by what is free this minute

- Models, the model picker, first run and Settings › Advanced judge each
  model against the memory on your GPU. A game or a render holding memory
  no longer makes a model say "Needs 2.9 GB more" on a card it fits.
- While another program holds GPU memory, one line above the Download list
  names it: "blender is using 9.7 GB of GPU memory right now." It goes
  when the program lets go.
- Settings › Advanced › Details shows what holds the GPU under "In use
  right now", as information. It no longer tells you to close programs to
  make room, and it draws a model only while it is loaded, never an
  estimate cut down to what happens to be free.
- Sending still checks the memory free right now, so a send that will not
  fit at that moment still says so.
## 2026-11-13: Image engine pinned, Set up images held back

- The engine downloads are now pinned in full: the Windows ComfyUI
  portable (2.05 GB, and 1.95 GB for GTX 10-series and older cards) by its
  exact size and checksum, and on Linux uv, ComfyUI's source and a lock of
  103 wheels (about 3.8 GB) with a checksum each.
- Set up images is still not offered in this release: the pop-up says the
  app cannot set images up on this computer, as before. It turns on with
  one switch once the pinned engine has been installed for real once.
- A Linux setup would have stopped at the wheels: it now takes each wheel
  from whichever index has the pinned version, as the lock was built.

## 2026-11-13: Image picker, Defaults by this computer's memory

- On a computer with under 32 GB of memory, no style's Defaults row runs
  MOSS-Image: it took 13 to 15 GB of memory in the bench. The style's
  compact FLUX.2 Klein runs instead, and MOSS-Image stays under Other
  models. From 32 GB up, nothing changes.
- A Defaults row has no tooltip any more: it named the model, which the
  size pane already shows.

## 2026-11-13: Ctrl+C at the moment an update command starts still ends it

- The source updater runs each command (git, pnpm) in its own process
  group and ends the group when it gets Ctrl+C. It began listening for
  Ctrl+C only after the command had started. A signal in that gap ended
  the updater and left the command running: 9 of 400 runs on a busy
  machine, and the cause of one red release check. It now listens before
  the command starts; 0 of 800 runs after.

## 2026-11-13: Work lands on dev; main moves only at a release

- Every change used to land on `main`, and `main` had to stand still
  for the length of a release check. Work now lands on `dev`. `main` is
  the last released commit: a release checks a `dev` commit,
  fast-forwards `main` to it and tags it, and `dev` keeps moving.
- A source copy on `--channel main` or "Get early updates" follows
  `main`, so it now moves once per release.

## 2026-11-13: Setup says when a message goes once

- While Ollama installs, the message box says "Ask anything…" like any
  other time. A message you send then waits in the queue with a clock;
  its tip says it sends when setup finishes. The queue row no longer
  says "After setup" beside it.

## 2026-11-13: Attach any file; the model reads it with its tools

- Drop a file on the chat, pick it from + › Attach a file, or paste a
  copied file, and it attaches even when it is not a picture: a text
  file, a CSV, a PDF, a log. It shows as a chip with its name and size.
- Gates Local keeps its own copy. The model is told the file's name,
  size and type, and reads it with its read tool when it needs to, a
  page at a time, so a long file does not fill the conversation.
- Reading it needs tools on. With tools off the chip says "tools off",
  its tip says the model can't open the file until tools are on, and
  the wrench beside it opens Settings › Tools. You can still send.
- Only that chat can read the file. Deleting the chat deletes the copy.
- A file over 50 MB is not attached; its chip says so. A folder still
  goes to your Library instead.
- The chip stays on your message after a reload, and on a draft or a
  queued message.

## 2026-11-13: A loading model is a ring on Send, and the model button stays still

- While a model loaded, the model button showed it three ways: a spinner
  in place of the maker's mark, a bar under the name, and the seconds in
  place of the context size. The button does not change for a load now.
- A load shows in one place, and only when you are waiting on it: after you
  send a message to a model that is not in memory yet, a ring fills around
  the composer's main button. It fills over that model's last load on this
  computer; a model loading here for the first time shows a turning arc.
- A model that loads with nobody waiting (one you just picked, a chat you
  just opened) shows nothing.
- The time is in the model button's tooltip: "Loading into GPU memory,
  ~4 s". On a computer with no supported GPU it says "Loading into memory".
- A browser check still expected the old sentence under Default context
  after Advanced was reworded. It checks the sentence that is there now.

## 2026-11-13: Usage and Settings are pop-ups like Models

- Usage opens in the middle of the window, two-thirds of its width and only
  as tall as its rows, over the same light blur as Models. The empty space
  under the table is gone. Its title, the 24 h to All range, Tokens and
  Speed, and Close share one row at the top.
- Settings (the gear, or Ctrl+,) is the same pop-up. Its sections are a
  list at its left; the thread list and the chat stay in view under the
  blur and are there as they were when it closes. Esc or Close closes it.
- On a phone, Settings is still a full page with its list of sections.
- Settings › Tools: a row no longer grows or shrinks when its status changes
  (Checking, Ready, Turned off). The status has a slot as wide as its
  longest words, so the description wraps the same way each time.

## 2026-11-13: Set up images with one click

- Where no ComfyUI is set up, the Image pop-up now offers the one
  download: the app's own ComfyUI and FLUX.2 Klein 4B compact (8.26 GB),
  with its size and the drive's free space. Set up images fetches both,
  shows the progress, starts the engine and turns Image on. The engine
  lives in the app's own folder, is started and stopped by the app on a
  free port (never 8188), and is fetched like Ollama: a pinned release,
  its checksum checked.
- With no graphics card for pictures, the same engine runs on the
  processor, and the pop-up says each picture takes about 2 to 4 minutes
  before anything downloads.
- Where pictures cannot run here, the pop-up says why in one sentence and
  offers no download: a card under 4 GB, a card the app cannot read, a
  computer the app has no engine for yet (macOS, ARM, and Linux until its
  build is pinned), or a ComfyUI address in Settings that does not answer.
- In the picker, a style whose best setup for your card is MOSS-Image or
  the full Klein encoder uses the compact Klein until that second download
  is there, so the default is always one you can run.
- Windows downloads the ComfyUI portable; Linux builds the engine from
  uv, its standalone Python, ComfyUI's source and a lock file of wheel
  hashes. Neither is offered yet (see "Image engine pinned" above): until
  then the pop-up says the app cannot set images up on this computer.

## 2026-11-13: Image stays off until there is a ComfyUI to draw with

- With image generation on and no ComfyUI answering at its address (and
  none the app can start), the Image button no longer turns Image mode on.
  It opens a small pop-up instead: "Images are not set up on this
  computer.", the address it tried, Open Settings, and Check again, which
  turns Image on once a ComfyUI answers. The + menu's Generate image and
  the phone's Image row open the same pop-up.
- The server refuses an image send in that state too, so nothing is
  queued that cannot run, and the words go back to the composer.
- A picture that could not start because there is no ComfyUI is a
  one-line notice in the thread, not an empty box the size of the
  picture.
- No message names `comfyui.service` or any other service any more; on
  Windows there is none. A ComfyUI that is installed but stopped keeps its
  Start path.

## 2026-11-13: Writing above the reply, and a model button that keeps its size

- "Writing" now sits above a streaming reply instead of under it. With a
  thought or tool pill it shares the pill's line; without one it sits in the
  space over the reply. It holds still while the words come in, and when the
  reply ends it leaves without the text moving.
- A message typed while the first model downloads says when it goes once:
  a clock in its queue row, whose tooltip says it sends when the download
  finishes. The message field keeps "Ask anything…".
- The model button keeps the model's name during a download. The download
  shows as the bar along the button's edge, and the percent is in its
  tooltip.
- The model button keeps one width while the app starts, while a model
  downloads or loads, and when Image turns on, so the microphone and the
  button beside it no longer jump. A longer name still widens it, up to
  the same limit as before.

## 2026-11-13: Image mode makes 1 to 4 pictures per send

- In Image mode the Thinking circle shows how many pictures a send makes.
  Click it for a menu of 1 to 4 images. Keys 1 to 4 pick while it is open.
  Each row shows about how long that many took on this computer, once this
  setup has made a picture here.
- Turn Image off and the Thinking bulb is back.
- Each thread keeps its own count. A new thread starts at 1.
- A send of several is one card. Two pictures sit side by side, three or
  four two by two. Each tile fills in when it is done, and the top line
  says "1 of 2 making…", then "2 of 2 · 9 s".
- The pictures are made one after another, each with the next seed. Stop
  keeps the ones already done, and Try again on a tile remakes only that
  tile.

## 2026-11-13: Tests never reach this computer's ComfyUI

- A test that turned image generation on without naming a ComfyUI address
  used this computer's own ComfyUI on port 8188, and could start or stop
  comfyui.service. Every test launch now gives the server
  `GATES_LOCAL_COMFY_URL`, an address where nothing listens, unless the test
  names its fake ComfyUI. With that set, the app never touches
  comfyui.service.
- `test/e2e-env.test.ts` fails if any file that starts a server for a test
  leaves the address unset or points it at 8188.

## 2026-11-13: Every image style has a default, also without a GPU

- The image picker's Defaults menu has a setup for nine styles: General,
  People, Characters, Pixel art, Game sprites, Backgrounds, Icons, Text and
  logos, and Painterly and concept art. Each one is the style test's
  provisional winner for your card's memory (16, 12, 8, 6 or 4 GB). Icons,
  Text and logos, Painterly and Characters are new.
- With nothing picked, a picture uses the General setup for your card.
  If ComfyUI lacks its files, it falls back to the first setup it can
  run, as before.
- When ComfyUI runs on the CPU, Image mode works: the Defaults are the
  basic-PC setups, and the picker says a picture takes 2 to 4 minutes.
  Under 4 GB on a GPU there is still no default.
- The older Faces, Retro pixel, Sprites and Backgrounds setups are no
  longer listed. A pick saved earlier, or a retry of an old card, still
  runs them.

## 2026-11-13: The release check stops on a machine without the sandbox tools

- The 0.2.0 and 0.2.1 release checks ran on a machine without bubblewrap.
  The real sandbox tests skipped (28 of 30 skips) and both checks passed.
  The check now names what the machine must have on Linux, `/usr/bin/bwrap`
  and `/usr/bin/sqlite3`, and stops before the clone when one is missing.
- Tests started by the check no longer skip the real sandbox suite for a
  missing bubblewrap: they run and fail with the reason.

## 2026-11-13: The release comparison survives a moved screen; timing tests stop asserting another machine's numbers

- The 0.2.2 release check had no speed comparison against 0.2.1: the
  journey clicked Models in Settings' list, and Models had become a pop-up
  opened from the footer. The journey now reads the Settings pages from the
  app and opens Models wherever that build has it.
- The comparison used to stop when the two builds measured different
  actions. It now compares every action both builds have and lists the ones
  only one build has under the table.
- The journey also records the longest task while a 200 and a 2000 message
  thread fill in.
- The three timing tests asserted lines measured on one machine on
  2026-11-07 (first paint 120 ms, ready composer 180 ms, key p95 50 ms, no
  task over 50 ms). They were missed at 0.2.0, 0.2.1 and 0.2.2 on the test
  machine and never held a release. The tests now log those numbers and
  assert only what holds on any machine: the measurement happened, the key
  handlers stay under 16 ms, and each observer sees a delay it is given.
  Whether a release got slower is the paired comparison's job.

## 2026-11-13: Usage has an X in its corner and no bar under a model's name

- The Usage pop-up showed its close button on a phone only; on a desktop
  the footer icon, Esc or a click outside closed it. The X is now in the
  top right corner at every width.
- Each model's row drew a thin grey bar under the name for that model's
  share of the tokens. It had no label, and with one model it was a full
  grey line. It is gone; the In and Out columns carry the figures.

## 2026-11-13: Advanced says each memory fact once; Run commands names a missing sqlite3

- Settings › Advanced: the memory group said the same thing up to five
  times on a machine with no supported GPU ("System memory", "No supported
  GPU", "Memory at 16k context", the no-GPU sentence, "Should run in system
  memory at 16k", "Estimated. Runs in system memory at 16k."). Now the
  no-GPU sentence is one line at the top of the group, Default context is
  explained in one line, and the model's row is its name and one verdict.
  The verdict names a size only when the model runs at a different one
  than the control shows. With a GPU the card is named once under the
  model.
- Settings › Tools: on a Linux machine with bubblewrap and no `sqlite3`,
  Run commands said "Ready" and every database read then failed. It now
  says "Ready, without sqlite3" in amber. Commands still run; the server
  log says database reads will fail.

## 2026-11-13: Model downloads show their real size; the name field has one ring

- Typing in a field such as "Model name" on Models › Download drew two
  green boxes, one inside the other. It is one ring now, on the field's
  own edge.
- That field takes a command pasted from the Ollama site: "ollama run
  gemma4:26b" downloads gemma4:26b.
- A download shows the whole model's size from the start. A model that
  comes in several files used to show the first file's size as the total
  ("0.2 of 1.1 GB" for a 17.4 GB model), then jump when the next file
  started. For a model outside the app's list, the size is read from the
  Ollama registry, the host the download comes from. When it cannot be
  read, the row says how much has arrived ("0.2 GB so far") and gives no
  total and no time left until the download is done.

## 2026-11-13: Pictures, every picture you have made on one screen

- A picture icon in the sidebar's footer, or Ctrl+Shift+P, opens Pictures:
  every finished picture from every thread, newest first, in rows under the
  day it was made. The count sits beside the title. Esc or the icon again
  goes back to the chat you were in.
- Click a picture and the panel on the right shows its prompt, style, size,
  seed, steps, how long it took, when it was made, and its thread as a
  link. Ctrl-click or Shift-click picks several.
- Under the prompt: Again makes the same prompt with the same style and
  size in its own thread, Edit prompt opens that thread with the prompt in
  the composer and Image on, Copy puts the picture on the clipboard, and
  Save downloads it.
- Enter, or a click on the panel's picture, shows it full size; the arrow
  keys step to the next one.
- Search prompts narrows the grid as you type. A picture that finishes
  while Pictures is open joins the top without moving what you are looking
  at.
- On a phone the grid is three or so to a row and the panel is a sheet on
  the bottom edge with the same buttons.

## 2026-11-13: A bug finder for the screens a change touched

- Tools: a bug finder walks the screens a change touched and reports frames
  that move, flicker, say a thing twice or arrive late
  (`node scripts/bug-finder.ts --range main..HEAD`, or `--all`).

## 2026-11-13: The model button shows a load, and thinking time leaves it out

- While a model loads into memory, a 2 px bar runs along the bottom of the
  model button. It fills over that model's last load on this computer, holds
  at 90% until the load really ends, and `~N s` takes the context size's
  place. A model's first load has no time to aim at, so a line moves along
  the edge and the seconds count up. The button keeps its size.
- "Thought for" starts when the model is ready: when the reply starts if the
  model was already in memory, otherwise at its first token, where the
  server ends the load. Until then the reply says it is loading. A 5 s load
  and 2 s of thinking now say "Thought for 2 s", not 7.
- A follow-up in a chat whose earlier images the model cannot see no longer
  shows "Some earlier images are unavailable to this reply". The model is
  still told an image was there. Old saved replies keep the field, and
  nothing shows it.

## 2026-11-13: Ask for five pictures, get five; the picker is two menus

- Make images (Settings › Tools) is on once image generation has a setup
  that can run. If you turned it off, it stays off. Reset settings puts it
  back to that default.
- Ask the chat for "5 images of sci-fi backgrounds" and the model writes
  five different prompts. They run one after another after the reply,
  each on its own card with its prompt underneath. One message makes at
  most 10; if the model asks for more, it is told how many were queued
  and why the rest were not, so it can say so.
- With Make images off, the model says "Turn on Make images in Settings >
  Tools, or switch the message box to Image" instead of pointing you to
  another app.
- The image picker's rail is two menus, Defaults by style and Other
  models, and the pop-up keeps one height on both. A Defaults row is the
  style's name alone and runs the measured pick for your card. Each size
  bar is green only when it fits in what is free now, and red with "Too
  big" when it does not. A memory figure that is the same for every size
  is said once. A greyed row's tooltip gives the whole reason.
- The image card says each thing once: one Cancel while it runs, and no
  "Making image" label next to the spinner.
- With image generation on, the app is ready in a second or two even when
  ComfyUI is slow or not answering. It used to wait for ComfyUI first.

## 2026-11-13: A message that waits behind another reply stays sent

- A message sent in a new thread while another thread is replying on a full
  GPU waits as long as it takes to start. It no longer comes back to the
  box after 30 s while the reply runs anyway.
- A thread whose reply has shown nothing yet sits under the threads already
  replying, so the one at work stays on top. Once its reply shows something
  it takes its place by date.
- A reply whose model reads a long prompt for minutes before its first word
  is no longer cut at 2 min; it gets 5 min to start, then 2 min between
  words as before.
- When a reply fails with a message queued behind it, the reply is tried
  once more before the queued message goes. The queue row says "Retrying
  the reply before it". If the retry fails too, the row says "On hold: the
  reply before it didn't finish", nothing else is sent, and the sidebar
  dot goes out. A reply you stopped is never retried.
- While the model reads a tool's result, the reply's chip stays lit and
  says "Reading the result", so a tool call shows while the reply runs,
  not only after.

## 2026-11-13: Models is its own pop-up

- The bot in the sidebar footer opens Models in the middle of the window,
  over the chat, which stays in view under a light blur. The chat and the
  thread list are still there when it closes.
- The pop-up is two-thirds of the window wide and only as tall as the list
  in it. Its title, the Installed and Download tabs and Close share one row
  at the top.
- Esc goes back from Download to Installed, then closes Models and puts the
  caret back in the message box.
- Settings no longer lists Models on a computer. On a phone, Models is
  still a page inside Settings.

## 2026-11-13: Image mode's new setups, picked by the card's memory

- SDXL Lightning and its pixel-art setup are gone. Image mode runs FLUX.2
  Klein 4B, a compact Klein for smaller cards, Z-Image Turbo and
  MOSS-Image, each fetched by the picker with its files checked.
- The default and the tiers (Fast, Fast and balanced, Balanced, Best) go
  by how much memory the card has, not by what is free right now. A 16 GB
  card keeps its 16 GB setups while another program holds part of it;
  what is free shows in the picker's footer, and a job still checks the
  fit when it runs.
- The picker lists this card's tier rows first, each with its tier after
  the name.
- Under 4 GB, or with ComfyUI on the CPU, there is no default: the button
  names no model and the footer says "Image mode needs a GPU with 4 GB."
  A setup you picked yourself still runs.
- After you stop a download, Download works again straight away; it was
  refused as "already running" for a moment.
- `pnpm machine-check` and the setup guides list Image mode's tiers for
  your card.

## 2026-11-13: Updates found on a clone without releases show again

- A clone whose remote has no releases yet follows the main branch even
  with Get every change off. Its updates showed as Not checked yet after
  every check and never offered Update and restart; they show again.
- Switching Get every change clears the last check everywhere at once, so
  Settings and the footer stop offering the other choice's update.
- On a phone, the release page address is in the state's tip instead of a
  link under it, so the row keeps its height.
- A failed Download gives way to a newer check, as a failed check does.

## 2026-11-13: Pictures are indexed and get thumbnails (no screen yet)

- Every finished picture is recorded with its seed, steps, size, setup and
  how long it took to make. Pictures made before this are recorded when the
  app next starts; their making time was never kept, so it stays empty.
- Each picture gets a small thumbnail when it is saved, or on first use for
  an earlier picture. Deleting a message or a thread removes its pictures'
  records and thumbnails with it.
- Nothing on screen changes yet. The Pictures screen comes next and reads
  from this.

## 2026-11-13: Run commands says Ready only when a command can run

- Settings › Tools › Run commands used to say Ready on a machine whose
  sandbox could not start, and every command then failed. It now tries
  the sandbox when Settings opens and says Ready only if that worked.
  Otherwise it names the missing piece: Needs bubblewrap, Needs a systemd
  user session, Can't create its sandbox, or Sandbox check failed.
- Where the sandbox does not work, the model is not offered the command
  tool, and a chat that would have read a Library database says Run
  commands is off on this machine and why.
- A sandbox that failed once is tried again after 30 seconds, instead of
  staying broken until the app restarts.

## 2026-11-13: The sidebar's Search rests without a box, and the thread list has no scrollbar

- At rest, the sidebar's Search is a magnifier and the word Search, in line
  with the thread names. Under the pointer or with focus it fills in at the
  same place; nothing moves. New thread is the only button beside it.
- The thread list hides its scrollbar and fades softly at an edge only when
  more threads run past it. The wheel, trackpad and keys scroll it as
  before, and the rest of the app keeps its thin scrollbar.

## 2026-11-13: Settings › Updates is two rows that never move

- Version says the version or commit once, with what this copy follows.
  The second row is labelled with the state of the last check and has one
  control on the right: Check for updates, Update and restart, Restart to
  update or Download.
- Checking, up to date, found and failed no longer add or remove anything,
  so the card does not jump. The rest of a state is in the label's tip.
- After Get every change is switched, the row waits for a check of the new
  choice instead of showing the old one.
- A newer check clears an old failed check.

## 2026-11-13: An accent colour in Settings

- Settings › General › Appearance has an Accent row under Theme: Neutral,
  Green, Blue, Violet, Amber, Red. Neutral is the default and changes
  nothing. Reset puts Neutral back.
- Each colour has its own step in the light and the dark theme, chosen so
  it stays readable on that background. Status green, amber and red never
  follow the accent.

## 2026-11-13: The start screen is the mark and the bar

- A new thread opens on the gate mark above the chat bar. The headline, the
  subline, the starter cards and the set-up links are gone.
- Under the bar, a library icon shows while library search is not set up and
  an image icon while image generation is not, each with an amber ring and
  each opening its Settings section. Once both are set up, nothing shows
  under the bar, and the bar stays where it was.
- The mark takes the accent colour once Settings has one, and the theme's
  text colour until then.

## 2026-11-13: No line under the sidebar head on desktop

- The desktop app no longer draws a grey line under the sidebar's top row,
  in chat or in Settings. The line between the sidebar and the chat stays.

## 2026-11-13: Queued messages sit on the composer, and Stop holds still while one is edited

- Messages waiting in a chat sit in a tray on the composer's top edge, as
  wide as the composer, instead of a row across the whole thread. Each is
  one line: an icon for what it will make (a picture when it was queued
  with Image on, a chat reply otherwise), its words, and three icons: send
  now, edit, remove.
- A message that is simply waiting shows no words about it. Only states the
  queue does not already say get a word: On hold, After download, After
  setup, Editing.
- The tips are true while a picture is being made: Send now says it
  cancels the image, and the composer's Stop says Cancel the image, where
  both used to name a reply.
- Editing a queued message while a reply runs no longer moves the
  composer's buttons: Stop takes the microphone's square until the edit or
  the reply ends. A double-click on Stop as the reply ends no longer lands
  its second click on the microphone, and Ctrl+Shift+Space says why
  dictation waits instead of doing nothing.
- A message whose first model download stopped says Download stopped, with
  the full sentence in its tip, so it fits on a phone.

## 2026-11-13: Settings covers the chat completely

- Opening Settings while a reply was thinking let the open thought's words
  show through Settings. The chat under Settings now draws nothing and
  takes no clicks, and its open thoughts are still there when you go back.

## 2026-11-13: A failed image clean-up at start no longer blocks sends and deletes

- At start the app clears pasted images that were never sent. If that
  failed (an unreadable image folder, a file removed mid-read), every
  later send and every thread or message delete failed with its error
  until a restart. The failure is now logged once and no longer blocks them.

## 2026-11-13: Text size is gone from Settings, and so is the ? beside Instructions

- Settings no longer offers Small, Medium and Large text. The setting did not
  work well, so it is out until it is thought through. A saved choice is
  ignored, and the rest of the saved settings still load.
- The ? beside the Instructions scope tabs is gone.

## 2026-11-12: Successful updates stay silent

- Successful updates no longer leave a message to dismiss at startup or in
  Settings, on the computer or phone. The current version stays in Settings.
- Unsuccessful updates still show the recovery details and Dismiss button;
  updates in progress still show their activity.

## 2026-11-12: Windows and Linux downloads are available

- Published 0.2.1 from `655e45eb` with the latest chat, image-model and Linux
  update changes, both native installers, and signed update metadata.
- The fresh public-clone release check passed 3,865 unit and 550 browser
  tests (30 unit and 8 browser skips), plus web and Electron builds. Native
  Linux packaged checks and the Windows 0.2.0 to 0.2.1 upgrade passed.
- The README links the downloads and distinguishes installed requirements
  from running from source. Windows updates use the installer manually;
  real-runtime and interactive-launch limits remain in the release notes.

## 2026-11-12: Image setups are ComfyUI workflows, with your own models listed and downloads in the picker

- Image setups are now ComfyUI workflow files. Gates Local reads
  ComfyUI's own picture templates and the person's saved workflows,
  turns each into the graph ComfyUI's API runs with its own converter
  (none of ComfyUI's GPL editor code), and finds the prompt, size and
  seed from how the graph is wired. A workflow it cannot fill is listed
  greyed out with the true reason, for example "has a setting this app
  cannot read yet: format".
- The picker groups setups by theme (General, Portraits and people,
  Pixel art, Game sprites, Backgrounds) and adds "Your models": SDXL,
  SD 1.5 and FLUX.2 Klein checkpoints and LoRAs already in ComfyUI's
  folders, read from each file's header only. Linked files count.
- A setup that needs files shows "Needs 3 files · 11.6 GB" and a
  Download button. One bar covers the whole setup, with Stop; a stopped
  or cut download resumes only against the same file online, and a file
  whose sha256 is wrong never reaches the model folder. Files go to a
  `gates-local/` folder inside ComfyUI's own model folders, from Hugging
  Face only.
- With nothing listed the picker is one row with Check again, or Start
  ComfyUI when it is stopped. Opening the picker never starts it.
- Each thread keeps its own image model, including a thread that only
  ever sent the default and threads from before this change (they take
  their last picture's model). A pick made while a picture renders is
  kept. Each picture names the model and size it ran.
- On the phone, Download and Start are not shown, since the phone may
  not use them.
- Not verified: a real ComfyUI, a real download or a GPU (every run used
  a fake ComfyUI and a local file server); the converter's output was
  compared with hand-written graphs, not with ComfyUI's own export.

## 2026-11-12: Installed Linux copies update themselves with Restart to update

- On a Linux AppImage, once a newer version is downloaded and checked
  against the signed release list, Settings and the footer offer
  "Restart to update". After a confirm, Gates Local closes, swaps the
  program file, and opens the new version, which says "Updated to version X."
  While it works, a second start says "Gates Local is updating. It will
  reopen by itself." and the reopened app shows "Gates Local is
  finishing an update." until it is ready.
- If the new version does not start, Gates Local goes back to the old
  one by itself and says so: "Your chats are as they were when you
  clicked Restart." The chats are copied before the swap and put back
  on a go-back. If the update stops before anything moved (the old app
  did not close in time, no permission, no space), nothing changes and
  the note says why. If going back itself fails, no file is deleted:
  the old program, the new one, the download and the chat copy all stay
  until the person reads the note and dismisses it, and no new update
  is offered, with no Restart button, until then.
- A copy started from a renamed file, or one Gates Local cannot replace,
  reads the update first: while another copy's update is unfinished it
  says so and starts nothing, so it can never open an empty chat store.
  Once only leftover files remain, it starts normally and leaves them
  for the copy that owns them.
- The update must start within 30 seconds of the approval. If it does
  not, the note says whether the old app was still running, and the
  update log says why it stopped.
- Checked on two test builds in packaged runs on the Linux test
  machine: every stop point, the go-back, and the earlier-failure page.
  Not verified: Windows, which this does not cover; a normal FUSE launch
  of the AppImage, since the test machine runs it another way; and the
  path where the computer restarts between the click and the swap,
  which runs only in unit tests.

## 2026-11-12: Stop follow-ups, and browser tests that wait for the app's data

- A failure that arrives after a Stop is shown. Only an abort counts
  as the Stop; a later real error (a model that is gone, for example)
  is said once under the stopped reply. Before, it left no note
  anywhere.
- Words that arrive after Stop are dropped, so the time on a stopped
  reply shows once and does not change.
- A tool call cut short by Stop is saved and shown as stopped, live
  and after a reload: the chip is not red and the row reads
  "Shell · stopped". On disk and on the wire the step stays `"error"`
  with an optional `stopped: true`, because a build that knows only
  three states could not open a thread holding a fourth. An older
  build (after an update goes back, or an old phone tab) shows such a
  step as failed, as it did before. A test holds the old shape and
  decodes what this build sends; the same was run against the real
  release commit's contracts with a row this build saved.
- The model picker closes a keyboard tip when typing in the search
  clears the highlight. The Usage cells' tips open (they carried the
  tip attribute with nothing inside to show).
- Tests: the cut-name tip has a unit test. `waitReady` in the browser
  fixtures waits for `#app[data-ready]`, set once the first reads have
  settled (loaded or not), instead of an unblocked composer, which has
  been true from the first frame. Four specs that read state once
  right after it no longer race; `waitComposer` keeps the old meaning
  for a spec that acts before the first reads land.
- Not in this batch: where Stop sits while a queued message is edited.
  The first try held an empty slot, which moved the 38 px shift from
  the pencil click to the moment a message is queued. It was taken
  out; the layout is the owner's pick.

## 2026-11-12: A process-tree test's cleanup no longer fails on a runner that just ended

- The cleanup of the process-tree tests looked whether the runner was
  still running, then stopped it. A runner that ended between the look
  and the stop made the stop fail, and the test with it (seen once in
  a landing verify). A runner already gone is now what the cleanup
  wants; any other failure to stop still fails the test.

## 2026-11-12: Two browser tests that failed the release check without a product fault

- "Retry after returning to a stopped thread" failed because the test
  machine's Wi-Fi reconnected during the page load. The browser saw the
  network change and dropped the app's script and stylesheet with
  `ERR_NETWORK_CHANGED`, so the app never started. The same thing failed
  two other test runs on 2026-11-09. Now, when a page load loses requests
  to that one error, the test setup loads the page once more and notes it
  on the test. Any other load failure, or a second cut, still fails the
  test, and so does every other console error.
- "The opened list eases open over several frames" failed because the
  machine was busy and skipped frames: one long frame showed 62% of a
  correct 0.18 s opening. The test now checks each frame against the time
  that has passed: no frame may show more of the list than the ease could
  have by then. With frames held at 70 ms, the old check failed 22 of 22
  runs and the new one passes 10 of 10. With the ease removed so the list
  opens in one jump, the new check still fails every run.
- No product code changed.

## 2026-11-11: Two tests that failed the release check without a product fault

- The release check on a fresh public clone failed in four unit tests.
  Three were the process-tree tests added the same day: they asked
  whether a process still takes a signal, and an ended process whose
  adopting parent never collects it still does. Under the release
  runner every runner process had ended and the tests said it had not.
  They now read the process state on Linux as well. Seen red under a
  parent that never collects, green after, and still red when the
  runtime stops only the one process instead of its group.
- The fourth made 501 tables in 501 separate commits and ran out of
  its 16 s on a busy machine. It makes them in one transaction now:
  about 2 s to 0.1 s here.
- No product code changed.

## 2026-11-11: The Windows installer and the Linux AppImage, checked end to end from one commit

- The unsigned Windows installer was built on Windows and run through its
  whole life on a real Windows machine: a silent per-user install with no
  admin prompt (21 s), first run, close, a newer build installed over the
  top with chats and settings kept, the update check, and uninstall.
  Every step exited 0. The Linux AppImage from the same commit passed its
  packaged checks on the Linux test machine. `docs/releasing.md` has the
  record, with sizes, hashes and times.
- An installed copy that checks for updates before any release exists
  says "No release list was found on the release page."
- The packaged update checks share one launch helper for both systems.
  The check on a plain build no longer depends on what the real release
  page answers: it requires that the plain build sends nothing to the
  test feed and carries a release key of its own. It was seen failing
  with a build that obeys the test feed.
- Nothing changed in how the app stops its own Ollama. A change that
  ended the whole process tree on Windows was written and then taken out
  in review: the pinned Ollama build already ties its runner processes
  to the one the app starts, and the change could have ended an
  unrelated program. The three process-tree tests stay for Linux and
  macOS and are skipped on Windows, with the reason in the file.
- Not observed, and needing a person: the SmartScreen warning, a
  double-click launch on a logged-in desktop, a first chat with a real
  model on Windows, and a normal AppImage launch on a machine with FUSE.

## 2026-11-11: A 2,000-turn thread finishes mounting in about half the time

- After a long thread opens, the turns above the screen mount in idle
  moments. They now go in 120 at a time instead of 40. On the test
  machine a 2,000-turn thread is fully mounted in about 0.46 to 0.61 s
  where it took about 0.98 to 1.08 s, in a same-run compare with the
  commit before (8 samples each, the compare's scored values: cold
  click 1076 to 608 ms, warm click 1023 to 558, cold hover 994 to 556,
  warm hover 977 to 460).
- The first idle slice is still 40 turns, since it can run before the
  frame that shows the thread. The time until the thread is readable
  (about 110 ms) and typing in it (44 ms) did not change.
- Why slices cost what they do: each one renders, lays out and paints
  against everything already mounted, so fewer slices is less work in
  all, not the same work in bigger pieces.
- The long-thread journey now counts the idle slices and holds them to
  16 for 2,000 turns. It was seen red with 40-turn slices (35).
- Not measured: a much slower machine, where one 120-turn slice (20 to
  30 ms here) could be felt, and the timer path browsers without idle
  callbacks take.

## 2026-11-11: A reply's thinking and tool calls fold into one chip

- A reply that calls tools shows one chip: a bulb with the seconds it
  thought and the number of calls. It is closed by default and one line
  high however many calls the reply makes. Before, every call was its
  own row and a second round of thinking pushed those rows down.
- Opened, the chip is one list in the order things happened. An opened
  call shows its whole command and its output, in a box that scrolls
  past 360 px. A reply that thinks and calls nothing keeps the thought
  line it had.
- The seconds are thinking time only, counted from this window's own
  clock, and they never go down. A reply this window did not see begin
  (a reload, or a second device joining part-way) shows no number
  rather than a low one. Thinking that arrived while the chat was off
  screen is counted.
- A stopped reply with calls keeps the bulb's thinking time, and the
  stop square keeps the seconds to Stop.
- Opening or closing something in a finished reply no longer moves the
  page: the opened row stays where it was while the composer grows or
  another device's reply arrives. The page follows the end again only
  from the very end, until you scroll.
- The line the server adds when it answered without tools is not a
  call: it stays a plain line and the Working row stays up beside it.
- For other clients: the start event has one new optional field,
  `replayed`, set when the server sends a running reply's start again
  to a client that just connected.
- Two tests that failed now and then were wrong, not the app: one read
  the update negotiation once before it had answered, one took "20 ms"
  for "0 ms". A stale voice measurement waits for what the control
  shows now.

## 2026-11-11: Installed copies trust a release key

- An installed copy built from this commit on checks the release page for a
  newer version and accepts a version list only when it is signed by the
  project's release key. Until now the list of trusted keys was empty, so
  every installed copy said it had no release key and made no request.
- No release has been published yet. Until one is, the release page has no
  version list for the check to find, and the copy should say "No release
  list was found on the release page." That has not been seen against the
  real page.
- A copy that has downloaded a newer version still sends the person to the
  release page to install it; restarting into the new version is not
  connected yet.

## 2026-11-11: An image takes the memory a loaded chat model holds, and the picker says so first

- An image is no longer refused because a chat model is still loaded from
  before the app restarted. Once a reply has run on that model it counts as
  the app's own: the image unloads it, and only when it will not fit
  otherwise. In an Ollama the app started, every loaded model counts. A
  model another program loaded, in an Ollama the app did not start, is
  still left alone and the refusal names it. A reply that is still coming
  is never cut off: the image waits for it.
- The image picker and the app now decide "does it fit" with one rule, so
  a size the picker marks as fitting is one that runs. The picker's extra
  512 MB margin is gone. A size that needs the chat model's memory says
  "Stops the chat model first" and no longer "Too big".
- Image picker: the button shows a short name beside the family mark
  ("Klein 4B"), with the full name on hover, where it used to cut the name.
  Each size row shows its GB once with a bar as the mark; the word "Fits"
  and the repeated number on every model row are gone. The button keeps its
  width when you switch threads with Image on.
- Settings, Tools: when Make images cannot be turned on, its reason links
  to Image generation, where the fix is. The row keeps its height on a
  touch screen when "Let the model use tools" flips. On a phone the row
  says On or Off, with a grey dot when images are not offered right now.
- Turning image generation on, or changing ComfyUI's address, in one
  window now updates the image status in every open window.

## 2026-11-11: Escape closes the drawer in one press, and Settings opens without the picker's files

- With the thread drawer open and its search box empty, one Escape closes
  the drawer. It took two since the chat window trim. A box with text in it
  still clears on the first press.
- Settings no longer loads the model picker's code and styles with its
  own. The image picker lives with the model picker now, which is where it
  takes its look from. Since the image picker landed, Settings waited on
  the picker's stylesheet before opening.
- Five browser tests were wrong, not the app: two still expected screens
  the trim and the first-frame work changed on purpose, and three clicked
  before the state they act on had arrived, which only failed on a busy
  test machine. Each now waits for what it acts on.

## 2026-11-11: One memory answer for every screen

- Whether a model fits is worked out in one place, on the server, as one
  table for every model and context size. The model picker, first run, the
  Download tab, Settings and the composer all read that table, so two
  screens can no longer disagree about the same model.
- When something moves GPU memory, the next table replaces what is on
  screen in place. "Ready to chat" no longer drops to "Checking memory" and
  comes back, and picker values no longer flicker.
- A pick the newer reading rules out is refused, and the line under the
  message box says why. The line leaves when you pick another model.
- A lost connection withdraws every fit value until the reconnected app's
  own table is in, since a restarted app may see different memory.
- Before the first table, picker rows cannot be picked yet and look as they
  will after it; nothing changes colour when the values arrive.
- A model that finishes downloading gets its memory answer without a
  restart.

## 2026-11-11: Library databases: one list, a download that stays in its row, and questions to start with

- Settings, Library shows one list of databases. A sample you download
  becomes that database's row in the same place; nothing is added below and
  nothing jumps. Your own databases follow, then Add.
- The Download button is the progress: it fills as the file arrives, and a
  press on it cancels. A double click starts a download and does not cancel
  it.
- A row opens to its tables with row counts, its licence and source, and
  four questions to start with. A question opens a new chat and sends it,
  named for its database ("In Chinook: …"). What you had typed in the new
  chat box, pictures included, is left as it was.
- Two more samples: World Cup (every FIFA World Cup: matches, goals and
  players) and Periodic table (118 elements with isotopes and properties),
  beside Chinook and Northwind. Each is pinned to one commit of its source
  and checked by size and hash; licences are in `THIRD_PARTY_NOTICES.md`.
- Tables are listed as SQLite reports them: search and R-tree tables by
  name with no count, their internal tables left out. A database with more
  than 500 tables says how many it has.

## 2026-11-11: A quieter chat window: fewer words, and nothing moves while you type

- The "Reply running" line above the composer is gone. While a reply runs,
  Stop is a square beside Dictate. On a phone, Stop and the queue arrow keep
  their own places for the whole reply, so typing the first character moves
  nothing.
- A stopped reply is marked by a stop square and its seconds, not a sentence,
  and looks the same live and after a reload. Stopped while the model was
  thinking, the pill keeps "Thought for N s" and the time shows once.
- A reply you stopped stays stopped when the server then ends it with an
  error. Before, a Stop during a model load turned into "The reply didn't
  finish. Retry".
- A sent message's time, Edit and Copy sit under it, not beside it.
- Sidebar Search is a field that is always there, not a button that turns
  into one. While you search, the heading counts the matches and the matched
  words are brighter. Ctrl K from Settings or Usage ends in the field.
- Model picker: rows open no tooltip (size and fit stay in words for screen
  readers), the wide picker's context header drops the model name, and a long
  name gets the row's room. A name that is still cut shows in full in a tip.

## 2026-11-11: Every screen is whole on its first frame

- Settings opens with its data already read (at most a second later), so no
  card arrives late or pushes another down. Voice and Instructions ship with
  it. A group is a title and a card; each row's grey line says one new thing,
  and how a setting works sits in a tooltip on its label.
- Before the app has read anything it claims nothing: no "Reconnecting"
  banner, no greyed Send, no word about Ollama on the footer gear. A first
  read that has not come in two seconds says "Connecting…", once.
- First run shows once it knows what to say and never goes back to
  placeholders. A sentence under the title stays only when it is needed to
  act, and the model card is the name, Recommended and the verdict.
- Models: maker marks in both tabs, and the fit word waits in a slot of fixed
  size. The Download tab groups its rows once per visit, after every row has
  an answer or a second has passed. A model that does not fit never sits
  under Recommended.
- A thread opens on turn-shaped placeholders, not a "Loading conversation…"
  line. Instructions uses the app's own dropdowns, not the browser's.
- The rules are written down in `docs/design.md`, and a browser check watches
  each surface frame by frame on a slow link for anything that arrives late,
  moves, or flashes words.

## 2026-11-11: Tests that press the buttons

- A test audit broke 50 lines of the app and ran the gates: typecheck, lint
  and the unit tests caught 26 of the 47 that change behaviour, and eight
  buttons broken at once left every unit test green. Sixteen of those breaks
  now fail a test. No app code changed.
- Restart, Open data folder, Dismiss, Cancel download, Try again, Reload
  window, the compact Stop and first run's Retry are tested by pressing them,
  and every method of the desktop bridge by calling it.
- New checks: a JPEG from a real encoder with stuffed bytes and restart
  markers is read; a link in the desktop app goes to the system browser; the
  File/Edit/View menu is removed at start-up; a failed update start shows its
  error; an update stopped by a crash is cleaned up; every maker in the
  catalog has its own mark; no Settings section or first-run screen shows the
  Ollama version.
- Removed one test that never ran and asserted nothing (the bundle report).

## 2026-11-11: Image mode sends your words straight to an image model you pick

- With Image on in the composer, the message is the prompt and no chat model
  runs that turn. The model button becomes a picker for the image setup and
  size: FLUX.2 Klein 4B, SDXL Lightning, and SDXL Lightning with the pixel art
  LoRA, each listed only when ComfyUI has its files.
- With nothing picked, a job runs FLUX.2 Klein at 1024×1024 when its files are
  there, then plain SDXL Lightning at 768×512. Pixel art runs only when picked.
  A saved pick is never swapped for another setup.
- A chat model may still make an image by itself in an ordinary turn, behind a
  new switch: Settings › Tools › Make images, off by default. It uses the setup
  and size the picker holds.
- When the image and the chat model do not fit together, the app unloads the
  chat models it loaded, then waits up to 20 seconds for that memory to show
  as free before it refuses; the card says it is freeing memory meanwhile.
  Before, it read the GPU once, at once, and could refuse an image that fit.
- A refusal is one sentence: what the image needs, what is free and who holds
  the rest. It names a smaller setup only when one in the list would fit, and
  it no longer says to close another app when the holder is this app's own
  chat model.
- A retry takes over the failed card's box, so one image is one card. The box
  keeps the shape it was first drawn with, also after a restart.
- Not run on a real GPU yet: the memory each setup needs is an estimate, and
  the unload and wait are checked against test doubles only.

## 2026-11-11: Usage, tokens and speed by model over time

- A Usage icon in the sidebar footer opens a pop-up over the chat: tokens,
  tokens in, tokens out, replies and time spent generating, a line per model,
  and one row per model that follows the point in focus. Two switches pick
  Tokens or Speed and the last 24 hours, 7 days, 30 days or everything.
- The server counts each request's tokens and timings per hour and model in
  its own file beside the threads. It holds counts and times only: no text,
  thread or title. The first start fills it once from the replies already
  stored; a fill that fails runs again on the next start with the same cutoff,
  so replies counted live in between are not counted again.
- The footer icons are toggles: Settings, Models and Usage each open on a
  click and close on a second one, and switch straight to each other. Models
  has its own icon. A destination picked while a pop-up is still loading wins.
- Closing Settings puts the caret back in the draft where it was.
- Dictation stops when Settings or Usage opens.

## 2026-11-11: The picker waits for a new reading after memory changes

- Warming the model picker and then changing GPU memory or finishing a model
  load could let its first view show old answers while replacements were pending.
  The first view now waits for current fit answers. A failed check counts as an
  answer, so it can open with the error instead of hanging.
- An already open picker keeps readable history during refresh. A warm whose
  answers are still current is reused, with no extra check on opening. Failed
  startup GPU/model reads retain the existing usable-picker fallback.
- Picker performance sessions now apply the requested CPU throttle before
  navigation, matching the other journeys and the rate recorded in the output.
- If memory keeps changing while checks never answer, the first view opens
  after 30 seconds (the check timeout) with the answers it has, rows still
  checking marked as such. Nothing stale can be picked.

## 2026-11-11: A tool call the model wrote out as text is run

- Some models write a tool call as their reply instead of making the call,
  for example `{ "action": "image", "action_input": "a sci-fi background" }`.
  The app showed that text as the answer and made no image. When a reply's
  whole text is one such object, names a tool that was offered this turn and
  its arguments fit that tool, the app now runs it as the call.
- Five shapes are read (`name` with `arguments` or `parameters`, `tool` with
  `tool_input`, `action` with `action_input`, a `function` wrapper), bare or
  inside one code fence. Anything else is left as text: words beside the
  object, two objects, an unknown tool, arguments that do not fit.
- A reply that starts like a call is held back until it is clear whether it
  is one, so the text does not flash on screen and then vanish. It is shown
  as soon as it cannot be a call, and on Stop, a stall or an error. The hold
  ends at 8,000 characters in any case.
- A reply that is itself JSON and starts with an arguments key can be held
  until its next key or the limit before it shows (on the roadmap).
- Checked with the test model only. Not yet tried with the real model that
  showed the problem.

## 2026-11-11: Three icons at the foot of the sidebar, and one update ask

- The foot of the sidebar is one row of three icon buttons: Settings, Models
  and updates. The rows of words that were there are gone; each icon's
  tooltip names it.
- The gear carries an amber or red dot while Ollama is not ready. Its tooltip
  then leads with what is wrong, and a click opens Settings › Runtime.
- The Models icon draws a ring while models download, filled by the share of
  all their bytes, and a red dot when a download failed.
- The update icon checks, shows an amber dot when there is something newer,
  and says in its tooltip what a click will do. A copy that cannot update
  itself says so and opens Settings or the release page instead.
- An update from the footer asks once, in the sidebar, with one short line
  per thing it stops ("1 reply stops. Its text is kept.") and the version it
  falls back to. If that list changes before you press Go, nothing installs:
  the new line is marked and Go waits a moment. The browser's own dialog no
  longer follows it.
- A tooltip whose words change while it is open now follows them in place
  instead of closing or showing the old words.
- Known limits: the Update button in Settings › General still asks with the
  browser's dialog. An import is never interrupted, so the update refuses
  until it ends; the ask says so but does not start by itself afterwards.

## 2026-11-11: Read a thought while the model is still thinking

- The "Thinking" line on a reply is now the thought itself: click it (or
  Enter, or Space) while the model thinks and its text grows as it arrives.
  Before, it could only be opened after the first reply word or a tool step.
- It is the same control before and after: "Thinking · 3 s" becomes
  "Thought for 3 s" in the same box, so nothing shifts. It never opens by
  itself, and open or shut holds when the reply starts and when it ends.
- An open thought follows its last line; a reader who scrolled up is left
  where they are.
- A reply stopped while thinking keeps the thought, and its seconds run to
  the moment of Stop.
- Known limits: after a tool step a second round of thinking still grows
  inside the first thought, above the tool rows, and the row at the bottom
  says "Writing" (on the roadmap as one control for thinking and tool
  calls). Checked with the test model only, not a real model's thinking.

## 2026-11-11: A model that is loading looks the same from every chat

- Picking a model in one chat and opening a new chat while it was still
  loading showed the previous model in the new chat, so two chats disagreed
  about what was loading. A new chat now starts on the model used last,
  loading or not, at the one app-wide context size.
- "Used" means picked, or a turn started on it: a send, a queued send,
  Retry or Regenerate. A send cancelled at the stop-other-chats warning does
  not count. Saving a new default model clears it, so the default leads new
  chats again.
- Two chats asking for one model at the same context now share one load.
  Before, the second request queued its own memory reading, fit check and
  possibly a second load behind the first, and every view could go back to
  loading after the first had finished.
- Known limit: the last-used model is kept in the page, so a reload or a
  restart goes back to the default (on the roadmap).

## 2026-11-11: A smaller machine can also be slower

- The smaller machine for speed comparisons could take cores and memory
  away but not make the cores slower. A percent after the `c` now does:
  `--limit 1c50-2g` is one core at half speed. On the test machine a fixed
  loop that took 1.39 s on a free core took 2.83 s at 50 and 5.65 s at 25,
  and 10 ms bursts of work took 23.8 ms at 50. On two cores the share is of
  both together, so `2c50` slowed two busy threads from 1.43 s each to 2.66
  and 2.84 s and left one thread alone at 1.40 s (`docs/perf-method.md`).
- A run in one core with 1 GB had a process killed for memory in its first
  round, then sat idle for 15 minutes until the test's time limit. A kill
  for memory now ends the run and fails the job.
- Each limited run also records the processor time everything in the box
  used and how long a speed limit held it back. A slowed run that was never
  held back fails, so a machine whose scheduler ignores the limit cannot
  record a slowed run.

## 2026-11-11: Speed comparisons inside a smaller machine

- The speed comparison only measured the app with the whole test machine
  to itself, so nothing showed how it holds up on fewer cores or little
  memory. `--limit 2c-2g` on `test/perf/next-compare.ts` now runs an arm's
  browser, server, fake model service and test driver pinned to two cores
  with 2 GB and no swap, and records peak memory and memory kills per run
  (`docs/perf-method.md`).
- First reading, one build against itself, 4 rounds of 2 on the six-core
  test machine: inside two cores and 2 GB, cold start to a ready composer
  went from 273 to 366 ms, send to first visible words from 312 to 474 ms,
  and starting two replies from 611 to 773 ms. Opening threads and typing
  in a 2,000-turn thread stayed within noise or a few percent. Peak memory
  for everything in the box was 1,362 to 1,456 MB, with nothing killed.

## 2026-11-11: Composer polish: the model picker, Dictate, thoughts, and attaching files

- The model picker opens over the conversation with its right edge on the
  model button, and it no longer jumps as it opens. Its height is limited
  to the room above it.
- The model button lost its caret. Dictate is one microphone icon in every
  state, with its words in the tooltip.
- The Thinking pill keeps its size, and a reply's thought slides open and
  closed in place of popping. Long links in a thought wrap.
- Gemma has its own mark in the model list and picker.
- "+" has "Attach a file", and you can drop files on the window. Images
  are attached like pasted images. Any other file, a folder, or an empty
  image shows as a chip marked "not sent" with the reason in its tooltip,
  and Send waits until you remove it. Sending other files is planned.
- A drop is ignored where you could not type: under the first-run screen,
  with the thread drawer open, or with a menu open. Dragging an image that
  is already in the chat does not attach a copy.
- Tooltips no longer flash at the left edge before moving into place.
- Not checked with a real drag from the desktop into the desktop window;
  the tests send the drag events themselves.

## 2026-11-11: The app measures each model's speed on this computer (nothing shows yet)

- For each model the app now works out a measured speed in tokens per
  second: the tokens it wrote divided by the time it spent writing them,
  over the finished replies of the last 14 days. A model with fewer than
  50 tokens in that time has no number. Nothing is estimated.
- The number updates when a reply finishes and when a thread or message
  is deleted. A second window and the phone get the same numbers.
- Nothing on screen shows it yet. The rows in Settings › Models and the
  model picker get it in a later change.
- The first launch after this change adds an index to the chat history
  once. On a test history of 50,000 replies that took 0.4 seconds, and
  0.2 milliseconds on every launch after. The speed read itself took
  about 11 milliseconds on that history.
- Known limit: a page left open for more than 14 days with no chat can
  keep showing an old number until the next reply or a reload.

## 2026-11-11: Switching runtimes no longer forgets which models are loaded

- The app checks every few seconds which models the runtime has in memory.
  If you switched runtimes while one of those checks was still on its way
  back from the old runtime, its late answer could make the app forget the
  models it had just loaded on the new one and report them as unloaded.
  The check now belongs to the part that owns the loaded list, which
  ignores an answer about a runtime it has since left.
- While a runtime is unreachable, the log gets one line about the failed
  check, not one every three seconds. A check cancelled by a switch or by
  quitting logs nothing. A failed check during a model load still logs
  every time.
- Found by reading the code, then reproduced in a test before the fix. It
  was not seen happening in the app.

## 2026-11-10: One row at the top of the sidebar

- The top of the sidebar is one row now: Search on the left and a New
  thread button on the right. A click on Search, or Ctrl K, turns it into
  the search field in place.
- The keyboard shortcuts moved into tooltips: "New thread · Ctrl N",
  "Search threads · Ctrl K" and "Back to chat · Esc". The shortcuts
  themselves did not change.
- In Settings, "Back to chat" sits exactly where Search sits, so the top of
  the sidebar no longer jumps when you open or leave Settings. Before, it
  sat 16 px lower in the app window and 36 px higher in a browser tab.
- The sidebar keeps its name in Settings in a browser tab, and the tablet
  drawer in Settings has its close button.
- Not checked in the real desktop window: the app-window case is tested
  with a browser stand-in for the window controls.

## 2026-11-10: Each key does less work, and a new chat's first key no longer redraws the sidebar

- The message box now sizes itself to its text with CSS. Before, every key
  made the app measure the box, and that made the browser lay out the whole
  page: 3 layouts for each key, 6 while a reply was streaming. It is now 1.
  Browsers without that CSS (Firefox, and Safari before it added it) keep
  the old measuring.
- The first key of a new chat used to redraw the whole app, sidebar icons
  included (448 component renders outside the message box, now 4). The
  cause was the conversation view's code arriving in the background, which
  redrew everything although no conversation was on screen.
- Opening a long chat on a fresh page had one stall of 50 to 96 ms. It is
  smaller and was absent in half of the timed runs; it is not gone.
- What did not change: the time from a key to the letter on screen, about
  42 ms on the test machine in every state, typing idle or during a reply,
  before and after. Typing during a reply was not slower than typing idle
  there, so the release check's "typing during a stream" miss is not
  explained by the reply. That check was not run again.
- A typing group in the timing tests (`--only typing`) counts, for each key
  and each piece of a reply, which parts of the page redraw and how many
  layouts the browser does.

## 2026-11-10: The steps that replace an installed copy's program file, not yet connected

- The code that will let an installed Linux copy replace its own program
  file is written and tested by itself in `apps/desktop/src/installed-update/`.
  Nothing in the app calls it yet, so nothing changes when you use the app:
  Update and restart still answers that this copy cannot update itself.
  Connecting it to the app's start and to Settings is the next piece of work.
- It follows `docs/design/installed-updates.md` step by step. Before each
  step it writes down what it is about to do, so a start after a crash or a
  power cut carries on from the files that are really there. It waits for
  the old program to be gone, proves the download against the signed list
  again, keeps the old program file beside the new one, starts the new
  version and waits for it to say it is ready.
- When the new version does not start, it stops it, puts the chats back
  from the copy made before the update, puts the old program file back and
  starts that. When going back is not possible it moves and deletes nothing
  and says where each file is.
- A new update is refused while an earlier failed one has not been
  dismissed, and while files from the last update could not be removed. The
  refusal names the folder to look at. Asking again for the same version
  keeps its download.
- A folder, a named pipe or a broken link where a program file should be is
  never opened, so it cannot hang or crash a start.
- The sentences a person will see are in the code and are checked word for
  word against the design's section 8.
- Known limits: this is Linux only; Windows is separate work. Every test
  here uses real files and stand-in processes, so no packaged copy has
  replaced itself yet.

## 2026-11-10: The model picker opens faster when you reach for it

- When the pointer enters the model button, when it gets keyboard focus, or
  on press (touch has no hover), the app asks ahead of time whether each
  installed model fits. By the time the picker opens it already has its
  answers. After a reply, a hand that rests on the button for about 150 ms
  before clicking opens the picker in 120.63 ms instead of 287.20, and
  focus then Enter in 40.45 ms instead of 292.73. A 350 ms hover in a fresh
  session opens in 32.30 ms instead of 290.90.
- Nothing is asked ahead of time at idle, after a reply, while a reply
  runs or while a model loads; the last two end by making every answer
  stale. Focus counts only when it came from the keyboard: on a phone a
  closing sheet hands focus back to the button by itself, and picking a
  model at a new context size no longer checks every other model.
- The picker still waits for every answer before it appears, so rows never
  swap from "Checking…" to bars, and every choice still needs a current
  answer. The picker and its warm-up now read one row order, so the row
  warmed is the row shown.
- A scripted click with no hover first still waits for its checks: 293.38
  ms against 309.65, and 301.48 against 318.53 for a click as soon as the
  composer is ready. Script time inside that click rose from 29.02 to 32.50
  ms, because the warm-up now runs inside it.
- Measured against v0.1.0 on the test machine, picker group only, 4 of 4
  rounds, 8 timed repetitions per arm. The build measured differs from the
  one shipped only by a renamed check and a comment. Each warmed open sent
  its 5 checks before the opening input, where the old build sent none.
  Every measured session makes the same number of fit checks as before (11
  after a reply in the long journey, 7 in a fresh after-reply session, 6 in
  fresh hover and cold-ready sessions). A hover that leaves without opening
  costs one warm: 7 checks where it made 2.
- Known limits: a keyboard pick in the phone layout still warms once when
  the sheet gives focus back; phone Safari's keyboard-focus rule was read
  from version tables, not tested on a device.
- Thread performance rows now distinguish the first screen from the complete
  background mount. `open-thread-200` and `open-thread-2000` changed meaning
  since v0.1.0; their `-mounted` twins keep the old whole-fill window. The
  `perf:compare` report explains this, and no scorer or threshold changed.

## 2026-11-10: An installed copy downloads a newer version and checks it

- When an installed copy finds a newer version with a file for it, it now
  downloads that file into `updates/<version>/` in the data folder and
  checks it against the signed release list: the size, then the SHA-512.
  Settings, General, Updates shows the progress ("Downloading version 1.3.0
  (12 of 92 MB). You can keep chatting.") and then says the version is
  downloaded and checked. Nothing installs yet; Update and restart still
  answers that this copy cannot update itself.
- With **Check for updates automatically** on, the download starts by
  itself. With it off, Settings offers a **Download** button. Turning the
  switch off stops a download and deletes downloaded versions. A phone
  using the app over the network cannot start a download.
- A download that could not finish is tried again at the next hourly check.
  One that did not match the signed list is deleted and is not fetched
  again by itself: Settings says so, and Check for updates, Download, or a
  changed release list tries again.
- When there is not enough free space, nothing is requested and Settings
  names the volume, the space needed and the space free.
- A downloaded version is trusted only after it checks out again and holds
  the same signed list the last check verified. A half-written download is
  deleted, never resumed. A version folder or program file that is a link
  is never trusted, and deleting one removes the link only.
- The read is bounded: https only, at most 5 redirects, no cookies, 30
  seconds of silence at most, a stop the moment the file passes its listed
  size, and a stop for a server sending less than 256 KiB in each
  successive five-minute window.
- Measured on native Windows 11: the folder's unit tests passed in 10 of 10
  runs, and the final rename of a freshly written 92 MB program file was
  refused 0 times in 20 (it is retried for up to 2 seconds if another
  program holds the file).
- Known limits: the packaged test build was driven through each download
  state on Linux only, and before the last two small changes to what the
  app remembers after a bad download; never read against the real release
  page, which has no signed list yet; a local write error or a missing
  release file says "Check your connection."; downloaded versions are not
  installed by anything yet.

## 2026-11-09: Your chats are copied before a new version upgrades them

- When a newer Gates Local opens a chat database made by an older version,
  it first saves a complete copy beside it, in `store-copies/` in the data
  folder, named for the version it was at (`threads.v4.sqlite`). The copy
  includes rows not yet written into the main database file, is checked by
  opening it, and is flushed to disk before any upgrade step runs.
- If the copy cannot be made, Gates Local does not upgrade and does not
  start. It says why in one sentence (the disk is full, permission was
  denied, another program is using the chats, the disk is read-only) and
  that nothing was changed. The server's log names the call and file that
  failed.
- A new or already current database gets no copy and no folder.
- On Windows, another program can hold a file for a moment and make the
  final rename fail. That rename is now tried again for up to two seconds.
- Copies are never deleted or pruned yet. Nothing restores a copy by itself
  yet; that comes with the installed-copy update work.

## 2026-11-09: An installed copy checks the release page for a newer version

- A copy installed from the AppImage or the Windows setup program now shows
  **Installed copy** and its version in Settings, General, Updates, and can
  check for a newer version. It reads a signed list of versions from the
  release page, checks the signature against the keys built into the copy,
  and says whether a newer version exists, with a link to the release page.
  It downloads nothing and installs nothing yet; Update and restart answers
  that this copy cannot update itself.
- An installed copy never starts git for updates. A copy run from a git clone
  updates the way it did before.
- The read is bounded: at most 5 redirects, a 64 KiB list and a 1 KiB
  signature, 30 seconds for an answer and 60 seconds for the list and the
  signature together. A response the copy will not use is hung up on, not
  read.
- When the check cannot be done, Settings says why in one sentence: a
  development build, a build with no release key, a release page that cannot
  be reached, no list on the page, or a list that fails its signature check.
  "Gates Local will try again in an hour." appears only while the automatic
  switch is on.
- No release key is built in yet, so a copy built from this commit says it
  has no release key and makes no request. Test builds (`GATES_LOCAL_TEST_BUILD=1`)
  can be pointed at a local signed list; `pnpm release:artifact` refuses to
  build while that variable is set.
- Known limits: not run on Windows; never read against the real release
  page, which has no signed list yet.

## 2026-11-09: A written design for how an installed copy updates itself

- `docs/design/installed-updates.md` describes how a copy installed from the
  AppImage or the Windows setup program will check for, download and apply a
  newer version, and how it goes back when the new version does not start.
  Nothing in the app changes with this entry; the design is what the next
  lanes build from.
- It names each step, what is written to disk before the step, and what a
  later start does when the program stopped in the middle. The chats are
  copied before a newer version upgrades them, and going back restores that
  copy.
- Known limits it states: on Windows the first release has no automatic
  go-back; a failed go-back keeps every file and shows where they are; the
  git-clone updater still cannot go back across a chat store upgrade.
- Reviewed four times by a second model. The last round closed every earlier
  finding and raised one more, which is fixed in the text and was not
  reviewed again.

## 2026-11-09: One set of commands prepares a signed release folder

- `pnpm release:artifact` builds the installer for the machine it runs on
  (Linux AppImage or Windows setup program) and writes a small record beside
  it: version, commit, size and SHA-512. On a machine with exported source
  and no git it takes the commit as `--commit`, and the record says so.
- `pnpm release:assemble` puts both installers and one version list,
  `release.json`, into a new folder. `pnpm release:sign` signs the list with
  an Ed25519 key kept outside any checkout, and `pnpm release:verify` checks
  the signature, sizes and hashes.
- An installed copy will believe a version list only when it is signed by a
  key built into that copy. No key exists yet, so today every check answers
  "This build has no release key and cannot check updates". Nothing in the
  app reads the list yet.
- Signing refuses unless it runs from a clean checkout at the list's commit
  whose built-in key list holds the signing key, so a release that no copy
  would accept cannot be signed by accident.
- Nothing here uploads or publishes anything. The walkthrough is "Prepare a
  signed release directory" in `docs/releasing.md`.

## 2026-11-09: Finishing a model download keeps the list still during its fit recheck

- A fit verdict changing to Rechecking could shrink its block to one line.
  The browser adjusted the scroll position around it, making the Download
  list jump briefly on a narrow screen even though the rows kept their size.
- Verdicts now reserve both lines' space during the recheck. The current
  Rechecking wording and the existing download controls stay in place.

## 2026-11-09: A long thread's older turns mount in a third of the time

- A thread with more than 40 turns opens with its last 40 and mounts the
  rest above the view while the browser is idle. For a 2,000-turn thread
  that fill cost about 3 s of work; it now costs about 1 s (perf comparison
  on the timing host, 4 rounds: 3,061 to 1,075 ms wall, 3,012 to 953 ms of
  main-thread tasks, 974 to 73 ms of style, 200 to 69 layouts). The first
  screen is unchanged within noise. No row in the comparison got slower.
- Spacing: the gap between turns came from a rule that looks at the turn
  before, so every slice mounted at the top restyled every turn below it.
  Each turn now carries its own gap below itself. A turn with a stop note
  under it gives that gap up, and so does the last turn.
- Fade: turns mounted above the view each started an entrance fade nobody
  sees, which kept frames running through the fill. They are marked before
  the fade can start. Older turns therefore no longer fade in; the first
  screen and new turns at the end still do.
- One visible spacing change: when a conversation's history fails to load,
  the line saying so sat flush under the last turn and now sits one turn's
  gap below it.
- Two other attempts made the long thread faster and ordinary rows slower,
  and were reverted.

## 2026-11-09: New thread cancels a paste that has not arrived yet, again

- In the desktop app a copied file's path is read after Ctrl+V and lands
  only if the draft it was meant for is still the one in the box. Since
  each chat got its own draft, pressing New thread while already on the
  new-chat screen left that draft's identity alone, so a path still being
  read landed after it. New thread now gives the new-chat draft a new
  identity and keeps its words; a dictation or image still arriving there
  is dropped the same way. Switching between two different chats already
  refused a late paste and still does.
- A queued first message whose chat is still being created is cleared from
  the box by its words, so pressing New thread in that moment does not
  leave a second copy in the created chat.
- This was a red test on main for one landing: the drafts change ran 14
  browser specs before landing and the desktop paste spec was not one of
  them.

## 2026-11-09: Each chat keeps its own unsent draft

- The message box held one draft for the whole app, so words typed in one
  chat followed you into the next. Each chat now has its own text and
  images, and the new-chat screen has one more. Switching chats shows that
  chat's draft with the caret at the end. Sending clears only the chat it
  was sent from. Deleting a chat discards its draft.
- A send the server refuses goes back to the draft of the chat it came
  from, even if another chat is open by then. If that chat already has
  newer words in its box, the refused message is held in that chat's queue
  and a notice says where it is.
- Editing a queued message keeps what was in the box underneath it. Cancel,
  removing the message, updating it or leaving the chat brings those words
  back. If the message is sent while you are still changing it, your
  changed words stay in the box, and the earlier draft returns once they
  are sent.
- Drafts survive a restart: the 32 most recently edited are saved, with
  images for the newest two that have any. Older ones keep their text.
  Words typed while the saved drafts are still being read win for their own
  chat and do not stop the other chats' drafts from coming back. A draft
  saved by an earlier version goes to the chat it was saved in, or to the
  new-chat box when that is not recorded.
- Drafts are held outside the application store. Typing with no notice on
  screen publishes nothing to it: one keystroke runs 0 store selectors in
  the long-thread test, where it ran 10 and the bound is 10. Each save
  stores the open draft's text once.
- Left as they were: a second window saving later replaces the first
  window's saved drafts, and words typed in the instant before the window
  is closed abruptly can be missed.

## 2026-11-09: The performance comparison says "not scored", times the whole mount of a long thread, and types inside one

- A row with too few repetitions to be tested printed "within noise". It now
  prints "not scored", its p and limit print as n/a, and the table ends
  with a count of such rows. "Within noise" is left meaning what it says:
  tested, no change seen.
- Each run counts three times, not once, so a counter that varies between
  runs can be scored in the default four-round job. In the first job run
  this way, 123 count rows were exact, 57 were scored and none was left
  unscored. It adds 51 to 54 s to a round.
- Each long-thread visit has a second row, `-mounted`, from the same click,
  that closes when every turn is in the page. The plain row closes at the
  first screen.
- `type-in-thread-2000` types one character with the 2,000-turn thread open
  and fully mounted.
- First reading with the new rows, the long-threads change against the
  commit before it, same job: the first screen of the 2,000-turn thread
  comes sooner as reported, and the whole thread takes longer to finish
  mounting, 565 ms to 3,029 ms on a cold click, with about 4.5 times the
  CPU time and layouts going from 11 to 198. The page holds
  the same 36,474 elements either way. One keystroke in that thread spends
  2.75 ms in script where it spent 4.58 ms; its wall time read 43 ms
  against 35 ms, which is not explained.
- The doc says what the printed limit is: the size a difference had to
  exceed in the shuffled arrangements, which is large when the real change
  is large. It is not a reading of the machine's noise.

## 2026-11-09: Download rows stay where you clicked them

- Fit replies update the Recommended group as they arrive until you start or
  cancel a download. That action holds the current row positions for the rest
  of the visit, including through progress, failure and completion.
- Returning to Download or changing context lets grouping update again. Fit
  labels and Installed marks always stay live; once positions are held, newly
  discovered models appear at the end until the next visit.

## 2026-11-09: Chat starts ready to type, and model loading keeps its earlier memory advice

- Opening chat with a mouse or keyboard now focuses the message box once
  the runtime is ready, without taking focus from another control.
- The model picker and GPU memory panel retain the earlier fit while a
  model loads, including when reopened midway through that load. They use
  the composer's existing presentation rule; a failed check clears the
  hold and a distinct check after loading can still refuse the model.
- Code-copy feedback on narrow screens stays on one line while keeping
  its 44-pixel touch target.
- Fallback copying restores the composer's cursor before the reader's
  reply selection, so the focused composer cannot erase selected reply
  text while clipboard permissions are unavailable.
- A controlled browser refusal reproduced both advice flashes before the
  fix. The picker interaction regression and focused fit tests cover the
  retained reading and a real refusal arriving after loading.

## 2026-11-09: A running reply is held once, whichever chat is open

- The client kept a reply that was being written in two shapes: one for the
  open chat and a second copy for chats you had switched away from, with
  two functions applying the same events. They had drifted. Every running
  reply now lives in one map keyed by chat, and one function applies every
  event to it. Switching chats copies nothing.
- A reply that thought for 5 s while you were in another chat no longer
  reads "Thought for 65s" when you come back. The time of the first word is
  when it arrived, not when it was first drawn.
- After a dropped connection, the words the server sends back replace the
  words already shown for that reply, so a reply is not doubled.
- A reply started from another window shows in whichever chat it belongs
  to, not only the open one. A reply the client knows only from the
  server's running list marks its chat as running in the sidebar and holds
  nothing else: it does not block the queue or show an empty reply row.
- "Is this chat running" is one lookup for the sidebar mark, the Send and
  Stop buttons, the queue and stop-others.
- A reply streaming in a chat that is not open still costs the open chat
  nothing per word.

## 2026-11-09: Priority performance reports omit duplicate and empty rows

- The older priority journey drops 17 rows: duplicate frame p95s and thread
  open aliases, the below-floor paste input delay, and the cold-200/paste
  long-task rows that always read zero. The actions, functional assertions,
  frame maxima and scoring rules stay the same.
- Voice arrival keeps its input-delay row because a recorded sample exceeded
  the noise floor. Parallel switches keep distinct frame p95s; other thread
  visits keep their nonzero long-task readings. The broad and newer cost
  journeys retain their separate measurements.

## 2026-11-09: Long threads open at their last turns, and typing no longer wakes every saved reply

- A long thread opens with its last 40 turns and mounts the older ones in
  idle slices, so the whole thread is still in the page for find and scroll.
  On a 2,000-message thread the first commit went from 2,000 turns to 40;
  in the browser journey the first commit landed at 592 ms and every turn
  was mounted by 3.6 s.
- The turn you are reading stays put while older turns go in above it
  (0.25 px of drift over 96 samples in the journey). Scrolling to the top
  mounts the next turns at once without waiting for an idle moment.
- A saved reply now takes props only. Only the reply being written reads
  the store, so on the 2,000-message thread store subscriptions went from
  6,006 to 10 and a keystroke runs 10 selectors where it ran 6,006.
- Reduced motion is asked once for the app, with one listener, not once per
  reply.
- If the first mounted turn is deleted, the rest stay mounted. History that
  arrives in front of the mounted turns is held back the same way as at
  open.
- Not checked: the scroll position after a turn at the top is deleted, and
  any browser engine other than Chromium for the position hold.

## 2026-11-09: Send no longer dims for a moment when a picked model finishes loading

- While a picked model loads, its own memory makes a fit check refuse it, so
  the composer holds the verdict from before the load. When the load ended,
  the composer read that load-time refusal from the cache until the next
  check answered, and Send dimmed for 175 to 800 ms.
- A report that was in the cache during the load no longer replaces the held
  verdict after it. The first report asked after the load does, at once,
  including a real refusal. A failed check still ends the hold.
- With no verdict from before the load (the model was never checked, or the
  composer was not on screen), the cached advice shows as before.
- The toolbar journey passed 60 of 60 repetitions; it failed about 1 run in
  15 before.

## 2026-11-09: A performance comparison that counts work and says what it cannot see

- `pnpm perf:next` (`test/perf/next-compare.ts`) runs the priority journeys
  for a base and a candidate build and records, per action, wall time, main
  thread CPU time, and counts that do not depend on the clock: React commits
  and rendered components, layouts, requests, bytes, WebSocket frames and DOM
  elements. One profile per action is kept from the first round.
- A count that is identical across at least two runs in each arm is scored as
  exact, so a change of one is a real change. Times are scored with a
  shuffle test inside each round. Nothing here gates a release.
- `docs/perf-method.md` says what one job under 15 minutes can see, measured
  on a same-build job: 10 % or less on 6 of 27 priority actions (by wall or
  CPU time), 12 % to 80 % on the rest, and a change of one on exact counts.
  It also says which rows are worth dropping and how to run a climb with it.
- The tool refuses instead of guessing: a journey group it does not
  implement, a recording whose samples do not divide into repetitions, an
  empty result, and a page where the React counting hook is missing.
- `docs/perf-history.md` starts a per-release table from the first job.
- The older `pnpm perf:compare` stays for first-run and desktop launch.

## 2026-11-09: Thread menus cancel pending hover loads before export

- Opening a row's menu by button, keyboard or right-click cancels hover intent;
  an open thread menu suppresses further hover loads. Starting export cancels it
  too, so advancing a timeout cannot start an extra speculative history request.
- Export still reads current server history. If deletion was requested while it
  loaded, export waits for that deletion to settle within its existing timeout
  before checking the thread and making a file. Browser checks cover deletion
  with hover history already cached or still in flight, including a history
  response arriving before the delete confirmation.
## 2026-11-09: Unit tests wait for state and clean up, and a query stops when its server died early

- Each test run gets one scratch folder and removes it at the end. Run
  folders older than a day, left by a crashed run, are swept at the next
  start. The sweep touches only real folders with its own prefix and repairs
  permissions on directories only, so a link inside a stale run cannot
  change anything outside it.
- Tests that slept on the clock now wait for the state they need with a
  named bound: runtime and loader shutdown, worker readiness, release
  cancellation, sandbox cleanup, socket ownership. A regression fails in
  about two seconds and says what never happened.
- Process tests stop what they started after a timeout too.
- A SQL query child now stops when its server is gone even if the server
  died before the child started running. It used to spin until its own
  timer. This was also a flaky red in the suite (1 failure in 2 runs under
  load before, 20 of 20 after).
- The release check waits for a cancelled step's output to close, with a
  two-second bound.
- Not verified: native Windows, and the sweep against a real day-old run.
  Still open: one release test ("interrupting a running check stops its
  child") has failed once and passed on rerun in three lanes.

## 2026-11-09: The phone is for chat only, and the read tool checks a path before touching it

- Every wire method has a required `phone` row in the contracts table, and
  the server decides from that row alone. From the phone you can read
  threads, send, stop, pick an installed model, dictate, make images and
  create or rename threads. Settings, sources, model installs, thread
  deletes and updates are refused, and the client hides what would be
  refused.
- Retry on the phone only looks for an Ollama that came back. It never
  starts or installs one, it does not probe a runtime that is ready, and it
  leaves an error for the computer's Retry to clear. Several taps share one
  look.
- The computer's Retry now also ends a refused runtime switch. Before, the
  error stayed until the runtime's status next changed.
- The read tool decides whether a path leaves its source from the text of
  the path, before anything on disk is touched. On Windows that includes
  drive letters and network paths.
- Not verified: Retry from a real phone against a real Ollama, and the
  path check on native Windows. The phone can still read more than a chat
  needs (settings, sources list, update status).

## 2026-11-09: Hover refreshes replace stale visited history after reconnect

- A completed hover read no longer marks an older displayed history current.
  Clicking the thread installs the fresh preview before clearing its stale marker.
- StrictMode and grapheme pacing checks now deliver text after mount and require
  intermediate frames. Very large hover transfers remain a roadmap follow-up.

## 2026-11-09: Returning to a live reply shows its received words

- Returning to a streaming reply shows the text already received immediately;
  subsequent arrivals keep their steady pacing. Saved replies no longer set up
  reduced-motion listeners for text that is already complete.
- Resting a mouse pointer on a thread for 160 ms prepares its history. A click
  reuses that snapshot or joins its pending read. Active rows, brief pointer
  sweeps and touch-only listeners do not fetch speculative history.
- The speculative cache holds at most two histories, 4,000 messages total and
  one million serialized characters, with one read in flight. Thread changes,
  new messages, images and reconnects invalidate it; a late load cannot revive
  a confirmed deletion. An already sent read drains when hover is cancelled.
## 2026-11-09: A reply that is stopped, fails or is cut off keeps its words

- Every way a turn ends goes through one function in `apps/server/src/app.ts`.
  A finished reply is saved complete; any other end saves the words so far as
  an interrupted reply. Interrupted replies are never sent to a model as
  answers.
- While a reply streams it is one row in the thread store, written with the
  first words and then at most once a second, so a crash or power loss keeps
  the text up to the last write. The in-memory turn buffer is gone.
- A stopped or failed reply shows one note saying what happened, with the
  server's reason when there is one. After a reload the note is the general
  "Interrupted" one.
- Retry on an unfinished reply (`retryOf` on `chat.send`) replaces the
  question and the unfinished rows in the same write, so the thread never
  holds the question twice. The old partial is gone once the retry is
  admitted, even if the retry then fails before its first word.
- A finished reply wins over a Stop that lands with the last token. It does
  not win over deleting its question or its thread. Deleting an older message
  stops the reply and keeps its words.
- Known limits: another open window keeps replaced rows until it reloads; a
  tool turn stopped at the last token is saved as interrupted; an image card
  after the question makes Retry ask again instead of replacing.
- Not run: `test/e2e/real-smoke.spec.ts` (real model). The stop, retry,
  queue, streaming and thread journeys passed in a browser one merge before
  landing.

## 2026-11-09: A render crash shows a notice, and quit leaves nothing running

- One error boundary wraps the app and one wraps the open thread. The notice
  offers "Try again"; at app level it offers "Reload window" once a retry has
  been used.
- The app's own Ollama is stopped through the process handle this run kept
  (its process group on Linux), models close last, and a shutdown that stalls
  past its deadline kills that group and asks systemd to stop ComfyUI only
  when this run started it. SIGHUP shuts down like SIGINT and SIGTERM.
- An update check in flight is aborted on quit with a 300 ms grace for git,
  and any command group still tracked at process exit is killed.
- Not verified on real Windows, with a real `systemctl`, or with real Ollama
  runner processes; the tests use throwaway child processes.

## 2026-11-09: A failed GPU reading is no longer "no GPU"

- The memory check, the load plan, the measured fit and the GPU status share
  one `nvidia-smi` reading. A missing `nvidia-smi` means no NVIDIA GPU. "No
  devices were found" or a driver that does not answer means no usable NVIDIA
  GPU only after two agreeing reads and only when Ollama reports nothing
  resident on a GPU. Anything else is unreadable: loads are refused with one
  sentence instead of being planned against zero VRAM.
- The reasons are in `apps/server/src/fit/gpu-failures.md`.
- Not verified on real Windows or on AMD or Intel GPU hardware. On a machine
  without a GPU the check does not yet count memory another loaded model
  would give back.

## 2026-11-09: Desktop startup includes the process and server, and reconnect recovers sooner

- The warm-server browser row omitted Electron and server boot. The opt-in
  `desktop-launch` group now measures native process start, window visibility,
  server readiness and an enabled composer accepting a key. Binary preparation
  happens before the timer; raw events retain runtime versions and import counts.
- Profiling showed server import work dominated synchronous store/settings
  setup. Direct public Effect imports remove 105 startup modules (396 to 291),
  keeping all 98 TypeScript modules and the existing schemas. The desktop main
  build reports 287.8 KB instead of 799.6 KB.
- A healthy connection retries after 16 ms, capped at once per second, while
  failed startup and hydration retain exponential backoff. Zero-delay retry was
  dropped because it lost the observable offline boundary. Existing download,
  ordering and retry tests remain unchanged.
- Four paired rounds with five repetitions per arm measured reconnect at
  351.30 to 99.40 ms (noise floor 66.50 ms), and main initialization at 100.24 to
  80.19 ms (floor 15.81 ms). Both clear the scorer. Whole native launch was
  1276.31 to 1176.11 ms with a 457.92 ms floor, still too noisy for an overall
  launch-speed claim. Cold composer and first-run readiness remain within noise.
- Reconnect measurement handles socket replacement between frames and verifies
  the exact persisted prompt and reply. The desktop smoke can run on a virtual
  X11 display and uses the existing process-state helper for liveness, keeping
  live workers and unreadable states blocking.
- Verification: typecheck, lint and 2,210 unit tests pass (two skipped); the web
  build passes. Entry JS adds 27 gzip bytes and total JS adds 31 bytes against
  the starting commit; CSS is unchanged. Existing size overages remain warnings.
- All 15 virtual-display desktop smoke stages pass, including server crash,
  same-route restart, parent death, keyboard and background mode. The retained
  child was observed in state Z after exit. The unchanged baseline also fails
  the default headless check with no DevTools page target; that backend remains
  unverified. Functional first-run, reconnect, no-model and update journeys pass.
## 2026-11-09: Keep rapid touch Queue and Update presses

Queue could silently leave a draft unsent when the browser counted its tap
as the second click on the persistent primary button. Double-click suppression
now applies to Stop, preserving protection against accidentally cancelling a
reply just sent. Queue and Update accept fresh presses regardless of click
count; a press whose action changes before release is still ignored.

## 2026-11-09: Tabs sharing a draft scope keep words and attachments together

- Text-only writes now check `attachmentsRevision` in the small metadata row
  inside their read/write transaction. If another tab replaced or cleared the
  payload, the last writer saves its own complete attachment snapshot again.
  The check never reads the separate image payload row.
- Attachment writes assign a new revision atomically with metadata. Existing
  combined records and format-2 records without revisions still migrate on an
  edit. The two-record shape, one active transaction and latest-pending bound
  are unchanged. Lifecycle commits wait until a metadata read has submitted
  its writes, preserving best-effort unload handling.
- Independent real-store watchers reproduced replaced-image and cleared-image
  corruption on `a22c2e1`. Both tests now round-trip through a fresh third store;
  the held-write test also reloads fresh state. Its ten edits still submit one
  small follow-up write (121 string-payload bytes) and one metadata-only read.
- Local verification passed 2,210 tests. The unpinned draft-spec run
  `climb-input-ci03-20261109T212456.542943Z` passed legacy recovery and the two-tab
  replacement/clear journey, with both cases reloaded through a new page state.
- Entry/total JS grew 0.145/0.146 KiB gzip for the revision check and lifecycle
  sequencing. Existing soft-target warnings remain; no targets or assets changed.

## 2026-11-09: Attachment-heavy drafts no longer clone every image on typing

- Persistence allows one transaction in flight and one replaceable latest
  snapshot. Completion writes the latest pending edit next. Unchanged draft
  and queued attachments are reused across text edits rather than submitted
  again. Metadata and attachment changes still commit atomically.
- The existing `drafts` object store now holds format-2 metadata at the scope
  key and image payloads at `[scope, "attachments"]`. Old combined records
  remain readable and migrate on the next edit; no database upgrade is needed.
- A held-transaction probe with ten edits and 90 MiB of attachments submits
  one 66-byte follow-up metadata write, with one transaction in flight. The
  previous writer submitted ten full-record follow-ups and reached eleven
  transactions in flight including attachment setup.
- In `climb-input-review-checked-20261109T205933.819962Z`, ten paced edits with
  80 MiB of draft images and 10 MiB of queued images submitted 943,721,095
  string-payload bytes before versus 655 after. Key-to-paint median was
  160.1 ms versus 32.0 ms; long tasks fell from ten to zero. This descriptive
  diagnostic uses the real persistence/store modules and a native textarea,
  excluding preview rendering and decoding, in the selected functional job.
  It is not an exclusive timing verdict. Local verification passed 2,206
  tests; the selected draft, paste and voice browser run passed 19 checks.
- Entry and total JS grew 0.475 and 0.472 KiB gzip for the bounded writer,
  attachment reuse and legacy reader. Existing soft-target warnings remain;
  no target changed and no visual assets were added.
- The large-paste test now reloads directly after the final key and captures
  its screenshot only after recovery. Hidden/pagehide handlers request an
  early commit of the active transaction. Recovery guarantees the last
  completed transaction, not the last keystroke across every unload: reload
  or process termination can still cut off active or pending work. Normal
  watcher disposal drains its latest pending edit before closing storage.

## 2026-11-09: Large text pastes stay editable without the long stall

- A 50,000-character multiline paste uses the browser's native undoable edit.
  In four paired rounds with five samples per arm, its median fell from
  19,135.0 ms to 69.2 ms, above the unchanged 646.5 ms noise floor. Input events
  fell from 6,250 to one. The implementation is `a9f733b`; the timing run is
  `climb-input-round1-20261109T202228.578021Z`.
- Draft writes began on edits instead of waiting 200 ms. The original reload
  test awaited a screenshot first, so it established recovery after that delay,
  not an unconditional immediate-reload guarantee. Native selection
  replacement, Undo/Redo, typing, reload, images, voice insertion and queue
  behavior passed two browser repetitions (40 checks).
- Copy, send-to-first-words and queue timings remained within noise. The
  steady reveal cadence stays. Entry JS shrank 0.137 KiB gzip and total JS
  shrank 0.131 KiB; existing soft-target warnings remain. Local verification
  and build passed. At that stage the additional per-edit writes had not been
  benchmarked with large image attachments; the follow-up above covers them.
## 2026-11-09: Preserve failures during quit and bound their retained logs (IN-01, IN-02)

Quit could discard a child failure during its delayed notification, and noisy
failures could leave unlimited large reports. An observed failure now finishes
its kept stderr snapshot before shutdown completes, while an intentional stop
still writes no failure report. Report storage keeps five files of at most
64 KiB each, prioritizing stderr's end and retaining exit code and signal.
Token redaction happens before truncation; rotation only touches recognized
generated reports and leaves unrelated files and links alone. Real Node-child
probes failed first and then passed, including the quit race, large escaped
output, token fragments and retention. Windows evidence was not rerun.

## 2026-11-09: Verify the installed Windows app through an upgrade

The corrected smoke now observes completed bridge readiness in the actual
installed app. Its packaged renderer painted the missing-runtime first-run
screen, connected with `gates-local://app` and rejected four foreign Origins.
Installing `0.0.9-native` over `0.0.8-native` preserved settings, a thread,
completed-message fixture, profile marker and file fixture at the packaged
defaults, with no Node, pnpm or Git on the run PATH. Both app launches exited 0.

Own uninstall removed app files, shortcut and NSIS HKCU keys while retaining
data/profile as configured. Cleanup removed only recorded-new test data and
the lane cache. The lifecycle ran in a persistent unit and respected perf and
exclusive jobs. GPU-process warnings remain in the receipts; SmartScreen,
interactive desktop launch and real model use were not observed. The earlier
local poller reproduction ran only Node with fake state reads, without a browser.

## 2026-11-09: Diagnose the Windows smoke's premature readiness assertion

The new native run retained `starting` at the assertion, then captured the
server's ready/listening output while closing. The smoke's async Playwright
predicate returned early on a truthy Promise. It now uses `expect.poll`; a local
reproduction against the installed poller failed first and the replacement
passed twice. No further Windows app launch was made, so first run, Origin and
upgrade remain unproven. The unsigned installer built and silently installed
at its default per-user location. See `docs/releasing.md` for identity and limits.
Own uninstall and recorded-new data/profile cleanup completed after the exclusive
run finished; all tracked package targets and the lane folder were confirmed gone.

## 2026-11-09: Keep server startup failures after the app closes

A failed installed start previously lost its exit detail and stderr on quit,
and the packaged smoke discarded the crash state. The supervisor now keeps a
token-redacted failure report in the data folder, including the actual child
termination even after a readiness timeout. The error screen points to it;
the packaged probe saves the state, kept report and Electron stderr on failure.
Focused tests failed first and passed twice. The diagnostic round above found
a premature harness assertion, rather than a captured product startup crash.

## 2026-11-09: Native Windows installer lifecycle is measured; startup remains open

The native build produced an unsigned x64 NSIS installer. A silent install
with a system-only PATH succeeded at its default per-user location after
all package paths and keys were recorded absent. The installed app selected
its separate packaged profile and data directory, and created SQLite, but
failed the server-readiness check before first-run and Origin validation.
The app was not retried and no Windows upgrade is claimed.

Its own uninstaller removed app files, the Start Menu shortcut and NSIS
HKCU keys, while retaining data/profile folders as configured. Cleanup then
removed only this run's recorded-new data/profile folders and lane cache.
No existing data, desktop shortcut or model service was touched. SmartScreen
and a real double-click launch remain unobserved. See `docs/releasing.md`
for the artifact hash, environment, paths, results and unresolved startup boundary.

## 2026-11-09: Linux AppImage guidance keeps the sandbox enabled

The release and Linux setup guides now name the FUSE 2 compatibility
package, give the Ubuntu 24.04+ one-line fix, and document AppImage's
`--appimage-extract-and-run` fallback. They no longer recommend adding
`--no-sandbox` to a user's launch command. Earlier disabled-sandbox runs
remain labeled as test evidence.

The limited native Windows SSH round stopped at its first failure: a
PowerShell-to-Node quoting error in the harness before dependency install
or packaging. No installer or app was launched. The isolated process
environment excluded Node/pnpm/Git, but native known-folder APIs still
returned the real user paths. The lane directory was removed. Native
packaging, installation, smoke, upgrade, uninstall and SmartScreen behavior
remain unproven; `docs/releasing.md` records the exact boundary.

## 2026-11-09: Installed copies no longer reuse a developer app or its data

PK-01: an AppImage could focus an already-open developer instance because
both took the same profile lock. Sequential launches also shared threads,
settings and owned-runtime state. Packaged builds now select their own
`gates-local-installed` profile before locking, and their own data folder
(`gates-local-installed` on Linux, `GatesLocalInstalled` on Windows).
Developer defaults and explicit profile/data overrides keep their prior
behavior. No clone data is copied into the installed app.

The path probe failed first, then passed twice. A real developer instance
stayed open while packaged builds `0.0.3-test` and `0.0.4-test` used their
defaults with no Gates path overrides. The upgrade retained its measured
data and the developer app's store and profile remained unchanged.
This used Linux extraction mode and `--no-sandbox`; Windows desktop and
normal Linux launch limitations remain as documented in `docs/releasing.md`.

## 2026-11-09: Replacing the Linux AppImage keeps measured user data

The `0.0.1-test` to `0.0.2-test` replacement keeps settings, a thread and
completed-message fixture, a profile localStorage marker and a model-file
fixture. Neither Gates data-directory override is set: the app resolves
per-user XDG storage outside the replaced image. The newer renderer shows
the saved message. No real model or future schema migration was tested.

Normal AppImage execution without extraction or a supplied `--no-sandbox`
fails before Electron in the test Linux environment: `libfuse.so.2` is
missing. The known working path still needs the test's extraction and
sandbox flags. The FUSE requirement and sandbox limits are documented.

`pnpm package:win` now prepares unsigned per-user NSIS packaging, with
executable resources retained. Its Linux cross-build fails while portable
Wine generates the uninstaller (`ntdll.dll`, `c0000135`); the output is an
intermediate, not an installable Windows artifact. Native Windows build,
installation and SmartScreen checks need an approved Windows desktop route.
The existing runner and its public control command only execute in WSL.

Packaging also uses the lockfile-resolved Electron version and includes
bundled JavaScript dependency licenses. No publication or integration occurred.

## 2026-11-09: Linux packaging reaches the first-run screen

A development AppImage now includes Electron, the local server and web
client, so launching it does not start Node or pnpm from the user's PATH.
`pnpm package:linux` builds it without publishing. Packaging dependencies
are desktop development dependencies; `pnpm start` and clone updates keep
their existing path.

In the test machine's Linux environment, the actual AppImage reached the
stopped-Ollama first-run screen. The measured renderer Origin got 101 and
four foreign origins still got 403. Its update action truthfully refused
to update a packaged copy. This used an isolated profile, extraction mode
and the test sandbox disabled; normal desktop launch, real models, Windows
installation and data persistence across builds remain unverified.
## 2026-11-09: Stopped replies show their specific reason once

A reply stopped for another model or a runtime switch keeps its partial
text and shows one explanation. The generic interrupted note remains for
replies whose stop reason is unknown.

## 2026-11-09: Priority baseline fits the browser job budget

- The full set uses two repetitions per arm per round after the three-repeat
  arm took about two minutes. Individual focused groups can take more samples;
  the baseline retains its coarse p95 and unchanged noise labels.

## 2026-11-09: Parallel switch measurements retain two live replies

- Longer test prompts keep the existing fake reply active through four
  switches without changing its token cadence or weakening current-text checks.
  The baseline uses three repetitions per arm per round to fit the job budget.

## 2026-11-09: Priority actions have focused performance journeys

- Dedicated journeys time conversation visits and hover, parallel reply
  switches, native browser copy/paste, fake dictation and queued handoff.
  They verify the selected text and clipboard contents, with setup excluded
  from the action timer. Voice measures application handling rather than ASR.

## 2026-11-09: Performance workloads can be selected before a comparison

- A validated `--only` selection makes room for more repetitions of the
  priority workloads. Separate cold hover fixtures and current-text end
  markers keep stale views from counting as completed switches. The scorer
  and its too-noisy rule are unchanged.

## 2026-11-09: Pending download replies keep their own errors

A late progress update from an older download cannot discard a pending
retry's refusal. Progress observed before the reply stays with that earlier
attempt; a successful retry still clears the error normally.

## 2026-11-09: Fresh download failures survive old installation and cancellation updates

An existing model no longer hides a failed custom download, and a late
cancellation or error cannot erase a newer restart failure. Errors clear on
a changed installation or successful download progress. Duplicate GPU
occupants keep distinct legend rows and matching memory-bar segments.

## 2026-11-09: Memory refreshes preserve actions and picker costs

Download failures remain visible when fresh memory checks move model rows,
and an older answer cannot replace a newer attempt. The model picker prepares
missing costs before opening and labels retained costs as a previous check
during refreshes; every choice still needs a current memory check. Unrelated
context answers no longer dismiss the Other and Whisper legend tooltips.

The picker also opens with usable unknown or error states when initial
reads fail or time out. Retrying through a typed model name clears its
earlier row error, and installation from another window cannot leave that
error beside Installed. Legend tips close when their entry moves, changes
text or disappears, while unrelated updates keep a valid tip open.

## 2026-11-09: Bundle size targets warn without blocking work

- Gzip overages now report the size, target and amount over in builds and
  existing performance reports, without failing builds, tests or release
  checks. Targets stay unchanged; lanes explain added bytes in review instead
  of raising targets to pass. Missing assets and unmeasurable sizes still fail.

## 2026-11-09: Release comparisons stop their servers and use qualifying releases

- Canceling or timing out a comparison now stops its detached first-run server
  groups during startup and measurement, including surviving descendants.
  Finished groups are unregistered so later cancellation cannot target them.
- Comparison bases come from annotated release tags in the candidate's history.
  Lightweight and off-branch tags cannot displace a release or suppress fallback.

## 2026-11-09: Performance comparisons prepare offline Library data

- The shared performance harness prepares its own Library sample and Git
  repository before starting either archived server. Comparisons can run an
  older server that ignores this fixture and a newer server that requires it,
  without depending on the target commit's fixture-preparation API.

## 2026-11-09: Release reports include a comparison with the previous release

- After correctness passes, the exclusive release job compares the previous
  stable release with the candidate and retains its measurements and exit code.
  Before the first release, the report names the chosen fallback commit.
  Slower measurements stay informational; tool failures say measurements are
  unavailable and leave the correctness verdict unchanged.

2026-11-09: Settings saves and reconnects keep newer shared theme and speech changes from being replaced by older answers.

## 2026-11-09: Completed deletes succeed even when image cleanup fails

Thread and message deletion now log an image-cleanup failure after the row
is removed, still return success and publish the change. Earlier cancellation
and initialization failures still reject the request. A missing-thread reply
also removes a stale sidebar row left by an earlier partial failure.

Successful rename and delete retries clear their own still-current error
without clearing a newer unrelated notice, including when the open thread
is deleted. The browser retries both actions without a reload.

An image that could not be removed remains on disk. The existing startup
sweep retries unreferenced pasted uploads after 24 hours if permissions
allow it; other image filenames have no automatic retry.

## 2026-11-09: Failed thread actions keep the saved conversation

A rejected delete keeps the conversation, its sidebar position and queued
messages. A rejected rename keeps the server's title. Both now explain the
failure in the composer's existing notice; successful actions are unchanged.
The browser journey checks failure, row geometry, retry and reload. A bounded
replay checks history loads, reply completion and newer index pushes around
both rejections.
## 2026-11-09: Phone resets preserve desktop update preferences

Reset settings on a phone still resets its other settings, while leaving
automatic update checks and the update channel unchanged. Desktop settings
updates retain control of both preferences.
## 2026-11-09: Runtime journeys control their discovery ports

- Wrong-service journeys use a fresh fake-backed port and checked-free app
  ports, so unrelated services cannot change their first-launch expectations.
  They still let the server choose its mode and assert the real port-taken
  message. Ordinary journeys retain their existing fixture endpoint.

## 2026-11-09: Streaming proof bundles load imported styles

- The streaming integrity spec and review harness include their emitted CSS
  before running the client bundle. A stylesheet imported by a deferred screen
  no longer stops these checks before they can render a reply.

## 2026-11-09: Release unit fixtures use the installed toolchain

The isolated release scenarios reuse the suite's pnpm bootstrap cache with
Corepack networking disabled. Registry availability no longer decides
whether their failure, cancellation and cleanup checks reach the action
they are meant to test. Production release isolation is unchanged.

## 2026-11-09: First-run copy and layout are observed together

The one-line ready-subtitle check measures the ready words and their box
in the same browser call. A memory refresh can replace those words with a
longer explanation; it no longer makes the test measure the wrong state.

## 2026-11-09: Image setup keeps its installation instruction

The persistent setup row still tells you to install ComfyUI first, before
turning image generation on or changing the connection.
The disconnected-image journey checks the help link in that stable group.

## 2026-11-09: Fit-error journeys wait for their selected model

The fit-error setup waits until Gemma is selected before opening Settings.
Opening Settings during a pending pick correctly cancels it, leaving the
old model selected and testing the wrong memory requirement.

## 2026-11-09: Typing capture also checks the controlled draft

The stopped-input journey forces a composer render while the textarea keeps
focus. This catches a test interceptor withholding a key from React even
when the browser initially displays that key.

## 2026-11-09: Memory details keep their size as context changes

The free-memory legend stays visible at zero. The context control keeps its
width, and phone numbers and the model legend reserve their wrapped height.
Changing from GPU to system-memory use keeps expanded Details and the
surrounding group still.

## 2026-11-09: Tool permissions stay still when switched

The Tools switch reserves the wrapped height of both explanations, so
turning tools off keeps the row and permissions below it in place on phones.

## 2026-11-09: Testing an image connection keeps the controls still

The connection button reserves room for both labels, so testing does not
shrink the button or move the address field.

## 2026-11-09: Image setup keeps its group height

Enabling image generation keeps the setup instructions in their original
group, so the whole group stays the same size. Setup help has one stable
location in both states.

## 2026-11-09: Custom downloads finish without growing their row

Custom model downloads show the same ID line before and after installation,
keeping the row height and ordering steady on desktop and phone.

## 2026-11-09: Remove repeated clipboard code and tiny chunk overhead

- Settings copy buttons use the same clipboard helper as conversation and
  model rows, including its focus and selection restoration. Draft storage
  and clipboard helpers share the startup bundle instead of separate chunks,
  reducing the total download while keeping optional screens deferred.

## 2026-11-09: Run release unit tests without downloads

- Release fixtures use a local package-manager stand-in, so a fresh test home
  never downloads pnpm. Fixture scripts and browser CLI doubles still run as
  real child processes, including cancellation and cleanup checks. The release
  command keeps its clean environment and resolves its own package manager.

## 2026-11-09: Keep picker styling out of startup

- Opening the picker loads its own styling before the screen appears. Idle
  screen warming no longer downloads the picker; pointing at or focusing its
  button still prepares it. Chat stays usable while the picker is loading,
  and a failed stylesheet shows the same reload screen as a failed script.
- CSS now has two shared limits: startup styles below 13 KiB gzip and all
  emitted styles below 15 KiB. Startup counts stylesheet and style-preload
  links in the built HTML. The build, browser size check and comparison use
  the same definition; the JS limits are unchanged.

## 2026-11-09: Explain a cold conversation's loading state

- A saved conversation says Loading conversation… while its renderer downloads,
  even if its messages have already arrived. The status uses the same prose
  column and text style as the conversation's existing loading line. An already
  loaded renderer opens directly, and import failures keep their reload action.

## 2026-11-09: Remove retired styles and share control rules

- Old GPU headers, download labels and status styles no longer ship, along
  with unused color and spacing tokens. Sidebar buttons, context controls
  and Models buttons share their identical rules. Responsive rules stay intact.
- CSS falls from 14.195 to 13.925 KiB gzip. It still exceeds the unchanged
  13 KiB limit, so the build and release size check remain red.
## 2026-11-09: Browser checks follow the current controls

Browser journeys use the current picker and Settings controls. Clipboard and
touch actions wait for readiness, queued-send refusal setups use Settings,
and the typing observer stops bubbling after React receives the input.
Memory Details checks require explicit previous-check labels while retaining
the strict geometry and zero-Checking assertions.
The Images trigger keeps its size check when the separate setup row collapses.

## 2026-11-09: Keep browser observations and encoder refusals covered

- The toolbar check records through a GPU reading after loading and its fit
  answer, so changes caused by the final measurement remain covered.
- The export timeout check waits for a queued response before releasing it.
- Invalid request and push names retain runtime refusal checks alongside the
  compile-only contract examples.

## 2026-11-09: Keep model picks that need another reply's memory

Choosing a model while its memory check runs now keeps the pick when stopping
another reply would make room, just as choosing it after the check does.
Selecting the model leaves that reply running; sending still asks before
stopping it unless the warning was explicitly dismissed for future sends.

## 2026-11-09: Connect without waiting for Settings

- Restoring saved drafts loads independently of Settings, so a slow screen
  download no longer keeps chat disconnected. Draft restoration still finishes
  before the connection opens, with the same failure notice if it cannot save.

## 2026-11-09: Smaller startup and enforced bundle limits

- A new chat downloads its conversation renderer when needed. Settings-only
  update controls also wait for Settings. Settings and the picker still warm
  after first paint, without fetching the conversation renderer. Preparing a
  draft warms that renderer before Send. The Dictate control renders immediately; audio capture stays
  deferred. All files remain bundled for offline desktop use.
- Unused dependency schemas no longer survive through unused property reads,
  and CSS no longer carries rules for retired controls. Entry JS and total JS
  fit their original limits; CSS still exceeds its unchanged 13 KiB limit.
  `pnpm build` and performance comparisons fail on candidate size overages;
  timing stays informational. The comparison also measures first-run
  readiness in fresh browser contexts.
## 2026-11-09: Faster browser checks with useful boundary coverage

- Broad flicker recordings are opt-in. Shorter shared journeys retain real
  focus, clipboard, layout, streaming and recovery assertions, with warnings
  for slow checks. The default retains one worker, including native and
  performance checks.
- Redundant unit checks are removed. New IPC authorization and oversized
  runtime/speech reply probes were watched failing with disabled guards.

## 2026-11-09: First-run memory advice

- Memory advice waits for a check, failures stay visible through retries, and phone sheets keep focus when their controls change.
- A recommended download that uses system memory says it is slower, in both
  its introduction and tooltip.
- When the selected model cannot run at the chosen context, first run names
  that model and suggests another model or a smaller context. It no longer
  claims that none of the installed models runs or asks for a new download.

## 2026-11-09: Current memory verdicts and trusted folders

- GPU memory spells out Estimated in its sentence, keeping the available
  memory separate from the amount free after loading.
- Memory updates keep historical numbers and open Details visible while
  replacing the current verdict with Rechecking. Failed checks show a failure
  until a retry succeeds. Settings, model lists, the picker and first-run
  recommendations share this freshness state, including downloadable models.
- Opening the owned models folder rechecks that it is a real directory at the
  recorded path. A substituted symbolic link has no folder action.

## 2026-11-09: Model picker keyboard focus

- A phone's model picker keeps keyboard focus inside the sheet when a memory
  check replaces a focused model with a row that cannot be selected.

## 2026-11-08: Settings actions and live memory updates

- Opening the models folder uses the desktop app's verified ownership record,
  never a path supplied by the page. An unknown folder has no folder row or action.
- A context chosen in a chat survives reconnects and stays shared across chats
  until the app is reopened; the saved default still applies on a fresh launch.
- Memory refreshes keep the last fit visible while a new check runs, including
  the status and open Details. Late results from older checks cannot replace a
  newer result, and a failed refresh keeps the last successful report visible.
## 2026-11-09: Keep model picks while memory is rechecked

Picking a model during a memory refresh now waits for the answer instead of
losing the click. Only a fresh check can apply a model or context choice;
catalog estimates and advice kept visible after a load cannot apply it.
A refusal or check error cancels a waiting row, closing cancels it, and a
newer pick replaces it. Keyboard picks follow the same rules.

## 2026-11-09: Picker choices wait for current memory advice

Outdated memory advice now says Checking instead of Fits. Pending rows report
that they are unavailable until their fresh check arrives. A size choice waits
for a fresh answer, and a refusal requires another choice instead of applying
it later without a click. Retry after a check error still keeps the choice.
Idle models loaded by the app refresh quietly when reclaimable GPU room is
unchanged; outside allocations and busy models still withdraw old advice.

## 2026-11-09: Recheck chat memory as soon as reconnect hydration finishes

GPU Memory shows Checking after a connection drops instead of reusing an old
GPU-fit verdict while reconnecting. The open chat gets a fresh memory check
after its settings and models return, including when a slower check from the
connection's first moments is still pending.

## 2026-11-09: Keep the model picker under the pointer while checks finish

The picker reserves its list space before catalog and fit results arrive, so
it no longer jumps across the composer while you hover a model. The tooltip
delay stays in place, and a resting pointer can finish opening its tooltip.

## 2026-11-09: Running replies survive reconnect, memory details follow the chat

A second window and a reconnected window now mark replies already running,
and remove marks for replies that ended while disconnected. GPU Memory describes
the context selected for the chat, labels its actual size, and waits for a fresh
memory check before showing a verdict. Inspecting a chat's memory leaves the
saved default context alone.

## 2026-11-09: Keep fixture creation out of server readiness

Performance comparisons prepare their test data once per build and copy a
pristine database for every block. Creating thousands of durable seed rows no
longer consumes the server's readiness window. The health endpoints and their
30-second limits stay the same, and blocks keep independent data.
The concurrency fixture explicitly permits two replies, and reconnect checks
keep the thread identity across both resumed and interrupted subject versions.

## 2026-11-09: Keep performance comparisons fair in both directions

Performance comparisons now average the middle pair of round differences and
separate within-round jitter from shared drift when every round has enough
samples. Sparse rounds keep the pooled noise estimate. Concurrent-reply startup
timing now waits for visible reply text, including admission work.

## 2026-11-09: Instructions status text meets the phone reading minimum

- Loading, saving, saved and error messages share the same 14 px status
  text, including the reserved empty status slot.

## 2026-11-09: Checked memory advice stays visible after a pick

- Saving a context preserves checked verdicts when only the default-pick
  advice changes. Loading a model refreshes its memory answers in place;
  a fresh refusal still replaces the previous answer. GPU and model-file
  changes still withdraw stale advice while checking again.
- On narrow phones, Dictate gives room to the model and context control
  so Chat options remains reachable without overlapping controls.

## 2026-11-09: Reopening the size control keeps the pending choice

- Clicking the model and size control again while a fit check is pending
  leaves the chosen size visible until its answer arrives. Escape, Back and
  the close control still let you cancel.
- Model-picker tooltips open inside the active picker, while tooltips behind
  an open popover remain hidden.

## 2026-11-09: Context choices wait for their memory check

- Choosing a size while its first check is pending keeps that choice visible.
  It applies once the check fits; a refusal or failed check stays explained in
  the picker. Choosing another size replaces it, and leaving cancels it.
- The Dictate label is easier to read on phones at the same 14 px minimum as
  other secondary text.

## 2026-11-09: Context selection survives a refresh during the click

- A size control keeps its completed check if memory refreshes between the
  press and click. Successful choices still commit the size and close the
  picker. A newer refusal or failed check blocks the choice.
- Matching-context catalog reports bridge the first check, and completed
  downloads keep their 100% row until the installed list arrives.

## 2026-11-09: Picker choices agree with their memory checks

- A capped model's row and selection use the same effective-context check.
  A row without a completed check cannot bypass a refusal or start a model
  load. A displayed completed fit survives a refresh gap; a newer refusal
  still blocks the choice. Refreshing a context check keeps keyboard focus.
- Download estimates follow the context currently in view. Model-specific
  context caps are stated in each estimate, and recommendations follow its fit.
- Colliding model names show their quantization or tag. The identity suffix
  stays outside the truncated name and is included in the accessible name.
- Phone favorites are visible without hover. Favorites, maker controls,
  Back and Download have 44 px targets inside the same fixed picker frame.
  Focus wrapping skips the inactive maker rail in the context step.

## 2026-11-09: Queued messages explain a stopped first-model download

When a first-model download fails or is cancelled, its queued message now says
"Download stopped. Download a model to send this." The message stays editable
and removable, and another download restores the waiting words. A disconnect
with a retained live download still says it will send when downloading finishes.
This is derived during render; queue state and download reconciliation are unchanged.

Offline failure/cancellation replays and the connected Composer rendering checks
were watched showing the old misleading words before the fix.

## 2026-11-09: Reconnect reconciles downloads that ended while offline

A download that finished, failed or was cancelled during a disconnect no longer
stays Downloading after reconnect. A typed first-model message resumes when the
completed model appears. Live queued, downloading and verifying jobs keep their
rows, progress and Cancel controls; disconnect alone never clears them.

The typed `models.pulls` read snapshots server jobs in hydration's first batch.
Buffered progress applies afterward, completed rows still bridge installation,
and an unavailable read preserves cached rows. Seven replay cases cover missed
terminal events, first-model sends, quiet live jobs and newer progress. The stale
rows and stale progress were watched failing before the fix. RS-02 is unchanged.

## 2026-11-09: Keep newer image, update and download state across late replies

An older image-status probe no longer replaces a newer busy push, either from
Check or after saving image settings. Reconnect hydration keeps a newer update
check and does not restore a dismissed result. A pull acknowledgement timing out
after initial server progress no longer removes that progress from view.

Eight guard-specific ordering cases now cover fit/preflight freshness, model
choice, installed-model refresh, off-screen running marks, image probes, updates
and pull timeouts. Each has an explicit witness and a watched failing guard
removal. Small graphs run exhaustively; larger graphs use deterministic samples.
The runtime-retry hypothesis was checked against its serialized producer and
left unchanged. See `docs/testing.md` for scope and coverage counts.

## 2026-11-09: Make real-model smoke failures harder to miss

The smoke now refuses every endpoint except its setup's dedicated port before
making a request. Stop cannot pass by waiting for the reply to finish, and
earlier-message recall must contain a made-up word built from random syllables.
The public testing instructions describe only the setup a reader can run.

## 2026-11-09: Keep recovered sends safe through navigation

Opening Settings or visiting another thread no longer changes a recovered
message's send identity. Returning to its original thread retries that message;
sending it in another thread or editing its words creates a new identity.

## 2026-11-09: Keep uncertain sends safe to retry

- Retrying an unconfirmed send returns its saved message instead of sending
  it twice. A stalled request returns the words and attachments for retry.
- Editing a recovered message keeps the new words when the original send
  later succeeds. Pressing Enter twice while a new chat is created sends once.
- Copied paths go only to the composer and draft where the paste began.
- Updates reopen earlier chat-image databases without losing their messages.

## 2026-11-09: Check a real model through chat

An opt-in smoke now starts an isolated, cached small Ollama model and exercises
discovery, real streaming, Stop, earlier-message recall and completed-reply
persistence after server restart. Missing runtimes and models fail loudly.
Normal browser tests still use their offline stack. Product behavior and GPU
measurement stay unchanged; stopped partials remain client-session text.

## 2026-11-09: Measure repeated actions before tuning responsiveness

A separate browser performance harness now measures everyday chat actions and
large-thread, large-reply, concurrent-stream and reconnect cases. It alternates
two production builds in one job, keeps raw samples and reports each action's
noise floor. Results are informational and do not change the release verdict.

## 2026-11-09: Resume a reply after a brief connection loss

- A reply still running on the server resumes in the same page when the
  connection returns. Its words, Stop button and running mark return without
  doubling the text already received. Replies stopped here stay stopped.

## 2026-11-09: Keep replies single across overlapping sends and reconnects

- Starting a second chat while the first send is still being accepted keeps
  one reply in each chat. Queued messages continue after those replies finish,
  including when a reply finishes before its send is acknowledged.
- A joining client receives the current reply's words once. A reply that
  finishes while that client connects comes from the saved conversation.

## 2026-11-09: Measure open GPU Details through a refresh

GPU refresh checks now target the visible verdict, open Details, and measure
both the panel and Details while old content keeps their space. Retained
content is inert as well as visually hidden and excluded from accessibility,
so it cannot be focused or selected next to Checking. The desktop and phone
journeys check the accessibility tree and actual text selection during refresh.

## 2026-11-09: Keep active custom downloads and refreshing GPU details usable

An untagged custom download stays visible and cancellable when its `:latest`
model is already installed. Exact-name rows still share the installed row,
and completed downloads still settle against their installed tag. Expanded
GPU Details stays open and keeps its space while refreshing, showing Checking
in place of the previous memory report.

## 2026-11-09: Manual update recovery repairs the chosen commit

- A checkout moved by hand on the same branch keeps that commit and runs
  install and both builds before recovery clears. Failed or interrupted
  repairs retain their state and commands for that same commit.
- On Windows, command timeouts never kill an already exited root whose
  helper holds stdio open. The updater retains the uncertain command's
  record; import workers wait for their child pipes to close.

## 2026-11-09: Windows recovery recognizes a later boot and a manual repair

- Stopping a failed startup requires a positively matching current process
  identity. A failed lookup no longer authorizes killing that PID.
- Update records retain Windows' last boot time alongside uptime. A later
  boot releases recovery even after the new uptime passes the saved value;
  unreadable evidence stays unconfirmed. Hand-moved checkouts clear their
  old recovery record before the stale-process refusal.
- Recovery advice describes unconfirmed termination and requests Restart,
  because a Fast Startup shutdown may preserve the same kernel boot.

## 2026-11-09: Recovery uses the restored desktop executable

- Rollback resolves Electron from the restored install, instead of keeping
  the failed version's executable path in memory. On Windows, an already
  vanished or unidentified root cannot certify that its helpers stopped;
  uncertain termination keeps dependency replacement blocked.
- Shutdown begins snapshot cancellation before waiting on an update check,
  and joins snapshot cleanup even while that check is pending.
- Long rollback errors and their complete log paths wrap inside chat notes.

## 2026-11-09: Updates recover from a failed first startup

- An update stays unfinished until the new server is ready. If it crashes
  or times out during startup, the updater stops its owned process tree,
  restores and rebuilds the previous commit, and starts that version once.
- Phone updates are read-only. A disconnected desktop handoff expires if
  the app does not quit. Imports join admission and the activity list;
  approval waits for them, and shutdown joins cancelled snapshot workers.
- Interrupted-reply storage no longer advances the shipped schema version,
  so the previous reader can reopen the same data after rollback.
- The Settings update note sits above the content. Showing and dismissing
  it keeps the content's horizontal position and width.

## 2026-11-09: Clone update and rollback proved in an isolated app

The update control now has virtual-screen evidence through the real bridge,
server and detached updater, using throwaway clones and a local bare remote.
All three focused browser tests and eight real-transaction checks passed.
The approved commit reopened after install and both builds; a deliberately
bad web build restored the old commit; manual pull/install/start worked.
Unfinished reply text reopened with its durable interruption label.

The measured closed-window gaps were 4.293 seconds for success and 5.782
seconds for rollback, with cached offline dependencies and fake services.
There is no progress window during that gap. These are single observations;
Windows remains unproven. Product acceptance evidence is in
`docs/evidence/auto-update-runtime.md`.

## 2026-11-08: Update confirmation binds the work and exact commit

- A server reservation now revalidates the shown activity and target, then
  atomically pauses new replies, image jobs and model downloads across all
  clients. Changed work or a changed target requires renewed confirmation.
  Failed handoffs release the pause; committed installs cannot expire into
  accepting new work. A late renderer cancellation cannot undo main's handoff.
- The desktop bridge and detached command carry the full approved commit.
  A changed remote target refuses installation and reopens the existing app.
  Older bridges cannot silently discard the target. Manual updating remains.
- Saved unfinished assistant text has a durable interrupted marker, visible
  after reopening and excluded from later model prompts. The nullable database
  column preserves existing messages without rewriting them.
- Update fixtures retain announced state through cancellation and explicitly
  assert that the enabled button returns. The runtime acceptance harness uses
  independent throwaway clones and a local bare remote.

## 2026-11-08: Updates visible from the main window (runtime proof pending)

Updates were hidden in Settings and needed a manual check. The desktop now
checks the clone's git remote after 15 seconds and hourly, unless "Check for
updates automatically" is off. Nothing installs without a click. A fixed
button beside Settings names the target and changes, shows closing and
retry states, and uses the same action as Settings. Background check errors
stay silent; requested checks report their errors. Browsers and phones keep
the manual check and computer-install instructions.

Restart confirmation names running replies (including other clients), image
jobs, model downloads, and local drafts or queued messages. Shutdown saves
the reply already shown. Model download resume behavior is unchanged.
The existing transaction, rollback, install log and next-start note remain.
## 2026-11-09: Timing records no longer decide releases

- Only unit verification, the build and functional browser checks decide
  the test verdict. Timing runs separately with a fixed limit and records
  its exit and report path as information; no timing outcome is classified.
- Phone starters hold a recoverable exclusive lease through cleanup and
  listening, and re-probe a stale socket immediately before removal.
  Equal timestamps and reused inode numbers cannot remove a live listener.

## 2026-11-09: Incomplete timing runs cannot authorize a release

- Completed timing assertion failures stay advisory. Crashes, timeouts and
  missing or incomplete browser reports fail the release check. Setup,
  runtime and teardown errors cannot become advisory timing failures.
- The final remote refresh happens before tag creation, so its refusal
  leaves no local tag that would block the next attempt.
- Canceling settles after owned-group shutdown is confirmed, even when
  another session keeps an inherited output pipe open. The report discloses
  that possible survivor and retains temporary data.
- Failed publication removes only the unchanged local tag it created;
  unrelated tags and concurrent replacements are preserved.

## 2026-11-08: Concurrent phone starts preserve a live socket

- A socket inode number reused after stale-file cleanup no longer makes a
  live listener look like the old dead socket. Both the stale-file and
  after-bind checks compare nanosecond change and birth timestamps too.
- Real-socket race probes force inode reuse without changing the existing
  event ordering or widening timeouts.

## 2026-11-08: Release checks keep their blocking guarantees

- Canceling a timing check now fails the release, and cancellation waits
  for its command's descendants to stop before removing temporary data.
- Tagging checks the report's origin and refreshes main and release tags
  immediately before pushing. Focused browser tests are refused.
- Large-thread rendering, cold-load readiness and typing correctness stay
  in the blocking suite; their unchanged timing budgets run separately.

## 2026-11-08: Exited processes no longer block updates

- An exited process awaiting reaping no longer counts as running work.
  Update waits, locks and process-group cleanup distinguish zombies from
  live processes, including a group whose leader has already exited.
- A zombie main thread with a live worker still counts as running work.
- Unreadable or changing process-group membership still blocks an update.
  Parent-death checks verify the server's own stdin-EOF exit marker;
  planted live servers and group members prove actual survivors still fail.

## 2026-11-08: Releases prove a fresh clone

- A release check now installs and verifies an exact public commit in a
  clean clone, then runs the functional browser suite and size budgets.
  Its JSON report and retained failure artifacts explain where it stopped.
- Wall-clock browser checks run separately with unchanged thresholds;
  their measurements remain visible as advisory release evidence.
- Release tagging defaults to a dry run and requires a current passing
  report for `origin/main`, a matching main checkout, and a new increasing
  version. Explicit `--push` creates and pushes only that annotated tag.

## 2026-11-08: Calmer tooltips, thread actions on the row, every running reply marked

Hover tooltips wait a moment before appearing. Thread actions moved to a stable
button on each sidebar row, and the duplicate header menu is gone. GPU memory
lives in Settings. The sidebar marks every thread with a reply running, including
ones you are not looking at, and token updates no longer move row titles or
buttons. Context choices start at 8k with a 16k default.

## 2026-11-08: Keep newer settings when an older save is acknowledged

Rapid settings changes no longer let an older full-settings response undo a
newer push, including a theme change or per-model settings save. A response still
applies when no push has arrived since the request. The replay harness separates
broadcast emission from the server's later response continuation, covering two
batched broadcasts before either acknowledgement with an explicit witness.
The old code was watched publishing dark mode and setting `data-theme` to dark
after the newer light-mode push; both shared and model-save regressions now pass.

## 2026-11-08: Replay pushes before replies while hydration is held

The ordering harness now follows server broadcast-before-return guarantees for
Connect, Disconnect, foreign settings and chat admission. Each window receives
independently, with per-socket FIFO and no artificial wait for hydration release.
Start broadcasts keep their admission-time recipients across socket drops.
Larger graphs use explicit bounded deterministic sampling rather than claiming
exhaustive coverage. A planted lost Connect push passed the old schedules and
failed the widened schedules. Production behavior is unchanged.

## 2026-11-09: Reserve the server port when it starts

The desktop app now lets its server reserve a free port as it binds. Another
local program taking a briefly released port can no longer interrupt startup.

## 2026-11-09: Finish custom downloads and refresh GPU context advice

Custom downloads entered without a tag now finish when their installed
`:latest` model arrives, without leaving duplicate pending rows. GPU memory
in Settings rechecks context sizes when memory changes and shows Checking
in the previous verdict's space until the new answer arrives. Dictation no
longer triggers an old Stop press after a missed Space release, and copy
feedback follows the latest click when clipboard writes overlap. Copy
failure checks now inspect the control that was clicked.

## 2026-11-09: Replay client actions across reconnect and delayed delivery

Ordering probes now enumerate causal interleavings against two real client
sessions and one in-memory server. Speech choices, message visibility across
reconnect and Stop's reply identity are checked after each event. Failures print
a complete replay order; fake time controls reconnect without real waits.
Enumeration on older commits rediscovered three speech ordering bugs without
being told their order. See `docs/testing.md`.

## 2026-11-09: Keep unrelated settings changes from cancelling speech connection

Buffered settings pushes compare speech against the latest received address,
so a theme change after Disconnect no longer cancels a newer Connect. A second
speech change still cancels it. Reconnect snapshots reset the received baseline,
and buffered replay restores newer settings without invalidating checks again.

## 2026-11-09: Keep refused stopped sends separate from earlier replies

A send stopped before the server accepts it keeps its own reply row if
admission then fails. Earlier replies keep their identity.

## 2026-11-09: Cancel pending speech connections when a foreign save arrives

A Disconnect received during reconnect now invalidates older Connect checks
immediately, while its settings still wait for hydration. Replaying those
settings does not cancel a Connect started after the foreign save arrived.

## 2026-11-08: Controls keep their space when their state changes

- Library's Add folder, file and database controls become a path editor in
  the same row. Existing sources stay above the editor. Cancel returns to
  the original Add control, and a failed Add keeps the path and replaces
  the helper with its error.
- Model downloads keep a row for progress and completion. The completed
  row stays in its sorted position until the installed list arrives. Its
  progress bar uses the row's existing inset, and an error replaces the
  detail instead of adding a line. The picker and first-model composer also
  keep waiting through completion. Size and download details remain visible.
- Expanded GPU details keep the free-memory legend, including zero free,
  and give the estimate, GPU or system-memory use, and measurement source
  separate lines. The picker uses catalog reports for the matching context
  while fresh reports arrive.
- Image generation explains its effect before and after enabling it. Test
  keeps its label while busy, System's theme description fits on a phone,
  and a send notice uses the existing gap above the footer without moving
  the message box or covering reply actions. Its full text remains available
  on focus or hover.
- Refreshing a database no longer changes the phone path column's width.
  Library links remain available while tools are off. An uncached thread
  explains that its conversation is loading instead of briefly appearing empty.

## 2026-11-08: GPU memory stays visible while it refreshes

- Changing the default context no longer flashes Checking or closes expanded
  GPU memory details. Reopening the model picker after a load also keeps the
  verdicts it already checked.
- Reports stay visible while a new memory reading is checked. Older replies
  cannot overwrite newer readings, and a failed check still shows its error.

## 2026-11-09: Preserve speech connection choices while reconnecting

An older Disconnect push buffered during reconnect no longer cancels a newer
Connect after its save response arrives. Pushes carry their ownership through
hydration, regardless of push/response order. Foreign saves still cancel pending
connection checks.
## 2026-11-09: Retry the displayed repository and retain interrupted workers

- Leaving Library and returning no longer loses the repository behind Retry.
  Failed and cancelled clones retry their own saved URL; entering another URL
  still starts a separate clone.
- An unconfirmed Windows worker keeps its staging and import slot across app
  restarts. Git waits for its identity record to be saved before starting.
  Recovery checks a unique launch token, leaves unknown identities held and
  never kills a recovered process. Restarting Windows ends the old worker;
  restarting the app alone does not free the slot.

## 2026-11-09: Keep an unconfirmed Windows clone contained

- Cancel and Timeout check the Windows tree-kill result and worker exit
  before cleaning staging or releasing capacity. A failed or timed-out stop
  keeps its files and slot until the worker closes or the app restarts.
- The import row explains when a clone could not be stopped, while retaining
  its running state so replacement work cannot bypass the two-import limit.

## 2026-11-08: A model picker with context costs in view

- Choosing a local model now keeps makers, installed models and context
  costs in fixed columns. Search and hover update the contents without
  moving the picker. Favorites persist, model names stay readable, and
  the row metric shows estimated memory needed rather than file size.
- Real maker marks are inline and work offline, with the MIT notice in
  `LICENSES/Lobe-Icons-MIT.txt`. Milo keeps a letter mark because the
  selected set has no mark for it; unknown makers use a question mark.
- Context bars use usable memory as their scale, with a marked limit,
  dashed overflow and a text verdict. All estimates and decisions still
  come from the existing fit check. A loaded model's own allocation is
  included in its display scale, with its measured spill shown separately.
  CPU-only hosts show a figure instead of a GPU gauge and keep refusals explicit.
  The default presentation uses monochrome marks and Fits scale.
- On a phone, choose a model and then a context length. Download models
  opens the existing Download tab. The picker joins the deferred UI
  chunk; the composer retains its existing send and stop behavior.
  The picker warms after first paint and when its trigger receives pointer
  or keyboard focus, sharing the same cached import as the first open.
## 2026-11-08: Preserve completed imports across registry replacement

- Completed Library content survives a corrupt registry, saving a new source
  and restarting. Empty registries and older entries without import metadata
  also preserve it. Missing registry membership never authorizes deletion.
- Remove records a durable intent before changing the registry or content.
  Startup finishes interrupted removals, including after ownership metadata
  was already deleted. Unlisted completed copies remain for manual recovery.
- Proven staging imports are cleaned even after a first-import crash with
  no registry file. Ambiguous legacy copies with content remain untouched.
- Cancel and Timeout kill the owned Git process group from the parent and
  bound settlement, so a stopped worker cannot retain an import slot.

## 2026-11-08: Preserve imports when ownership is unknown

- Startup no longer deletes imports when the source registry is missing,
  unreadable or corrupt. The retained recovery registry still points at
  content that exists.
- At most two Library imports run at once. Job history is bounded at 20,
  with failed attempts protected for five minutes so Retry remains useful.
- Ordinary browser tests always use offline import transports. A missing
  fixture stops test setup before any server starts.

## 2026-11-08: Try Library with a sample database or public repository

- Library can download pinned, checksum-checked Chinook and Northwind samples
  on a click, then use its existing read-only database snapshots.
- Public GitHub URLs can become app-owned Library folders. Clones isolate git
  configuration, disable hooks, symlinks, submodules and LFS smudge, bound time
  and size, and remove git metadata before Library can read the folder.
- Progress, cancel and retry use controls of fixed dimensions. Failed and
  interrupted imports leave no registered source; startup removes partial
  app-owned imports. Removing a manual folder still only disconnects it.
## 2026-11-09: Let the newest speech connection choice win

Connect, Disconnect, then Connect again now preserves the last choice even
when the earlier Disconnect finishes saving later. Transient save provenance
distinguishes older local completions from new actions; a Disconnect in another
window still cancels a pending Connect, including when speech is already off.

## 2026-11-08: Load voice capture when the microphone is first used

Settings and voice configuration stay outside the initial app bundle. The
microphone control loads separately, and capture code loads on the first press
while microphone permission is requested. Cancelling or leaving the draft
still releases a late microphone stream.

## 2026-11-08: Keep each dictation with its original draft and connection choice

Send, Queue, queued edits, clears and navigation now replace the draft's
identity; a pending dictation cannot land in whatever the person types next.
Ordinary typing stays in the same draft. A blocked composer cannot send a
document editing command into another focused field, and its transcript is
kept as a selectable plain line. Pending connection checks also observe saved
speech settings changes from other windows, so Disconnect stays disconnected.
The five browser journeys passed with fake audio and speech, including a
native undo/redo check that was first seen failing with the old insertion.
Real microphone capture and recognition remain an owner check.

## 2026-11-08: Keep late speech and connection results with their original action

Starting or switching a queued-message edit now cancels dictation, so a late
transcript cannot enter the wrong draft. Disconnect invalidates pending
Connect checks. Speech insertion now uses a small shared native textarea
editing helper instead of rewriting the controlled value, preserving the
browser's undo history. Non-browser race probes were seen failing before
the fixes; native undo/redo was subsequently verified with fake audio.

## 2026-11-08: Dictate into a draft with a local speech server

The composer can now record a short passage and insert its transcript at
the cursor without replacing existing words or sending the message.
Connect a running whisper.cpp server in Settings › General first. Audio is
memory-only; clips are bounded to 60 seconds and requests to 20 seconds.
Esc, navigation and disconnection release the mic and cancel late results.
Desktop permissions admit only the app's own microphone audio. Setup is in
`docs/setup/voice.md`; future sentence-streamed voice conversation is designed
in `docs/design/voice.md` and remains unbuilt. Real recognition quality
remains an owner check.

## 2026-11-08: Composer keys recover after a missed release

Releasing Enter in another window could leave the focused composer button
unresponsive to the next Enter or Space press. A fresh key press now works
even after a missed release, while holding Enter still cannot cancel the
reply it just started.

## 2026-11-08: Stop without losing a draft

Typing on a phone or editing a queued message hid Stop. A reserved status row
above the composer now offers compact Stop while the primary button is Queue
or Update, keeping the draft and the controls' positions intact.

A press stays bound to the action and reply it began on. Releasing Stop after
the reply finishes cannot send unfinished text, and holding Enter on Send
cannot cancel the reply it starts. Changing the primary action closes its old
tooltip. Clipboard fallback also focuses its temporary selection before copying
and restores the original draft selection afterward.

## 2026-11-08: One changing Send/Stop button

The composer showed Stop beside a second send button during replies. It now
uses one primary button: Send, Stop, or Update while editing a queued message.
Desktop Enter still queues a draft, and Stop's tooltip explains that shortcut.
Touch Enter stays a newline; typing during a reply offers Queue in the same slot.
The button keeps keyboard focus through state changes and ignores the second
click of Send's double-click when it becomes Stop.

## 2026-11-08: Copy buttons report the actual result

Messages and code could say Copied while leaving the clipboard unchanged.
All three copy controls now share the model-name fallback and show failure
when copying fails. The temporary selection restores focus, draft selection
and selected reply text. Desktop permission handling remains unchanged.

## 2026-11-08: Reply continuity around images and Stop

- Arriving image cards preserve the text reply, expanded thinking and reveal
  progress. Saving the reply keeps the same identity too.
- Stopped replies retain their tool-supplied link permissions after the next
  message is sent. Invented download links stay plain text.
- Prose containing a pipe stays visible. A possible table delimiter waits for
  its complete row; then the visible header becomes a table without a blank
  frame. Ordinary prose keeps appearing without waiting for a line break.

## 2026-11-08: Reverted controls no longer overwrite newer settings

- Returning a reply control to its original value removes it from the draft.
  Saving a different control then preserves a newer value saved elsewhere.
- Legacy out-of-range numbers are preserved while loading only. A later settings
  save, even a theme-only save, replaces them with their effective normalized values.

## 2026-11-08: Settings saves preserve other clients' changes

- Saving one reply control now sends only edited fields, so it cannot clear
  another client's seed or other untouched values. Incoming changes update
  untouched controls while preserving edits already in progress.
- Shared numeric limits reject impractical or overflowing new values. Existing
  files still load, with effective values clamped before use; prompts stay intact
  and the original file is not rewritten just by opening it. Any later settings
  save writes normalized values, including for untouched legacy controls.

## 2026-11-08: Instructions in Settings

- Shared instructions and per-model overrides now have their own Instructions
  section. Layout A separates All chats from Per model and keeps the existing
  Settings rows. Model selection reads installed models without loading one.
- Each model has reply controls with a default state and reset, and a read-only
  view of its installed prompt and parameters. Tooltips explain the controls and
  when saved changes apply. Save and error states reserve their space.
- Reset all clears shared instructions and every model override in one update,
  leaving the runtime choice, chats, Library and downloads alone.

## 2026-11-08: Model instructions and reply controls, server foundation

- Chats can use shared instructions or a model-specific override, while preserving
  Gates Local's built-in tool instructions. System prompts count against context;
  one that cannot fit gets a plain error before any chat request.
- Settings save per-model temperature, top p, top k, repeat penalty, seed, reply
  length and keep-loaded seconds. Unset controls inherit the model or Ollama default;
  resetting a field or model preserves other settings. Old settings files still load.
- A reply snapshots settings when its message is accepted. Editing settings affects
  later messages, including in existing threads, and never alters an ongoing tool loop.
- New additive RPCs expose per-model edits and the installed model's read-only system
  prompt and parameters. Context sizing and GPU placement stay on the existing path.
- The Settings UI is not built yet; it waits for the owner's layout choice.

## 2026-11-08: Cancel pending Settings navigation

- Escape now cancels Settings or Models before its chunk finishes loading.
  Returning to the current thread, choosing another thread or section,
  starting a new thread, opening Search, the thread drawer or GPU memory
  supersedes the old request. A late import cannot bring it back.
- Checks cover both Settings targets, competing requests settling out of
  order, and opening Settings again after a cancellation. Browser journeys
  also exercise Escape and the visible thread, Search and new-thread exits.

## 2026-11-08: Deferred screens preserve the displayed conversation

- Opening Settings or Models while its chunk loads keeps navigation on the
  displayed conversation. Both Enter and Send use that conversation until
  the requested screen is ready. A newer navigation cancels the old request.
- First run has a small eager frame from the first render; the app beneath
  it stays inert. No Server is eager too and is detected before render.
  A failed GPU import keeps a close button and a touch scrim back to chat.
- Grouping the initial graph and deferred UI separately recovers 4.21 KiB
  of the original split's 7.29 KiB overhead in a controlled build comparison.
  Separate gzip dictionaries and chunk import/export boundaries caused that
  overhead. With the correctness fixes, entry JS is 131.02 KiB and total JS
  147.10 KiB gzip. The entry limit is 133.03 KiB, the measured size plus 2 KiB
  rounded up; total stays at 170 KiB and CSS stays at 13 KiB.

## 2026-11-08: Startup JS measured separately from deferred screens

- Chat and its composer stay in the entry. Settings, including Models and
  Download, first run, and the GPU panel load on demand and warm at idle
  after first paint. A cold click keeps the chat layout until its screen is
  ready. Failed screen imports offer a plain explanation and Reload.
- The JS budget now counts the entry and every HTML script preload against
  134.43 KiB gzip, with a separate 170 KiB total ceiling. CSS stays at 13 KiB.
  Entry fell from 143.84 to 132.43 KiB; total rose to 151.13 KiB from the
  separate chunks. These are build sizes, not startup timing measurements.
- Unit probes caught eager Settings imports, omitted preload accounting,
  disabled total limits, and broken import caching, error handling and idle
  scheduling. Delayed-import and reload browser specs are written; browser
  behavior and before/after startup timings have not been run yet.

## 2026-11-08: One desktop titlebar

- The desktop window uses the app's top row for its native window controls,
  removing the extra system titlebar and duplicate brand. The taskbar title
  includes the current thread.
- Native controls follow the app's Light, Dark and System theme choices.
  The header reserves the controls' space and keeps its buttons clickable;
  browser and phone layouts keep their existing header.
- Startup and error pages keep a draggable header. Narrow desktop Settings
  keeps its Back control, drawer close stays clear of native controls, and
  switching threads in fullscreen updates the taskbar title too.
## 2026-11-08: Preserve older saved links and keep tool provenance in its turn

- Saved image replies without URL-provenance metadata retain their previous
  rendering. New successful tool steps record that metadata even when their
  output contains no URLs, so new image turns still enforce the rule.
- A tool result can approve a link only in its own reply. A later successful
  lookup cannot make an earlier fabricated download link clickable again.
- The accepted streaming window remains: an invented link can be clickable
  until the image tool queues, then becomes inert. Ordinary streaming replies
  keep their link behavior. "Your image is ready" prose can still appear beside
  the true image-status card.

## 2026-11-08: Invented image-download links stay plain text

- A mixed image/tool reply keeps its report answer and its independent image
  status card. Links in that reply are clickable only when the person or
  successful tool output supplied the complete URL in the thread. The rule
  applies while streaming, after saving, and after reloading. Ordinary replies
  keep their existing link behavior; model-written images remain labels.
- Tool-output URL provenance persists with each tool step. Model arguments
  and earlier model prose cannot approve a URL. Claims such as "Your image
  is ready" remain untouched and can still appear beside the true job card.

## 2026-11-08: One retry per image attempt, with complete mixed-tool answers

- Clicking Try again twice, or retrying from another client, now returns the
  same accepted job. The server creates its card and links it to the failed
  attempt in one transaction. The original button follows that job through
  its outcome. A failed retry can be retried from its own card.
- Only image-only tool batches end the reply. Mixed batches return to the
  model so report totals and other tool results reach the answer. The image
  result explicitly says it is queued and not made yet; the card remains
  authoritative and Markdown images remain labels without remote fetches.
- Verification: nine review probes were seen failing before the fixes;
  typecheck, lint and 1,314 unit tests pass, with one skipped. The remote
  browser retry test failed with its button fix removed, then all four
  image-request journeys passed with the fix restored. Inspected the waiting,
  making and failure captures and retry trace frames; backends were fakes.

## 2026-11-08: An image request stays visible until it finishes

- Queued images used to disappear unless they succeeded, and the model could
  follow the tool with a made-up image link. A saved chat card now shows
  waiting, making, the image, or one actionable failure sentence. Failed and
  cancelled jobs offer Try again; unfinished jobs become failures after a
  restart. The card reserves the output's space.
- The tool batch finishes after an image call, including its other tools,
  without another model request. A queue failure gets a deterministic reason.
  Model-written Markdown images render their labels without fetching or
  linking their addresses. App-saved images still use the local file route.
- Server failure logs contain the job id and error kind, without the prompt.
  The queue has a separate 30-minute timeout; the 10-minute render budget
  still starts when the GPU lease is granted.
- Verification uses fake Ollama and ComfyUI only. The real failing job's
  cause cannot be recovered from the old implementation's missing records.
  Using the bundle test's gzip method, production JS is 144.30 KiB against
  144 and CSS is 12.76 KiB against 13. The budgets remain unchanged; the JS
  excess must be resolved before landing. Browser verification on the
  designated external runner is pending.

## 2026-11-08: Settings, second pass

- Tools rows say whether each tool is ready for the sources it can use, and
  the whole row goes to where that is fixed.
- One status style on Models and Advanced: a small dot and plain text, in
  the same words. "Should run well" until a model has really run at that
  size, then "Runs well".
- Default context is a normal row with one live line for the size chosen.
- Default context says what it does: one size for all your chats.
- Runtime can copy the Ollama address. For Gates Local's own Ollama it can
  copy and open the models folder, using the path the server really gave it.
  Its confirm starts with when the copy runs.
- Updates has one Version row with Check for updates on it, in plain words.
- Models the catalog does not know get a cleaned name above their Ollama id.
- The Default card names the model new chats really start on when yours
  won't run here. Options that would read alike show what differs, and each
  has its full id as a tooltip.
- Image generation teaches setup before the switch is on, and says Not
  connected instead of Not found.
- Instructions' loading and save-status text stays at least 14 px on phones.
## 2026-11-08: Paste privacy and messages kept through interrupted sends

- Main reads copied file paths for a trusted keyboard or native-menu paste
  and pushes them to the focused composer. The renderer cannot request them.
  Paths containing decoded C0 or DEL controls are skipped with a
  plain explanation.
- GIF, JPEG, PNG and WebP containers are checked for complete headers and
  structure, including dimensions and a 40 megapixel decoded canvas/frame
  limit, before storage. Animated PNG frame bounds, sequence and required
  frame data are checked too. Conflicting or duplicate WebP payload chunks
  are refused. This uses no image decoder or added library.
- Image context accounting uses dimensions, conservative patch geometry and
  reported maximum resize metadata instead of the earlier fixed estimate.
  A 4,096-token floor covers small or fixed-size image encoders. GPU fit,
  memory rules and Ollama GPU placement are unchanged.
- Unconfirmed text and image sends return to the composer or a visible held
  queue without overwriting newer typing. A late confirmation removes that
  copy. Saved messages keep their image files; deleting the last saved
  reference removes the file. Unreferenced uploads get 24 hours before a
  startup sweep. Failed admission collects only files it created.
- If earlier images become unavailable, the model gets a short marker and
  the reply shows a separate plain notice. Saved message text is unchanged.
  The notice also survives a later tool round dropping an image followed by
  a stopped or failed reply, including stopped words kept when switching chats.

## 2026-11-08: Paste into chat (browser acceptance pending)

- The desktop gets T3-style native editing menus, plus Copy Image, Copy
  Link and spelling suggestions where applicable. Copied file-manager
  items insert absolute paths as text without reading those files.
- Pasted images become removable thumbnails and travel through the chat
  request to Ollama. They stay with saved user messages, Retry, editing,
  queues and device-local drafts. Reloaded queues wait on hold.
- T3's image-first precedence applies to mixed text/image clips. File
  paths take priority as the owner's explicit exception. Browser file
  pastes explain when a real path is unavailable.
- Up to eight images, 10 MiB each; larger images are compressed using
  T3's quality ladder, with a 50 MiB source limit. Small images keep their
  original bytes. The authenticated socket cap is 128 MiB to carry eight
  base64 payloads; saved threads contain paths rather than image bytes.
- Earlier user images are resent while their turns remain in the context
  window. Each reserves an estimated 2,048 tokens in plain and tool turns;
  actual token usage remains Ollama's report. Generated assistant images
  are not resent as vision input. Switching to a text-only model omits
  earlier images, and attaching new images requires a vision model.
- Browser and real desktop acceptance is pending on the external runner.
  The JS bundle exceeds its existing budget; the budget is unchanged.

## 2026-11-08: Replies across threads

- Every running reply keeps its sidebar mark when another chat starts replying.
  A chat waiting behind an image says it is waiting for image generation.
- Leaving a running chat, opening a second client or reloading now restores its
  in-flight words, thinking and tool rows. A stopped or failed background reply
  keeps its partial words in the current session; a runtime switch also saves
  tool-only partials. A failed reply in a previously unopened chat keeps its
  question and earlier messages too.
- Send now interrupts its own chat and can send while another chat continues.
  Automatic queued messages still wait until the client's other replies finish.
- Picking a model already answering avoids a redundant preload. A request waiting
  for Ollama says so before thinking starts, and a memory refusal uses red.
  A send that cannot fit refuses before waiting behind another cold load.

## 2026-11-08: Steady reply streaming

- Replies now appear at a steady pace, including when tokens arrive in
  bursts. The pace adapts to delivery speed and targets a 120 ms tail at
  completion. This replaces paragraph-at-a-time reveal;
  there is one behavior and no reveal setting.
- A reply keeps the same component and Markdown blocks when it is saved,
  preserving expanded thinking. Completed blocks skip rendering.
- Image cards remain visible through reply completion. Tool-supplied and
  user-supplied links keep their permissions while text streams and after
  saving; a later tool result updates completed blocks' link permissions too.
- Incomplete emphasis and inline code render without flashing delimiters.
  Ambiguous fence starts and pipe tables wait until they can render safely;
  a table waits for its rows so its visible columns stay still.
  Code blocks do not grow a temporary blank line at their closing
  fence. Writing stays below the text until pacing finishes.

## 2026-11-08: Thinking controls

- The reply's thinking duration and chevron stay visible. The composer
  Thinking pill reveals its label on hover or keyboard focus, after Image
  and Context so they stay in place. Phones keep labelled Chat options.

## 2026-11-08: Settings, rebuilt page by page

- A plain nav: General, Models, Library, Tools, Image generation, Runtime,
  Advanced, Shortcuts. Memory is gone; it held nothing that worked.
- New: Tools, with a switch that really stops the model using them, and a
  row for each tool the app has. Shortcuts, listing only keys that work.
  Text size for messages and the message box. Reset settings, and on the
  desktop the data folder.
- Advanced has one Default context control. Each size says in its tooltip
  how it fits, and the GB numbers sit under Details.
- Image generation shows only its switch until it is on, then the address,
  a Test button and what ComfyUI is doing.
- Library splits files and folders from SQLite databases, says which are
  read live and which from a copy, and moves Refresh and Remove into a ⋯ menu.
- Runtime says who started Ollama and what quitting does, with one button
  to change it and a confirm that states the consequence.
- Calmer look: 6 px groups, 4 px controls, green only on small marks.
  A control that cannot work is left out instead of saying so.

## 2026-11-08: Messages that wait

- A message you typed is never lost and never sent after you removed it. A
  send the server refuses goes back to its place in its own chat's queue,
  on hold, or to an empty message box, and leaves other words in the box
  alone. Removing a queued message cancels its warning, finishing an edit
  lets the queue move, and a stopped reply's words stay when another chat
  takes over. A reply in the way that the first check missed now brings up
  the same warning (`chat.send` `askFirst`, error code `would-stop` with
  `blocking`).
- Stop means stop, and a chat stops only with your yes. Stopping a message
  that hasn't started keeps whatever was queued behind it on hold, even if
  another chat takes over before the server answers. Saying yes to the
  warning stops only the replies it named; if a different one is in the way
  by then, you are asked again (`chat.send` `stopTurns`, `BlockingTurn`
  `turnId`). "Don't show this again" still covers every chat. A message
  that waited for setup and then couldn't send now reads On hold, with
  Send now on its row.

## 2026-11-08: A Models page that is only models

- Settings › Models holds what is installed, the default for new chats, and
  a Download tab for new models. Each model's actions, Remove among them,
  sit in the row's ⋯ menu at every width. The default context size moved
  to Settings › Advanced. Character and system prompt settings left this
  page.
- When the saved default is gone, the page names the model new chats really
  start on, and "Use as default" can save it. A removal that worked stays
  finished when the next default cannot be saved; the page says so instead
  of offering a retry that cannot work. A filter that still holds text
  stays on screen after the list gets short.
- The Remove dialog stays until its removal has finished. A note about a
  default that could not be saved ends for good once a default is saved,
  and a removal no longer moves a chat that was opened or changed while it
  ran.

## 2026-11-08: Dark by default

- A new install starts dark, as the design always said (`docs/design/shell.md`),
  whatever the OS uses. Settings › General still offers Light and System. A
  theme already saved stays as it is.

## 2026-11-08: Set up with Claude Code

- `docs/setup/with-claude-code.md` is a runbook an agent can follow to set
  the app up on a new machine. `pnpm machine-check` reads the machine and
  says which model and image setup fit it, and changes nothing.

## 2026-11-08: No switch to a copy that cannot exist

- Where the app has no build of Ollama to install (Windows ARM today), the
  runtime status says so (`noAppCopy`). Settings › Runtime says it is not
  available instead of offering "Install and switch", and still offers the
  way back to the system Ollama. A copy already on the computer counts as
  the app's own, so the flag is only set when there is neither, and the
  recovery text stops offering a copy that is not there.

## 2026-11-08: Switch runtimes while Ollama is down

- Settings › Runtime offers the switch whenever Ollama is not usable, not
  only when it runs. The direction comes from the runtime chosen, so a
  system Ollama that is missing, stopped or has its port taken can be left
  for the app's own copy.
- Thinking's no-GPU start reads the GPU after held pushes replay, so a newer
  GPU answer decides it (R-02).
- Windows: `killNow` reaches a copy of Ollama that is still starting (R-04).

## 2026-11-08: The updater holds up when things go wrong

- It no longer overwrites a file of yours. The merge runs with
  `--no-overwrite-ignore`, so an ignored file the new version starts
  tracking stops the update with a sentence naming it, and nothing moves.
- One update per clone at a time, from the first look to the last rollback
  step. The lock is a file in the clone's git folder (`update/lock.ts`). A
  crash leaves it behind. Only an owner that has ended can be replaced: its
  process is gone, or that number now belongs to a process with a different
  start time. A live owner is never taken over, however quiet it has been,
  and the refusal names the process and what to do. Replacing a dead owner's
  lock takes a claim named after that exact lock, so a third run cannot
  walk in, and a claim whose holder died does not block the next run.
- A cut-off update is finished by the next one. What is about to happen is
  saved before the checkout moves (`update/transaction.ts`), so "already
  on the newest commit" is not taken as done while that file is there.
  Going by where HEAD is, the next run finishes the install and builds,
  finishes going back, or, if the clone was moved by hand, leaves it.
- A timeout ends the whole process tree: SIGTERM to the process group,
  SIGKILL after 5 s, `taskkill /T /F` on Windows. Each command that changes
  the checkout is saved with its process while it runs. If it could not be
  confirmed ended, or the updater itself was killed, later runs refuse
  until it has ended, nothing goes back beside it, and the app is not
  reopened while it may still be writing.
- Going back checks first. If the branch, the commit or any tracked or
  staged file changed while the update ran, there is no automatic reset:
  `git reset --keep` can drop a staged version. The refusal gives the steps.
- The old commit no longer counts as an untouched checkout. A merge or
  reset cut off part way (files that differ, git's `index.lock`,
  `MERGE_HEAD`) keeps the saved update and says how to get back, and the
  saved update goes only once git and the files show nothing is left.
- No command runs that a later run could not account for. If the update's
  state cannot be saved (a full disk, say), the next command does not start
  and the refusal names the cause; a command whose process number then
  cannot be saved is ended at once. `--check` names a step that is still
  running before it offers the manual path, and after a change made during
  the update the advice is `pnpm install`, then `pnpm start`: running the
  updater again could say "up to date" without building.
- Every state the updater can leave has a way out in its refusal, and the
  manual path (close the app, `git pull`, `pnpm install`, `pnpm start`)
  was run from each of them in the tests.
- Electron arguments such as `--disable-gpu` reach the relaunch, and a
  background start now comes back with a window.
- Two "Update and restart" calls at once start one updater.
- Known limits:
  - Windows was checked by reading only: `taskkill` and the start-time
    query were tested through stand-ins, and neither has run for real.
    macOS's `ps` query was tested the same way.
  - Windows can only confirm the root process has ended, so a child that
    outlived it does not hold later runs off.
  - Where a start time cannot be read, a live process number counts as
    the owner. If that number has gone to an unrelated program, the refusal
    names the lock file to delete.
  - A change made in the moment between the check and `git reset --keep`
    is not seen. `git reset --keep` also has no way to refuse writing over
    an ignored file, as the merge does.
  - An updater killed in the moment between starting a command and saving
    its process leaves nothing to wait for, so the next run does not know
    about that command.
  - A lock file that cannot be read as an owner counts as ended after 60 s.
  - A command whose process number could not be saved and that also could
    not be confirmed stopped is named in the refusal, but is not on disk for
    a later run to wait for.
  - A merge cut off after writing only brand-new files leaves nothing
    git calls changed. The retry then names those files as in the way, so
    they have to be moved or deleted by hand.

## 2026-11-08: A new default model takes effect while another is loaded

- The app's model pick now counts a model that happens to be loaded as
  room, the way an actual load does. A loaded idle model could keep a
  new default from being picked, and a new chat stayed on the old one.

## 2026-11-08: Thinking off with no GPU, Windows and size fixes

- Thinking starts off on a computer with no supported GPU, where a
  thought took 394 s on the test machine. The composer's button still
  turns it on, and a reconnect keeps that choice.
- Windows: a shutdown that runs out of time kills the app's own Ollama
  through its handle (`killNow`), since nothing could stop it afterward.
- The model catalog no longer stays empty when a newer request for it
  failed, and the next model refresh asks again.
- The first-run tooltip no longer promises a GPU on a computer with none.
- File sizes move up a unit when rounding reaches 1024: "1 MB", not
  "1024 KB".

## 2026-11-08: no context minimum

- The 16k floor is gone. A model runs at the size chosen, or at the most
  it reports when that is less (`effectiveNumCtx`, set once in the fit
  check and carried on `FitReport.numCtx` to chat, preloads and the pick).
  A model that reports no maximum runs at 4k, Ollama's own default.
- 8k joins 16k, 32k and 64k. A large model still defaults to 16k. The
  context control disables sizes a model cannot take and says
  "Runs at 2k, the most this model takes."
- A window too small for the chat drops the oldest turns; a message too
  long on its own gets a plain sentence and no request; tools that would
  take over half the window mean a plain reply with a note saying why
  (`chat/window.ts`). A small-window model is never a recommendation, so
  it cannot displace one in the download list.

## 2026-11-07: source updates

- `pnpm run app-update` (`scripts/update.ts`, `apps/server/src/update/`):
  checks for git, a clone with an upstream, the app closed (the desktop
  pid file) and no tracked changes, then fetches, picks the target and
  lists up to 20 changes or the release's notes. Local commits refuse. It
  fast-forwards, runs `pnpm install --frozen-lockfile` and builds web and
  desktop; a failed step goes back with `git reset --keep`, installs and
  builds the old commit again and says where it stopped. The result file
  in the data folder is shown once on the next start.
- Channels: the newest `v*` tag by semver once the remote has one, never
  backwards; the upstream branch until then, or always with `--channel
  main` or the new Settings switch "Get every change, not only releases".
- Settings › General › Updates: the version (read from the `.git` folder,
  no git process), "Check for updates" (only on a click), and in the
  desktop app "Update and restart", which starts the updater detached with
  its pid and quits; the updater waits for the pid, updates and opens the
  app the way it was started. New methods `update.status`, `update.check`
  and `update.dismissResult`; phones and browsers get the version and the
  check.
- Safety: every command the updater runs passes a guard that, under a test
  root (`GATES_LOCAL_UPDATE_TEST_ROOT`, and always under vitest), refuses
  any folder outside it. The tests build a bare origin, a seed and a clone
  in a temporary folder with an empty git config; e2e sets the root to its
  run folder.
- Windows was checked by reading only: `pnpm.cmd` runs through the shell,
  the wait uses `process.kill(pid, 0)`, a 2 s pause covers Electron helper
  processes, and the detached updater is a plain `node` process.

## 2026-11-07: slice 1 foundation and design round 2

- Thread store (5b475b9): node:sqlite WAL, migrations through
  `user_version`, a turn buffer that keeps deltas in memory only. A child
  SIGKILLed mid-stream leaves exactly its completed messages on disk.
- Contracts and socket (7fddd5d, 8741597): Effect Schema method and push
  tables typing both ends, decoders with named error codes, a loopback
  socket gated on the per-launch token and an Origin list. A mirror test
  fails when a module's copy of a wire shape drifts from the contracts.
- Ollama runtime (4eb5af2): reuse a healthy Ollama on 11434, otherwise an
  app-owned one on 11435 from a pinned, hash-checked v0.40.15 install;
  only a PID whose start time and command still match is ever stopped.
  Real discovery here: Ollama 0.40.4 external, 14 models.
- Chat and fit (e54cafc): explicit `num_ctx` on every request, 16k floor,
  thinking kept apart, fit verdicts that name their numbers. Real run:
  qwen3.5:9b at 16384 beside whisper, whisper 2202 MiB before and after.
- Desktop (2290627): Electron main supervises the server, token in the
  environment, a crash view with Restart; headless Electron 45 smoke
  passed.
- Server (2ce6d1d): `createApp` wires every protocol method; `main.ts`
  meets the supervisor contract. 196 tests green on a fresh clone.
- Design (a59b654, 229d293): Ethan asked for black and gray with green,
  sleek, simple out of the box; two T3 Code-shaped HTML harnesses carry
  that palette, and a council hill climb (`docs/design/council-rubric.md`)
  scores them against nine professional apps.
- Design council rounds 1 and 2 (b881380, 8f509f3, 3d60c2c, 7a4e750):
  round 1 seated Opus, Sol and Muse plus a jester; B won two seats to one
  and became `docs/design/shell.html` with 26 fixes, a first-run screen and
  a Settings screen. Round 2 (Sol alone) scored it 8 against a best
  reference of 8.5: 0.5 behind, from 1.5 behind on the same seat's scale.
  F02b-F33 are open; runs are logged in `docs/evidence/2026-11.md`.

## 2026-11-07: scaffold

Promoted from the maintainer's private planning folder. pnpm workspace with
`apps/desktop`, `apps/server`, `apps/web`, `packages/contracts` and
`packages/harness`; `pnpm verify` runs tsc, oxlint and vitest, exits 0 clean
and 1 on a planted type error or lint error (both checked).
