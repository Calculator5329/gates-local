// The pickers' code and styles load with the pickers alone. An import from a Settings file would put
// them in the chunk that is warmed at startup (the "picker" group in vite.config.ts).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const src = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MAY_IMPORT: Record<string, readonly string[]> = {
  "picker/Picker.tsx": ["app/screen-loaders.ts"],
  "image/ImagePicker.tsx": ["app/screen-loaders.ts"],
  "picker/picker.css": ["image/ImagePicker.tsx", "picker/Picker.tsx"],
  "image/image-picker.css": ["image/ImagePicker.tsx"],
};

it("only the screen loader imports a picker, and only a picker imports a picker's styles", () => {
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  const found: Record<string, string[]> = Object.fromEntries(Object.keys(MAY_IMPORT).map((f) => [f, []]));
  for (const file of files) {
    for (const m of readFileSync(path.join(src, file), "utf8").matchAll(/(?:\bfrom|\bimport)\s*\(?\s*"(\.[^"]+)"/g)) {
      const to = path.relative(src, path.resolve(src, path.dirname(file), m[1]!)).split(path.sep).join("/");
      found[to]?.push(file.split(path.sep).join("/"));
    }
  }
  expect(Object.fromEntries(Object.entries(found).map(([to, from]) => [to, from.toSorted()]))).toEqual(MAY_IMPORT);
});
