import { lstatSync, readdirSync, watch, type FSWatcher } from "node:fs";
import { bytePath, childName, entryBytes, type ByteName, type WorkspaceLimits } from "../workspace.ts";

export interface WorkspaceCount { bytes: number; entries: number }
export const isOver = (count: WorkspaceCount, limits: WorkspaceLimits) => count.bytes > limits.bytes || count.entries > limits.entries;

const LONGEST_NAME_WAIT_MS = 1;

const isGone = (e: unknown) => {
  const code = (e as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
};

// decision: docs/decisions.md "The workspace cap follows file-change events"
export class WorkspaceTally {
  readonly count: WorkspaceCount = { bytes: 0, entries: 0 };
  private readonly root: string;
  private limits: WorkspaceLimits;
  private readonly onOver: () => void;
  private sizes = new Map<ByteName, number>();
  private watchers = new Map<ByteName, FSWatcher>();
  private queued = new Set<ByteName>();
  private lastRead = 0;
  private readScheduled = false;
  private closed = false;

  constructor(root: string, limits: WorkspaceLimits, onOver: () => void) {
    this.root = root;
    this.limits = limits;
    this.onOver = onOver;
  }

  recount(): WorkspaceCount {
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
    this.sizes.clear();
    this.queued.clear();
    this.count.bytes = 0;
    this.count.entries = 0;
    this.addFolder("");
    return { ...this.count };
  }

  // why: the command that clears an over-full workspace must be let run, so only growth stops it
  startFromHeld(): WorkspaceLimits {
    const held = this.recount();
    this.limits = { bytes: Math.max(this.limits.bytes, held.bytes), entries: Math.max(this.limits.entries, held.entries) };
    return this.limits;
  }

  close(): void {
    this.closed = true;
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
  }

  // why: the watch goes on before the listing, so a name made in between is still heard.
  private addFolder(start: ByteName): void {
    const folders = [start];
    for (let folder = folders.pop(); folder !== undefined && !this.closed; folder = folders.pop()) {
      this.watchFolder(folder);
      let names: Buffer[];
      // why: a folder removed or locked while listed is heard again through its parent's watch.
      try { names = readdirSync(bytePath(this.root, folder), { encoding: "buffer" }); } catch { continue; }
      for (const name of names) {
        const relative = childName(folder, name);
        let info;
        try { info = lstatSync(bytePath(this.root, relative)); } catch { continue; }
        this.set(relative, entryBytes(info));
        if (info.isDirectory()) folders.push(relative);
      }
    }
  }

  private watchFolder(folder: ByteName): void {
    if (this.watchers.has(folder)) return;
    let watcher: FSWatcher;
    // why: past the per-user watch limit, or on a folder it cannot read, the timed walk covers it.
    try {
      watcher = watch(bytePath(this.root, folder), { encoding: "buffer", persistent: false }, (_event, name) => { if (name) this.note(childName(folder, name)); });
    } catch { return; }
    watcher.on("error", () => { watcher.close(); this.watchers.delete(folder); });
    this.watchers.set(folder, watcher);
  }

  // why: names queue as a set, so a burst of writes to one file costs one read.
  private note(relative: ByteName): void {
    if (this.closed) return;
    this.queued.add(relative);
    if (performance.now() - this.lastRead >= LONGEST_NAME_WAIT_MS) this.readQueued();
    else if (!this.readScheduled) {
      this.readScheduled = true;
      setImmediate(() => { this.readScheduled = false; this.readQueued(); });
    }
  }

  private readQueued(): void {
    if (this.closed || this.queued.size === 0) return;
    this.lastRead = performance.now();
    const batch = [...this.queued];
    this.queued.clear();
    for (const relative of batch) this.reread(relative);
    if (isOver(this.count, this.limits)) this.onOver();
  }

  private reread(relative: ByteName): void {
    let info;
    try { info = lstatSync(bytePath(this.root, relative)); } catch (e) {
      if (isGone(e)) this.remove(relative);
      return;
    }
    this.set(relative, entryBytes(info));
    if (info.isDirectory() && !this.watchers.has(relative)) this.addFolder(relative);
  }

  private set(relative: ByteName, bytes: number): void {
    const before = this.sizes.get(relative);
    if (before === undefined) this.count.entries++;
    this.count.bytes += bytes - (before ?? 0);
    this.sizes.set(relative, bytes);
  }

  // why: a folder that leaves (removed or renamed) takes every name under it from the count.
  private remove(relative: ByteName): void {
    const before = this.sizes.get(relative);
    if (before === undefined) return;
    this.sizes.delete(relative);
    this.count.entries--;
    this.count.bytes -= before;
    if (!this.watchers.has(relative)) return;
    const under = `${relative}/`;
    for (const [name, bytes] of this.sizes) {
      if (!name.startsWith(under)) continue;
      this.sizes.delete(name);
      this.count.entries--;
      this.count.bytes -= bytes;
    }
    for (const [name, watcher] of this.watchers) {
      if (name === relative || name.startsWith(under)) { watcher.close(); this.watchers.delete(name); }
    }
  }
}
