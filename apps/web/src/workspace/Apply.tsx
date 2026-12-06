import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import type { ApplyItem, ApplyPlan } from "@gates-local/contracts";
import { call } from "../lib/session/index.ts";
import { folderDialog } from "../lib/session/platform.ts";
import { useStore } from "../lib/store/store.ts";
import { Dialog, DialogHead } from "../lib/ui/Panel.tsx";
import { Icon } from "../lib/ui/icons.tsx";
import { PathText } from "../lib/ui/settings-controls.tsx";
import { fileSize } from "../lib/words/format.ts";
import "./apply.css";

type Stage =
  | { readonly kind: "typing"; readonly err?: string }
  | { readonly kind: "list"; readonly plan: ApplyPlan; readonly busy: boolean; readonly err?: string }
  | { readonly kind: "done"; readonly written: number; readonly target: string; readonly kept: readonly { readonly path: string; readonly why: string }[] };

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
const TAG: Record<ApplyItem["change"], string> = { new: "New", changed: "Changed", skipped: "Skipped" };

// why: the button shows only once the model made a file, and never where Apply is denied
export function ApplyButton({ threadId }: { threadId: string }) {
  const made = useStore((s) => (s.messages[threadId] ?? []).some((m) => m.tools?.some((t) => t.file !== undefined && t.state === "done") === true));
  const allowed = useStore((s) => s.unavailable["workspace.apply"] !== true);
  const [stage, setStage] = useState<Stage | null>(null);
  const close = useCallback(() => setStage(null), []);
  const list = useCallback(async (target: string) => {
    try { setStage({ kind: "list", plan: await call("workspace.plan", { threadId, target }), busy: false }); } catch (e) { setStage({ kind: "typing", err: said(e) }); }
  }, [threadId]);
  const pick = useCallback(async () => {
    const dialog = folderDialog();
    if (dialog === undefined) { setStage({ kind: "typing" }); return; }
    const target = await dialog();
    if (target !== null) await list(target);
  }, [list]);
  if (!made || !allowed) return null;
  return (
    <>
      <button type="button" className="ibtn hb" data-testid="workspace.apply.open" aria-label="Apply files to a folder" data-tip="Apply to a folder" onClick={() => void pick()}>
        <Icon id="folder" cls="s18" />
      </button>
      {stage === null ? null : createPortal(<ApplyDialog threadId={threadId} stage={stage} setStage={setStage} list={list} pick={pick} onClose={close} />, document.body)}
    </>
  );
}

interface DialogProps {
  readonly threadId: string;
  readonly stage: Stage;
  readonly setStage: (stage: Stage) => void;
  readonly list: (target: string) => Promise<void>;
  readonly pick: () => Promise<void>;
  readonly onClose: () => void;
}

