import { pull, setContext, updateSettings } from "../lib/session/index.ts";
import { getState } from "../lib/store/store.ts";
import { runsAt } from "./first-offer.ts";

export function fitFirstModel(name: string): void {
  const s = getState();
  const size = runsAt(s, name);
  if (size === undefined || size === s.numCtx) return;
  // why: a chat at the usual context would be refused here, today and at every start after
  setContext(size);
  void updateSettings({ defaultNumCtx: size });
}

export function downloadFirst(name: string): void {
  fitFirstModel(name);
  void pull(name);
}
