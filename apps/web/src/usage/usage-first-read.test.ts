// What Usage draws before its first read has answered, and when that read fails.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { UsageData } from "./usage.ts";

const shown = vi.hoisted(() => ({ data: { read: null, failed: false } as UsageData }));
vi.mock("../lib/session/index.ts", () => ({ closeUsage: vi.fn(), usageData: { subscribe: () => () => undefined, get: () => shown.data, retry: vi.fn() } }));

const draw = async (data: UsageData) => {
  shown.data = data;
  const { Usage } = await import("./Usage.tsx");
  return renderToStaticMarkup(createElement(Usage));
};
const many = (html: string, what: RegExp) => [...html.matchAll(what)].length;
const now = Date.now();
const READ: UsageData = {
  failed: false,
  read: {
    models: ["qwen3.5:9b"],
    rows: [{ hour: Math.floor(now / 3_600_000) * 3_600_000, model: "qwen3.5:9b", promptTokens: 1000, completionTokens: 50, replies: 1, decodeMs: 1000, decodeTokens: 50, readMs: 10, readTokens: 1000, wallMs: 2000 }],
  },
};
beforeEach(() => { shown.data = { read: null, failed: false }; });

it("a slow read finds its grid lines, dates, column heads and rows already in place", async () => {
  const waiting = await draw({ read: null, failed: false });
  const landed = await draw(READ);
  for (const part of [/class="us-gl"/g, /class="us-x /g, /<th scope="col"/g]) expect(many(waiting, part), String(part)).toBe(many(landed, part));
  expect(waiting.match(/<th scope="row">/g), "rows held by placeholders").toHaveLength(3);
  expect(landed).not.toContain("us-ph");
});

it("a failed read says so once with a Retry, and leaves nothing grey as if it were still coming", async () => {
  const html = await draw({ read: null, failed: true });
  expect(html).toMatch(/Couldn&#x27;t read usage\.<button[^>]*>Retry<\/button>/);
  expect(html).not.toContain("us-ph");
  expect(many(html, /<b>–<\/b>/g)).toBe(4);
  expect(html).not.toContain('<th scope="row">');
});
