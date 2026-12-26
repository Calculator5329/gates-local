// `pnpm e2e:changed [base]`: the browser specs this branch's changes can touch, and what they skip.
//   pnpm e2e:changed            against origin/dev, uncommitted and new files included
//   pnpm e2e $(pnpm -s e2e:changed --names)   run them
import { execFileSync } from "node:child_process";
import path from "node:path";
import { FEATURES } from "../test/feature-map.ts";
import { specsFor } from "../test/specs-for.ts";

const cwd = path.join(import.meta.dirname, "..");
const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).split("\n").filter((line) => line !== "");
const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith("--")) ?? "origin/dev";
const since = git("merge-base", base, "HEAD")[0]!;
const changed = [...new Set([...git("diff", "--name-only", "--no-renames", since), ...git("ls-files", "--others", "--exclude-standard")])];
const { run, skipped, everythingFor, undriven } = specsFor(changed, FEATURES);

if (args.includes("--names")) console.log(run.join("\n"));
else {
  console.log(`${changed.length} changed files since ${base}: ${run.length} browser specs to run, ${skipped.length} skipped`);
  if (everythingFor.length > 0) console.log(`Every spec, because no one feature owns:\n  ${everythingFor.join("\n  ")}`);
  if (undriven.length > 0) console.log(`No browser spec drives:\n  ${undriven.join("\n  ")}`);
  if (run.length > 0) console.log(`Run:\n  ${run.join("\n  ")}`);
  if (skipped.length > 0) console.log(`Skipped:\n  ${skipped.join("\n  ")}`);
}
