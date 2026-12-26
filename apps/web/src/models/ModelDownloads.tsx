import { type ReactNode, useRef, useState } from "react";
import type { CatalogEntry, FitReport, ModelEstimate, PullProgress } from "@gates-local/contracts";
import { suggestedOf } from "../picker/picker-models.ts";
import { etaText, gb, noGpu, verdictOf } from "../lib/words/format.ts";
import { Icon } from "../lib/ui/icons.tsx";
import { MakerMark } from "./MakerMark.tsx";
import { MemoryMark } from "./MemoryMark.tsx";
import { answers, rowOf } from "../fit/fit-table.ts";
import { labelOf, nameOf, pullName, shortTag, sizeText, splitTail } from "./models-rules.ts";
import { awaitingInstall, modelKey as downloadKey, pendingDownload } from "./pick.ts";
import { measureOf } from "../measure/measures.ts";
import { type ActionResult, cancelPull, estimateModel, pull } from "../lib/session/index.ts";
import { PathText } from "../lib/ui/settings-controls.tsx";
import { Grp, Row, useAct, useOutside, walk } from "../lib/ui/settings-ui.tsx";
import { NA, type State, getState, setState, useStore } from "../lib/store/store.ts";
import { Skel, closeTip } from "../lib/ui/ui.tsx";
import { useAfter } from "../lib/ui/kit/flash.ts";
import { requestFocus } from "../lib/ui/kit/focus.ts";
import { useChange } from "../lib/ui/kit/popover.ts";

