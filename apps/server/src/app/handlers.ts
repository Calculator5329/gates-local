import type { Message, Params, ReplyAnswer, SoFar } from "@gates-local/contracts";
import { checkAttachments } from "../chat/attachments.ts";
import { saveFile } from "../chat/files.ts";
import { withSendTimes } from "../chat/send-times.ts";
import { createImageHandlers } from "../image/handlers.ts";
import type { createMeasure } from "../measure/handlers.ts";
import { threadPages } from "../pages/list.ts";
import type { TurnReservation } from "../runtime/load.ts";
import { turnSettings } from "../settings/turn.ts";
import { createSourcesHandlers } from "../sources/handlers.ts";
import { chatRead, listRead, threadChanged } from "../threads/sync.ts";
import type { NewMessage } from "../threads/types.ts";
import { createUpdateHandlers } from "../update/module.ts";
import { archiveWorkspace } from "../workspace/dir.ts";
import { createWorkspaceHandlers } from "../workspace/handlers.ts";
import { createWorkspaceLeases, untilFree } from "../workspace/lease.ts";
import type { HandlerContext } from "../ws/server.ts";
import type { Admission } from "./admit.ts";
import type { DrawTurn, ThreadImages } from "./drawing.ts";
import { AppError, refusalOf, threadGoing } from "./errors.ts";
import type { QueuePump } from "./queue-pump.ts";
import type { AppContext, StartAnswer, StartParams, Taken } from "./turn.ts";
import type { AppHandlers } from "./types.ts";

function retriedRows(messages: readonly { readonly id: string; readonly role: string; readonly interrupted?: true; readonly imageJob?: { readonly state: string } }[], questionId: string): string[] {
  const rows = messages.slice(messages.findLastIndex((m) => m.role === "user"));
  const unfinished = (m: (typeof rows)[number]) => m.interrupted === true || m.imageJob?.state === "error" || m.imageJob?.state === "cancelled";
  const tail = rows.slice(1);
  const partial = tail.some(m => m.interrupted && !m.imageJob);
  if (rows[0]?.id !== questionId || !tail.every(m => unfinished(m) || (partial && m.imageJob))) return [];
  return [questionId, ...tail.filter(unfinished).map(m => m.id)];
}

// why: the words stay the reply's until the Retry writes its own, so they are not lost if it fails
function wordsOf(messages: readonly Message[], replaced: readonly string[]): NewMessage | undefined {
  const row = messages.findLast((m) => replaced.includes(m.id) && m.role === "assistant" && m.imageJob === undefined);
  if (row === undefined) return undefined;
  const { threadId, role, content, thinking, tools, model, stats, times } = row;
  return {
    id: row.id, threadId, role, content, interrupted: true, ...(thinking === undefined ? {} : { thinking }), ...(tools === undefined ? {} : { tools: [...tools] }),
    ...(model === undefined ? {} : { model }), ...(stats === undefined ? {} : { stats }), ...(times === undefined ? {} : { times }),
  };
}

export interface HandlersDeps extends Pick<AppContext,
  "deps" | "store" | "runtime" | "catalog" | "log" | "push" | "turns" | "byThread" | "deleting" | "closing"
  | "imageReady" | "imageFiles" | "attachedFiles" | "replies" | "fitTable" | "reserve" | "pump" | "pushSpeeds"> {
  readonly measure: Pick<ReturnType<typeof createMeasure>, "handlers"> | undefined;
  readonly threadImages: ThreadImages;
  readonly drawTurn: DrawTurn;
  readonly admission: Admission;
  readonly queue: Pick<QueuePump, "start" | "behind">;
  readonly newId: () => string;
}

const editor = (ctx: HandlerContext): number => ctx.window ?? ctx.clientId;

