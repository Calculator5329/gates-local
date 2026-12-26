import { describe, expect, it } from "vitest";
import { createCallHold, createTextView, createTools, HOLD_LIMIT, looseCall, parseTextCalls, runLoop, toolDefinitions, type LoopInput } from "./index.ts";
import type { LoopEvent, ModelEvent, ModelMessage, ModelStream, ToolCall } from "./types.ts";

// A model wrote its tool call as the whole reply, in a JSON shape of its own,
// instead of a runtime tool call or the text-mode syntax. The owner's screenshot:
const PROMPT = "A cinematic sci-fi background featuring a massive, high-tech space station orbiting a ringed planet within a vibrant, colorful nebula. The scene includes distant stars, glowing energy fields, and intricate hull details on the station. High-resolution, 8k, photorealistic, epic scale, and dramatic lighting.";
const SCREENSHOT = `{ "action": "image", "action_input": "${PROMPT}" }`;

const withImage = toolDefinitions("linux", { image: true });
const withoutImage = toolDefinitions("linux");

/** Splits a reply into the small pieces a model streams. */
const pieces = (text: string, size = 7) => Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size));

interface Round { deltas?: string[]; content?: string; calls?: unknown[] }
async function run(native: boolean, rounds: Round[], options: { definitions?: typeof withImage; execute?: (call: ToolCall, signal: AbortSignal) => Promise<{ output: string; summary: string }>; log?: string[]; input?: Partial<LoopInput> } = {}) {
  const queued: string[] = [];
  const tools = createTools({ sources: [], image: true, queueImage: async (prompt) => { queued.push(prompt); return { jobId: "job" }; } });
  const requests: ModelMessage[][] = [];
  const executed: ToolCall[] = [];
  const events: LoopEvent[] = [];
  const stream = async function* (messages: readonly ModelMessage[]): AsyncGenerator<ModelEvent> {
    requests.push(structuredClone([...messages]));
    const round = rounds[requests.length - 1] ?? { content: "Finished" };
    const deltas = round.deltas ?? (native && round.content ? [round.content] : []);
    for (const text of deltas) { options.log?.push(`model:${text}`); yield { type: "delta", text }; }
    yield { type: "complete", content: round.content ?? deltas.join(""), calls: round.calls ?? [], stopReason: "stop" };
  };
  for await (const event of runLoop({ messages: [{ role: "user", content: "A sci fi background image" }], native, stream, signal: new AbortController().signal,
    definitions: options.definitions ?? withImage,
    execute: async (call, signal) => { executed.push(call); return options.execute ? options.execute(call, signal) : tools.execute(call, signal); },
    ...options.input,
  })) {
    if (event.type === "delta") options.log?.push(`shown:${event.text}`);
    events.push(event);
  }
  const complete = events.at(-1) as Extract<LoopEvent, { type: "complete" }>;
  const shown = events.flatMap(e => e.type === "delta" ? [e.text] : []).join("");
  return { queued, requests, executed, events, complete, shown };
}

describe("a tool call written as the whole reply is run, not shown (owner screenshot 2026-11-11)", () => {
  it("native path: the screenshot's reply, streamed with no tool_calls, queues one image with its prompt and shows no JSON", async () => {
    const { queued, complete, shown, requests } = await run(true, [{ deltas: pieces(SCREENSHOT) }]);
    expect(queued).toEqual([PROMPT]);
    expect(shown).toBe("");
    expect(complete).toMatchObject({ content: "", tools: [{ name: "image", state: "done" }] });
    expect(requests).toHaveLength(1);
  });
  it("text path: the same reply queues one image with its prompt and shows no JSON", async () => {
    const { queued, complete, shown, requests } = await run(false, [{ content: SCREENSHOT }]);
    expect(queued).toEqual([PROMPT]);
    expect(shown).toBe("");
    expect(complete).toMatchObject({ content: "", tools: [{ name: "image", state: "done" }] });
    expect(requests).toHaveLength(1);
  });
});

// The owner's reply of 2026-11-21: `action` names the tool and its arguments sit beside it.
const DOG = "A cute dog sitting in a lush green field during the golden hour.";
const FLAT = `{ "action": "image", "prompts": [ "${DOG}" ] }`;

describe("a flat call, the tool's fields beside `action`, is run, not shown (owner reply 2026-11-21)", () => {
  for (const native of [true, false]) {
    it(`${native ? "native" : "text"} path: the reply queues one image with its prompt and shows no JSON`, async () => {
      const { queued, complete, shown, requests } = await run(native, [{ deltas: pieces(FLAT), content: FLAT }]);
      expect(queued).toEqual([DOG]);
      expect(shown).toBe("");
      expect(complete).toMatchObject({ content: "", tools: [{ name: "image", state: "done" }] });
      expect(requests).toHaveLength(1);
    });
  }
  it("is a call as a whole fenced block too", () => {
    expect(looseCall("```json\n" + FLAT + "\n```", withImage)).toEqual({ name: "image", arguments: { prompts: [DOG] } });
  });
});

