import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { type FileKind, type FileRef, fileBaseName } from "@gates-local/contracts";
import { fileUrl } from "../lib/session/index.ts";
import { fileOpener } from "../lib/session/platform.ts";
import { runningTurn, useStore } from "../lib/store/store.ts";
import { Dialog, DialogHead } from "../lib/ui/Panel.tsx";
import { Icon, type IconId } from "../lib/ui/icons.tsx";
import { useLoad } from "../lib/ui/kit/async.ts";
import { PAGE_SANDBOX, pageAddress } from "../pages/page-doc.ts";
import { useSandboxOff } from "../pages/sandbox.ts";
import { type Saved, canSavePdf, saveAsPdf, saveBytes } from "../pages/save.ts";
import { Markdown } from "./markdown.tsx";
import { markdownPage } from "./markdown-page.ts";
import { drawPdf } from "./pdf-pages.ts";
import "./files.css";

const KIND_ICON: Readonly<Record<FileKind, IconId>> = { html: "page", markdown: "file", text: "file", code: "code", image: "image", pdf: "file", other: "file" };
const TEXT_SHOWN = 512 * 1024;

export const fileSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

const typeOf = (file: FileRef): string => {
  const name = fileBaseName(file.path);
  const dot = name.lastIndexOf(".");
  return dot > 0 && name.length - dot <= 6 ? name.slice(dot + 1).toUpperCase() : file.kind === "other" ? "File" : file.kind.toUpperCase();
};

export interface FileServer {
  readonly origin: string | null;
  readonly token: string | null;
}

async function fileBlob(url: string): Promise<Blob> {
  const r = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error(String(r.status));
  return r.blob();
}

// decision: docs/decisions.md "Files in and out of a chat": an HTML file draws under its card, the rest pop up
export function FileCard({ file, threadId, origin, token }: { file: FileRef; threadId: string } & FileServer) {
  const [open, setOpen] = useState(false);
  const name = fileBaseName(file.path);
  const url = origin === null ? null : fileUrl(origin, token, `workspaces/${threadId}/${file.path}`);
  const drawn = file.kind === "html";
  const label = (
    <>
      <Icon id={KIND_ICON[file.kind]} />
      <span className="fc-n">{name}</span>
      <span className="fc-m">{typeOf(file)} · {fileSize(file.bytes)}</span>
    </>
  );
  const card = (
    <div className="fc" data-testid="chat.file" data-kind={file.kind}>
      {drawn ? <span className="fc-main">{label}</span> : (
        <button type="button" className="fc-main" data-testid="chat.file.preview" aria-label={`Preview ${name}`} disabled={url === null} onClick={() => setOpen(true)}>
          {label}
        </button>
      )}
      {url === null ? null : <SaveButtons file={file} url={url} name={name} server={{ origin, token }} />}
      {drawn ? <OpenOutside threadId={threadId} path={file.path} name={name} /> : null}
      {open && url !== null ? createPortal(<FilePreview file={file} url={url} name={name} server={{ origin, token }} onClose={() => setOpen(false)} />, document.body) : null}
    </div>
  );
  return drawn ? <div className="fc-html">{card}<FilePage url={url} name={name} threadId={threadId} server={{ origin, token }} /></div> : card;
}

// why: the desktop app alone can open the file outside the app; a browser build shows no arrow
function OpenOutside({ threadId, path, name }: { threadId: string; path: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const open = fileOpener();
  if (open === undefined) return null;
  const press = () => void open({ threadId, path }).catch(() => false).then((ok) => setFailed(!ok));
  return (
    <>
      <button type="button" className="ibtn xs" data-testid="chat.file.open" aria-label={`Open ${name} in your browser`} data-tip="Open in browser" onClick={press}>
        <Icon id="external" cls="s14" />
      </button>
      {failed ? <span className="na" role="status">Couldn&apos;t open</span> : null}
    </>
  );
}

function SaveButtons({ file, url, name, server }: { file: FileRef; url: string; name: string; server: FileServer }) {
  const [said, setSaid] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<Saved>) => {
    if (busy) return;
    setBusy(true);
    void work().catch((): Saved => "failed").then((s) => { setSaid(s === "failed" ? s : null); setBusy(false); });
  };
  const save = () => run(async () => saveBytes(name, await fileBlob(url)));
  const pdf = () => run(async () => {
    const text = await (await fileBlob(url)).text();
    return saveAsPdf(name, file.kind === "markdown" ? markdownPage(text, name) : text, server);
  });
  return (
    <>
      <button type="button" className="ibtn xs" data-testid="chat.file.save" aria-label={`Save ${name}`} data-tip="Save" disabled={busy} onClick={save}>
        <Icon id="download" cls="s14" />
      </button>
      {(file.kind === "html" || file.kind === "markdown") && canSavePdf() ? (
        <button type="button" className="ibtn xs fc-pdf" data-testid="chat.file.save-pdf" aria-label={`Save ${name} as PDF`} data-tip="Save as PDF" disabled={busy} onClick={pdf}>
          PDF
        </button>
      ) : null}
      {said === "failed" ? <span className="na" role="status">Couldn&apos;t save</span> : null}
    </>
  );
}

