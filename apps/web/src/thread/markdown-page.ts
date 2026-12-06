import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Markdown } from "./markdown.tsx";

// why: Letter, as Electron prints a page that names no size, so both kinds of file save alike
export const PRINT_CSS = [
  "@page{size:Letter;margin:18mm 16mm}",
  "body{margin:0;color:#111;background:#fff;font:11pt/1.55 system-ui,-apple-system,'Segoe UI',sans-serif}",
  "h1,h2,h3,h4{line-height:1.25;margin:1.2em 0 .5em}h1{font-size:20pt}h2{font-size:15pt}h3{font-size:12.5pt}",
  "p,ul,ol,blockquote,table,pre{margin:0 0 .8em}",
  "code,pre{font-family:ui-monospace,'SF Mono',Menlo,Consolas,monospace;font-size:9.5pt}",
  "pre{padding:10px 12px;background:#f4f4f5;border-radius:6px;white-space:pre-wrap;break-inside:avoid}",
  ":not(pre)>code{padding:1px 4px;background:#f4f4f5;border-radius:4px}",
  "table{border-collapse:collapse}th,td{border:1px solid #d4d4d8;padding:4px 8px;text-align:left}",
  "blockquote{margin-left:0;padding-left:12px;border-left:3px solid #d4d4d8;color:#52525b}",
  "p,li,blockquote{white-space:pre-line}",
  ".math{margin:0 0 .8em;padding:8px 12px;text-align:center;background:#f4f4f5;border-radius:6px;break-inside:avoid}.math code{white-space:pre;background:none;padding:0}",
  "button,.cb-h,iframe,.ih,.pg-card{display:none!important}a{color:inherit}",
].join("");

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

// why: a markdown file prints as the reply renderer draws it, without the app's buttons
export function markdownPage(text: string, title: string): string {
  const box = document.createElement("div");
  const root = createRoot(box);
  flushSync(() => root.render(createElement(Markdown, { text })));
  const body = box.innerHTML;
  root.unmount();
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PRINT_CSS}</style></head><body>${body}</body></html>`;
}