describe("looseCall: the accepted shapes", () => {
  // the image tool takes a list of prompts: one prompt, or a bare string, is a list of one
  const image = { name: "image", arguments: { prompts: ["a ship"] } };
  it.each([
    ['{"name":"image","arguments":{"prompts":["a ship"]}}'],
    ['{"action":"image","action_input":{"prompts":"a ship"}}'],
    ['{"name":"image","arguments":{"prompt":"a ship"}}'],
    ['{"name":"image","parameters":{"prompt":"a ship"}}'],
    ['{"action":"image","action_input":{"prompt":"a ship"}}'],
    ['{"action":"image","action_input":"a ship"}'],
    ['{"tool":"image","tool_input":{"prompt":"a ship"}}'],
    ['{"tool":"image","tool_input":"a ship"}'],
    ['{"function":{"name":"image","arguments":{"prompt":"a ship"}}}'],
    ['{"function":{"name":"image","arguments":"{\\"prompt\\":\\"a ship\\"}"}}'],
    ['{"name":"image","arguments":"{\\"prompt\\":\\"a ship\\"}"}'],
    ['\n  {"name":"image","arguments":{"prompt":"a ship"}}  \n'],
    ['```json\n{"name":"image","arguments":{"prompt":"a ship"}}\n```'],
    ['```\n{"action":"image","action_input":"a ship"}\n```'],
    ['<think>The user wants a picture.</think>\n{"action":"image","action_input":"a ship"}'],
  ])("%s", (text) => {
    expect(looseCall(text, withImage)).toEqual(image);
  });
  it("maps a bare string to the one required string of other tools too, and repairs the way runtime calls are repaired", () => {
    expect(looseCall('{"action":"read","action_input":"/library/docs"}', withImage)).toEqual({ name: "read", arguments: { path: "/library/docs" } });
    expect(looseCall('{"action":"shell","action_input":"ls /library"}', withImage)).toEqual({ name: "shell", arguments: { command: "ls /library" } });
    expect(looseCall('{"name":"read","arguments":{"path":"/library/docs","limit":"20"}}', withImage)).toEqual({ name: "read", arguments: { path: "/library/docs", limit: 20 } });
  });
});

describe("a call with a stray invisible character around it is run, not shown", () => {
  const call = '{"name":"image","arguments":{"prompt":"a ship"}}';
  for (const [name, c] of [["byte-order mark", "\uFEFF"], ["no-break space", "\u00A0"], ["form feed", "\f"]] as const)
    for (const native of [true, false])
      it.each([["before", c + call], ["after", call + c], ["inside a fence", `\`\`\`json\n${c}${call}${c}\n\`\`\``]])(`${name} %s (native ${native})`, async (_where, text) => {
        const { queued, shown } = await run(native, [{ deltas: pieces(text) }]);
        expect(shown).toBe("");
        expect(queued).toEqual(["a ship"]);
      });
});

describe("tool definitions use only the schema words a text call is checked against", () => {
  // fitsProperty and fitsDefinition read these; a new word in a definition needs its check first.
  const CHECKED = ["items", "minItems", "minimum", "type"];
  const unchecked = (property: object): string[] => Object.entries(property).flatMap(([key, value]) => [...(CHECKED.includes(key) ? [] : [key]), ...(key === "items" ? unchecked(value as object) : [])]);
  it.each(["linux", "win32"] as const)("%s", platform => {
    for (const { function: tool } of toolDefinitions(platform, { image: true, workspace: true })) {
      expect(Object.keys(tool.parameters).toSorted(), tool.name).toEqual(["additionalProperties", "properties", "required", "type"]);
      for (const [name, property] of Object.entries(tool.parameters.properties)) expect(unchecked(property as object), `${tool.name}.${name}`).toEqual([]);
    }
  });
  it("sees a word that is not checked, in a list's items too", () => {
    expect(unchecked({ type: "integer", maximum: 5 })).toEqual(["maximum"]);
    expect(unchecked({ type: "array", items: { type: "string", enum: ["a"] } })).toEqual(["enum"]);
  });
});

