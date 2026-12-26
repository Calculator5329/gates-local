import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";

export const SERVER_LOG_MAX_BYTES = 1024 * 1024;

function sizeOf(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

// why: an error quotes the words it failed on, and a chat's words never go in the log
function withoutQuoted(line: string): string {
  // why: a schema error names the broken field on its own line, by path and never by value
  if (/^\[server\]\s+at \["/.test(line)) return line;
  // external: Ollama quotes a model's unreadable tool call as raw='...'
  const said = line.replace(/raw='.*'/, "raw='…'");
  const from = said.indexOf('"');
  if (from < 0) return said;
  const to = said.lastIndexOf('"');
  return to === from ? `${said.slice(0, from)}"…` : `${said.slice(0, from)}"…"${said.slice(to + 1)}`;
}

export function openServerLog(dataDir: string, now: () => number = Date.now): (line: string) => void {
  const file = path.join(dataDir, "logs", "server.log");
  let size = sizeOf(file);
  return (line) => {
    const entry = `${new Date(now()).toISOString()} ${withoutQuoted(line)}\n`;
    const bytes = Buffer.byteLength(entry);
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      if (size > 0 && size + bytes > SERVER_LOG_MAX_BYTES) {
        renameSync(file, `${file}.1`);
        size = 0;
      }
      appendFileSync(file, entry, { mode: 0o600 });
      size += bytes;
    } catch {}
  };
}
