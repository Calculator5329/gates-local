// external: a browser gives localStorage a small text quota; IndexedDB holds large drafts
import type { AttachedFile } from "@gates-local/contracts";
import { getState, setState, subscribe } from "../lib/store/store.ts";
import { type DraftKey, type DraftWords, cancelQueuedDraft, draftRevision, getDraft, recentDrafts, restoreDrafts, savedDrafts, subscribeDrafts } from "../lib/store/drafts.ts";
import { type SavedQueued, oldQueueOwed, oldQueueRead } from "./chat.ts";

interface Slot { key: DraftKey; draft: DraftWords & { beforeEdit?: DraftWords }; }
interface Saved { draft: string; images: readonly string[]; queued: readonly SavedQueued[]; owed?: true; editing: string | null; sendId?: string; sendThreadId?: string; threadId?: DraftKey; slots?: readonly Slot[]; }
const record = (v: unknown): Record<string, unknown> | undefined => typeof v === "object" && v !== null ? v as Record<string, unknown> : undefined;
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 8 && v.every(i => typeof i === "string" && i.length <= 14 * 1024 * 1024);
const attachedFiles = (v: unknown): AttachedFile[] => Array.isArray(v) ? v.flatMap(i => {
  const f = record(i);
  return f && typeof f["path"] === "string" && /^files\/att-[a-f0-9-]{36}$/.test(f["path"]) && typeof f["name"] === "string" && f["name"] !== ""
    && typeof f["size"] === "number" && Number.isInteger(f["size"]) && f["size"] >= 0 && typeof f["type"] === "string"
    ? [{ path: f["path"], name: f["name"], size: f["size"], type: f["type"] }] : [];
}).slice(0, 8) : [];
const withFiles = (v: unknown) => { const files = attachedFiles(v); return files.length ? { files } : {}; };
const attachmentRevision = (value: unknown): string | undefined => {
  const saved = record(value);
  return saved?.["format"] === 3 && typeof saved["attachmentsRevision"] === "string" ? saved["attachmentsRevision"] : undefined;
};

export function recoverDraft(value: unknown): Saved | undefined {
  const saved = record(value);
  if (!saved || typeof saved["draft"] !== "string" || !strings(saved["images"]) || !Array.isArray(saved["queued"])) return;
  const queued: SavedQueued[] = [];
  for (const item of saved["queued"]) {
    const q = record(item);
    if (!q || typeof q["id"] !== "string" || typeof q["threadId"] !== "string" || typeof q["text"] !== "string" || typeof q["at"] !== "number" || !Number.isFinite(q["at"]) || (q["images"] !== undefined && !strings(q["images"]))) continue;
    queued.push({ id: q["id"], threadId: q["threadId"], text: q["text"], at: q["at"], images: q["images"] ?? [], ...withFiles(q["files"]), ...(typeof q["messageId"] === "string" ? { messageId: q["messageId"] } : {}), ...(typeof q["model"] === "string" ? { model: q["model"] } : {}) });
  }
  const editing = typeof saved["editing"] === "string" ? saved["editing"] : null;
  const words = (input: unknown): DraftWords | undefined => {
    const w = record(input);
    if (!w || typeof w["text"] !== "string" || !strings(w["images"]) || w["sendId"] !== null && typeof w["sendId"] !== "string") return;
    return { text: w["text"], images: w["images"], ...withFiles(w["files"]), sendId: w["sendId"] };
  };
  let slots: Slot[] | undefined;
  if (saved["slots"] !== undefined) {
    if (!Array.isArray(saved["slots"]) || saved["slots"].length > 32) return;
    slots = [];
    for (const entry of saved["slots"]) {
      const slot = record(entry), d = record(slot?.["draft"]);
      const draft = words(d), beforeEdit = d?.["beforeEdit"] === undefined ? undefined : words(d["beforeEdit"]);
      if (!slot || slot["key"] !== null && typeof slot["key"] !== "string" || !draft || d?.["beforeEdit"] !== undefined && !beforeEdit) continue;
      slots.push({ key: slot["key"], draft: { ...draft, ...(beforeEdit ? { beforeEdit } : {}) } });
    }
  }
  return { draft: saved["draft"], images: saved["images"], queued, editing, ...(typeof saved["sendId"] === "string" ? { sendId: saved["sendId"] } : {}), ...(typeof saved["sendThreadId"] === "string" ? { sendThreadId: saved["sendThreadId"] } : {}), ...(saved["threadId"] === null || typeof saved["threadId"] === "string" ? { threadId: saved["threadId"] } : {}), ...(slots ? { slots } : {}) };
}

