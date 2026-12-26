import { useRef, useState } from "react";
import { Icon, type IconId } from "../lib/ui/icons.tsx";
import { canUpdateHere, checkForUpdates, dismissUpdateResult, downloadUpdate, openSettings } from "../lib/session/index.ts";
import { NA, overChat, useStore } from "../lib/store/store.ts";
import { esc } from "../lib/ui/ui.tsx";
import { useChange } from "../lib/ui/kit/popover.ts";
import { type ClickError, restartable, type UpdateClick, type UpdateIcon, outdated, updateIcon } from "./update-state.ts";
import { useUpdateAsk } from "./UpdateAsk.tsx";

export function Ring({ progress }: { progress: number | null }) {
  return (
    <svg className={`ring${progress === null ? " spin" : ""}`} viewBox="0 0 26 26" aria-hidden="true">
      <circle cx="13" cy="13" r="11" style={{ stroke: "var(--border-strong)" }} />
      <circle cx="13" cy="13" r="11" pathLength={100} strokeDasharray={progress === null ? "25 75" : `${Math.round(progress * 100)} 100`} transform="rotate(-90 13 13)" />
    </svg>
  );
}

export interface FootProps {
  readonly testId: `sidebar.foot.${string}`;
  readonly icon: IconId;
  readonly label: string;
  readonly tip: string;
  readonly tone?: "fg" | "red" | "green" | "on";
  readonly dot?: "amber" | "red" | "green" | null;
  readonly ring?: number | null | undefined;
  readonly spin?: boolean;
  readonly busy?: boolean;
  readonly cls?: string;
  readonly current?: boolean;
  readonly pressed?: boolean;
  readonly onClick: () => void;
}

export function FootButton({ testId, icon, label, tip, tone, dot = null, ring, spin = false, busy = false, cls, current = false, pressed, onClick }: FootProps) {
  const ringed = ring !== undefined;
  return (
    <button
      type="button"
      className={["ibtn", tone, cls].filter(Boolean).join(" ")}
      data-testid={testId}
      aria-label={label}
      data-tip={tip}
      aria-disabled={busy || undefined}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      onClick={busy ? undefined : onClick}
    >
      {ringed ? <Ring progress={ring} /> : null}
      <Icon id={icon} cls={ringed ? "s12" : spin ? "spin" : undefined} />
      {dot === null ? null : <span className={`fdot ${dot}`} />}
    </button>
  );
}

const LOOK: Record<UpdateIcon["state"], { icon: IconId; tone?: FootProps["tone"]; spin?: boolean }> = {
  idle: { icon: "refresh" },
  checking: { icon: "refresh", spin: true },
  available: { icon: "fetch", tone: "fg" },
  downloading: { icon: "fetch", tone: "fg" },
  ready: { icon: "up", tone: "green" },
  waiting: { icon: "up", tone: "fg" },
  updating: { icon: "spin", spin: true },
  failed: { icon: "alert", tone: "red" },
  external: { icon: "external", tone: "fg" },
};

// why: a new press replaces the last one, so an old error cannot stay up beside it
type Press = { readonly click: ClickError["click"]; readonly phase: "asking" } | (ClickError & { readonly phase: "failed" });

export function SidebarUpdate({ via }: { via: (then: () => void) => void }) {
  const status = useStore((s) => s.update);
  const checking = useStore((s) => s.updateChecking);
  const installing = useStore((s) => s.updateInstalling);
  const error = useStore((s) => s.updateError);
  const drawer = useStore((s) => s.drawer);
  const [press, setPress] = useState<Press | null>(null);
  const clickError = press?.phase === "failed" ? press : null;
  const downloading = press?.phase === "asking" && press.click === "download";
  const button = useRef<HTMLSpanElement>(null);
  const known = status === NA || status === undefined ? null : status;
  const desktop = canUpdateHere();
  const u = updateIcon({ status: known, desktop, checking, installing, error, clickError, downloading, canRestart: restartable(known, desktop) });
  const ask = useUpdateAsk({
    name: "sidebar.update",
    covered: (s) => overChat(s.view) || s.panel !== null,
    inside: ".sb-foot .cfm, .sb-foot .upd",
    focusBack: () => button.current?.querySelector("button")?.focus(),
  });
  useChange(drawer, (now) => { if (!now) ask.close(); });
  const lastCheck = known?.lastCheck;
  if (clickError !== null && outdated(clickError, lastCheck)) setPress(null);
  if (u === null) return null;
  const since = lastCheck?.checkedAt ?? null;
  const attempt = (kind: ClickError["click"], work: () => Promise<string | null>) => {
    setPress({ click: kind, phase: "asking" });
    void work().then((message) => setPress(message === null ? null : { click: kind, phase: "failed", message, since }));
  };
  const run: Record<UpdateClick, () => void> = {
    check: () => attempt("check", checkForUpdates),
    update: ask.press,
    restart: ask.press,
    download: () => attempt("download", downloadUpdate),
    page: () => {
      if (u.page !== undefined) window.open(u.page, "_blank", "noopener,noreferrer");
    },
    settings: () => via(() => openSettings("general")),
  };
  const look = LOOK[u.state];
  return (
    <>
      {ask.live}
      {ask.panel}
      <span ref={button} className="end">
        <FootButton
          testId="sidebar.foot.update"
          icon={look.icon}
          label={u.label}
          tip={esc(u.label)}
          {...(look.tone === undefined ? {} : { tone: look.tone })}
          dot={u.dot}
          {...(u.state === "downloading" ? { ring: u.progress ?? null } : {})}
          spin={look.spin === true}
          busy={u.busy}
          cls="upd"
          onClick={() => {
            if (u.click === null) return;
            if (u.dismiss === true && u.click !== "update" && u.click !== "restart") void dismissUpdateResult();
            run[u.click]();
          }}
        />
      </span>
    </>
  );
}
export { UpdateNote, UpdateNoteView } from "./UpdateNote.tsx";