describe("looseCall: not a call", () => {
  it.each([
    ["prose beside the object", 'Here is an example tool call:\n{"name":"image","arguments":{"prompt":"a ship"}}'],
    ["prose after the object", '{"name":"image","arguments":{"prompt":"a ship"}}\nThat is how a call looks.'],
    ["prose beside a fence", 'Example:\n```json\n{"name":"image","arguments":{"prompt":"a ship"}}\n```'],
    ["two objects", '{"name":"image","arguments":{"prompt":"a ship"}}\n{"name":"image","arguments":{"prompt":"a car"}}'],
    ["an array of calls", '[{"name":"image","arguments":{"prompt":"a ship"}}]'],
    ["a name that is not a tool", '{"name":"weather","arguments":{"city":"Paris"}}'],
    ["a name that is not a tool, with arguments another tool would take", '{"name":"draw","arguments":{"prompt":"a ship"}}'],
    ["a person, not a call", '{"name":"Ada","age":36}'],
    ["a missing required field", '{"name":"image","arguments":{}}'],
    ["an empty required string", '{"action":"image","action_input":""}'],
    ["a field the tool does not take", '{"name":"image","arguments":{"prompt":"a ship","size":"8k"}}'],
    ["a field of the wrong type", '{"name":"read","arguments":{"path":"/library/docs","limit":"many"}}'],
    ["a bare string for a tool without one required string", '{"action":"image","action_input":42}'],
    ["keys beyond the shape", '{"name":"image","arguments":{"prompt":"a ship"},"id":"1"}'],
    ["a shape not on the list", '{"tool_name":"image","input":{"prompt":"a ship"}}'],
    ["a fence that never closes", '```json\n{"name":"image","arguments":{"prompt":"a ship"}}'],
    ["a call inside thinking only", '<think>{"name":"image","arguments":{"prompt":"a ship"}}</think>'],
    ["prose that quotes a flat call", 'A call looks like this: {"action":"image","prompts":["a ship"]}'],
    ["a flat call beside prose in a fence", 'Example:\n```json\n{"action":"image","prompts":["a ship"]}\n```'],
    ["a flat call with a field the tool does not take", '{"action":"image","prompts":["a ship"],"size":"8k"}'],
    ["a flat call whose field does not fit", '{"action":"image","prompts":[]}'],
    ["a flat call naming a tool not offered", '{"action":"draw","prompts":["a ship"]}'],
    ["a flat call with `action` not first", '{"prompts":["a ship"],"action":"image"}'],
    ["a flat call under `name`, not `action`", '{"name":"image","prompts":["a ship"]}'],
  ])("%s", (_, text) => {
    expect(looseCall(text, withImage)).toBeUndefined();
  });
  it("the image tool when this turn did not offer it", () => {
    expect(looseCall(SCREENSHOT, withoutImage)).toBeUndefined();
  });
  it("nothing is a call when no tools are offered", () => {
    expect(looseCall(SCREENSHOT, [])).toBeUndefined();
  });
});

describe("the reply stays an answer when it is not a call", () => {
  const example = 'Here is an example tool call in JSON:\n\n```json\n{"action":"image","action_input":"a ship"}\n```\n\nThe app would run it.';
  it.each([true, false])("asked for an example, the person sees prose plus JSON and nothing runs (native %s)", async (native) => {
    const { executed, complete, shown } = await run(native, [{ deltas: native ? pieces(example) : undefined, content: example }]);
    expect(executed).toEqual([]);
    expect(complete.content).toBe(example);
    expect(shown).toBe(example);
  });
  it.each([true, false])("a JSON-only answer that is not a call is shown as it is today (native %s)", async (native) => {
    const answer = '{"name":"Ada","age":36}';
    const { executed, complete, shown } = await run(native, [{ deltas: native ? pieces(answer, 4) : undefined, content: answer }]);
    expect(executed).toEqual([]);
    expect(complete.content).toBe(answer);
    expect(shown).toBe(answer);
  });
  it("the screenshot's reply when the turn did not offer the image tool is shown as it is today", async () => {
    const { executed, complete, shown } = await run(true, [{ deltas: pieces(SCREENSHOT) }], { definitions: withoutImage });
    expect(executed).toEqual([]);
    expect(complete.content).toBe(SCREENSHOT);
    expect(shown).toBe(SCREENSHOT);
  });
  it("native path: a round with real tool_calls runs only those; JSON text beside them is not a second call", async () => {
    const text = '{"name":"read","arguments":{"path":"/library/other"}}';
    const { executed } = await run(true, [{ deltas: [text], calls: [{ name: "read", arguments: { path: "/library/docs" } }] }],
      { execute: async () => ({ output: "ok", summary: "Read" }) });
    expect(executed).toEqual([{ name: "read", input: { path: "/library/docs" } }]);
  });
});