function Progress({ p, name }: { p: PullProgress; name: string }) {
  const pct = p.totalBytes ? Math.round((p.completedBytes / p.totalBytes) * 100) : 0;
  return (
    <div className="prog" role="progressbar" aria-label={`${name} download`} aria-valuenow={pct}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

const catalogOf = (s: State) => (s.catalog === NA ? undefined : s.catalog);

export const canCancelPull = (s: State): boolean => s.unavailable["models.cancelPull"] !== true;

export function usePendingDownloads() {
  const pulls = useStore((s) => s.pulls);
  const models = useStore((s) => s.models);
  return Object.values(pulls).filter(p => p.state === "done" ? pendingDownload(p, models) : awaitingInstall(p));
}

function RowName({ tag }: { tag: string }) {
  const n = nameOf(tag, useStore(catalogOf));
  if (n.id === undefined) return <span className="mp-nmn">{n.text}</span>;
  const [head, tail] = splitTail(n.text);
  return <span className="mp-tag"><span className="mp-h">{head}</span>{tail ? <span className="mp-t">{tail}</span> : null}</span>;
}

export function DownloadingRow({ p }: { p: PullProgress }) {
  const catalog = useStore(catalogOf);
  const n = nameOf(p.name, catalog);
  const bytes = p.totalBytes ?? catalog?.find((c) => c.name === p.name)?.downloadBytes;
  const size = bytes === undefined ? "Size pending" : sizeText(bytes);
  const state = p.state === "done" ? "Finishing download" : "Downloading";
  const [err, run] = useAct();
  const canCancel = useStore(canCancelPull);
  const detail = <span className="prog-l dl-status"><span role={err ? "alert" : undefined} className={err ? "dl-error" : undefined}>{err ?? p.message ?? etaText(p)}</span></span>;
  return (
    <div className="mp-row mp-dling" data-pull={p.name}>
      <div className="mp-nm">
        <div className="mp-l1">
          <MakerMark tag={p.name} />
          <RowName tag={p.name} />
        </div>
        {n.purpose ? <div className="mp-p">{detail}</div> : n.id === undefined ? null : <div className="mp-p"><PathText path={n.id} shown={shortTag(n.id)} /></div>}
        <div className="mp-meta">
          <span>{size}</span><span aria-hidden="true">·</span>{n.purpose ? <span>{state}</span> : detail}
        </div>
      </div>
      <span className="mp-sz">{size}</span>
      <span className="mp-fitc"><span className="mp-fit none">{n.purpose ? state : detail}</span></span>
      <div className="mp-acts">
        {canCancel ? (
          <button
            type="button"
            className="mp-kebab"
            data-testid="models.downloading.cancel"
            aria-label="Cancel download"
            data-tip="Cancel download"
            disabled={p.state === "done"}
            onClick={() => {
              closeTip();
              void run(cancelPull(p.name));
            }}
          >
            <Icon id="x" />
          </button>
        ) : null}
      </div>
      <Progress p={p} name={n.text} />
    </div>
  );
}

interface DownloadActions {
  start(name: string): Promise<boolean>;
  error(name: string): ActionResult;
  dismiss?(name: string): void;
}

function Dismiss({ name, onDismiss }: { name: string; onDismiss: () => void }) {
  const can = useStore(canCancelPull);
  if (!can) return null;
  return (
    <button type="button" className="mp-kebab" data-testid="models.failed.dismiss" aria-label={`Dismiss the failed download of ${name}`} data-tip="Dismiss" onClick={() => { closeTip(); onDismiss(); }}>
      <Icon id="x" />
    </button>
  );
}

function FailedRow({ p, onRetry, onDismiss }: { p: PullProgress; onRetry: (() => void) | undefined; onDismiss: () => void }) {
  const name = nameOf(p.name, useStore(catalogOf)).text;
  return (
    <div className="mp-row" data-failed={p.name} aria-label={name}>
      <div className="mp-nm">
        <div className="mp-l1">
          <MakerMark tag={p.name} />
          <RowName tag={p.name} />
        </div>
        <div role="alert" className="act-err dl-error">{p.message ?? "The download failed."}</div>
      </div>
      <span className="mp-sz" />
      <span className="mp-fitc" />
      <span className="mp-get-a">
        {onRetry === undefined ? null : (
          <button type="button" className="btn outline mp-mbtn" data-testid="models.failed.retry" aria-label={`Download ${name} again`} onClick={onRetry}>
            <Icon id="download" cls="s14" />
            <span className="mp-get-w">Retry</span>
          </button>
        )}
        <Dismiss name={name} onDismiss={onDismiss} />
      </span>
    </div>
  );
}

// why: also drawn alone where nothing can be downloaded (the phone), so the reason is still said
export function FailedDownloads({ failures, onRetry, onDismiss = (name) => void cancelPull(name) }: {
  failures: readonly PullProgress[];
  onRetry?: (name: string) => void;
  onDismiss?: (name: string) => void;
}) {
  if (failures.length === 0) return null;
  return (
    <div className="mp-card mp-typed" data-testid="models.list.failed">
      {failures.map((p) => <FailedRow key={p.name} p={p} onRetry={onRetry && (() => onRetry(p.name))} onDismiss={() => onDismiss(p.name)} />)}
    </div>
  );
}

function replaced(s: Pick<State, "models" | "catalog">, p: State["pulls"][string]): boolean {
  const current = installation(s, downloadKey(p.name));
  return current !== undefined && (current === true || current.digest !== p.updateOf);
}

export const failedPulls = (s: Pick<State, "pulls" | "models" | "catalog">): PullProgress[] =>
  Object.values(s.pulls).filter(p => p.state === "error" && !replaced(s, p));

// external: Ollama's pull progress has no total until it knows a layer's size
const pctOf = (p: PullProgress) => (p.totalBytes ? Math.min(100, Math.round((p.completedBytes / p.totalBytes) * 100)) : 0);

export function DlButton({ size, label, p, installed = false, disabled = false, onStart, onCancel, side }: {
  size: string | undefined;
  label: string;
  p?: PullProgress | undefined;
  installed?: boolean;
  disabled?: boolean;
  onStart?: () => void;
  onCancel?: (() => void) | undefined;
  side?: ReactNode;
}) {
  const pct = p ? pctOf(p) : 0;
  const finishing = p !== undefined && (p.state === "done" || p.state === "verifying" || (p.totalBytes !== undefined && p.completedBytes >= p.totalBytes));
  return (
    <div className="dl-a">
      {installed ? (
        <span className="dl-btn dl-done">Installed</span>
      ) : p ? (
        <span className="dl-btn dl-run" role="progressbar" aria-label={`${label} download`} data-tip="Download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <i style={{ width: `${finishing ? 100 : pct}%` }} />
          <span>{finishing ? "Finishing" : p.totalBytes ? `${pct}%` : "Starting"}</span>
        </span>
      ) : (
        <button type="button" className="dl-btn" data-testid="models.download.start" aria-label={size === undefined ? "Download" : `Download ${size}`} disabled={disabled} onClick={onStart}>
          {size === undefined ? "Download" : `Download ${size}`}
        </button>
      )}
      {p && onCancel && !installed ? (
        <button
          type="button"
          className="dl-x"
          data-testid="models.download.cancel"
          aria-label="Cancel download"
          data-tip="Cancel download"
          disabled={p.state === "done"}
          onClick={() => {
            closeTip();
            onCancel();
          }}
        >
          <Icon id="x" />
        </button>
      ) : side !== undefined && !p ? (
        <span className="dl-side">{side}</span>
      ) : (
        <span className="dl-x off" aria-hidden="true" />
      )}
    </div>
  );
}

// why: an installed row's grid, so the row keeps its height when it downloads and installs
function OfferedRow({ c, report, actions }: { c: CatalogEntry; report: FitReport | undefined; actions: DownloadActions }) {
  const v = report ? verdictOf(report) : undefined;
  const err = actions.error(c.name);
  const name = labelOf(c);
  const size = sizeText(c.downloadBytes);
  const fit = report && v ? <span className="mp-fit"><MemoryMark report={report} words={v.mark} /></span> : <span className="mp-fit none" aria-hidden="true" />;
  return (
    <div className="mp-row" data-cat={c.name} data-verdict={report?.verdict} aria-label={name}>
      <div className="mp-nm">
        <div className="mp-l1">
          <MakerMark tag={c.name} />
          <span className="mp-nmn">{name}</span>
        </div>
        {err ? <div role="alert" className="act-err dl-error">{err}</div> : <div className="mp-p dl-status">{c.purpose}</div>}
        <div className="mp-meta">
          <span>{size}</span>
          <span aria-hidden="true">·</span>
          {fit}
        </div>
      </div>
      <span className="mp-sz">{size}</span>
      <span className="mp-fitc">{fit}</span>
      <span className="mp-get-a">
        <button type="button" className="btn outline mp-mbtn" data-testid="models.offered.download" aria-label={`Download ${name}, ${size}`} onClick={() => void actions.start(c.name)}>
          <Icon id="download" cls="s14" />
          <span className="mp-get-w">{err ? "Retry" : "Download"}</span>
        </button>
        {err && actions.dismiss ? <Dismiss name={name} onDismiss={() => actions.dismiss?.(c.name)} /> : null}
      </span>
    </div>
  );
}

function BigRow({ c, report }: { c: CatalogEntry; report: FitReport }) {
  const name = labelOf(c);
  const size = sizeText(c.downloadBytes);
  const fit = <span className="mp-fit"><MemoryMark report={report} words={verdictOf(report).mark} /></span>;
  return (
    <div className="mp-row mp-toobig" data-cat={c.name} data-verdict={report.verdict} aria-label={name}>
      <div className="mp-nm">
        <div className="mp-l1">
          <MakerMark tag={c.name} />
          <span className="mp-nmn">{name}</span>
        </div>
        <div className="mp-p">{c.purpose}</div>
        <div className="mp-meta">
          <span>{size}</span>
          <span aria-hidden="true">·</span>
          {fit}
        </div>
      </div>
      <span className="mp-sz">{size}</span>
      <span className="mp-fitc">{fit}</span>
    </div>
  );
}

type Typed = { key: string; numCtx: number; estimate: ModelEstimate | undefined };

export function CustomPull({ actions, numCtx, onName }: { actions: DownloadActions; numCtx: number; onName?: (tag: string) => void }) {
  const [name, setName] = useState("");
  const [typed, setTyped] = useState<Typed>();
  const [menu, setMenu] = useState(false);
  const cpu = useStore((s) => noGpu(s.gpu));
  const typedExample = useStore((s) => suggestedOf(s)?.typedExample);
  const box = useRef<HTMLDivElement>(null);
  useOutside(box, menu, () => setMenu(false));
  const closeMenu = () => {
    setMenu(false);
    box.current?.querySelector<HTMLElement>(".dl-x")?.focus();
  };
  const tag = pullName(name);
  const key = downloadKey(tag);
  const answer = typed?.key === key && typed.numCtx === numCtx && tag !== "" ? typed.estimate : undefined;
  const v = answer?.fit ? verdictOf(answer.fit) : undefined;
  const big = v?.k === "no";
  const lookUp = async (): Promise<ModelEstimate | undefined> => {
    const estimate = await estimateModel(tag, numCtx);
    setTyped({ key, numCtx, estimate });
    return estimate;
  };
  const [sent, setSent] = useState<string>();
  // why: a download the server fails after taking it gives the name back, its reason under the box
  if (sent !== undefined && actions.error(pullName(sent)) !== null) {
    setSent(undefined);
    if (name === "") setName(sent);
  }
  const start = () => {
    setMenu(false);
    void actions.start(tag).then(ok => {
      if (!ok) return;
      setName(current => current === name ? "" : current);
      setSent(name);
    });
  };
  const download = async () => {
    if (tag === "") return;
    const a = answer ?? await lookUp();
    if (a?.found === "no" || (a?.fit !== undefined && verdictOf(a.fit).k === "no")) return;
    start();
  };
  const said = tag === "" || answer === undefined ? undefined
    : answer.found === "no" ? "Not in the Ollama library. Check the name."
    : answer.found === "unknown" ? "Couldn't read this model's size, so it is not checked."
    : big ? `${v.mark} · needs ${gb(v.need)}`
    : v?.k === "spill" && !cpu ? v.word
    : undefined;
  return (
    <Row
      err={actions.error(tag)}
      label={null}
      desc={
        said === undefined ? (
          <a className="link" data-testid="models.custom.library-link" href="https://ollama.com/library" target="_blank" rel="noreferrer noopener" aria-label="Browse the Ollama library at ollama.com/library (opens your browser)">
            Browse the Ollama library ↗
          </a>
        ) : (
          <span className={big || answer?.found === "no" ? "dl-typed no" : "dl-typed"} role="status">{said}</span>
        )
      }
    >
      <input className="inp" placeholder={typedExample === undefined ? "Model name" : `Model name, e.g. ${typedExample}`} aria-label="Model name" data-testid="models.custom.name" value={name} onChange={(e) => { setName(e.target.value); onName?.(pullName(e.target.value)); }}
        onKeyDown={(e) => { if (e.key === "Enter" && tag !== "") { e.preventDefault(); void lookUp(); } }} />
      <div className="dl-typed-a" ref={box} data-testid="models.custom.actions" onKeyDown={(e) => menu && walk(e, box.current, "[role=menuitem]", closeMenu)}>
        <DlButton
          size={answer?.downloadBytes === undefined ? undefined : gb(answer.downloadBytes)}
          label={tag}
          disabled={tag === "" || big || answer?.found === "no"}
          onStart={() => void download()}
          side={big ? (
            <button type="button" className={`dl-x${menu ? " on" : ""}`} data-testid="models.custom.more" aria-label={`More for ${tag}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => {
              // why: focus goes in when the menu opens, not each time a new lookup draws it again
              if (!menu) requestFocus(() => box.current?.querySelector<HTMLElement>("[role=menuitem]"));
              setMenu(!menu);
            }}>
              <Icon id="more" />
            </button>
          ) : undefined}
        />
        {big && menu ? (
          <div className="mp-menu dl-menu" role="menu" aria-label={tag}>
            <button type="button" role="menuitem" className="mp-mi" data-testid="models.custom.download-anyway" onClick={start}>
              <Icon id="download" />
              Download anyway
              <span className="mp-k">{answer?.downloadBytes === undefined ? "" : gb(answer.downloadBytes)}</span>
            </button>
          </div>
        ) : null}
      </div>
    </Row>
  );
}

const installation = (s: Pick<State, "models" | "catalog">, key: string) => (s.models ?? []).find(m => downloadKey(m.name) === key) ??
  (s.catalog !== NA && s.catalog?.some(c => c.installed && downloadKey(c.name) === key) ? true : undefined);

function GroupsPlaceholder({ rows, first, head }: { rows: number; first: number; head: ReactNode }) {
  const sizes = [first, rows - first].filter(n => n > 0);
  return (
    <div className="grp-skel" aria-busy="true">
      <div data-skel="" aria-hidden="true">
        {sizes.map((n, g) => (
          <div className="grp" key={g}>
            <div className="grp-h"><div><div className="grp-t"><Skel w={g === 0 ? "7em" : "8em"} /></div></div></div>
            <div className="mp-card">
              {g === 0 ? head : null}
              {Array.from({ length: n }, (_, i) => (
                <div className="mp-row" key={i}>
                  <div className="mp-nm">
                    <div className="mp-l1"><span className="maker-mark" /><Skel w="8em" /></div>
                    <div className="mp-p"><Skel w="12em" /></div>
                    <div className="mp-meta"><Skel w="9em" /></div>
                  </div>
                  <span className="mp-sz" />
                  <span className="mp-fitc" />
                  <span className="mp-get-a"><span className="btn outline mp-mbtn" /></span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export const othersOf = (s: Pick<State, "fitTable">) => (s.fitTable?.memory.kind === "gpu" ? s.fitTable.memory.others : undefined);

export function othersLine(others: { programs: readonly string[]; bytes: number }): string {
  const [first, second] = others.programs;
  const who = first === undefined ? "Other programs" : others.programs.length === 1 ? first : others.programs.length === 2 ? `${first} and ${second}` : `${first} and ${others.programs.length - 1} other programs`;
  return `${who} ${others.programs.length === 1 ? "is" : "are"} using ${gb(others.bytes)} of GPU memory right now.`;
}

// why: a ref callback, so a page opened to add a model shows this list once
const broughtIntoView = (el: HTMLDivElement | null) => {
  if (el === null || !getState().addPage) return;
  el.scrollIntoView({ block: "start" });
  setState({ addPage: false });
};

export function Catalog({ hidden, live, head, others: sayOthers, filter, typed, shownAbove }: {
  hidden: readonly string[];
  live: (name: string) => ReactNode | undefined;
  head: boolean;
  others: boolean;
  filter: string;
  typed: ReactNode;
  shownAbove: number;
}) {
  const measureShown = useStore((s) => s.measures !== NA && s.unavailable["models.measure"] !== true);
  const [attempts, setAttempts] = useState<Record<string, { error: ActionResult | undefined; pulls: State["pulls"]; installed: ReturnType<typeof installation>; start: boolean }>>({});
  const run = async (name: string, action: Promise<ActionResult>, start = false) => {
    const key = downloadKey(name), snapshot = getState();
    const attempt: (typeof attempts)[string] = { error: undefined, pulls: snapshot.pulls, installed: installation(snapshot, key), start };
    setAttempts(s => ({ ...s, [key]: attempt }));
    const error = await action;
    setAttempts(s => s[key] === attempt ? { ...s, [key]: { ...attempt, error, pulls: getState().pulls } } : s);
    return error === null;
  };
  const [boxed, setBoxed] = useState("");
  const catalog = useStore((s) => s.catalog);
  const models = useStore(s => s.models), pulls = useStore(s => s.pulls);
  const numCtx = useStore((s) => s.numCtx);
  const table = useStore((s) => s.fitTable);
  const above = new Set(hidden);
  const list = (catalog === NA || catalog === undefined ? [] : catalog).filter(c => !above.has(downloadKey(c.name)));
  const retired = (key: string, attempt: (typeof attempts)[string]) => {
    if (attempt.error === undefined) return false;
    const s = getState(), now = installation(s, key), before = attempt.installed;
    return (now !== undefined && (before === undefined || (now !== true && before !== true && (now.digest !== before.digest || now.modifiedAt !== before.modifiedAt)))) ||
      (attempt.start && Object.entries(s.pulls).some(([name, p]) => downloadKey(name) === key && attempt.pulls[name] !== p &&
        (p.state === "downloading" || p.state === "verifying" || p.state === "done")));
  };
  // why: an attempt retires on pushed installs and progress; the push handlers are lib/session's
  const retire = () => setAttempts(previous => {
    const next = Object.fromEntries(Object.entries(previous).filter(([key, attempt]) => !retired(key, attempt)));
    return Object.keys(next).length === Object.keys(previous).length ? previous : next;
  });
  useChange(models, retire);
  useChange(pulls, retire);
  useChange(catalog, retire);
  const actions: DownloadActions = {
    start: name => {
      const tag = list.find(c => downloadKey(c.name) === downloadKey(name))?.name ?? name.trim();
      return run(tag, pull(tag), true);
    },
    error: name => {
      const key = downloadKey(name), attempt = attempts[key];
      const tried = attempt !== undefined && !retired(key, attempt);
      if (tried && attempt.error) return attempt.error;
      const failed = Object.values(pulls).find((p) => p.state === "error" && downloadKey(p.name) === key);
      // why: a failed retry of a model that is here is said; an old failure is over once it is here
      if (failed === undefined || (!tried && replaced(getState(), failed))) return null;
      return failed.message ?? "The download failed.";
    },
    dismiss: name => {
      const key = downloadKey(name);
      setAttempts(({ [key]: _gone, ...rest }) => rest);
      for (const p of Object.values(pulls)) if (p.state === "error" && downloadKey(p.name) === key) void cancelPull(p.name);
    },
  };
  const report = (c: CatalogEntry) => rowOf({ fitTable: table, models, numCtx }, c.name);
  const answer = (c: CatalogEntry): FitReport | "none" | undefined => !answers(table) ? undefined : report(c) ?? "none";
  const verdict = (c: CatalogEntry) => { const a = answer(c); return a === "none" ? undefined : a?.verdict; };
  const runs = (c: CatalogEntry) => verdict(c) === "fits" || verdict(c) === "spills";
  const group = () => {
    const rec = list.filter(c => c.recommended && runs(c)).toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    const more = list.filter(c => !rec.includes(c));
    return { context: numCtx, recommended: rec.map(c => c.name), other: more.map(c => c.name) };
  };
  const [savedGroups, setGroups] = useState<ReturnType<typeof group>>();
  const settled = list.every(c => answer(c) !== undefined);
  // why: design.md: rows group once every answer is in or a second has passed, per context size
  const waited = useAfter(1000, settled || list.length === 0 ? null : numCtx);
  const saved = savedGroups?.context === numCtx ? savedGroups : group();
  const fresh = saved !== savedGroups;
  const holding = fresh && list.length > 0 && !settled && !waited;
  const entries = new Map(list.map(c => [c.name, c]));
  const refuses = (c: CatalogEntry) => verdict(c) === "refuse";
  const refused = saved.recommended.filter(name => { const c = entries.get(name); return c !== undefined && refuses(c); });
  const groups = refused.length === 0 ? saved : { ...saved, recommended: saved.recommended.filter(n => !refused.includes(n)), other: [...refused, ...saved.other] };
  if (list.length > 0 && !holding && (fresh || groups !== saved)) setGroups(groups);
  const rows = (names: string[]) => names.flatMap(name => {
    const entry = entries.get(name);
    return entry && !refuses(entry) ? [entry] : [];
  });
  const known = new Set([...groups.recommended, ...groups.other]);
  const rec = rows(groups.recommended);
  const [slot, setSlot] = useState<number>();
  const drewTwo = holding && list.some(c => c.recommended) && list.some(c => !c.recommended);
  if ((drewTwo || (!holding && rec.length > 0)) && slot !== numCtx) setSlot(numCtx);
  const keep = !holding && rec.length === 0 && slot === numCtx;
  const more = [...rows(groups.other), ...list.filter(c => !known.has(c.name) && !refuses(c))];
  const offered = new Set([...rec, ...more].map(c => downloadKey(c.name)));
  const failures = catalog === undefined ? [] : failedPulls({ pulls, models, catalog }).filter(p => !offered.has(downloadKey(p.name)) && downloadKey(p.name) !== boxed);
  const big = holding ? [] : list.filter(refuses);
  const others = sayOthers && table?.memory.kind === "gpu" ? table.memory.others : undefined;
  const q = filter.toLowerCase();
  const failedShown = failures.filter((p) => p.name.toLowerCase().includes(q));
  const matches = (c: CatalogEntry) => q === "" || labelOf(c).toLowerCase().includes(q) || c.name.toLowerCase().includes(q);
  const recShown = rec.filter(matches), moreShown = more.filter(matches), bigShown = big.filter(matches);
  const card = measureShown ? "mp-card ms" : "mp-card";
  const th = head ? <TableHeadRow measureShown={measureShown} /> : null;
  const row = (c: CatalogEntry) => live(c.name) ?? <OfferedRow key={c.name} c={c} report={report(c)} actions={actions} />;
  const section = (title: string, shown: CatalogEntry[], first: boolean) => (
    <div className="grp">
      <div className="grp-h"><div><div className="grp-t">{title}</div></div></div>
      <div className={card}>
        {first ? th : null}
        {shown.map(row)}
      </div>
    </div>
  );
  return (
    <div ref={broughtIntoView}>
      {catalog === NA ? (
        <p className="na">The model list is not available in this build. You can still type a model name below.</p>
      ) : null}
      {holding ? <GroupsPlaceholder rows={list.length} first={list.filter(c => c.recommended).length} head={th} /> : null}
      {keep && q === "" ? (
        <div className="grp grp-keep" aria-hidden="true"><div className="grp-h"><div><div className="grp-t">{" "}</div></div></div></div>
      ) : null}
      {!holding && recShown.length > 0 ? section("Recommended", recShown, true) : null}
      {!holding && moreShown.length > 0 ? section("Also available", moreShown, recShown.length === 0) : null}
      {q !== "" && !holding && shownAbove + recShown.length + moreShown.length + bigShown.length + failedShown.length === 0 ? <p className="mp-quiet">No model matches “{filter}”.</p> : null}
      {others && list.length > 0 ? <p className="na dl-others">{othersLine(others)}</p> : null}
      <Grp title="Something else"><CustomPull actions={actions} numCtx={numCtx} onName={(tag) => setBoxed(downloadKey(tag))} /></Grp>
      {typed}
      <FailedDownloads failures={failedShown} onRetry={(name) => void actions.start(name)} onDismiss={actions.dismiss} />
      {bigShown.length > 0 ? (
        <details className="grp dl-bigs">
          <summary className="grp-h" data-testid="models.download.too-big">
            <div><div className="grp-t">Too big for this computer<span className="grp-n">{bigShown.length}</span><Icon id="down" cls="dl-chev" /></div></div>
          </summary>
          <div className="mp-card">
            {bigShown.map((c) => {
              const r = report(c);
              return r ? <BigRow key={c.name} c={c} report={r} /> : null;
            })}
          </div>
        </details>
      ) : null}
    </div>
  );
}

export function TableHeadRow({ measureShown }: { measureShown: boolean }) {
  // why: until a model is measured those columns hold only Measure buttons, so no heading
  const measured = useStore((s) => (s.models ?? []).some((m) => measureOf(s, m.name) !== undefined));
  return (
    <div className="mp-th" aria-hidden="true">
      <span className="mp-thn">Model</span>
      <span className="mp-sz">Size</span>
      <span className="mp-fitc">On this computer</span>
      {measureShown ? (
        <>
          <span className="mp-spd">{measured ? "tok/s" : ""}</span>
          <span className="mp-score">{measured ? "Score" : ""}</span>
        </>
      ) : null}
      <span />
    </div>
  );
}
