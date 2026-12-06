import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { type FileKind, type FileRef, fileBaseName } from "@gates-local/contracts";
import { fileUrl } from "../lib/session/index.ts";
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

// why: a file the model made in this chat's workspace: its name, type and size, Preview and Save
export function FileCard({ file, threadId, origin, token }: { file: FileRef; threadId: string } & FileServer) {
  const [open, setOpen] = useState(false);
  const name = fileBaseName(file.path);
  const url = origin === null ? null : fileUrl(origin, token, `workspaces/${threadId}/${file.path}`);
  return (
    <div className="fc" data-testid="chat.file" data-kind={file.kind}>
      <button type="button" className="fc-main" data-testid="chat.file.preview" aria-label={`Preview ${name}`} disabled={url === null} onClick={() => setOpen(true)}>
        <Icon id={KIND_ICON[file.kind]} />
        <span className="fc-n">{name}</span>
        <span className="fc-m">{typeOf(file)} · {fileSize(file.bytes)}</span>
      </button>
      {url === null ? null : <SaveButtons file={file} url={url} name={name} server={{ origin, token }} />}
      {open && url !== null ? createPortal(<FilePreview file={file} url={url} name={name} server={{ origin, token }} onClose={() => setOpen(false)} />, document.body) : null}
    </div>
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
          : file.kind === "html" ? <HtmlPreview url={url} name={name} server={server} />
          : <TextPreview url={url} markdown={file.kind === "markdown"} />}
      </div>
    </Dialog>
  );
}

function useText(url: string): { text: string; cut: number } | "failed" | undefined {
  return useLoad(url, async () => {
    try {
      const text = await (await fileBlob(url)).text();
      return text.length > TEXT_SHOWN ? { text: text.slice(0, TEXT_SHOWN), cut: text.length } : { text, cut: 0 };
    } catch {
      return "failed" as const;
    }
  });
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

function HtmlPreview({ url, name, server }: { url: string; name: string; server: FileServer }) {
  const got = useText(url);
  const sandboxOff = useSandboxOff();
  const code = got === undefined || got === "failed" || got.cut > 0 ? null : got.text;
  // why: a model's HTML file runs only through the page route, under the same lockdown as a page
  const a = useLoad(code !== null && sandboxOff === false ? `${server.origin}\n${url}` : null, () => pageAddress(code ?? "", server));
  if (got === "failed") return <Unreadable />;
  if (sandboxOff === true || (got !== undefined && got.cut > 0) || (a !== undefined && "error" in a)) {
    return <pre className="fp-text"><code>{got === undefined ? "" : got.text}</code></pre>;
  }
  return a !== undefined && "url" in a
    ? <iframe className="fp-frame" data-testid="chat.file.preview.frame" title={name} sandbox={PAGE_SANDBOX} referrerPolicy="no-referrer" allow="" src={a.url} />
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
