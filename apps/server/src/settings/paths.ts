import { accessSync, constants, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SettingsPatch } from "@gates-local/contracts";

export const expandHome = (typed: string): string => (typed === "~" || typed.startsWith("~/") ? path.join(os.homedir(), typed.slice(1)) : typed);

function kindOf(file: string): "dir" | "file" | undefined {
  try {
    const found = statSync(file);
    return found.isDirectory() ? "dir" : found.isFile() ? "file" : undefined;
  } catch {
    return undefined;
  }
}

function runnable(file: string): boolean {
  // external: Windows has no run permission and calls every file runnable; it starts only an .exe.
  if (process.platform === "win32") return /\.exe$/i.test(file);
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// why: a wrong path is refused when it is typed, not later when a model will not start
export function checkedPaths<P extends Pick<SettingsPatch, "modelFilesFolder" | "llamaServerPath">>(patch: P): P {
  let next = patch;
  const folder = patch.modelFilesFolder;
  if (typeof folder === "string") {
    const full = path.resolve(expandHome(folder));
    if (kindOf(full) !== "dir") throw new Error(`${folder} is not a folder.`);
    next = { ...next, modelFilesFolder: full };
  }
  const binary = patch.llamaServerPath;
  if (typeof binary === "string") {
    const full = path.resolve(expandHome(binary));
    if (kindOf(full) !== "file") throw new Error(`${binary} is not a file.`);
    if (!runnable(full)) throw new Error(`${binary} is not a program this computer can run.`);
    next = { ...next, llamaServerPath: full };
  }
  return next;
}
