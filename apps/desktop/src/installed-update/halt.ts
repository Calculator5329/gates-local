import { identify, ioCode, ioDest, ioPath, isFullDisk, sameIdentity } from "@gates-local/update/installed/files";
import { readTransaction, type InstalledTransaction } from "@gates-local/update/installed/transaction";
import * as words from "@gates-local/update/installed/words";
import type { PauseCause, Words } from "@gates-local/update/installed/words";
import path from "node:path";
import { movedNothing } from "./launch-kinds.ts";

// external: Linux answers a file step on a folder, or below a file, with one of these.
const IN_THE_WAY: ReadonlySet<string> = new Set(["EISDIR", "ENOTEMPTY", "ENOTDIR"]);

export function inTheWay(e: unknown): string | null {
  const code = ioCode(e);
  return code !== null && IN_THE_WAY.has(code) ? ioDest(e) ?? ioPath(e) : null;
}

export function pauseCause(e: unknown, folder: string): PauseCause | null {
  const code = ioCode(e);
  if (code === null) return null;
  if (isFullDisk(code)) return { kind: "disk" };
  const blocked = inTheWay(e);
  if (blocked !== null) return { kind: "permission", path: blocked };
  if (code !== "EACCES" && code !== "EPERM" && code !== "EROFS") return null;
  const file = ioPath(e);
  return { kind: "permission", path: file === null ? folder : path.dirname(file) };
}

export interface Halt {
  readonly words: Words;
  readonly canStart: boolean;
}

export function stillTheOldProgram(tx: InstalledTransaction): boolean {
  try {
    return movedNothing(tx.intent) && (tx.old === undefined || sameIdentity(identify(tx.copy.program), tx.old));
  } catch {
    return false;
  }
}

function canStartAsItIs(file: string): boolean {
  try {
    const tx = readTransaction(file);
    return tx === null || stillTheOldProgram(tx);
  } catch {
    return false;
  }
}

export function haltOf(file: string, dataDir: string, error: unknown): Halt {
  const cause = pauseCause(error, dataDir) ?? { kind: "error", message: error instanceof Error ? error.message : String(error) };
  const canStart = canStartAsItIs(file);
  return { words: canStart ? words.updateHalted(cause) : words.updatePaused(cause), canStart };
}
