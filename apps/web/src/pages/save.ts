import { fileSaver, pdfSaver } from "../lib/session/platform.ts";
import { downloadBlob } from "../lib/ui/kit/async.ts";
import { type PageServer, pageAddress, pageFileName } from "./page-doc.ts";

export type Saved = "saved" | "cancelled" | "failed";

// why: the desktop app asks where through its save dialog, which confirms before replacing a file
export async function saveBytes(name: string, blob: Blob): Promise<Saved> {
  const save = fileSaver();
  if (save === undefined) {
    downloadBlob(blob, name);
    return "saved";
  }
  try {
    return (await save({ name, bytes: new Uint8Array(await blob.arrayBuffer()) })) ? "saved" : "cancelled";
  } catch {
    return "failed";
  }
}

export const savePage = (code: string, title: string): Promise<Saved> => saveBytes(pageFileName(title), new Blob([code], { type: "text/html" }));

export const canSavePdf = (): boolean => pdfSaver() !== undefined;

// why: the page runs under the page route's lockdown in the print window, the same as in the panel
export async function saveAsPdf(name: string, html: string, server: PageServer): Promise<Saved> {
  const save = pdfSaver();
  if (save === undefined) return "failed";
  const a = await pageAddress(html, server);
  if ("error" in a) return "failed";
  try {
    return (await save({ name, url: a.url })) ? "saved" : "cancelled";
  } catch {
    return "failed";
  }
}
