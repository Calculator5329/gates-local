import net from "node:net";
import { httpGet, type GetResult } from "./http.ts";
import { VersionResponse, decode, parseJson } from "./schemas.ts";

export type ProbeResult =
  | { kind: "ollama"; version: string }
  | { kind: "wrong-service"; detail: string; port: string }
  | { kind: "none" };

// why: a busy Ollama or a slow disk at boot can hold an answer back for seconds
export const DEFAULT_PROBE_TIMEOUT_MS = 5000;
// why: a search over the app's ports only passes over a mute one, so it waits less
export const SCAN_TIMEOUT_MS = 1500;

export function portOf(baseUrl: string): string {
  const u = new URL(baseUrl);
  return u.port || (u.protocol === "https:" ? "443" : "80");
}

// why: a port opened and shut again is not a request, so a look adds nothing to Ollama's log
export function portOpen(baseUrl: string, timeoutMs = SCAN_TIMEOUT_MS): Promise<boolean | undefined> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: new URL(baseUrl).hostname.replace(/^\[(.*)\]$/, "$1"), port: Number(portOf(baseUrl)) });
    const done = (open: boolean | undefined) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs, () => done(undefined));
    socket.once("connect", () => done(true));
    socket.once("error", (e: NodeJS.ErrnoException) => done(e.code === "ECONNREFUSED" ? false : undefined));
  });
}

export async function probe(baseUrl: string, timeoutMs = DEFAULT_PROBE_TIMEOUT_MS): Promise<ProbeResult> {
  const port = portOf(baseUrl);
  const where = `port ${port} (${baseUrl})`;
  const unanswered = (r: Exclude<GetResult, { kind: "response" }>): ProbeResult => {
    if (r.kind === "refused") return { kind: "none" };
    if (r.kind === "timeout") {
      return { kind: "wrong-service", port, detail: `Something holds ${where} but did not answer within ${timeoutMs} ms; not starting a server there.` };
    }
    return { kind: "wrong-service", port, detail: `Something on ${where} broke the connection (${r.code}); it is not a working Ollama.` };
  };
  const v = await httpGet(new URL("/api/version", baseUrl).href, timeoutMs);
  if (v.kind !== "response") return unanswered(v);
  const json = parseJson(v.body);
  const decoded = json.ok ? decode(VersionResponse, json.value) : undefined;
  if (v.status !== 200 || !decoded?.ok) {
    const snippet = v.body.slice(0, 80).replace(/\s+/g, " ").trim();
    return {
      kind: "wrong-service",
      port,
      detail: `A service on ${where} is not Ollama: GET /api/version gave HTTP ${v.status}${snippet ? ` "${snippet}"` : ""}.`,
    };
  }
  const root = await httpGet(new URL("/", baseUrl).href, timeoutMs);
  if (root.kind !== "response") return unanswered(root);
  if (!root.body.includes("Ollama is running")) {
    return { kind: "wrong-service", port, detail: `A service on ${where} answers /api/version but GET / does not say "Ollama is running".` };
  }
  return { kind: "ollama", version: decoded.value.version };
}
