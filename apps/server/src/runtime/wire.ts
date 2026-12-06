import { ChatWireError } from "./engine.ts";

// external: Ollama may send a whole reply, page and all, as one stream line
export const STREAM_LINE_LIMIT = 8 * 1024 * 1024;
export const STREAM_LINE_TOO_LONG = "Model stream line exceeded its size limit";

export function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as { cause?: unknown }).cause;
  return cause instanceof Error ? `${error.message}: ${cause.message}` : error.message;
}

// why: a chat turn's own signal only; a reply may run for minutes
export async function postStream(fetcher: typeof fetch, url: URL, body: unknown, signal: AbortSignal | undefined): Promise<ReadableStream<Uint8Array>> {
  const where = { url: url.href };
  let response: Response;
  try {
    response = await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });
  } catch (error) {
    throw new ChatWireError("connect", `${url.href}: ${describe(error)}`, { ...where, cause: error });
  }
  if (!response.ok) {
    let text = "";
    // why: a body that cannot be read leaves the HTTP status to report the error
    try {
      text = await response.text();
    } catch {}
    throw new ChatWireError("http", text, { ...where, status: response.status });
  }
  if (!response.body) throw new ChatWireError("no-body", "HTTP 200 with no body", where);
  return response.body;
}

// why: a whole read is checked for a too-long line before any line of it is handed on
export async function* streamLines(body: ReadableStream<Uint8Array>, where: { url: string }): AsyncGenerator<string, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch (error) {
        throw new ChatWireError("read", `stream broke: ${describe(error)}`, { ...where, cause: error });
      }
      if (chunk.done) buffer += decoder.decode();
      else buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = chunk.done ? "" : (lines.pop() ?? "");
      if (buffer.length > STREAM_LINE_LIMIT || lines.some((raw) => raw.length > STREAM_LINE_LIMIT)) throw new ChatWireError("line-too-long", STREAM_LINE_TOO_LONG, where);
      for (const raw of lines) {
        const line = raw.trim();
        if (line !== "") yield line;
      }
      if (chunk.done) return;
    }
  } finally {
    // external: in Node, a stream reader's cancel() on an ended body does nothing
    await reader.cancel().catch(() => undefined);
  }
}
