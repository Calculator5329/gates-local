import { getState, overChat } from "../store/store.ts";
import { afterCommit } from "./kit/focus.ts";

const SCREEN_ENTRY = "gl-screen";
const open = new Set<() => void>();
// why: a step back is answered later, so an entry wanted meanwhile is added after the answer
let leaving: { again: boolean } | null = null;

export const onScreenEntry = () => (history.state as { [SCREEN_ENTRY]?: boolean } | null)?.[SCREEN_ENTRY] === true;
export const spareScreenEntry = () => onScreenEntry() && !overChat(getState().view) && getState().panel === null;

export function enterScreen(): void {
  if (leaving !== null) leaving.again = true;
  else if (!onScreenEntry()) history.pushState({ [SCREEN_ENTRY]: true }, "");
}

export function exitScreen(): void {
  if (leaving !== null) leaving.again = false;
  else if (onScreenEntry()) {
    leaving = { again: false };
    history.back();
  }
}

export function closedByBack(close: () => void): () => void {
  open.add(close);
  enterScreen();
  return () => {
    open.delete(close);
    // why: what opens in the same commit keeps the entry, so the check waits for it
    afterCommit(() => { if (open.size === 0 && spareScreenEntry()) exitScreen(); });
  };
}

export function answersBack(): boolean {
  if (leaving !== null) {
    const { again } = leaving;
    leaving = null;
    if (again) enterScreen();
    return false;
  }
  if (onScreenEntry()) return false;
  for (const close of open) close();
  return true;
}
