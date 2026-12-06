import { readFileSync } from "node:fs";
import path from "node:path";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vitest";
import { loadPins, missingPins, ShelfDef } from "./pins.ts";

const shipped = path.join(import.meta.dirname, "pins", "linux-x64.json");
const shelves = Schema.decodeUnknownSync(Schema.Struct({ shelves: Schema.Array(ShelfDef) }))(
  JSON.parse(readFileSync(path.join(import.meta.dirname, "shelves.json"), "utf8")),
).shelves;

function pinned() {
  const loaded = loadPins(shipped);
  if (!loaded.ok) throw new Error(loaded.message);
  return loaded.pins;
}

describe("the pinned package list", () => {
  it("carries every package a shelf in shelves.json names, with that shelf listed on it", () => {
    expect(missingPins(shelves, pinned())).toEqual([]);
  });

  it("was generated from the current shelves.json", () => {
    expect(pinned().shelves).toEqual(shelves);
  });

  it("carries what each runtime and wheel keeps on disk, bytecode included, so the screen's sizes are real", () => {
    const pins = pinned();
    const unmeasured = [pins.python, pins.node, ...pins.wheels]
      .filter(pin => pin.disk === undefined || pin.disk < pin.unpacked)
      .map(pin => ("name" in pin ? pin.name : pin.url));
    expect(unmeasured).toEqual([]);
  });

  it("fetches prebuilt files from the official indexes only", () => {
    const pins = pinned();
    const hosts = new Set([...pins.wheels, ...pins.npm].map(pin => new URL(pin.url).host));
    expect([...hosts].toSorted()).toEqual(["files.pythonhosted.org", "registry.npmjs.org"]);
    expect(pins.wheels.every(w => w.url.endsWith(".whl"))).toBe(true);
  });

  it("never needs an npm package nested in a parent that its shelf leaves out", () => {
    const byPath = new Map(pinned().npm.map(pin => [pin.path, pin]));
    const orphans = [...byPath.values()].flatMap(pin => {
      const parent = byPath.get(pin.path.slice(0, pin.path.lastIndexOf("/node_modules/")));
      return parent ? pin.shelves.filter(shelf => !parent.shelves.includes(shelf)).map(shelf => `${shelf} ${pin.path}`) : [];
    });
    expect(orphans).toEqual([]);
  });
});