describe("streaming: the held text", () => {
  it("never flashes a call: no delta of the screenshot's JSON is shown at any point", async () => {
    const log: string[] = [];
    await run(true, [{ deltas: pieces(SCREENSHOT, 3) }], { log });
    expect(log.filter(entry => entry.startsWith("shown:"))).toEqual([]);
    expect(log.filter(entry => entry.startsWith("model:")).length).toBeGreaterThan(50);
  });
  it("a fenced call never flashes either", async () => {
    const log: string[] = [];
    const { queued } = await run(true, [{ deltas: pieces("```json\n" + SCREENSHOT + "\n```", 3) }], { log });
    expect(queued).toEqual([PROMPT]);
    expect(log.filter(entry => entry.startsWith("shown:"))).toEqual([]);
  });
  it("a plain reply's first text is shown right after the model's first piece, as before", async () => {
    // Measured as model pieces produced before the first shown text: 1 before this change and after.
    for (const definitions of [[], withImage]) {
      const log: string[] = [];
      await run(true, [{ deltas: ["Here", " is", " a", " plain", " reply."] }], { log, definitions });
      expect(log.slice(0, 3)).toEqual(["model:Here", "shown:Here", "model: is"]);
    }
  });
  it("leading white space is held as before, and a reply that starts with anything but { is released at once", async () => {
    const log: string[] = [];
    await run(true, [{ deltas: ["\n", "  ", "Sure", ", here"] }], { log });
    expect(log.slice(0, 5)).toEqual(["model:\n", "model:  ", "model:Sure", "shown:\n  Sure", "model:, here"]);
  });
  it("a fenced code answer is released when its first line after the fence cannot start a call", async () => {
    const log: string[] = [];
    await run(true, [{ deltas: ["```", "python\n", "print", "(1)\n```"] }], { log });
    expect(log.indexOf("shown:```python\nprint")).toBe(log.indexOf("model:print") + 1);
  });
  it("JSON whose name is not an offered tool is released the moment that name closes, before the rest of the reply arrives", async () => {
    const log: string[] = [];
    const { shown } = await run(true, [{ deltas: ['{"name":', '"Ada",', '"age":36}', "\n\nThat", " is Ada."] }], { log });
    expect(log.indexOf('shown:{"name":"Ada",')).toBe(log.indexOf('model:"Ada",') + 1);
    expect(shown).toBe('{"name":"Ada","age":36}\n\nThat is Ada.');
  });
  it("a reply that starts with { but cannot be a JSON object is released at its next piece", async () => {
    const log: string[] = [];
    await run(true, [{ deltas: ["{", "\\displaystyle", ' x" }', " is the formula."] }], { log });
    expect(log.indexOf("shown:{\\displaystyle")).toBe(log.indexOf("model:\\displaystyle") + 1);
  });
  it("text after a closed call object releases everything at once", async () => {
    const log: string[] = [];
    const call = '{"action":"image","action_input":"a ship"}';
    const { executed, shown } = await run(true, [{ deltas: [call, " is what I would send."] }], { log });
    expect(executed).toEqual([]);
    expect(log.indexOf(`shown:${call} is what I would send.`)).toBe(log.indexOf("model: is what I would send.") + 1);
    expect(shown).toBe(`${call} is what I would send.`);
  });
});

describe("the next round's history is well formed for the path in use", () => {
  const call = '{"name":"read","arguments":{"path":"/library/docs"}}';
  it("native: the recovered call goes back as an assistant message with tool_calls, then the tool result", async () => {
    const { requests, complete } = await run(true, [{ deltas: [call] }, { content: "The docs folder has two files." }],
      { execute: async () => ({ output: "a.md\nb.md", summary: "Listed a library folder" }) });
    expect(requests).toHaveLength(2);
    expect(requests[1]!.slice(1)).toEqual([
      { role: "assistant", content: "", tool_calls: [{ function: { name: "read", arguments: { path: "/library/docs" } } }] },
      { role: "tool", tool_name: "read", content: "a.md\nb.md" },
    ]);
    expect(complete).toMatchObject({ content: "The docs folder has two files.", tools: [{ name: "read", state: "done" }] });
  });
  it("text: the model's own words go back as the assistant message, then the labelled observation", async () => {
    const { requests, complete } = await run(false, [{ content: call }, { content: "The docs folder has two files." }],
      { execute: async () => ({ output: "a.md\nb.md", summary: "Listed a library folder" }) });
    expect(requests).toHaveLength(2);
    expect(requests[1]![1]).toEqual({ role: "assistant", content: call });
    expect(requests[1]![2]).toMatchObject({ role: "user", content: expect.stringContaining('<tool_result name="read">a.md\nb.md</tool_result>') });
    expect(requests[1]).toHaveLength(3);
    expect(complete).toMatchObject({ content: "The docs folder has two files." });
  });
});

// A call cut off mid-object: held, never shown, until the round ends.
const HELD = ['{"name":"image",', '"arguments":{"prompt":"a sh'];
/** One native round from `stream`, run to the turn's end or its error: the text shown (the app saves exactly this) and the error. */
async function endEarly(stream: (signal: AbortSignal) => AsyncIterable<ModelEvent>, input: Partial<LoopInput> = {}) {
  const stop = input.signal ? undefined : new AbortController();
  const shown: string[] = [];
  let error: Error | undefined;
  const modelStream: ModelStream = (_, options) => stream(options!.signal!);
  try {
    for await (const event of runLoop({ messages: [{ role: "user", content: "A sci fi background image" }], native: true, stream: modelStream, signal: stop?.signal ?? input.signal!,
      definitions: withImage, execute: async () => ({ output: "", summary: "" }), ...input })) {
      if (event.type === "delta") shown.push(event.text);
    }
  } catch (e) { error = e as Error; }
  return { shown: shown.join(""), error };
}
const never = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));