function recoverStored(value: unknown, attachments: unknown): Saved | undefined {
  const saved = record(value);
  if (saved?.["format"] !== 2 && saved?.["format"] !== 3) return recoverDraft(value);
  const keyed = saved["format"] === 3;
  const payload = record(attachments);
  const queuedImages = record(payload?.["queued"]);
  if (!payload || !queuedImages || !Array.isArray(saved["queued"])) return;
  const slotImages: unknown[] = Array.isArray(payload["slots"]) ? payload["slots"] : [];
  // why: format 2 used the open chat and slot order, both of which can change on a text-only edit
  const byKey = new Map(slotImages.map(item => { const slot = record(item); return [slot?.["key"], slot] as const; }));
  const active = keyed ? byKey.get(saved["threadId"])?.["images"] ?? [] : payload["images"];
  const slots = Array.isArray(saved["slots"]) ? saved["slots"].map((entry, i) => {
    const slot = record(entry), draft = record(slot?.["draft"]), before = record(draft?.["beforeEdit"]);
    const images = keyed ? byKey.get(slot?.["key"]) : record(slotImages[i]);
    return { ...slot, draft: { ...draft, ...(slot?.["key"] === saved["threadId"] && draft?.["text"] === undefined ? { text: saved["draft"] } : {}), images: slot?.["key"] === saved["threadId"] ? active : images?.["images"] ?? [], ...(before ? { beforeEdit: { ...before, images: images?.["before"] ?? [] } } : {}) } };
  }) : undefined;
  return recoverDraft({ ...saved, ...(slots ? { slots } : {}), images: active, queued: saved["queued"].map(item => {
    const q = record(item);
    return q ? { ...q, images: typeof q["id"] === "string" && Object.hasOwn(queuedImages, q["id"]) ? queuedImages[q["id"]] : [] } : item;
  }) });
}

