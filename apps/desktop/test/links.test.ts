import { mkdir, mkdtemp, realpath, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { chatHtmlFile, type FrameNavigation, type GuardedContents, guardNavigation, isPageFrame, type LinkDeps, openChatFile, openOutside, PAGE_WINDOW, type WindowOpen } from "../src/links.ts";

const CLIENT = "gates-local://app";

/** One window's contents as the guard sees them: what it registered, under the event names Electron fires. */
function fakeContents() {
  const handlers = new Map<string, (...args: never[]) => void>();
  const state: { windowOpen?: (d: { url: string }) => WindowOpen; webrtc?: string } = {};
  const contents: GuardedContents = {
    setWindowOpenHandler: (h) => {
      state.windowOpen = h;
    },
    on: (event: string, listener: (...args: never[]) => void) => {
      // A listener under any other name would never run on a real navigation.
      expect(["will-navigate", "will-frame-navigate", "did-create-window"]).toContain(event);
      handlers.set(event, listener);
    },
    setWebRTCIPHandlingPolicy: (policy) => {
      state.webrtc = policy;
    },
  };
  const navigate = (url: string) => {
    let prevented = false;
    (handlers.get("will-navigate") as (e: { preventDefault(): void }, url: string) => void)({ preventDefault: () => (prevented = true) }, url);
    return prevented;
  };
  const frameNavigate = (details: Omit<FrameNavigation, "preventDefault">) => {
    let prevented = false;
    (handlers.get("will-frame-navigate") as (d: FrameNavigation) => void)({ ...details, preventDefault: () => (prevented = true) });
    return prevented;
  };
  const created = (child: GuardedContents) => (handlers.get("did-create-window") as (w: { webContents: GuardedContents }) => void)({ webContents: child });
  return { contents, state, navigate, frameNavigate, created, open: (url: string) => state.windowOpen!({ url }) };
}

function rig(opts: { openFails?: boolean; port?: number | null } = {}) {
  const opened: string[] = [];
  const logged: string[] = [];
  const deps: LinkDeps = {
    isClientUrl: (url) => url.startsWith(`${CLIENT}/`),
    openExternal: (url) => {
      opened.push(url);
      return opts.openFails ? Promise.reject(new Error(`xdg-open failed for ${url}`)) : Promise.resolve();
    },
    log: (line) => logged.push(line),
    pagePort: () => (opts.port === null ? undefined : opts.port ?? 5186),
  };
  const w = fakeContents();
  guardNavigation(w.contents, deps);
  return { opened, logged, deps, ...w };
}

const PAGE = "http://127.0.0.1:5186/pages/0123456789abcdef0123456789abcdef";
const TOP = { parent: null };
const IN_FRAME = { parent: TOP };

describe("pages a reply wrote", () => {
  it("the window may put a page in a frame: the server's one-time page address", () => {
    const r = rig();
    expect(r.frameNavigate({ url: PAGE, isMainFrame: false, initiator: TOP })).toBe(false);
    expect(isPageFrame(PAGE)).toBe(true);
  });

  it("only the server's own port: a page address on another port is refused, and every one while no server is ready", () => {
    const OTHER = "http://127.0.0.1:8188/pages/0123456789abcdef0123456789abcdef";
    expect(rig().frameNavigate({ url: OTHER, isMainFrame: false, initiator: TOP })).toBe(true);
    expect(rig().frameNavigate({ url: OTHER, isMainFrame: false, initiator: null })).toBe(true);
    expect(rig({ port: 8188 }).frameNavigate({ url: OTHER, isMainFrame: false, initiator: TOP })).toBe(false);
    expect(rig({ port: null }).frameNavigate({ url: PAGE, isMainFrame: false, initiator: TOP })).toBe(true);
    expect(isPageFrame(OTHER, 5186)).toBe(false);
    expect(isPageFrame(PAGE, 5186)).toBe(true);
  });

  it("a page cannot move its own frame, to the web or to another page", () => {
    const r = rig();
    expect(r.frameNavigate({ url: "https://example.com/collect?x=1", isMainFrame: false, initiator: IN_FRAME })).toBe(true);
    expect(r.frameNavigate({ url: PAGE, isMainFrame: false, initiator: IN_FRAME })).toBe(true);
    expect(r.frameNavigate({ url: "about:blank", isMainFrame: false, initiator: IN_FRAME })).toBe(true);
    expect(r.opened).toEqual([]);
    expect(r.logged.join("\n")).not.toContain("collect");
  });

  it("a frame loads nothing but a page, whoever asks", () => {
    const r = rig();
    for (const url of [
      "https://example.com/", `${CLIENT}/index.html`, "blob:gates-local://app/1", "data:image/svg+xml,<svg/>", "about:srcdoc",
      // pages were data: addresses before the server served them; none is now
      "data:text/html;charset=utf-8,%3C!doctype%20html%3E",
      // the route's shape exactly: no query, no other host, path or id
      `${PAGE}?token=x`, `${PAGE}/`, PAGE.replace("127.0.0.1", "localhost"), PAGE.replace("http:", "https:"),
      "http://127.0.0.1:5186/pages/", "http://127.0.0.1:5186/pages/0123", "http://127.0.0.1:5186/files/x.png",
    ]) {
      expect(r.frameNavigate({ url, isMainFrame: false, initiator: TOP }), url).toBe(true);
    }
  });

  it("a blank frame is refused too: the client sets each frame's address before it is in the document", () => {
    expect(rig().frameNavigate({ url: "about:blank", isMainFrame: false, initiator: TOP })).toBe(true);
  });

  it("the window's own navigation is left to will-navigate", () => {
    const r = rig();
    expect(r.frameNavigate({ url: `${CLIENT}/index.html`, isMainFrame: true, initiator: null })).toBe(false);
  });

  it("WebRTC gets no route but a proxy", () => {
    expect(rig().state.webrtc).toBe("disable_non_proxied_udp");
  });

  it("a blank window opens locked down, and is guarded the same way", () => {
    const r = rig();
    expect(r.open("about:blank")).toEqual({ action: "allow", overrideBrowserWindowOptions: PAGE_WINDOW });
    expect(PAGE_WINDOW.webPreferences).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true });
    const child = fakeContents();
    r.created(child.contents);
    expect(child.state.webrtc).toBe("disable_non_proxied_udp");
    expect(child.open("about:blank")).toEqual({ action: "allow", overrideBrowserWindowOptions: PAGE_WINDOW });
    expect(child.open("https://example.com/")).toEqual({ action: "deny" });
    expect(child.frameNavigate({ url: "https://example.com/", isMainFrame: false, initiator: IN_FRAME })).toBe(true);
    expect(child.frameNavigate({ url: PAGE, isMainFrame: false, initiator: TOP })).toBe(false);
    expect(child.navigate("https://example.com/")).toBe(true);
    expect(r.opened).toEqual(["https://example.com/", "https://example.com/"]);
  });
});

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("guardNavigation", () => {
  it("a target=_blank web link opens in the system browser and no window opens", () => {
    const r = rig();
    expect(r.open("https://ollama.com/library")).toEqual({ action: "deny" });
    expect(r.opened).toEqual(["https://ollama.com/library"]);
  });

  it("a plain web link leaves the window where it is and opens in the system browser", () => {
    const r = rig();
    expect(r.navigate("https://example.com/a")).toBe(true);
    expect(r.opened).toEqual(["https://example.com/a"]);
  });

  it("navigation inside the client is left alone", () => {
    const r = rig();
    expect(r.navigate(`${CLIENT}/index.html#thread=1`)).toBe(false);
    expect(r.opened).toEqual([]);
  });

  it("other schemes are stopped and never reach the shell", () => {
    const r = rig();
    expect(r.open("file:///etc/passwd")).toEqual({ action: "deny" });
    expect(r.navigate("javascript:alert(1)")).toBe(true);
    expect(r.opened).toEqual([]);
  });
});