describe("held text is shown, and so saved, when the round ends early", () => {
  it("the person presses Stop", async () => {
    const stop = new AbortController();
    const { shown, error } = await endEarly(async function* (signal) {
      for (const text of HELD) yield { type: "delta", text };
      stop.abort(new Error("Stopped by the person"));
      await never(signal);
    }, { signal: stop.signal });
    expect(error?.message).toBe("Stopped by the person");
    expect(shown).toBe(HELD.join(""));
  });
  it("the stream fails", async () => {
    const { shown, error } = await endEarly(async function* () {
      for (const text of HELD) yield { type: "delta", text };
      throw new Error("connection reset");
    });
    expect(error?.message).toBe("connection reset");
    expect(shown).toBe(HELD.join(""));
  });
  it("the stall guard fires", async () => {
    const { shown, error } = await endEarly(async function* (signal) {
      for (const text of HELD) yield { type: "delta", text };
      await never(signal);
    }, { stallMs: 20 });
    expect(error?.message).toMatch(/stopped sending/);
    expect(shown).toBe(HELD.join(""));
  });
  it("the stream ends without a done line", async () => {
    const { shown, error } = await endEarly(async function* () {
      for (const text of HELD) yield { type: "delta", text };
    });
    expect(error?.message).toBe("The model stream ended without a done line");
    expect(shown).toBe(HELD.join(""));
  });
});

describe("the hold ends as soon as the text cannot be a call", () => {
  it('a JSON answer {"users": [ is shown at the piece that closes "users"', async () => {
    const log: string[] = [];
    const answer = ['{"us', 'ers"', ': [', '{"id":1}', "]}"];
    const { shown } = await run(true, [{ deltas: answer }], { log });
    expect(log.indexOf('shown:{"users"')).toBe(log.indexOf('model:ers"') + 1);
    expect(shown).toBe(answer.join(""));
  });
  it('{"name":"draw", is shown at the piece that closes "draw": no tool by that name is offered', async () => {
    const log: string[] = [];
    const answer = ['{"name":"dr', 'aw",', '"arguments":', '{"prompt":"a ship"}}'];
    const { shown, executed } = await run(true, [{ deltas: answer }], { log });
    expect(log.indexOf('shown:{"name":"draw",')).toBe(log.indexOf('model:aw",') + 1);
    expect(shown).toBe(answer.join(""));
    expect(executed).toEqual([]);
  });
  it("a call-shaped object is shown when a third key starts, or when the second key is not the first one's partner", async () => {
    for (const [answer, at] of [
      [['{"name":"image",', '"arguments":{"prompt":"a ship"}', ',"id"', ':"1"}'], ',"id"'],
      [['{"name":"image",', '"prompt"', ':"a ship"}'], '"prompt"'],
      [['{"action":"image",', '"arguments"', ':"a ship"}'], '"arguments"'],
    ] as const) {
      const log: string[] = [];
      const { shown, executed } = await run(true, [{ deltas: [...answer] }], { log });
      expect(log.indexOf(`model:${at}`)).toBeGreaterThan(0);
      expect(log[log.indexOf(`model:${at}`) + 1]).toMatch(/^shown:/);
      expect(shown).toBe(answer.join(""));
      expect(executed).toEqual([]);
    }
  });
  it.each([
    ['{"arguments":', '[', '1,2],"x":1}'],
    ['{"parameters":', '1', '2,"x":1}'],
    ['{"tool_input":', 'null', ',"x":1}'],
    ['{"name":"image","arguments": ', '[', '"a ship"]}'],
  ])("%s%s is shown at once: arguments are an object or a string", async (...answer) => {
    const log: string[] = [];
    const { shown, executed } = await run(true, [{ deltas: answer }], { log });
    expect(log.findIndex(entry => entry.startsWith("shown:"))).toBe(2);
    expect(shown).toBe(answer.join(""));
    expect(executed).toEqual([]);
  });
  it(`held text past ${HOLD_LIMIT} characters is shown at the piece that passes the limit and is never a call`, async () => {
    const call = `{"name":"image","arguments":{"prompt":"${"a ship ".repeat(1300)}"}}`;
    expect(call.length).toBeGreaterThan(HOLD_LIMIT);
    const answer = pieces(call, 100);
    const passing = answer.findIndex((_, i) => answer.slice(0, i + 1).join("").length > HOLD_LIMIT);
    for (const native of [true, false]) {
      const log: string[] = [];
      const { shown, executed } = await run(native, [{ deltas: native ? answer : undefined, content: call }], { log });
      expect(executed).toEqual([]);
      expect(shown).toBe(call);
      // Pieces 0 to `passing` arrive held, then the first text is shown.
      if (native) expect(log.findIndex(entry => entry.startsWith("shown:"))).toBe(passing + 1);
    }
    expect(looseCall(call, withImage)).toBeUndefined();
  });
  it("the screenshot's reply shows no JSON however it is split", async () => {
    for (let size = 1; size <= SCREENSHOT.length; size++) {
      for (const text of [SCREENSHOT, "```json\n" + SCREENSHOT + "\n```"]) {
        const hold = createCallHold(withImage);
        expect(pieces(text, size).every(piece => hold.push(piece)), `pieces of ${size}`).toBe(true);
      }
    }
    for (let at = 1; at < SCREENSHOT.length; at++) {
      const hold = createCallHold(withImage);
      expect(hold.push(SCREENSHOT.slice(0, at)) && hold.push(SCREENSHOT.slice(at)), `split at ${at}`).toBe(true);
    }
  });
  it("every accepted shape is held to its last character, one character at a time", () => {
    for (const text of [
      '{"function":{"name":"image","arguments":{"prompt":"a ship"}}}',
      '{"arguments":{"prompt":"a ship"},"name":"image"}',
      '{"tool_input":"a ship","tool":"image"}',
      '{"name":"bash","arguments":{"command":"ls /library"}}',
      '{"name":"im\\u0061ge","parameters":{"prompt":"a \\"ship\\" {at} [sea]"}}',
      '```json\r\n{"name":"image","arguments":"{\\"prompt\\":\\"a ship\\"}"}\r\n```\n',
      // an escaped quote, then a closing brace inside the string: without escapes read, the object would seem to end early
      '{"name":"image","arguments":{"prompt":"a neon sign reading \\"}\\" over a door"}}',
      // a fence word with a dash
      '```tool-code\n{"name":"image","arguments":{"prompt":"a ship"}}\n```',
      // the flat shape: the tool's own fields beside `action`
      FLAT,
      '{"action":"read","path":"/library/docs","limit":20}',
    ]) {
      expect(looseCall(text, withImage), text).toBeDefined();
      const hold = createCallHold(withImage);
      expect([...text].every(c => hold.push(c)), text).toBe(true);
    }
  });
  it("a 32K-character JSON reply costs scanning linear in its length, whether it is an answer or held as a call", async () => {
    const answer = JSON.stringify({ rows: Array.from({ length: 800 }, (_, i) => ({ id: i, label: `row label ${i}` })) }, null, 1).slice(0, 32000);
    const call = `{"name":"image","arguments":{"prompt":"${"a ship ".repeat(4600)}"}}`;
    for (const text of [answer, call]) {
      expect(text.length).toBeGreaterThanOrEqual(32000);
      const hold = createCallHold(withImage);
      for (const piece of pieces(text, 4)) hold.push(piece);
      expect(hold.scanned).toBeLessThanOrEqual(text.length);
    }
  });
});

