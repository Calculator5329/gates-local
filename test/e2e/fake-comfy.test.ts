import { spawn } from "node:child_process";
import { expect, it, vi } from "vitest";
import { createComfyClient } from "../../apps/server/src/image/client.ts";
import { fakeComfy } from "./fake-comfy.ts";

it.each([false, true])("an upgraded fake peer reset is expected, but unrelated socket errors still fail (unexpected=%s)", async unexpected => {
  // Isolate the unhandled Socket error so it proves the worker-crash boundary
  // without terminating the unit runner. Use a real TCP reset, not a timer.
  const source = `
    import { createConnection, Socket } from "node:net";
    import { once } from "node:events";
    import { fakeComfy } from ${JSON.stringify(new URL("./fake-comfy.ts", import.meta.url).href)};
    let observed;
    const reset = new Promise(resolve => { observed = resolve; });
    const emit = Socket.prototype.emit;
    Socket.prototype.emit = function(name, ...args) {
      if (name === "error" && args[0]?.code === "ECONNRESET") {
        observed();
        if (${unexpected}) args[0] = Object.assign(new Error("Unexpected peer fault"), { code: "EIO" });
      }
      return emit.call(this, name, ...args);
    };
    const fake = await fakeComfy();
    const address = new URL(fake.url);
    const peer = createConnection({ host: address.hostname, port: Number(address.port) });
    await once(peer, "connect");
    peer.write(["GET /ws HTTP/1.1", "Host: " + address.host, "Upgrade: websocket", "Connection: Upgrade", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13", "", ""].join("\\r\\n"));
    await once(peer, "data");
    peer.resetAndDestroy();
    await reset;
    const response = await fetch(fake.url + "/system_stats");
    if (!response.ok) throw new Error("Fake stopped answering after reset");
    await response.text();
    await fake.close();
    console.log("still answers");
  `;
  const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    // Killed well inside the test timeout, so a stalled child can't outlive the
    // test and keep its fake server's port; the assertion below then reports it.
    const child = spawn(process.execPath, ["--input-type=module", "-e", source], { stdio: ["ignore", "pipe", "pipe"], timeout: 20_000, killSignal: "SIGKILL" });
    let stdout = "", stderr = "";
    child.stdout.on("data", (data: Buffer) => { stdout += data.toString(); });
    child.stderr.on("data", (data: Buffer) => { stderr += data.toString(); });
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
  });
  expect(result.code, result.stderr).toBe(unexpected ? 1 : 0);
  if (unexpected) expect(result.stderr).toContain("EIO");
  else expect(result.stdout).toContain("still answers");
});

it("slowStop() keeps an interrupted picture running for the set time, as the processor ends its step", async () => {
  const fake = await fakeComfy();
  try {
    const comfy = createComfyClient(fake.url);
    const run = async () => {
      const { prompt_id: id } = await (await fetch(`${fake.url}/prompt`, { method: "POST", body: JSON.stringify({ prompt: {} }) })).json() as { prompt_id: string };
      const from = performance.now();
      await comfy.cancelPrompt(id, 5_000);
      return performance.now() - from;
    };
    // today's engine ends it at the interrupt
    expect(await run()).toBeLessThan(400);
    fake.slowStop(120_000);
    const held = run();
    await vi.waitFor(() => expect(fake.stops()).toEqual({ interrupts: 2, holding: 1 }), { timeout: 5_000 });
    fake.slowStop(0);
    await held;
    expect(fake.stops()).toEqual({ interrupts: 2, holding: 0 });
    fake.slowStop(800);
    expect(await run(), "and a set time is kept").toBeGreaterThanOrEqual(750);
    expect(fake.stops()).toEqual({ interrupts: 3, holding: 0 });
  } finally { await fake.close(); }
});

it("gpu() names a CUDA device and progress() reaches an open socket as ComfyUI's frame", async () => {
  const fake = await fakeComfy();
  try {
    expect(await (await fetch(`${fake.url}/system_stats`)).json()).toMatchObject({ devices: [{ type: "cpu" }] });
    fake.gpu();
    expect(await (await fetch(`${fake.url}/system_stats`)).json()).toMatchObject({ devices: [{ type: "cuda" }] });
    const socket = new WebSocket(`${fake.url.replace("http:", "ws:")}/ws?clientId=c`);
    await new Promise((resolve, reject) => { socket.addEventListener("open", resolve); socket.addEventListener("error", reject); });
    const frame = new Promise<unknown>((resolve) => socket.addEventListener("message", (event) => resolve(JSON.parse(String(event.data)))));
    await fetch(`${fake.url}/prompt`, { method: "POST", body: JSON.stringify({ prompt: {} }) });
    fake.progress(2, 5);
    expect(await frame).toEqual({ type: "progress", data: { prompt_id: "p1", value: 2, max: 5 } });
    socket.close();
  } finally { await fake.close(); }
});
