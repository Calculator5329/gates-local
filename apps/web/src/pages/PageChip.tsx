import { useState } from "react";
import { pageTitle } from "@gates-local/contracts";
import { Icon } from "../lib/ui/icons.tsx";
import { useStore } from "../lib/store/store.ts";
import { pageFileName } from "./page-doc.ts";
import { showVersion, shownOf, usePages, useView } from "./pages.ts";
import { type Saved, canSavePdf, saveAsPdf, savePage } from "./save.ts";
import "./pages.css";

export function PageChip({ code }: { code: string }) {
  const threadId = useStore((s) => s.threadId);
  const { versions, loaded } = usePages(threadId);
  const view = useView(threadId);
  const version = loaded ? versions.find((v) => v.code === code) : undefined;
  const on = view?.open === true && version !== undefined && shownOf(view, versions) === version;
  const title = version?.title ?? pageTitle(code);
  return (
    <span className="pg-card">
      <button
        type="button"
        className={`pg-chip${on ? " on" : ""}`}
        data-testid="pages.chip"
        aria-pressed={on}
        onClick={() => { if (threadId !== null && version !== undefined) showVersion(threadId, version.n, versions); }}
      >
        <Icon id="page" />
        <span className="pg-t">{title}</span>
        {!loaded ? <span className="pg-v" aria-hidden="true" style={{ visibility: "hidden" }}>v1</span> : version === undefined ? null : <span className="pg-v">v{version.n}</span>}
      </button>
      <PageSave code={code} title={title} />
    </span>
  );
}

// why: a page saves as its HTML file, or, in the desktop app, printed to a PDF
function PageSave({ code, title }: { code: string; title: string }) {
  const origin = useStore((s) => s.serverOrigin);
  const token = useStore((s) => s.fileToken);
  const [failed, setFailed] = useState(false);
  const after = (s: Saved) => setFailed(s === "failed");
  return (
    <>
      <button type="button" className="ibtn xs" data-testid="pages.chip.save" aria-label={`Save ${title}`} data-tip="Save" onClick={() => void savePage(code, title).then(after)}>
        <Icon id="download" cls="s14" />
      </button>
      {canSavePdf() ? (
        <button type="button" className="ibtn xs pg-pdf" data-testid="pages.chip.save-pdf" aria-label={`Save ${title} as PDF`} data-tip="Save as PDF"
          onClick={() => void saveAsPdf(pageFileName(title).replace(/\.html$/, ".pdf"), code, { origin, token }).then(after)}>
          PDF
        </button>
      ) : null}
      {failed ? <span className="na" role="status">Couldn&apos;t save</span> : null}
    </>
  );
}

export function WritingChip({ code }: { code: string }) {
  return (
    <div className="pg-chip writing" data-testid="pages.writing" aria-busy="true">
      <Icon id="page" />
      <span className="pg-t">{pageTitle(code)}</span>
      <span className="run-dot" aria-hidden="true" />
    </div>
  );
}