/** A data folder with two chats: chat-a wrote a page, chat-b wrote nothing; one page sits outside both. */
async function chats() {
  const data = await realpath(await mkdtemp(path.join(tmpdir(), "gl-chat-file-")));
  const mine = path.join(data, "workspaces", "chat-a");
  await mkdir(path.join(mine, "pages"), { recursive: true });
  await mkdir(path.join(data, "workspaces", "chat-b"), { recursive: true });
  await writeFile(path.join(mine, "pages", "chart.html"), "<!doctype html><title>Costs</title>");
  await writeFile(path.join(mine, "OLD.HTM"), "<!doctype html>");
  await writeFile(path.join(mine, "notes.txt"), "plain");
  const outside = path.join(data, "outside.html");
  await writeFile(outside, "<!doctype html>");
  return { data, mine, outside };
}

describe("a chat's HTML file, opened in the system browser", () => {
  it("is found under that chat's own folder, from the chat's id and the file's name", async () => {
    const { data, mine } = await chats();
    expect(await chatHtmlFile(data, { threadId: "chat-a", path: "pages/chart.html" })).toBe(path.join(mine, "pages", "chart.html"));
    expect(await chatHtmlFile(data, { threadId: "chat-a", path: "OLD.HTM" })).toBe(path.join(mine, "OLD.HTM"));
  });

  it("refuses a name that climbs out with ..", async () => {
    const { data } = await chats();
    for (const climb of ["../outside.html", "../../outside.html", "pages/../../../outside.html", "pages/../chart.html", "./pages/chart.html", "pages//chart.html", "..\\outside.html", "pages\\chart.html"]) {
      expect(await chatHtmlFile(data, { threadId: "chat-a", path: climb }), climb).toBeUndefined();
    }
  });

  it("refuses an absolute path, a drive and a file: address", async () => {
    const { data, mine, outside } = await chats();
    const own = path.join(mine, "pages", "chart.html");
    for (const whole of [outside, own, "/etc/hosts.html", "C:/Users/someone/page.html", "C:page.html", pathToFileURL(own).href, "\0.html"]) {
      expect(await chatHtmlFile(data, { threadId: "chat-a", path: whole }), whole).toBeUndefined();
    }
  });

  it("refuses a link that points outside, and a folder on the way that is a link", async () => {
    const { data, mine, outside } = await chats();
    await symlink(outside, path.join(mine, "link.html"));
    await symlink(data, path.join(mine, "up"));
    await symlink(path.join(mine, "pages", "chart.html"), path.join(mine, "inside.html"));
    for (const linked of ["link.html", "up/outside.html", "inside.html"]) {
      expect(await chatHtmlFile(data, { threadId: "chat-a", path: linked }), linked).toBeUndefined();
    }
  });

  it("refuses a chat folder that is itself a link to another chat's", async () => {
    const { data, mine } = await chats();
    await symlink(mine, path.join(data, "workspaces", "chat-c"));
    expect(await chatHtmlFile(data, { threadId: "chat-c", path: "pages/chart.html" })).toBeUndefined();
  });

  it("refuses another chat's id with this chat's file, and an id that is not one folder name", async () => {
    const { data } = await chats();
    expect(await chatHtmlFile(data, { threadId: "chat-b", path: "pages/chart.html" })).toBeUndefined();
    expect(await chatHtmlFile(data, { threadId: "chat-b", path: "../chat-a/pages/chart.html" })).toBeUndefined();
    for (const id of ["", ".", "..", "chat-a/pages", "../workspaces/chat-a", "chat-a\\pages", "no-such-chat", 7, null]) {
      expect(await chatHtmlFile(data, { threadId: id, path: "pages/chart.html" }), String(id)).toBeUndefined();
    }
  });

  it("refuses a name that is not .html or .htm, a folder, and anything that is not a chat and a name", async () => {
    const { data, mine } = await chats();
    await mkdir(path.join(mine, "folder.html"));
    for (const name of ["notes.txt", "pages/chart.html.txt", "pages", "folder.html", "pages/chart", "missing.html", "x".repeat(1020) + ".html"]) {
      expect(await chatHtmlFile(data, { threadId: "chat-a", path: name }), name.slice(0, 40)).toBeUndefined();
    }
    for (const input of [undefined, null, "pages/chart.html", { threadId: "chat-a" }, { path: "pages/chart.html" }, { threadId: "chat-a", path: 7 }]) {
      expect(await chatHtmlFile(data, input)).toBeUndefined();
    }
    expect(await chatHtmlFile(path.join(data, "no-such-data"), { threadId: "chat-a", path: "pages/chart.html" })).toBeUndefined();
  });

  it("hands the shell one file: address, of the file it found, and nothing when it refuses", async () => {
    const { data, mine } = await chats();
    const opened: string[] = [];
    const logged: string[] = [];
    const deps = { openExternal: (url: string) => { opened.push(url); return Promise.resolve(); }, log: (line: string) => logged.push(line) };
    expect(await openChatFile(data, { threadId: "chat-a", path: "pages/chart.html" }, deps)).toBe(true);
    expect(opened).toEqual([pathToFileURL(path.join(mine, "pages", "chart.html")).href]);
    expect(await openChatFile(data, { threadId: "chat-a", path: "../outside.html" }, deps)).toBe(false);
    expect(await openChatFile(data, { threadId: "chat-a", path: "notes.txt" }, deps)).toBe(false);
    expect(opened).toHaveLength(1);
    // a refusal is logged without the name that was asked for
    expect(logged).toHaveLength(2);
    for (const line of logged) expect(line).not.toMatch(/outside|notes|chat-a/);
  });

  it("says so when the system could not open it, and logs no path", async () => {
    const { data } = await chats();
    const logged: string[] = [];
    const deps = { openExternal: () => Promise.reject(new Error("no handler for text/html")), log: (line: string) => logged.push(line) };
    expect(await openChatFile(data, { threadId: "chat-a", path: "pages/chart.html" }, deps)).toBe(false);
    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toMatch(/chart|chat-a|gl-chat-file/);
  });
});

describe("openOutside logs", () => {
  it("never log a refused link's credentials, path or query", () => {
    const r = rig();
    openOutside("https://user:hunter2@example.com/private?token=abc123", r.deps);
    openOutside("file:///home/someone/secret-notes.txt", r.deps);
    expect(r.opened).toEqual([]);
    expect(r.logged).toHaveLength(2);
    for (const line of r.logged) {
      expect(line).not.toMatch(/hunter2|user|private|abc123|secret-notes|someone/);
    }
  });

  it("name only the origin when the browser cannot be opened", async () => {
    const r = rig({ openFails: true });
    openOutside("https://example.com/reset?token=abc123", r.deps);
    await settle();
    expect(r.logged).toHaveLength(1);
    expect(r.logged[0]).toContain("https://example.com");
    expect(r.logged[0]).not.toMatch(/abc123|reset/);
  });
});
