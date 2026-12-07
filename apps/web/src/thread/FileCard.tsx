import { type ReactNode, useCallback, useState } from "react";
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

// why: the server refuses a chat's file while it reads another, so two boxes never ask at once
let lastRead: Promise<unknown> = Promise.resolve();

function fileBlob(url: string): Promise<Blob> {
  const read = lastRead.then(async () => {
    const r = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!r.ok) throw new Error(String(r.status));
    return r.blob();
  });
  lastRead = read.catch(() => undefined);
  return read;
}

const PICTURE_TYPE: Readonly<Record<string, string>> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
};
// why: an SVG's kind is code and the server sends it as text, so the name says what is a picture
const pictureType = (name: string): string | undefined => PICTURE_TYPE[name.slice(name.lastIndexOf(".") + 1).toLowerCase()];

interface Made {
  readonly file: FileRef;
  readonly name: string;
  readonly url: string | null;
  readonly threadId: string;
  readonly server: FileServer;
}

// decision: docs/decisions.md "Files in and out of a chat": HTML and pictures draw under a bar, the rest pop up
export function FileCard({ file, threadId, origin, token }: { file: FileRef; threadId: string } & FileServer) {
  const name = fileBaseName(file.path);
  const url = origin === null ? null : fileUrl(origin, token, `workspaces/${threadId}/${file.path}`);
  const made: Made = { file, name, url, threadId, server: { origin, token } };
  const type = pictureType(name);
  return file.kind === "html" ? <HtmlFile {...made} /> : type !== undefined ? <PictureFile {...made} type={type} /> : <FilePill {...made} />;
}

function FileShell({ file, drawn, shown, children }: { file: FileRef; drawn: boolean; shown?: "page" | "code"; children: ReactNode }) {
  return <div className={drawn ? "fd" : "fc"} data-testid="chat.file" data-kind={file.kind} data-shown={shown}>{children}</div>;
}

function PreviewButton({ cls, name, disabled, onOpen, children }: { cls: string; name: string; disabled?: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <button type="button" className={cls} data-testid="chat.file.preview" aria-label={`Preview ${name}`} disabled={disabled} onClick={onOpen}>
      {children}
    </button>
  );
}

function FilePill({ file, name, url, server }: Made) {
  const [open, setOpen] = useState(false);
  return (
    <FileShell file={file} drawn={false}>
      <PreviewButton cls="fc-main" name={name} disabled={url === null} onOpen={() => setOpen(true)}>
        <Icon id={KIND_ICON[file.kind]} />
        <span className="fc-n">{name}</span>
        <span className="fc-m">{typeOf(file)} · {fileSize(file.bytes)}</span>
      </PreviewButton>
      {url === null ? null : <SaveButtons file={file} url={url} name={name} server={server} />}
      {open && url !== null ? createPortal(<FilePreview file={file} url={url} name={name} server={server} picture={null} onClose={() => setOpen(false)} />, document.body) : null}
    </FileShell>
  );
}

// why: the name says the type already, so the bar holds the name, the size, then the buttons
function FileBar({ icon, file, name, children }: { icon: IconId; file: FileRef; name: string; children: ReactNode }) {
  return (
    <div className="fd-head">
      <span className="fd-id" data-tipt={name}>
        <Icon id={icon} />
        <span className="t">{name}</span>
        <span className="fc-m">{fileSize(file.bytes)}</span>
      </span>
      {children}
    </div>
  );
}

function CodeToggle({ on, disabled, onFlip }: { on: boolean; disabled: boolean; onFlip: () => void }) {
  const tip = on ? "Preview" : "Code";
  // why: a new tipkey closes the tip on the switch, so the old name never lingers on screen
  return (
    <button type="button" className="ibtn xs" data-testid="chat.file.code" aria-label={tip} data-tip={tip} data-tipkey={on ? "code" : "page"} aria-pressed={on} disabled={disabled} onClick={onFlip}>
      <Icon id={on ? "image" : "code"} cls="s14" />
    </button>
  );
}

const NEAR = "600px";
type Watch = (box: HTMLDivElement | null) => (() => void) | undefined;

