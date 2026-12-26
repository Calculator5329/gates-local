import { closeSync, existsSync, openSync, realpathSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { brokenForTest } from "@gates-local/update/break-for-test";
import { inside } from "@gates-local/update/guard";
import type { Restart } from "@gates-local/update/installed/copy";
import { UNINSTALLER } from "./windows.ts";

export interface ReplaceFacts {
  readonly platform: NodeJS.Platform;
  readonly packaged: boolean;
  readonly env: NodeJS.ProcessEnv;
  readonly testBuild: boolean;
  readonly probe?: (dir: string) => void;
  readonly execPath?: string;
}

export interface Replaceability {
  readonly restart: Restart;
  readonly program: string | null;
}

function probeWrite(dir: string): void {
  const file = path.join(dir, `.gates-local-probe-${process.pid}-${Date.now()}`);
  closeSync(openSync(file, "wx", 0o600));
  unlinkSync(file);
}

// external: AppImage's runtime sets APPDIR to the folder it opened the file in; a child inherits both.
function runsInside(appDir: string | undefined, execPath: string | undefined): boolean {
  if (brokenForTest("any-appimage-is-ours")) return true;
  if (!appDir || execPath === undefined) return false;
  return inside(realpathSync(appDir), realpathSync(execPath));
}

function appImageFile(f: ReplaceFacts): string | null {
  const value = f.env["APPIMAGE"];
  if (value === undefined || value === "") return null;
  try {
    const real = realpathSync(value);
    return real.endsWith(".AppImage") && statSync(real).isFile() && runsInside(f.env["APPDIR"], f.execPath) ? real : null;
  } catch {
    return null;
  }
}

export function replaceability(f: ReplaceFacts): Replaceability {
  if (f.platform === "win32" && f.packaged) {
    if ((f.env["GATES_LOCAL_DATA_DIR"] ?? "") !== "" && !f.testBuild) return { restart: "pinned", program: null };
    const installed = f.execPath !== undefined && existsSync(path.join(path.dirname(f.execPath), UNINSTALLER));
    return { restart: installed ? "windows" : "none", program: null };
  }
  if (f.platform !== "linux" || !f.packaged) return { restart: "none", program: null };
  const program = appImageFile(f);
  if ((f.env["GATES_LOCAL_DATA_DIR"] ?? "") !== "" && !f.testBuild) return { restart: "pinned", program };
  if (program === null) return { restart: "not-appimage", program: null };
  try {
    (f.probe ?? probeWrite)(path.dirname(program));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EROFS") return { restart: "read-only", program };
    return { restart: "no-permission", program };
  }
  return { restart: "yes", program };
}