function ApplyDialog({ threadId, stage, setStage, list, pick, onClose }: DialogProps) {
  const escape = useCallback((el: HTMLElement | null) => {
    if (el === null) return undefined;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  const apply = async (plan: ApplyPlan) => {
    setStage({ kind: "list", plan, busy: true });
    try {
      const done = await call("workspace.apply", { threadId, target: plan.target, token: plan.token });
      setStage({ kind: "done", written: done.written, target: done.target, kept: done.kept });
    } catch (e) { setStage({ kind: "list", plan, busy: false, err: said(e) }); }
  };
  return (
    <Dialog label="Apply to a folder" onClose={onClose}>
      <DialogHead title="Apply to a folder" onClose={onClose} />
      <div ref={escape} className="dlg-body ap" data-testid="workspace.apply.body">
        {stage.kind === "typing" ? <TypedFolder err={stage.err} list={list} />
          : stage.kind === "done" ? <Done written={stage.written} target={stage.target} kept={stage.kept} onClose={onClose} />
          : <List stage={stage} again={() => void list(stage.plan.target)} change={() => void pick()} apply={() => void apply(stage.plan)} onClose={onClose} />}
      </div>
    </Dialog>
  );
}

// why: the browser-only build has no folder dialog, so it takes a typed path
function TypedFolder({ err, list }: { err: string | undefined; list: (target: string) => Promise<void> }) {
  const [typed, setTyped] = useState("");
  return (
    <form className="ap-pick" onSubmit={(e) => { e.preventDefault(); if (typed.trim() !== "") void list(typed.trim()); }}>
      <label className="ap-label" htmlFor="ap-path">Folder to copy into, by its full path or from ~/</label>
      <div className="ap-row">
        <input id="ap-path" className="inp ap-in" data-testid="workspace.apply.path" autoFocus spellCheck={false} placeholder="/home/you/project" value={typed} onChange={(e) => setTyped(e.currentTarget.value)} />
        <button type="submit" className="btn outline" data-testid="workspace.apply.list" disabled={typed.trim() === ""}>List files</button>
      </div>
      {err === undefined ? null : <p className="ap-err" role="alert">{err}</p>}
    </form>
  );
}

function List({ stage, again, change, apply, onClose }: { stage: Extract<Stage, { kind: "list" }>; again: () => void; change: () => void; apply: () => void; onClose: () => void }) {
  const { plan, busy, err } = stage;
  const writes = plan.items.filter((i) => i.change !== "skipped");
  const skipped = plan.items.length - writes.length;
  const added = writes.filter((i) => i.change === "new").length;
  const counts = [
    ...(added > 0 ? [`${added} new`] : []),
    ...(writes.length > added ? [`${writes.length - added} changed`] : []),
    ...(skipped > 0 ? [`${skipped} skipped`] : []),
    ...(plan.unchanged > 0 ? [`${plan.unchanged} already the same`] : []),
  ];
  const sum = writes.length > 0 ? `${counts.join(" · ")}. Nothing in the folder is deleted.`
    : skipped > 0 ? `${counts.join(" · ")}. Nothing to write.`
    : plan.unchanged === 1 ? "The file is already the same."
    : plan.unchanged > 1 ? `All ${plan.unchanged} files are already the same.`
    : "Nothing to write.";
  const stale = err !== undefined && /changed since you looked/.test(err);
  return (
    <>
      <div className="ap-where">
        <PathText path={plan.target} />
        {folderDialog() === undefined ? null : <button type="button" className="btn ghost" data-testid="workspace.apply.change" disabled={busy} onClick={change}>Change folder</button>}
      </div>
      <p className="ap-sum">{sum}</p>
      {plan.items.length === 0 ? null : (
        <ul className="ap-list" data-testid="workspace.apply.items">
          {[...writes, ...plan.items.filter((i) => i.change === "skipped")].map((item) => <Row key={item.path} item={item} />)}
        </ul>
      )}
      {err === undefined ? null : <p className="ap-err" role="alert">{err}</p>}
      <div className="ap-act">
        {stale
          ? <button type="button" className="btn primary" data-testid="workspace.apply.again" onClick={again}>List again</button>
          : writes.length === 0
            ? <DoneButton onClose={onClose} />
            : <button type="button" className="btn primary" data-testid="workspace.apply.confirm" disabled={busy} onClick={apply}>{busy ? "Applying…" : `Apply ${files(writes.length)}`}</button>}
        {writes.length === 0 && !stale ? null : <button type="button" className="btn outline" data-testid="workspace.apply.cancel" disabled={busy} onClick={onClose}>Cancel</button>}
      </div>
    </>
  );
}

function Row({ item }: { item: ApplyItem }) {
  const head = (
    <>
      <span className={`ap-tag ${item.change}`}>{TAG[item.change]}</span>
      <span className="ap-path mono">{item.path}</span>
      <span className="ap-note">
        {item.change === "skipped" ? item.why : fileSize(item.bytes)}
        {item.runDropped ? " · written without run permission" : ""}
      </span>
    </>
  );
  return (
    <li className="ap-item" data-testid="workspace.apply.item" data-change={item.change}>
      {item.diff === undefined ? <div className="ap-head">{head}</div> : (
        <details>
          <summary className="ap-head">{head}<Icon id="down" cls="s14 ap-chev" /></summary>
          <pre className="ap-diff mono">{item.diff.split("\n").map((line, i) => <span key={i} className={line.startsWith("@@") ? "h" : line[0] === "+" ? "a" : line[0] === "-" ? "d" : undefined}>{line}{"\n"}</span>)}</pre>
        </details>
      )}
    </li>
  );
}

function Done({ written, target, kept, onClose }: { written: number; target: string; kept: readonly { readonly path: string; readonly why: string }[]; onClose: () => void }) {
  return (
    <>
      <p className="ap-sum" role="status" data-testid="workspace.apply.done">Wrote {files(written)} to <PathText path={target} /></p>
      {kept.length === 0 ? null : (
        <ul className="ap-list" data-testid="workspace.apply.kept">
          {kept.map((file) => (
            <li key={file.path} className="ap-item"><div className="ap-head">
              <span className="ap-tag skipped">Kept</span>
              <span className="ap-path mono">{file.path}</span>
              <span className="ap-note">{file.why}</span>
            </div></li>
          ))}
        </ul>
      )}
      <div className="ap-act">
        <DoneButton onClose={onClose} />
      </div>
    </>
  );
}

const DoneButton = ({ onClose }: { onClose: () => void }) => (
  <button type="button" className="btn primary" data-testid="workspace.apply.close" autoFocus onClick={onClose}>Done</button>
);