// why: the box keeps one height from its first paint; what it holds loads once near the screen
function useNear(): readonly [boolean, Watch] {
  const [near, setNear] = useState(false);
  const watch = useCallback<Watch>((box) => {
    if (box === null) return undefined;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return undefined; }
    const margins: IntersectionObserverInit & { scrollMargin?: string } = { rootMargin: NEAR, scrollMargin: NEAR };
    const seen = new IntersectionObserver((rows) => { if (rows.some((row) => row.isIntersecting)) { setNear(true); seen.disconnect(); } }, margins);
    seen.observe(box);
    return () => seen.disconnect();
  }, []);
  return [near, watch];
}

function FileBody({ watch, children }: { watch: Watch; children: ReactNode }) {
  return <div ref={watch} className="fd-body" data-testid="chat.file.page">{children}</div>;
}

function HtmlFile({ file, name, url, threadId, server }: Made) {
  const [near, watch] = useNear();
  const [asked, setAsked] = useState(false);
  const got = useStepRead(near ? url : null, threadId, readText, sameText);
  const sandboxOff = useSandboxOff();
  const text = got === undefined || got === "failed" ? null : got;
  const code = text === null || text.cut > 0 ? null : text.text;
  // why: a model's HTML file runs only through the page route, under the same lockdown as a page
  const a = useLoad(code !== null && sandboxOff === false ? `${server.origin}\n${server.token}\n${code}` : null, () => pageAddress(code ?? "", server));
  const cannotRun = text !== null && (sandboxOff === true || text.cut > 0 || (a !== undefined && "error" in a));
  const asCode = asked || cannotRun;
  // why: the frame stays in the box while the code shows, so flipping back loads nothing again
  const frame = !cannotRun && a !== undefined && "url" in a ? (
    <iframe key={a.url} className="fc-frame" data-testid="chat.file.page.frame" title={name} hidden={asCode} sandbox={PAGE_SANDBOX} referrerPolicy="no-referrer" allow="" src={a.url} />
  ) : null;
  return (
    <FileShell file={file} drawn shown={asCode ? "code" : "page"}>
      <FileBar icon="page" file={file} name={name}>
        <CodeToggle on={asCode} disabled={cannotRun || got === "failed"} onFlip={() => setAsked(!asked)} />
        {url === null ? null : <SaveButtons file={file} url={url} name={name} server={server} />}
        <OpenOutside threadId={threadId} path={file.path} name={name} />
      </FileBar>
      <FileBody watch={watch}>
        {got === "failed" ? <Unreadable /> : null}
        {asCode && text !== null ? <pre className="fp-text"><code>{text.text}</code></pre> : null}
        {frame}
      </FileBody>
    </FileShell>
  );
}

function PictureFile({ file, name, url, threadId, server, type }: Made & { type: string }) {
  const [near, watch] = useNear();
  const [open, setOpen] = useState(false);
  const got = useStepRead(near ? url : null, threadId, (from) => readShot(from, type), sameShot);
  const shot = got === undefined || got === "failed" ? null : got.blob;
  return (
    <FileShell file={file} drawn>
      <FileBar icon="image" file={file} name={name}>
        {url === null ? null : <SaveButtons file={file} url={url} name={name} server={server} />}
      </FileBar>
      <FileBody watch={watch}>
        {got === "failed" ? <Unreadable /> : null}
        {shot === null ? null : (
          <PreviewButton cls="fd-pic" name={name} onOpen={() => setOpen(true)}>
            <Picture blob={shot} name={name} cls="fd-img" />
          </PreviewButton>
        )}
      </FileBody>
      {open && url !== null && shot !== null ? createPortal(<FilePreview file={file} url={url} name={name} server={server} picture={shot} onClose={() => setOpen(false)} />, document.body) : null}
    </FileShell>
  );
}

