import { execFileSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";

// The listing goes to a file, not a pipe. Playwright exits as soon as it has
// printed the list, and whatever a pipe's reader has not taken by then is
// lost: on a busy machine the list arrived cut short with exit status 0. A
// file takes every write before the write returns.
function list(projects: readonly string[], files: readonly string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), "release-projects-"));
  const file = path.join(dir, "list.txt");
  const out = openSync(file, "w");
  try {
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("@playwright/test/cli"), "test", "-c", "test/e2e/playwright.config.ts", ...projects.map((p) => `--project=${p}`), "--list", ...files], { stdio: ["ignore", out, "inherit"] });
    return readFileSync(file, "utf8");
  } finally {
    closeSync(out);
    unlinkSync(file);
    rmdirSync(dir);
  }
}

test("RG-05: functional companions of timing measurements stay in the blocking project", () => {
  const titles = ["renders the latest 200 messages, and all 400 after Load earlier", "cold load reaches a ready composer without console errors", "typing preserves every character while idle, streaming and busy"];
  // Playwright loads every file it lists, and all 130 take 12 s of processor time to say what one
  // file holds. Only a file that spells a title can put it in a project, so only those are listed.
  const specs = readdirSync("test/e2e").filter((name) => name.endsWith(".spec.ts")).map((name) => `test/e2e/${name}`);
  const files = specs.filter((file) => { const text = readFileSync(file, "utf8"); return titles.some((title) => text.includes(title)); });
  expect(files, "a file filter that matches nothing would list every file").not.toEqual([]);
  const listing = list(["e2e", "timing"], files);
  // A list without its last line was cut short.
  expect(listing).toMatch(/\nTotal: \d+ tests? in \d+ files?\n$/);
  const lines = listing.split("\n");
  const blocking = lines.filter((line) => line.trimStart().startsWith("[e2e] ")).join("\n");
  const timing = lines.filter((line) => line.trimStart().startsWith("[timing] ")).join("\n");
  expect(timing).not.toBe("");
  for (const title of titles) {
    expect(blocking).toContain(title);
    expect(timing).not.toContain(title);
  }
});
