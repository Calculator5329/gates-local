import { readFileSync } from "node:fs";
import * as Schema from "effect/Schema";
import { decode, parseJson } from "../runtime/schemas.ts";
import linuxX64 from "./pins/linux-x64.json" with { type: "json" };

export const PINS_FORMAT = 1;

const Hash = Schema.String.check(Schema.isPattern(/^sha(256:[0-9a-f]{64}|512:[0-9a-f]{128})$/));

export const ShelfDef = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z]{1,20}$/)),
  label: Schema.String,
  python: Schema.Array(Schema.String),
  node: Schema.Array(Schema.String),
  pythonIn: Schema.optionalKey(Schema.String),
});
export type ShelfDef = typeof ShelfDef.Type;

// why: `disk` is what an install keeps, Python bytecode included; npm files are kept as unpacked
export const RuntimePin = Schema.Struct({ version: Schema.String, url: Schema.String, hash: Hash, size: Schema.Number, unpacked: Schema.Number, disk: Schema.optionalKey(Schema.Number) });
export type RuntimePin = typeof RuntimePin.Type;

export const WheelPin = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,99}$/)),
  version: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9.+!-]{1,64}$/)),
  url: Schema.String,
  hash: Hash,
  size: Schema.Number,
  unpacked: Schema.Number,
  disk: Schema.optionalKey(Schema.Number),
  shelves: Schema.Array(Schema.String),
});
export type WheelPin = typeof WheelPin.Type;

const npmPart = String.raw`(@[a-z0-9._~-]+\/)?[a-z0-9._~-]+`;

export const NpmPin = Schema.Struct({
  path: Schema.String.check(Schema.isPattern(new RegExp(String.raw`^node_modules\/${npmPart}(\/node_modules\/${npmPart})*$`))),
  name: Schema.String,
  version: Schema.String,
  url: Schema.String,
  hash: Hash,
  size: Schema.Number,
  unpacked: Schema.Number,
  bins: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  shelves: Schema.Array(Schema.String),
});
export type NpmPin = typeof NpmPin.Type;

export const Pins = Schema.Struct({
  format: Schema.Literal(PINS_FORMAT),
  platform: Schema.String,
  pythonTag: Schema.String,
  python: RuntimePin,
  node: RuntimePin,
  shelves: Schema.Array(ShelfDef),
  wheels: Schema.Array(WheelPin),
  npm: Schema.Array(NpmPin),
});
export type Pins = typeof Pins.Type;

export type Language = "python" | "node";

// why: an import, not a file read, so the bundled server carries the list
const SHIPPED: Readonly<Record<string, unknown>> = { "linux-x64": linuxX64 };

export function loadPins(file = process.env["GATES_LOCAL_PACKAGES_LIST"]): { ok: true; pins: Pins } | { ok: false; message: string } {
  let value = SHIPPED[`${process.platform}-${process.arch}`];
  if (file !== undefined) {
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      return { ok: false, message: "The package list could not be read." };
    }
    const json = parseJson(text);
    if (!json.ok) return { ok: false, message: "The package list is not valid JSON." };
    value = json.value;
  }
  if (value === undefined) return { ok: false, message: `No package list for ${process.platform}-${process.arch} yet.` };
  const pins = decode(Pins, value);
  return pins.ok ? { ok: true, pins: pins.value } : { ok: false, message: pins.message };
}

export const normalName = (name: string) => name.toLowerCase().replace(/[-_.]+/g, "-");

export function missingPins(shelves: readonly ShelfDef[], pins: Pins): string[] {
  const wheels = new Map(pins.wheels.map(w => [w.name, w]));
  const npm = new Map(pins.npm.map(p => [p.path, p]));
  return shelves.flatMap(shelf => [
    ...shelf.python.filter(name => !wheels.get(normalName(name))?.shelves.includes(shelf.id)).map(name => `python:${name}`),
    ...shelf.node.filter(name => !npm.get(`node_modules/${name}`)?.shelves.includes(shelf.id)).map(name => `node:${name}`),
  ]);
}
