import type { UpdateCheck, UpdateInstallRequest, UpdateStatus } from "@gates-local/contracts";
import type { ActionCall, ActionResult } from "../lib/session/connection.ts";
import type { setState } from "../lib/store/store.ts";

type StartUpdate = (request: UpdateInstallRequest) => Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;

// why: an installed copy's target is its version and the digest of the exact signed list
function takes(status: UpdateStatus): ((target: string) => boolean) | undefined {
  const check = status.lastCheck;
  if (status.approval === undefined) return undefined;
  if (check?.state === "available" && check.targetCommit !== undefined) return (target) => target === check.targetCommit;
  if (check?.state === "newer" && check.restart === true) return (target) => target.startsWith(`${check.target}:`);
  return undefined;
}

function nothing(check: UpdateCheck | null): string {
  if (check?.state === "cannot-check" || (check?.state === "newer" && check.lines.length > 0)) return check.lines.join(" ");
  return "Check for updates and review the target before installing.";
}

export async function installUpdate(act: ActionCall, start: StartUpdate, applyServerEvent: typeof setState, approved: string): Promise<ActionResult> {
  let error: string | null = null;
  let accepted = false;
  let reservation: string | undefined;
  let installed = false;
  try {
    const status = await act("update.status", {}, "check running work before updating");
    if (!status.ok) { error = status.message; return error; }
    let snapshot = status.value;
    if (snapshot.installing === true) { error = "Gates Local is already closing to update. Try again after it reopens."; return error; }
    installed = snapshot.version.kind === "installed";
    if (!installed && takes(snapshot) === undefined) {
      const checked = await act("update.check", {}, "check the update target");
      if (!checked.ok) { error = checked.message; return error; }
      snapshot = checked.value;
    }
    applyServerEvent({ update: snapshot });
    const matches = takes(snapshot);
    if (matches === undefined) { error = nothing(snapshot.lastCheck); return error; }
    if (snapshot.approval !== approved) return null;
    const prepared = await act("update.prepare", { approval: approved }, "reserve the approved update");
    if (!prepared.ok) { error = prepared.message; return error; }
    if (prepared.value.state === "blocked") { error = prepared.value.message; return error; }
    if (prepared.value.state === "changed") {
      applyServerEvent({ update: prepared.value.status });
      if (takes(prepared.value.status) === undefined) error = nothing(prepared.value.status.lastCheck);
      return error;
    }
    reservation = prepared.value.reservation;
    if (!matches(prepared.value.target)) { error = "The approved update target changed. Check for updates again before installing."; return error; }
    const result = await start({ reservation, target: prepared.value.target });
    accepted = result.ok;
    error = result.ok ? null : result.message;
    return error;
  } catch (cause) {
    const instead = installed ? "Try Restart to update again." : "Run pnpm run app-update in the Gates Local folder instead.";
    error = `Couldn't start the update (${cause instanceof Error ? cause.message : String(cause)}). ${instead}`;
    return error;
  } finally {
    if (!accepted) {
      if (reservation !== undefined) await act("update.cancel", { reservation }, "release the update reservation");
      applyServerEvent({ updateInstalling: false, updateError: error });
    }
  }
}
