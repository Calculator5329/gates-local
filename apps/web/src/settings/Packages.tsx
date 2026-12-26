import type { CSSProperties } from "react";
import type { PackageCell, PackageLanguage, PackageShelf, PackagesStatus } from "@gates-local/contracts";
import { retryShelf, switchShelf } from "../lib/session/index.ts";
import { NA, useStore } from "../lib/store/store.ts";
import { Status } from "../lib/ui/settings-controls.tsx";
import { COMPUTER_ONLY, Fail, Grp, Head, Na, Row, Skel, useAct } from "../lib/ui/settings-ui.tsx";

const LANGUAGES: readonly PackageLanguage[] = ["python", "node"];
// why: a cell's dot and its bar segment share a colour, so the eye can find what takes the space
const COLOURS = ["blue", "green", "amber", "violet", "red"].map((a) => `var(--accent-${a})`);

const mb = (bytes: number) => `${bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1e6)).toLocaleString()} MB`;
const cellOf = (status: PackagesStatus, shelf: string, language: PackageLanguage) =>
  status.cells.find((c) => c.shelf === shelf && c.language === language);
const handle = (c: PackageCell) => `${c.shelf}-${c.language}`;
const runtimeName = (status: PackagesStatus, language: PackageLanguage) => language === "python" ? `Python ${status.python}` : `Node ${status.node}`;
// why: a cell's size is its packages only, so the runtime its first shelf brings is named here
const runtimeTip = (status: PackagesStatus, language: PackageLanguage) =>
  `${runtimeName(status, language)} runtime, ${mb(status.runtimes[language])}, comes with the first shelf`;

function Cell({ cell, label, colour, locked }: { cell: PackageCell; label: string; colour: string | undefined; locked: boolean }) {
  const [err, run] = useAct();
  const ref = { shelf: cell.shelf, language: cell.language };
  const wanted = cell.state !== "off";
  const size = cell.state === "downloading" && cell.total !== undefined && cell.total > 0
    ? <span className="pk-num">{Math.round(((cell.done ?? 0) / cell.total) * 100)}%</span>
    : cell.state === "failed" ? <span className="pk-num pk-bad">Failed</span>
    : <span className="pk-num">{colour === undefined ? null : <i className="pk-dot" style={{ background: colour }} />}{mb(cell.bytes)}</span>;
  return (
    <div className="pk-c" data-testid={`settings.packages.cell-${handle(cell)}`} data-state={cell.state}>
      {size}
      {cell.state === "failed" && !locked ? (
        <button type="button" className="btn outline pk-retry" data-testid={`settings.packages.retry-${handle(cell)}`} onClick={() => void run(retryShelf(ref))}>Retry</button>
      ) : null}
      {locked ? <Status dot={cell.state === "on" ? "ok" : "off"}>{cell.state === "on" ? "On" : "Off"}</Status> : (
        <button type="button" className="switch" role="switch" data-testid={`settings.packages.switch-${handle(cell)}`} aria-checked={wanted} aria-label={`${label} ${cell.language === "python" ? "Python" : "TypeScript"}`} onClick={() => void run(switchShelf(ref, !wanted))} />
      )}
      {cell.state === "downloading" ? <span className="pk-prog" aria-hidden="true"><i style={{ width: `${Math.round(((cell.done ?? 0) / Math.max(1, cell.total ?? 1)) * 100)}%` }} /></span> : null}
      <Fail err={err} />
    </div>
  );
}

function Grid({ status, locked }: { status: PackagesStatus; locked: boolean }) {
  const colours = new Map(status.cells.filter((c) => c.state === "on").map((c, i) => [handle(c), COLOURS[i % COLOURS.length]]));
  const labelOf = (id: string) => status.shelves.find((s) => s.id === id)?.label ?? id;
  const row = (shelf: PackageShelf) => [
    <div key={`${shelf.id}-name`} className="pk-s">
      <span>{shelf.label}</span>
      <small className="mono">{[...shelf.python, ...shelf.node].slice(0, 4).join(" ")}</small>
    </div>,
    ...LANGUAGES.map((language) => {
      const cell = cellOf(status, shelf.id, language);
      if (cell !== undefined) return <Cell key={`${shelf.id}-${language}`} cell={cell} label={shelf.label} colour={colours.get(handle(cell))} locked={locked} />;
      const within = language === "python" ? shelf.pythonIn : undefined;
      return <div key={`${shelf.id}-${language}`} className="pk-c"><span className="pk-num pk-in">{within === undefined ? "" : `in ${labelOf(within)}`}</span></div>;
    }),
    ...LANGUAGES.flatMap((language) => {
      const cell = cellOf(status, shelf.id, language);
      return cell?.state === "failed" && cell.message !== undefined
        ? [<div key={`${shelf.id}-${language}-why`} className="pk-why" role="alert">{language === "python" ? "Python" : "TypeScript"}: {cell.message}</div>]
        : [];
    }),
  ];
  return (
    <div className="pk-grid">
      <div className="pk-h">Shelf</div>
      <div className="pk-h pk-c" data-testid="settings.packages.head-python" data-tip={runtimeTip(status, "python")}>Python {status.python}</div>
      <div className="pk-h pk-c" data-testid="settings.packages.head-node" data-tip={runtimeTip(status, "node")}>TypeScript</div>
      {status.shelves.flatMap(row)}
    </div>
  );
}

function Disk({ status }: { status: PackagesStatus }) {
  const on = status.cells.filter((c) => c.state === "on");
  const all = Math.max(status.allBytes, status.diskBytes, 1);
  const width = (bytes: number): CSSProperties => ({ width: `${(bytes / all) * 100}%` });
  const kept = LANGUAGES.filter((l) => on.some((c) => c.language === l)).map((l) => runtimeName(status, l));
  const runtimes = `${kept.length === 0 ? "Runtimes" : `Runtimes: ${kept.join(" and ")}`}, ${mb(status.runtimeBytes)}`;
  return (
    <div className="pk-disk" data-testid="settings.packages.disk">
      <div className="pk-top">
        <span><b>{mb(status.diskBytes)}</b> <span className="pk-mut">in files, {on.length} {on.length === 1 ? "shelf" : "shelves"} on</span></span>
        <span className="pk-num">{mb(status.allBytes)} if all on</span>
      </div>
      <div className="bar pk-bar">
        {status.runtimeBytes > 0 ? <i className="sw-other" style={width(status.runtimeBytes)} data-testid="settings.packages.runtimes" data-tip={runtimes} /> : null}
        {on.map((c, i) => c.share > 0 ? <i key={handle(c)} style={{ ...width(c.share), background: COLOURS[i % COLOURS.length] }} /> : null)}
        <i className="sw-free" />
      </div>
    </div>
  );
}

export default function Packages() {
  const status = useStore((s) => s.packages);
  const locked = useStore((s) => s.unavailable["packages.set"] === true);
  const head = <Head title="Packages">Shelves of packages the model can import when it runs code, with no network. Each downloads once, when you switch it on.</Head>;
  if (status === undefined) return <>{head}<Skel /></>;
  if (status === NA) return <>{head}<Grp><Row label="Packages"><Na>Not available in this build.</Na></Row></Grp></>;
  if (!status.available) return <>{head}<Grp><Row label="Packages" desc={status.reason} /></Grp></>;
  return (
    <>
      {head}
      <Grp>
        <Disk status={status} />
        <Grid status={status} locked={locked} />
      </Grp>
      {locked ? <p className="pk-mut pk-note">{COMPUTER_ONLY}</p> : null}
    </>
  );
}