describe("text still held as a possible call when the tool deadline cuts the round", () => {
  it("is not shown or saved; the model alone gets it back, as its unfinished reply", async () => {
    const requests: ModelMessage[][] = [];
    const stream: ModelStream = async function* (messages, options) {
      requests.push(structuredClone([...messages]));
      if (options?.tools === false) {
        yield { type: "delta", text: "Done." };
        yield { type: "complete", content: "Done.", calls: [], stopReason: "stop" };
        return;
      }
      for (const text of HELD) yield { type: "delta", text };
      await never(options!.signal!);
    };
    const events: LoopEvent[] = [];
    for await (const event of runLoop({ messages: [{ role: "user", content: "A sci fi background image" }], native: true, stream, signal: new AbortController().signal,
      definitions: withImage, execute: async () => ({ output: "", summary: "" }), toolTimeBudgetMs: 30 })) events.push(event);
    expect(events.flatMap(e => e.type === "delta" ? [e.text] : []).join("")).toBe("Done.");
    expect(events.at(-1)).toMatchObject({ type: "complete", content: "Done." });
    expect(requests.at(-1)!.at(-2)).toEqual({ role: "assistant", content: HELD.join("") });
  });
  it("Stop during the final answer after that ends the turn as a Stop: nothing held is shown and nothing runs", async () => {
    const stop = new AbortController();
    const executed: ToolCall[] = [];
    const { shown, error } = await endEarly(async function* () { /* the stream below stands in */ }, { signal: stop.signal, toolTimeBudgetMs: 30,
      execute: async call => { executed.push(call); return { output: "", summary: "" }; },
      stream: async function* (_messages, options) {
        if (options?.tools === false) stop.abort(new Error("Stopped by the person"));
        else for (const text of HELD) yield { type: "delta", text };
        await never(options!.signal!);
      } });
    expect(error?.message).toBe("Stopped by the person");
    expect(shown).toBe("");
    expect(executed).toEqual([]);
  });
});
describe("a round with no tools offered holds nothing and recovers nothing: the reply is the answer", () => {
  const call = '{"name":"read","arguments":{"path":"/library/other"}}';
  const first = { calls: [{ name: "read", arguments: { path: "/library/docs" } }] };
  it.each([true, false])("the output budget is spent, then the final reply is a call-shaped object (native %s)", async (native) => {
    const log: string[] = [];
    const { executed, complete, shown } = await run(native, [native ? first : { content: `<tool_call>${JSON.stringify(first.calls[0])}</tool_call>` }, { deltas: native ? pieces(call, 5) : undefined, content: call }],
      { log, input: { numCtx: 1000 }, execute: async () => ({ output: "x".repeat(3000), summary: "Read" }) });
    expect(executed).toHaveLength(1);
    expect(shown).toBe(call);
    expect(complete.content).toBe(call);
    if (native) expect(log.indexOf(`shown:${call.slice(0, 5)}`)).toBe(1 + log.indexOf(`model:${call.slice(0, 5)}`));
  });
  it.each([true, false])("the tool phase runs out of time, then the final reply is a call-shaped object (native %s)", async (native) => {
    const { executed, complete, shown } = await run(native, [native ? first : { content: `<tool_call>${JSON.stringify(first.calls[0])}</tool_call>` }, { deltas: native ? pieces(call, 5) : undefined, content: call }],
      { input: { toolTimeBudgetMs: 20 }, execute: (_, signal) => never(signal) });
    expect(executed).toHaveLength(1);
    expect(shown).toBe(call);
    expect(complete.content).toBe(call);
  });
});