export function createHandlers({
  deps, store, runtime, catalog, log, push, turns, byThread, deleting, closing, imageReady, imageFiles, attachedFiles,
  replies, fitTable, reserve, pump, pushSpeeds, measure, threadImages, drawTurn, admission, queue, newId,
}: HandlersDeps) {
  const { queueImage, cancelThreadImages } = threadImages;
  const { admitTurn, admitting, blockingTurns, planBeside, notReady } = admission;
  const moved = (answer: ReplyAnswer): ReplyAnswer => {
    pump();
    return answer;
  };

  const cancelThreadTurn = async (threadId: string, dropReply: boolean) => {
    const turn = byThread.get(threadId);
    if (turn === undefined) return;
    turn.dropReply ||= dropReply;
    turn.controller.abort();
    await turn.ended;
  };

  const deletes = new Map<string, number>();
  const deletingIn = (threadId: string): (() => void) => {
    deletes.set(threadId, (deletes.get(threadId) ?? 0) + 1);
    deleting.add(threadId);
    return () => {
      const left = (deletes.get(threadId) ?? 1) - 1;
      if (left > 0) return void deletes.set(threadId, left);
      deletes.delete(threadId);
      deleting.delete(threadId);
    };
  };

  const leases = createWorkspaceLeases();

  const begin = (params: StartParams, taken: Taken): Promise<StartAnswer> => withSendTimes(async () => {
    const { threadId, content, model, numCtx, messageId, retryOf, images = [], files: attaching = [], tools, think, draw, drawCount, stopOthers, stopTurns, askFirst } = params;
    // why: no await sits between this and reserve(), so no Apply can start in between
    await untilFree(leases, threadId);
    if (closing()) throw new AppError("shutting-down", "the server is stopping; no new turns");
    deps.admit?.();
    // why: the delete has already listed what it takes back, so new work would outlive it
    if (deleting.has(threadId)) throw threadGoing(threadId);
    const loaded = store.getThread(threadId);
    const stored = loaded.messages;
    const replaced = retryOf === undefined ? [] : retriedRows(stored, retryOf);
    const history = replaced.length ? stored.slice(0, stored.findLastIndex(m => m.id === retryOf)) : stored;
    const prior = history.filter(m => m.role !== "assistant" || m.interrupted !== true);
    const replacedFiles = stored.filter(m => replaced.includes(m.id)).flatMap(m => (m.files ?? []).map(file => file.path));
    const saved = messageId === undefined ? undefined : store.getMessage(messageId);
    if (saved) {
      if (saved.threadId !== threadId || saved.role !== "user" || saved.content !== content) throw new AppError("image-input", "This send identity belongs to a different message. Your words were not sent; edit them and try again.");
      return { turnId: `saved-${saved.id}`, userMessage: saved, replayed: true };
    }
    const active = byThread.get(threadId);
    if (active !== undefined) throw new AppError("turn-active", `thread ${threadId} already has turn ${active.turnId} streaming; cancel it or wait`);
    if (draw !== undefined) {
      const kept = loaded.thread.imageCount ?? 1;
      return drawTurn(threadId, content, draw, { now: drawCount ?? kept, saved: kept }, messageId, replaced, images.length > 0 || attaching.length > 0, replacedFiles, taken);
    }
    try { checkAttachments(images); }
    catch (e) { throw new AppError("image-input", e instanceof Error ? e.message : "Could not attach these images."); }
    if (attaching.length && deps.dataDir === undefined) throw new AppError("image-input", "File storage is not available.");
    const settings = turnSettings(deps.settings?.get(), model);
    const { turn, end } = reserve(threadId, model, taken);
    const earlier = wordsOf(stored, replaced);
    if (earlier !== undefined) turn.earlier = earlier;
    let load: TurnReservation | undefined;
    try {
      load = deps.models?.loader?.reserve(model);
    } catch (e) {
      replies.refused(turn.turnId, turn.attempt, refusalOf(e));
      end();
      throw e;
    }
    admitting(turn, admitTurn(turn, end, load, { threadId, content, model, numCtx, messageId, images, files: attaching, tools, think, stopOthers, stopTurns, askFirst }, { replaced, prior, settings }), replacedFiles, attaching.map(file => file.path));
    return { turnId: turn.turnId };
  });

  const handlers = {
    ...deps.models?.handlers,
    ...(deps.image ? createImageHandlers({ image: deps.image, ...deps.imageSetup ? { setup: deps.imageSetup } : {} }) : {}),
    ...(deps.image ? { "image.generate": (params: Params<"image.generate">) => queueImage(deps.image!, params) } : {}),
    ...(deps.sources ? createSourcesHandlers({ sources: deps.sources }) : {}),
    ...deps.libraryImports?.handlers,
    ...deps.packages?.handlers,
    ...(deps.update ? createUpdateHandlers(deps.update) : {}),
    ...(deps.dataDir ? createWorkspaceHandlers({ dataDir: deps.dataDir, busy: threadId => byThread.has(threadId) || deleting.has(threadId), leases }) : {}),
    ...measure?.handlers,
    "tools.shell": async () => deps.shellStatus ? await deps.shellStatus() : { state: "off" as const, word: "Not checked" },
    "threads.list": (_params, ctx) => listRead(store, ctx),
    "threads.create": ({ title }, ctx) => {
      const thread = store.createThread(title === undefined ? {} : { title });
      push(...threadChanged(store, thread.id, ctx));
      return thread;
    },
    "threads.get": ({ threadId, before, limit }, ctx) => {
      chatRead(store, threadId, ctx);
      const draft = byThread.get(threadId)?.draftId;
      if (limit === undefined && before === undefined) {
        const saved = store.getThread(threadId);
        return draft === undefined ? saved : { ...saved, messages: saved.messages.filter((m) => m.id !== draft) };
      }
      const page = store.getThreadPage(threadId, { ...(before === undefined ? {} : { before }), ...(limit === undefined ? {} : { limit }), ...(draft === undefined ? {} : { skip: draft }) });
      if (page === undefined) throw new AppError("message-not-found", `message ${before ?? ""} is not in thread ${threadId}`);
      return page;
    },
    "threads.search": ({ query }) => store.searchMessages(query),
    "threads.pages": ({ threadId, before }) => threadPages(store, threadId, before, byThread.get(threadId)?.draftId),
    "threads.rename": ({ threadId, title }, ctx) => {
      const thread = store.renameThread(threadId, title);
      push(...threadChanged(store, threadId, ctx));
      return thread;
    },
    "threads.setImageChoice": ({ threadId, choice }, ctx) => {
      const thread = store.setImageChoice(threadId, choice);
      push(...threadChanged(store, threadId, ctx));
      return thread;
    },
    "threads.setImageCount": ({ threadId, count }, ctx) => {
      const thread = store.setImageCount(threadId, count);
      push(...threadChanged(store, threadId, ctx));
      return thread;
    },
    "threads.delete": async ({ threadId }, ctx) => {
      const deleted = deletingIn(threadId);
      try {
        await cancelThreadTurn(threadId, true);
        await cancelThreadImages(threadId);
        // why: `deleting` refuses new Applies; one already copying ends before the archive
        await untilFree(leases, threadId);
        await imageReady;
        const messages = store.getThread(threadId).messages;
        const files = messages.flatMap(message => message.images ?? []);
        const attached = messages.flatMap(message => message.files ?? []).map(file => file.path);
        store.deleteThread(threadId);
        replies.dropThread(threadId);
        await imageFiles?.collect(files, threadId).catch((error: unknown) => log(`image cleanup after thread deletion failed: ${String(error)}`));
        await attachedFiles?.collect(attached, threadId).catch((error: unknown) => log(`attached-file cleanup after thread deletion failed: ${String(error)}`));
        if (deps.dataDir) await archiveWorkspace(deps.dataDir, threadId).catch((error: unknown) => log(`workspace archive after thread deletion failed: ${String(error)}`));
      } finally {
        deleted();
      }
      push(...threadChanged(store, threadId, ctx));
      pushSpeeds();
      return { threadId };
    },
    "messages.delete": async ({ threadId, messageId }) => {
      const deleted = deletingIn(threadId);
      try {
        const turn = byThread.get(threadId);
        await cancelThreadTurn(threadId, turn !== undefined && replies.question(turn.turnId)?.id === messageId);
        await imageReady;
        const message = store.getThread(threadId).messages.find(m => m.id === messageId);
        const files = message?.images ?? [];
        const attached = (message?.files ?? []).map(file => file.path);
        store.deleteMessage(threadId, messageId);
        await imageFiles?.collect(files, threadId).catch((error: unknown) => log(`image cleanup after message deletion failed: ${String(error)}`));
        await attachedFiles?.collect(attached, threadId).catch((error: unknown) => log(`attached-file cleanup after message deletion failed: ${String(error)}`));
      } finally { deleted(); }
      push(...threadChanged(store, threadId));
      pushSpeeds();
      return { messageId };
    },

    "files.attach": async (params) => {
      if (deps.dataDir === undefined) throw new AppError("image-input", "File storage is not available.");
      try { return await saveFile(deps.dataDir, params); }
      catch (e) { throw new AppError("image-input", e instanceof Error ? e.message : `${params.name} could not be attached.`); }
    },
    "files.keep": async ({ paths }) => attachedFiles ? await attachedFiles.keep(paths) : { missing: [...paths] },
    "files.release": async ({ paths }) => {
      await attachedFiles?.release(paths);
      return {};
    },

    "models.list": async () => {
      const models = catalog.current() ?? (await catalog.refresh()).models;
      return { runtime: runtime.status(), models };
    },
    "models.speed": () => store.modelSpeeds(),
    "models.refresh": async () => {
      const { models } = await catalog.refresh();
      return { runtime: runtime.status(), models };
    },

    "runtime.status": () => runtime.status(),
    "runtime.retry": () => runtime.ensure(),
    "runtime.discover": () => runtime.lookIfDown(),

    "fit.table": () => fitTable.get(),

    "turns.blocking": async ({ model, numCtx }) => {
      if (![...turns.values()].some((t) => t.inMemory)) return [];
      const baseUrl = runtime.baseUrl();
      if (baseUrl === undefined) throw notReady();
      return blockingTurns((await planBeside(baseUrl, model, numCtx)).stop);
    },

    "reply.send": async (params) => {
      const { threadId, draw, images = [] } = params;
      // why: an unknown chat or pictures that are not pictures are errors and make no record
      store.getThread(threadId);
      if (draw === undefined) {
        try { checkAttachments(images); }
        catch (e) { throw new AppError("image-input", e instanceof Error ? e.message : "Could not attach these images."); }
      }
      const turnId = newId();
      // why: a picture needs no chat model, so it waits only for its own chat
      const sent = replies.send(params, { at: Date.now(), behind: draw === undefined ? queue.behind() : "reply", busy: byThread.has(threadId), turnId });
      if (sent.kind === "cannot") {
        if (closing()) throw new AppError("shutting-down", "the server is stopping; no new turns");
        throw new AppError("turn-active", `thread ${threadId} has a reply on its way or a message waiting; a Retry does not wait`);
      }
      if (sent.kind === "answer") return moved(sent.answer);
      const { asked, refused } = await queue.start(sent.picked, turnId, sent.attempt);
      pump();
      // why: a Retry has no row to hold its refusal, so the window that pressed it is told here
      if (refused !== undefined && params.retryOf !== undefined) throw refused;
      if (asked !== undefined) return { answer: "gone" as const, why: "sent" as const, question: asked };
      return sent.answer();
    },
    "reply.change": (params, ctx) => moved(replies.change(params, editor(ctx))),
    "reply.edit": (params, ctx) => {
      const answer = replies.edit(params, editor(ctx));
      return moved(answer);
    },
    "reply.remove": (params) => moved(replies.remove(params)),
    "reply.now": (params) => moved(replies.now(params)),
    "reply.hold": (params) => moved(replies.hold(params)),
    "reply.stop": (params) => moved(replies.stop(params)),
    "reply.list": () => {
      const soFar = new Map<string, SoFar>();
      for (const t of turns.values()) {
        const id = replies.of(t.turnId)?.id;
        // why: words come only after the question is saved; a reply still starting has none to list
        if (id !== undefined && replies.question(t.turnId) !== undefined) soFar.set(id, { text: t.text, thinking: t.thinking, steps: [...t.steps.values()] });
      }
      return replies.records().map((l) => { const words = soFar.get(l.reply.id); return words === undefined ? l : { ...l, soFar: words }; });
    },
  } satisfies AppHandlers;
  return { handlers, begin };
}