// why: the picture draws from bytes already read; an address made here is given up with the image
function Picture({ blob, name, cls }: { blob: Blob; name: string; cls: string }) {
  const draw = useCallback((img: HTMLImageElement | null) => {
    if (img === null) return undefined;
    const address = URL.createObjectURL(blob);
    img.src = address;
    return () => URL.revokeObjectURL(address);
  }, [blob]);
  return <img ref={draw} className={cls} alt={name} />;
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

interface Preview extends Omit<Made, "threadId" | "url"> {
  readonly url: string;
  readonly picture: Blob | null;
  readonly onClose: () => void;
}

function FilePreview({ file, url, name, server, picture, onClose }: Preview) {
  const escape = useEscape(onClose);
  return (
    <Dialog label={`Preview ${name}`} onClose={onClose}>
      <DialogHead title={name} onClose={onClose}>
        <span className="fp-meta">{typeOf(file)} · {fileSize(file.bytes)}</span>
        <SaveButtons file={file} url={url} name={name} server={server} />
      </DialogHead>
      <div ref={escape} className={`fp-body fp-${picture === null ? file.kind : "image"}`} data-testid="chat.file.preview.body">
        {picture !== null ? <Picture blob={picture} name={name} cls="fp-img" />
          : file.kind === "pdf" ? <PdfPreview url={url} />
          : <TextPreview url={url} markdown={file.kind === "markdown"} />}
      </div>
    </Dialog>
  );
}

type Read<T> = T | "failed";
interface FileText { readonly text: string; readonly cut: number }
interface Shot { readonly blob: Blob; readonly bytes: Uint8Array }
// why: the server refuses a chat's file while a write, edit or shell call of its reply runs
const BUSY = "409";
const refused = (e: unknown): "busy" | "failed" => (e instanceof Error && e.message === BUSY ? "busy" : "failed");

async function readText(url: string): Promise<Read<FileText> | "busy"> {
  try {
    const text = await (await fileBlob(url)).text();
    return text.length > TEXT_SHOWN ? { text: text.slice(0, TEXT_SHOWN), cut: text.length } : { text, cut: 0 };
  } catch (e) {
    return refused(e);
  }
}

async function readShot(url: string, type: string): Promise<Read<Shot> | "busy"> {
  try {
    const buffer = await (await fileBlob(url)).arrayBuffer();
    return { blob: new Blob([buffer], { type }), bytes: new Uint8Array(buffer) };
  } catch (e) {
    return refused(e);
  }
}

const sameText = (a: Read<FileText> | undefined, b: Read<FileText>): boolean =>
  a === b || (a !== undefined && a !== "failed" && b !== "failed" && a.text === b.text && a.cut === b.cut);

const sameShot = (a: Read<Shot> | undefined, b: Read<Shot>): boolean =>
  a === b || (a !== undefined && a !== "failed" && b !== "failed" && a.bytes.length === b.bytes.length && a.bytes.every((byte, i) => byte === b.bytes[i]));

const NO_REPLY = -1;

// why: a reply's finished step may have changed the file, so each one, and its end, is a read
function useStepRead<T>(url: string | null, threadId: string, load: (url: string) => Promise<Read<T> | "busy">, same: (a: Read<T> | undefined, b: Read<T>) => boolean): Read<T> | undefined {
  const steps = useStore((s) => runningTurn(s, threadId)?.tools.filter((t) => t.state !== "running").length ?? NO_REPLY);
  // why: a reply's start changes no file, and a read then would race its first call for the folder
  const [ends, setEnds] = useState({ at: steps, count: 0 });
  if (ends.at !== steps) setEnds({ at: steps, count: ends.count + (steps === NO_REPLY ? 1 : 0) });
  const read = useLoad(url === null ? null : `${ends.count}\n${Math.max(steps, 0)}\n${url}`, () => load(url ?? ""));
  // why: what is drawn stays up while the reply runs on, and changes only when the file did
  const [got, setGot] = useState<Read<T>>();
  // why: a refusal keeps what is drawn; the next finished step, or the reply's end, reads again
  const now = read !== "busy" ? read : steps === NO_REPLY && got === undefined ? "failed" : undefined;
  if (now !== undefined && !same(got, now)) setGot(() => now);
  return got;
}

function useText(url: string): Read<FileText> | undefined {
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