describe("text still held when the round ends is shown in full", () => {
  it.each([
    ["a fenced call that never closes", ["```json\n", '{"name":"image",', '"arguments":{"prompt":"a ship"}}']],
    ["an object that never closes", ['{"name":"image",', '"arguments":{"prompt":', '"a ship"']],
    ["prose that opens like JSON", ['{"Hello,', '" she said', ", and left."]],
  ])("%s", async (_, deltas) => {
    const { shown, complete, executed } = await run(true, [{ deltas }]);
    expect(shown).toBe(deltas.join(""));
    expect(complete.content).toBe(deltas.join(""));
    expect(executed).toEqual([]);
  });
});

describe("fitsDefinition: an integer below its minimum does not fit", () => {
  it.each([
    ['{"name":"read","arguments":{"path":"/library/docs","limit":0}}', undefined],
    ['{"name":"read","arguments":{"path":"/library/docs","offset":-1}}', undefined],
    ['{"name":"read","arguments":{"path":"/library/docs","limit":1}}', { name: "read", arguments: { path: "/library/docs", limit: 1 } }],
    ['{"name":"read","arguments":{"path":"/library/docs","offset":0}}', { name: "read", arguments: { path: "/library/docs", offset: 0 } }],
  ])("%s", (text, expected) => {
    expect(looseCall(text, withImage)).toEqual(expected);
  });
});

// A model with no tool calling writes its calls as text. Its reply was shown only once whole,
// so with anything in the Library a plain answer arrived all at once after a long wait.
describe("text mode: the answer is shown as it comes while it cannot be a call", () => {
  it("a plain reply's first text is shown right after the model's first piece", async () => {
    const log: string[] = [];
    const { shown, complete } = await run(false, [{ deltas: ["Here", " is", " a", " plain", " reply."] }], { log });
    expect(log.slice(0, 3)).toEqual(["model:Here", "shown:Here", "model: is"]);
    expect(shown).toBe("Here is a plain reply.");
    expect(complete.content).toBe(shown);
  });
  it("text before a call is shown as it comes, the call never is, and it runs", async () => {
    const log: string[] = [];
    const call = '<tool_call>{"name":"image","arguments":{"prompt":"a ship"}}</tool_call>';
    const { queued, shown, complete } = await run(false, [{ deltas: ["Making ", "it now.", ...pieces(call, 4)] }], { log });
    expect(queued).toEqual(["a ship"]);
    expect(log.indexOf("shown:Making")).toBe(log.indexOf("model:Making ") + 1);
    expect(shown).toBe("Making it now.");
    expect(complete.content).toBe(shown);
  });
  it("a fenced call after prose is never shown; a code answer's fence is, line by line", async () => {
    const log: string[] = [];
    const fenced = "```json\n" + JSON.stringify({ name: "image", arguments: { prompt: "a ship" } }) + "\n```";
    const { queued, shown } = await run(false, [{ deltas: ["Sure.\n", ...pieces(fenced, 3)] }], { log });
    expect(queued).toEqual(["a ship"]);
    expect(shown).toBe("Sure.");
    expect(log.indexOf("shown:Sure.")).toBe(log.indexOf("model:Sure.\n") + 1);
    const code: string[] = [];
    await run(false, [{ deltas: ["Run:\n", "```", "sh\n", "df -h", "\n```", "\nDone."] }], { log: code });
    expect(code.indexOf("shown:\n```sh")).toBe(code.indexOf("model:sh\n") + 1);
  });
  it("a whole-reply JSON call is held and run, as in native mode", async () => {
    const log: string[] = [];
    const { queued } = await run(false, [{ deltas: pieces(SCREENSHOT, 3) }], { log });
    expect(queued).toEqual([PROMPT]);
    expect(log.filter(entry => entry.startsWith("shown:"))).toEqual([]);
  });
  it("thinking written into the reply is never shown", async () => {
    const { shown } = await run(false, [{ deltas: ["<thi", "nk>plan", " it</th", "ink>", "The answer."] }]);
    expect(shown).toBe("The answer.");
  });
  // Every way a reply can be cut into pieces: the text shown as it came is always the start of what
  // the parser makes of the whole reply, which is what was shown before this change, whole.
  const replies = [
    "Plain answer.\n\nWith two paragraphs.  ",
    '  Leading space, then <tool_call>{"name":"read","arguments":{"path":"/library/a"}}</tool_call> and after.',
    'Text <TOOL_CALL>{"name":"read","arguments":{"path":"/library/a"}}</TOOL_CALL>',
    'One\n```json\n{"name":"read","arguments":{"path":"/library/a"}}\n```\nTwo',
    '```json\n{"answer":42}\n```\nand ```json\n{"name":"read","arguments":{}}\n```',
    "Code:\n```python\nprint(1)\n```\nthen ````json\n{\"name\":\"read\",\"arguments\":{}}\n````",
    "Inline `code` and `` two `` ticks, a < b and <tool_ and <toolbox>.",
    "<think>hidden <tool_call></think>Shown```\n``` ```tool_code \n{\"name\":\"read\",\"parameters\":{}}```",
    "A</think> stray close, <think>open never closed",
    "Unfinished <tool_call>{\"name\":",
    "Windows lines\r\n```JSON\r\n{\"name\":\"read\",\"arguments\":{}}\r\n```\r\n",
  ];
  it.each(replies)("%j: what streams is the start of the parsed answer, at every piece size", (reply) => {
    const answer = parseTextCalls(reply).content;
    for (let size = 1; size <= 9; size++) {
      const view = createTextView();
      const shown = pieces(reply, size).map(piece => view.push(piece).shown).join("");
      expect(answer.startsWith(shown), `size ${size}: ${JSON.stringify(shown)}`).toBe(true);
      expect(shown).not.toMatch(/<tool_call|<\/?think>/i);
    }
  });
  it.each(replies)("%j: the saved reply is what was shown, and the parsed answer", async (reply) => {
    for (const size of [1, 4, 9]) {
      const { shown, complete } = await run(false, [{ deltas: pieces(reply, size) }, { content: "" }], { definitions: [] });
      expect(complete.content).toBe(shown);
      expect(shown.startsWith(parseTextCalls(reply).content)).toBe(true);
    }
  });
});

