// Save as PDF of a markdown file: the print sheet the reply renderer's output is wrapped in.
import { expect, it } from "vitest";
import { PRINT_CSS } from "./markdown-page.ts";

// QA 2026-12-06: a markdown file saved as A4 while a page saved as Letter; both are Letter now
it("a markdown file prints on Letter paper, as a page does", () => {
  expect(PRINT_CSS).toMatch(/@page\{size:Letter[;}]/);
});

it("a printed markdown file keeps typed line breaks and sets maths apart, as the reply does", () => {
  expect(PRINT_CSS).toMatch(/(^|\})p,li,blockquote\{white-space:pre-line\}/);
  expect(PRINT_CSS).toMatch(/(^|\})\.math\{[^}]*\}/);
});
