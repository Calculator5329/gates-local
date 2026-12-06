import { type ReactNode, useCallback, useMemo, useState } from "react";
import { Icon } from "../lib/ui/icons.tsx";
import { useStore } from "../lib/store/store.ts";
import { useLoad } from "../lib/ui/kit/async.ts";
import { PAGE_SANDBOX, pageAddress } from "./page-doc.ts";
import { useSandboxOff } from "./sandbox.ts";
import "./pages.css";

// decision: docs/decisions.md "Files in and out of a chat": a fragment under this draws in the reply
export const INLINE_MAX = 64 * 1024;
export const INLINE_HELD = 160;
const LEAST = 24;
const MOST = 1600;

const THEME = [
  "--background", "--foreground", "--muted-foreground", "--faint", "--border", "--border-strong", "--card", "--code-bg",
  "--hover", "--selected", "--accent", "--green", "--red", "--amber", "--primary-bg", "--primary-fg",
  "--font-sans", "--font-mono", "--r-sm", "--r-md", "--r-lg",
  // why: a frame whose scheme differs from the app's gets an opaque white backdrop from Chromium
  "color-scheme",
];

// why: the frame cannot read the app's styles, so the values it draws with go in as text
export function themeVars(style: Pick<CSSStyleDeclaration, "getPropertyValue">): string {
  return THEME.map((name) => [name, style.getPropertyValue(name).trim()] as const)
    .filter(([, value]) => value !== "" && !/[<>{};]/.test(value))
    .map(([name, value]) => `${name}:${value};`)
    .join("");
}

// why: one number, once, after the page's own scripts have run and drawn; nothing else leaves it
const REPORT = "addEventListener('load',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>parent.postMessage({inlineHeight:Math.ceil(document.body.getBoundingClientRect().height)},'*'))))";

export function inlineDoc(code: string, vars: string): string {
  const base = `:root{color-scheme:light dark;${vars}}html,body{margin:0;padding:0;background:transparent}body{display:flow-root;color:var(--foreground);font:14px/1.55 var(--font-sans,system-ui),system-ui,sans-serif;overflow-wrap:anywhere}`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${base}</style></head><body>${code}<script>${REPORT}</script></body></html>`;
}

const heights = new Map<string, number>();

function heightOf(data: unknown): number | undefined {
  const h = typeof data === "object" && data !== null ? (data as { inlineHeight?: unknown }).inlineHeight : undefined;
  return typeof h === "number" && Number.isFinite(h) ? Math.min(MOST, Math.max(LEAST, Math.round(h))) : undefined;
}

// why: a closed fragment draws sandboxed at reply width; its height is held, then fit once
export function InlineHtml({ code, source }: { code: string; source: ReactNode }) {
  const origin = useStore((s) => s.serverOrigin);
  const token = useStore((s) => s.fileToken);
  const sandboxOff = useSandboxOff();
  const [showSource, setShowSource] = useState(false);
  const [fit, setFit] = useState(() => heights.get(code));
  const vars = useMemo(() => (typeof document === "undefined" ? "" : themeVars(getComputedStyle(document.documentElement))), []);
  const runs = sandboxOff === false && !showSource;
  // why: a one-time address for this fragment; an answer for an older fragment is dropped
  const a = useLoad(runs ? `${origin}\n${token}\n${vars}\n${code}` : null, () => pageAddress(inlineDoc(code, vars), { origin, token }));
  // why: the frame's height report is the only message taken from it, and only the first one
  const listen = useCallback((frame: HTMLIFrameElement | null) => {
    if (frame === null || heights.has(code)) return undefined;
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || heights.has(code)) return;
      const h = heightOf(e.data);
      if (h === undefined) return;
      heights.set(code, h);
      setFit(h);
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [code]);
  const cannotRun = sandboxOff === true || (a !== undefined && "error" in a);
  const asCode = showSource || cannotRun;
  const height = fit ?? INLINE_HELD;
  return (
    <div className="ih" data-testid="chat.inline-html" data-shown={asCode ? "source" : "frame"} data-fit={asCode || fit === undefined ? undefined : ""}>
      {cannotRun ? null : <SourceToggle on={asCode} onClick={() => setShowSource(!asCode)} />}
      {asCode ? source : a !== undefined && "url" in a ? (
        <iframe ref={listen} key={a.url} className="ih-frame" data-testid="chat.inline-html.frame" title="Drawn in the reply" sandbox={PAGE_SANDBOX} referrerPolicy="no-referrer" allow="" src={a.url} style={{ height }} />
      ) : (
        <div className="ih-frame" aria-hidden="true" style={{ height }} />
      )}
    </div>
  );
}

function SourceToggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  const tip = on ? "Preview" : "Code";
  // why: a new tipkey closes the tip on the switch, so the old name never lingers on screen
  return (
    <button type="button" className="ibtn xs ih-code" data-testid="chat.inline-html.code" aria-label={tip} data-tip={tip} data-tipkey={on ? "source" : "frame"} aria-pressed={on} onClick={onClick}>
      <Icon id={on ? "image" : "code"} cls="s14" />
    </button>
  );
}

// why: while the fragment streams, its space is held at the height it starts drawn at
export function InlineWriting() {
  return (
    <div className="ih" data-testid="chat.inline-html.writing" aria-busy="true">
      <div className="ih-frame ih-wait" style={{ height: INLINE_HELD }}>
        <span className="run-dot" aria-hidden="true" />
      </div>
    </div>
  );
}