const tag = (name: string, args: Record<string, unknown>) => `<tool_call>${JSON.stringify({ name, arguments: args })}</tool_call>`;
describe("write and edit bodies in fenced blocks after a text-mode call", () => {
  it("write takes one block and edit takes two, old then new, each line kept with its newline", () => {
    const reply = `Saving.\n${tag("write", { path: "a.md" })}\n\`\`\`markdown\n# Plan\n\n- one\n\`\`\`\n${tag("edit", { path: "a.md" })}\n\`\`\`\n- one\n\`\`\`\n~~~\n- two\n~~~\nDone.`;
    const parsed = parseTextCalls(reply);
    expect(parsed.calls).toEqual([
      { name: "write", arguments: { path: "a.md", content: "# Plan\n\n- one\n" } },
      { name: "edit", arguments: { path: "a.md", old: "- one\n", new: "- two\n" } },
    ]);
    expect(parsed.errors).toEqual([]);
    expect(parsed.content).toBe("Saving.\n\n\nDone.");
  });
  it("a longer fence holds text with ``` in it, and an empty block is an empty file", () => {
    const readme = "Run:\n```sh\nmake\n```\n";
    const parsed = parseTextCalls(`${tag("write", { path: "README.md" })}\n\`\`\`\`\n${readme}\`\`\`\`\n${tag("write", { path: "empty.txt" })}\n\`\`\`\n\`\`\``);
    expect(parsed.calls).toEqual([
      { name: "write", arguments: { path: "README.md", content: readme } },
      { name: "write", arguments: { path: "empty.txt", content: "" } },
    ]);
  });
  it("keeps CRLF line ends as written", () => {
    expect(parseTextCalls(`${tag("write", { path: "w.bat" })}\r\n\`\`\`\r\necho a\r\n\`\`\`\r\n`).calls)
      .toEqual([{ name: "write", arguments: { path: "w.bat", content: "echo a\r\n" } }]);
  });
  it("content given in the JSON wins, and the block after it stays in the reply", () => {
    const parsed = parseTextCalls(`${tag("write", { path: "a.txt", content: "from json" })}\n\`\`\`\nnot taken\n\`\`\``);
    expect(parsed.calls).toEqual([{ name: "write", arguments: { path: "a.txt", content: "from json" } }]);
    expect(parsed.content).toContain("not taken");
  });
  it("a block that never closes is an error, not a file cut short", () => {
    const parsed = parseTextCalls(`${tag("write", { path: "a.txt" })}\n\`\`\`\nhalf a fi`);
    expect(parsed.calls).toEqual([]);
    expect(parsed.errors).toEqual(["The content block after the write call never closed"]);
  });
  it("a call written in a json fence takes its body from the block after it", () => {
    const parsed = parseTextCalls(`\`\`\`json\n{"name":"write","arguments":{"path":"n.txt"}}\n\`\`\`\n\`\`\`\nhello\n\`\`\`\nSaved.`);
    expect(parsed.calls).toEqual([{ name: "write", arguments: { path: "n.txt", content: "hello\n" } }]);
    expect(parsed.content).toBe("Saved.");
  });
  it("other tools take no block, so a fence after a read stays in the reply", () => {
    const parsed = parseTextCalls(`${tag("read", { path: "/library/a" })}\n\`\`\`\nquoted\n\`\`\``);
    expect(parsed.calls).toEqual([{ name: "read", arguments: { path: "/library/a" } }]);
    expect(parsed.content).toContain("quoted");
  });
});
