import type { UpdateStatus } from "@gates-local/contracts";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { checkForUpdates, readUpdateStatus, updateAndRestart } from "../lib/session/index.ts";
import { NA, type State, getState, useStore } from "../lib/store/store.ts";
import { useLoad } from "../lib/ui/kit/async.ts";
import { useDocumentEvent } from "../lib/ui/kit/events.ts";
import { useAfter } from "../lib/ui/kit/flash.ts";
import { useChange } from "../lib/ui/kit/popover.ts";
import { closeTip } from "../lib/ui/ui.tsx";
import { RESTART, ver } from "./update-state.ts";
import { updateWork, workLines } from "./update-work.ts";

const SETTLE_MS = 1000;

const UNSEEN = { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" } as const;
const BRIGHT = { color: "var(--foreground)" } as const;

interface Shown {
  readonly target: string;
  readonly lines: readonly string[];
}

interface Asked {
  readonly shown: Shown;
  readonly before: Shown;
  readonly approval: string;
  readonly turn: number;
}

const known = (s: State): UpdateStatus | undefined => (s.update === NA ? undefined : s.update);

function offered(status: UpdateStatus | undefined): { readonly target: string; readonly approval: string } | null {
  const check = status?.lastCheck;
  if (status?.approval === undefined || status.installing === true) return null;
  if (!(check?.state === "available" && check.targetCommit !== undefined) && !(check?.state === "newer" && check.restart === true)) return null;
  return { target: ver(check.target), approval: status.approval };
}

const look = (status: UpdateStatus | undefined, target: string): Shown => ({ target, lines: workLines(updateWork(status?.activity)) });

const added = (a: Asked): readonly string[] => a.shown.lines.filter((line) => !a.before.lines.includes(line));

function same(a: Shown, b: Shown): boolean {
  return a.target === b.target && a.lines.join("\n") === b.lines.join("\n");
}

function whatChanged(a: Asked): string {
  const moved = a.shown.target === a.before.target ? [] : [`now updates to ${a.shown.target}.`];
  const news = [...moved, ...added(a)];
  return news.length === 0 ? "What is running changed." : `Changed: ${news.join(" ")}`;
}

export interface AskPlace {
  readonly name: "sidebar.update" | "settings.updates";
  readonly covered: (s: State) => boolean;
  readonly inside?: string;
  readonly focusBack: () => void;
}

export interface UpdateAsk {
  readonly press: () => void;
  readonly close: () => void;
  readonly live: ReactNode;
  readonly panel: ReactNode;
}

export function useUpdateAsk({ name, covered, inside, focusBack }: AskPlace): UpdateAsk {
  const status = useStore(known);
  const under = useStore(covered);
  const [asked, setAsked] = useState<Asked | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const goButton = useRef<HTMLButtonElement>(null);
  const settled = useAfter(SETTLE_MS, asked === null || asked.turn === 0 ? null : asked.turn);
  const wait = asked !== null && asked.turn > 0 && !settled;
  const offer = offered(status);
  const close = () => setAsked(null);
  useChange(offer === null, (gone) => { if (gone) close(); });
  useChange(under, (now) => { if (now) close(); });
  useDocumentEvent("pointerdown", (e) => {
    if (!(e.target instanceof Element && inside !== undefined && e.target.closest(inside))) close();
  }, { capture: true, when: asked !== null && inside !== undefined });
  useDocumentEvent("keydown", (e) => {
    if (e.key !== "Escape" || getState().pop !== null) return;
    e.stopPropagation();
    if (document.getElementById("tip")?.classList.contains("open")) return closeTip();
    const within = document.activeElement?.closest(".cfm") != null;
    close();
    if (within) focusBack();
  }, { capture: true, when: asked !== null });

  const again = (a: Asked, now: { readonly target: string; readonly approval: string }): Asked => {
    const shown = look(known(getState()), now.target);
    if (same(shown, a.shown)) return { ...a, approval: now.approval };
    return { shown, before: a.shown, approval: now.approval, turn: a.turn + 1 };
  };
  const renew = (): Asked | null => {
    const now = offered(known(getState()));
    if (asked === null || now === null) return null;
    const next = again(asked, now);
    if (next.turn !== asked.turn && document.activeElement === goButton.current) cancel.current?.focus();
    setAsked(next);
    return next;
  };
  // oxlint-disable-next-line gates/effect-needs-reason -- a new approval arrives pushed from the server while the ask is open; renew() also moves focus off Go, which a render cannot do
  useEffect(() => { if (offer !== null && offer.approval !== asked?.approval) renew(); }, [offer?.approval]);

  const go = async (approval: string, shown: Shown) => {
    close();
    focusBack();
    await updateAndRestart(approval);
    const s = getState();
    const now = offered(known(s));
    if (s.updateInstalling || s.updateError !== null || now === null || now.approval === approval || covered(s)) return;
    setAsked(again({ shown, before: shown, approval, turn: 0 }, now));
  };
  const press = async () => {
    closeTip();
    if (asked !== null) return close();
    const read = await readUpdateStatus();
    const s = getState();
    const now = offered(known(s));
    if (now === null) return void checkForUpdates();
    const shown = look(known(s), now.target);
    if (read === null && known(s)?.activity?.length === 0) return void go(now.approval, shown);
    if (!covered(s)) setAsked({ shown, before: shown, approval: now.approval, turn: 0 });
  };
  const confirm = () => {
    const next = renew();
    if (next !== null && asked !== null && next.turn === asked.turn) void go(next.approval, next.shown);
  };
  return {
    press: () => void press(),
    close,
    // why: a screen reader hears a region only when it was on the page before its words
    live: <span role="status" style={UNSEEN}>{wait ? whatChanged(asked) : ""}</span>,
    panel: asked === null ? null : <Confirm name={name} asked={asked} wait={wait} cancel={cancel} goButton={goButton} onCancel={() => { close(); focusBack(); }} onGo={confirm} />,
  };
}

interface ConfirmProps {
  readonly name: AskPlace["name"];
  readonly asked: Asked;
  readonly wait: boolean;
  readonly cancel: { current: HTMLButtonElement | null };
  readonly goButton: { current: HTMLButtonElement | null };
  readonly onCancel: () => void;
  readonly onGo: () => void;
}

function Confirm({ name, asked, wait, cancel, goButton, onCancel, onGo }: ConfirmProps) {
  const [reads, setReads] = useState(0);
  const read = useLoad(`status#${reads}`, readUpdateStatus);
  // why: the ask opens from several places; Cancel takes the focus as it is drawn
  const cancelRef = useMemo(() => (el: HTMLButtonElement | null) => { cancel.current = el; el?.focus(); }, []);
  // why: the line and its button go while the list is read again; focus lands on Cancel, not the page
  const retry = () => { cancel.current?.focus(); setReads((n) => n + 1); };
  const { target, lines } = asked.shown;
  const fresh = wait ? added(asked) : [];
  return (
    <div className="cfm" role="group" aria-label="Confirm update">
      <b>Update to {target} and restart?</b>
      {lines.length === 0 ? null : (
        <ul>
          {lines.map((line) => (
            <li key={line} style={fresh.includes(line) ? BRIGHT : undefined}>
              {line}
            </li>
          ))}
        </ul>
      )}
      {typeof read === "string" ? (
        <p className="act-err">
          <span role="alert">{read}</span>{" "}
          <button type="button" className="btn ghost" data-testid={name === "sidebar.update" ? "sidebar.update.retry" : "settings.updates.retry"} onClick={retry}>
            Retry
          </button>
        </p>
      ) : null}
      <div className="ca">
        <button ref={cancelRef} type="button" className="btn ghost" data-testid={name === "sidebar.update" ? "sidebar.update.cancel" : "settings.updates.cancel"} onClick={onCancel}>
          Cancel
        </button>
        <button ref={goButton} type="button" className="btn primary" data-testid={name === "sidebar.update" ? "sidebar.update.go" : "settings.updates.go"} disabled={read !== null || wait} onClick={onGo}>
          {RESTART}
        </button>
      </div>
    </div>
  );
}