const sameImages = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  a === b || (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((image, i) => image === b?.[i]);

function sameAttachments(a: Saved | undefined, b: Saved): boolean {
  if (!a) return false;
  const previous = new Map(a.slots?.map(slot => [slot.key, slot.draft] as const));
  for (const { key, draft } of b.slots ?? []) {
    const old = previous.get(key);
    if (!sameImages(draft.images, old?.images) || !sameImages(draft.beforeEdit?.images, old?.beforeEdit?.images)) return false;
    previous.delete(key);
  }
  for (const draft of previous.values()) if (draft.images.length || draft.beforeEdit?.images.length) return false;
  if (a.queued === b.queued) return true;
  const before = new Map(a.queued.filter(q => q.images?.length).map(q => [q.id, q.images]));
  const after = b.queued.filter(q => q.images?.length);
  return before.size === after.length && after.every(q => before.has(q.id) && sameImages(before.get(q.id), q.images));
}

type Local = Map<DraftKey, Slot["draft"]>;
interface PendingSave { local: Local; slots: readonly Slot[]; threadId: DraftKey; queued: readonly SavedQueued[]; editing: string | null }

function picturesOf(snapshot: Saved) {
  return {
    slots: snapshot.slots?.map(({ key, draft }) => ({ key, images: draft.images, before: draft.beforeEdit?.images ?? [] })),
    queued: Object.fromEntries(snapshot.queued.filter(q => q.images?.length).map(q => [q.id, q.images])),
  };
}

function mergedDrafts(disk: Saved | undefined, previous: Local, next: PendingSave): Saved {
  const { local, threadId, queued, editing } = next;
  const changed = new Set<DraftKey>();
  for (const key of previous.keys()) if (!local.has(key)) changed.add(key);
  for (const [key, draft] of local) {
    const old = previous.get(key);
    if (!old || draft.text !== old.text || draft.images !== old.images || draft.files !== old.files ||
      draft.sendId !== old.sendId || draft.beforeEdit !== old.beforeEdit) changed.add(key);
  }
  const slots = disk?.slots ? recentDrafts([
    ...disk.slots.filter(slot => !changed.has(slot.key)),
    ...next.slots.filter(slot => changed.has(slot.key)),
  ]) : next.slots;
  const active = slots.find(slot => slot.key === threadId)?.draft;
  return { threadId, slots, queued, ...(queued.length ? { owed: true as const } : {}), editing,
    draft: active?.text ?? "", images: active?.images ?? [],
    ...(active?.sendId ? { sendId: active.sendId, sendThreadId: threadId ?? undefined } : {}) };
}

export async function watchDraft(key: string): Promise<() => void> {
  const before = getState();
  const openingRevision = draftRevision();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open("gates-local.composer", 1);
    opening.addEventListener("upgradeneeded", () => opening.result.createObjectStore("drafts"));
    opening.addEventListener("success", () => resolve(opening.result), { once: true });
    opening.addEventListener("error", () => reject(opening.error), { once: true });
  });
  const readStore = db.transaction("drafts").objectStore("drafts");
  const read = (at: IDBValidKey) => new Promise<unknown>((resolve, reject) => {
    const request = readStore.get(at);
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error), { once: true });
  });
  const [saved, attachments] = await Promise.all([read(key), read([key, "attachments"])]);
  const changedWhileOpening = draftRevision() !== openingRevision;
  const recovered = recoverStored(saved, attachments);
  let previous: Local = new Map();
  if (recovered) {
    const savedEditor = recovered.queued.find(q => q.id === recovered.editing);
    const draftKey = recovered.threadId !== undefined ? recovered.threadId : recovered.sendThreadId ?? savedEditor?.threadId ?? before.threadId;
    const restored = restoreDrafts(recovered.slots ?? [{ key: draftKey, draft: { text: recovered.draft, images: recovered.images, sendId: recovered.sendId ?? null,
      ...(recovered.editing !== null ? { beforeEdit: { text: "", images: [], sendId: null } } : {}) } }]);
    for (const id of restored) previous.set(id, getDraft(id));
    const current = getState();
    const editThread = recovered.editing === null ? undefined : savedEditor?.threadId ?? recovered.threadId ?? undefined;
    const editing = editThread !== undefined && restored.has(editThread) && current.threadId === editThread &&
      (current.editingQueued === null || current.editingQueued === recovered.editing) ? recovered.editing : null;
    if (editThread !== undefined && restored.has(editThread) && editing === null) cancelQueuedDraft(editThread);
    if (editing !== null) setState({ editingQueued: editing });
  }
  let owed = oldQueueRead(recovered?.queued ?? [], record(saved)?.["owed"] === true);
  let last = getState();
  let lastRevision = changedWhileOpening ? openingRevision : draftRevision();
  let committed = record(saved)?.["format"] === 3 ? recovered : undefined;
  let committedRevision = attachmentRevision(saved);
  let pending: PendingSave | undefined;
  let active: IDBTransaction | undefined;
  let requestCommit: (() => void) | undefined;
  let closing = false;
  let failed = false;
  const save = (next: PendingSave) => {
    return new Promise<{ snapshot: Saved; revision: string }>((resolve, reject) => {
      let snapshot: Saved;
      const transaction = db.transaction("drafts", "readwrite", { durability: "strict" });
      active = transaction;
      let revision: string = crypto.randomUUID();
      let writesQueued = false;
      let commitRequested = false;
      requestCommit = () => {
        commitRequested = true;
        // external: after a browser's IDBTransaction.commit(), no request can be queued on it
        // external: a browser's IDBTransaction.commit() throws once it is committing or done
        if (writesQueued) { try { transaction.commit(); } catch {} }
      };
      transaction.addEventListener("complete", () => resolve({ snapshot, revision }), { once: true });
      transaction.addEventListener("abort", () => reject(transaction.error ?? new Error("The message could not be saved.")), { once: true });
      try {
        const store = transaction.objectStore("drafts");
        const submit = (metadata: unknown, pictures: unknown) => {
          try {
            const disk = recoverStored(metadata, pictures);
            snapshot = mergedDrafts(disk, previous, next);
            const currentRevision = attachmentRevision(metadata);
            if (currentRevision !== undefined && sameAttachments(disk, snapshot)) revision = currentRevision;
            else store.put(picturesOf(snapshot), [key, "attachments"]);
            const { images: _images, queued, slots, ...text } = snapshot;
            const savedSlots = slots?.map(slot => ({ key: slot.key, draft: { ...(slot.key === snapshot.threadId ? {} : { text: slot.draft.text }), ...(slot.draft.files?.length ? { files: slot.draft.files } : {}), sendId: slot.draft.sendId,
              ...(slot.draft.beforeEdit ? { beforeEdit: { text: slot.draft.beforeEdit.text, ...(slot.draft.beforeEdit.files?.length ? { files: slot.draft.beforeEdit.files } : {}), sendId: slot.draft.beforeEdit.sendId } } : {}) } }));
            store.put({ format: 3, attachmentsRevision: revision, ...text, slots: savedSlots, queued: queued.map(({ images: _queuedImages, ...q }) => q) }, key);
            writesQueued = true;
            if (commitRequested) requestCommit?.();
          } catch { transaction.abort(); }
        };
        // external: IndexedDB serializes writers across windows. Read and merge under that same transaction.
        const request = store.get(key);
        request.addEventListener("success", () => {
          const metadata: unknown = request.result;
          const currentRevision = attachmentRevision(metadata);
          if (currentRevision === undefined) return submit(undefined, undefined);
          if (committed && currentRevision === committedRevision) return submit(metadata, picturesOf(committed));
          try {
            const pictures = store.get([key, "attachments"]);
            pictures.addEventListener("success", () => submit(metadata, pictures.result), { once: true });
          } catch { transaction.abort(); }
        }, { once: true });
      } catch {
        transaction.abort();
      }
    });
  };
  const pump = () => {
    if (active) return;
    if (!pending) { if (closing) db.close(); return; }
    const next = pending;
    pending = undefined;
    void save(next).then(({ snapshot, revision }) => {
      previous = next.local;
      committed = snapshot;
      committedRevision = revision;
    }, () => {
      if (!failed) { failed = true; setState({ notice: "This message could not be saved on this device. Keep this window open until you send it." }); }
    }).finally(() => { active = undefined; requestCommit = undefined; pump(); });
  };
  const update = () => {
    const s = getState();
    const revision = draftRevision();
    const stillOwed = oldQueueOwed();
    if (lastRevision === revision && owed === stillOwed && last.editingQueued === s.editingQueued) return;
    lastRevision = revision;
    last = s;
    owed = stillOwed;
    const slots = savedDrafts();
    const local = new Map(slots.map(({ key: id }) => [id, getDraft(id)] as const));
    pending = { local, slots, threadId: s.threadId, queued: owed, editing: s.editingQueued };
    pump();
  };
  oldQueueOwed(update);
  const off = subscribe(update);
  const offDrafts = subscribeDrafts(update);
  if (changedWhileOpening) update();
  // external: a browser may abort an IndexedDB write at unload; only finished writes last
  const commit = () => requestCommit?.();
  const hidden = () => { if (document.visibilityState === "hidden") commit(); };
  window.addEventListener("pagehide", commit);
  document.addEventListener("visibilitychange", hidden);
  return () => {
    off();
    offDrafts();
    window.removeEventListener("pagehide", commit);
    document.removeEventListener("visibilitychange", hidden);
    closing = true;
    pump();
  };
}