// why: Escape closes the preview as it closes the app's other dialogs
function useEscape(onClose: () => void) {
  return useCallback((el: HTMLElement | null) => {
    if (el === null) return undefined;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
}

function FilePreview({ file, url, name, server, onClose }: { file: FileRef; url: string; name: string; server: FileServer; onClose: () => void }) {
  const escape = useEscape(onClose);
  return (
    <Dialog label={`Preview ${name}`} onClose={onClose}>
      <DialogHead title={name} onClose={onClose}>
        <span className="fp-meta">{typeOf(file)} · {fileSize(file.bytes)}</span>
        <SaveButtons file={file} url={url} name={name} server={server} />
      </DialogHead>
      <div ref={escape} className={`fp-body fp-${file.kind}`} data-testid="chat.file.preview.body">
        {file.kind === "image" ? <img className="fp-img" src={url} alt={name} />
          : file.kind === "pdf" ? <PdfPreview url={url} />
          : <TextPreview url={url} markdown={file.kind === "markdown"} />}
      </div>
    </Dialog>
  );
}

type FileText = { readonly text: string; readonly cut: number } | "failed";
// why: the server refuses a chat's file while a write, edit or shell call of its reply runs
const BUSY = "409";

async function readText(url: string): Promise<FileText | "busy"> {
  try {
    const text = await (await fileBlob(url)).text();
    return text.length > TEXT_SHOWN ? { text: text.slice(0, TEXT_SHOWN), cut: text.length } : { text, cut: 0 };
  } catch (e) {
    return e instanceof Error && e.message === BUSY ? "busy" : "failed";
  }
}

const sameText = (a: FileText | undefined, b: FileText): boolean =>
  a === b || (a !== undefined && a !== "failed" && b !== "failed" && a.text === b.text && a.cut === b.cut);

function useText(url: string): FileText | undefined {
  const got = useLoad(url, readText);
  return got === "busy" ? "failed" : got;
}

function Unreadable() {
  return <p className="fp-none">This file could not be opened. The reply may still be writing it, or it was moved or removed.</p>;
}

function TextPreview({ url, markdown }: { url: string; markdown: boolean }) {
  const got = useText(url);
  if (got === undefined) return null;
  if (got === "failed") return <Unreadable />;
  return (
    <>
      {got.cut > 0 ? <p className="fp-none">The first {fileSize(TEXT_SHOWN)} of {fileSize(got.cut)}</p> : null}
      {markdown ? <div className="fp-md"><Markdown text={got.text} /></div> : <pre className="fp-text"><code>{got.text}</code></pre>}
    </>
  );
}

const NEAR = "600px";

// why: the box keeps one height from its first paint; the page loads once it is near the screen
function FilePage({ url, name, threadId, server }: { url: string | null; name: string; threadId: string; server: FileServer }) {
  const [near, setNear] = useState(false);
  const watch = useCallback((box: HTMLDivElement | null) => {
    if (box === null) return undefined;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return undefined; }
    const margins: IntersectionObserverInit & { scrollMargin?: string } = { rootMargin: NEAR, scrollMargin: NEAR };
    const seen = new IntersectionObserver((rows) => { if (rows.some((row) => row.isIntersecting)) { setNear(true); seen.disconnect(); } }, margins);
    seen.observe(box);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={watch} className="fc-page" data-testid="chat.file.page">
      {near && url !== null ? <PageFrame url={url} name={name} threadId={threadId} server={server} /> : null}
    </div>
  );
}

const NO_REPLY = -1;

function PageFrame({ url, name, threadId, server }: { url: string; name: string; threadId: string; server: FileServer }) {
  // why: a reply's finished step may have changed the file, so each one, and its end, is a read
  const steps = useStore((s) => runningTurn(s, threadId)?.tools.filter((t) => t.state !== "running").length ?? NO_REPLY);
  const read = useLoad(`${steps}\n${url}`, () => readText(url));
  // why: the page stays up while the reply runs on, and changes only when the file's text did
  const [got, setGot] = useState<FileText>();
  // why: a refusal keeps what is drawn; the next finished step, or the reply's end, reads again
  const now = read !== "busy" ? read : steps === NO_REPLY && got === undefined ? "failed" : undefined;
  if (now !== undefined && !sameText(got, now)) setGot(now);
  const sandboxOff = useSandboxOff();
  const code = got === undefined || got === "failed" || got.cut > 0 ? null : got.text;
  // why: a model's HTML file runs only through the page route, under the same lockdown as a page
  const a = useLoad(code !== null && sandboxOff === false ? `${server.origin}\n${server.token}\n${code}` : null, () => pageAddress(code ?? "", server));
  if (got === undefined) return null;
  if (got === "failed") return <Unreadable />;
  if (sandboxOff === true || got.cut > 0 || (a !== undefined && "error" in a)) return <pre className="fp-text"><code>{got.text}</code></pre>;
  return a !== undefined && "url" in a
    ? <iframe key={a.url} className="fc-frame" data-testid="chat.file.page.frame" title={name} sandbox={PAGE_SANDBOX} referrerPolicy="no-referrer" allow="" src={a.url} />
    : null;
}

function PdfPreview({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  const pages = useCallback((box: HTMLDivElement | null) => {
    if (box === null) return undefined;
    let stop: (() => void) | undefined;
    let gone = false;
    void fileBlob(url)
      .then(async (blob) => drawPdf(box, new Uint8Array(await blob.arrayBuffer()), Math.min(box.clientWidth || 800, 900)))
      .then((drawn) => { if (gone) drawn.stop(); else stop = drawn.stop; })
      .catch(() => setFailed(true));
    return () => { gone = true; stop?.(); };
  }, [url]);
  return failed ? <Unreadable /> : <div ref={pages} className="fp-pages" data-testid="chat.file.preview.pdf" />;
}
