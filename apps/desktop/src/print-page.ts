import { BrowserWindow, session, type Session } from "electron";

const PARTITION = "gates-local-print";
const LOAD_WAIT_MS = 15_000;
const allowed = new Set<string>();
let printing: Session | undefined;

// why: one in-memory print session lets through only the pages being printed now
function printSession(): Session {
  if (printing !== undefined) return printing;
  const ses = session.fromPartition(PARTITION, { cache: false });
  ses.webRequest.onBeforeRequest((details, done) => done({ cancel: !allowed.has(details.url) && !details.url.startsWith("data:") }));
  ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  ses.setPermissionCheckHandler(() => false);
  printing = ses;
  return ses;
}

function loadWithin(win: BrowserWindow, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // oxlint-disable-next-line gates/timer-needs-reason -- a page whose script never ends never finishes loading; the save gives up instead of waiting forever
    const timer = setTimeout(() => reject(new Error("The page took too long to load for printing.")), LOAD_WAIT_MS);
    win.loadURL(url).then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// why: hidden, sandboxed, no node; it loads the one-time page address, prints, and closes
export async function printPage(url: string): Promise<Buffer> {
  const partition = printSession();
  allowed.add(url);
  const win = new BrowserWindow({
    show: false,
    width: 816,
    height: 1056,
    webPreferences: { session: partition, sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true, spellcheck: false, devTools: false },
  });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());
    await loadWithin(win, url);
    // why: a page with no @page of its own prints Letter by name, the same paper a markdown file uses
    return await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: "Letter" });
  } finally {
    allowed.delete(url);
    win.destroy();
  }
}
