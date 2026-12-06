import * as S from "effect/Schema";

export const PackageLanguage = S.Literals(["python", "node"]);
export type PackageLanguage = typeof PackageLanguage.Type;

/**
 * One switch of the Packages grid: a shelf's packages for one language. `bytes` is what its
 * packages take on disk; `share` is the part of the disk total this cell is drawn as (a package two
 * on cells share counts once). `done` and `total` are download bytes while it downloads; `message`
 * says why a failed cell stopped.
 */
export const PackageCell = S.Struct({
  shelf: S.String,
  language: PackageLanguage,
  state: S.Literals(["off", "downloading", "on", "failed"]),
  bytes: S.Finite,
  share: S.Finite,
  done: S.optional(S.Finite),
  total: S.optional(S.Finite),
  message: S.optional(S.String),
});
export type PackageCell = typeof PackageCell.Type;

/** A themed shelf. `pythonIn` names the shelf that carries this one's Python side. */
export const PackageShelf = S.Struct({
  id: S.String,
  label: S.String,
  python: S.Array(S.String),
  node: S.Array(S.String),
  pythonIn: S.optional(S.String),
});
export type PackageShelf = typeof PackageShelf.Type;

/**
 * The Packages screen. `reason` explains why it is unavailable on this computer. `diskBytes`
 * counts everything kept, runtimes included; `allBytes` is what every shelf on would take.
 * `runtimes` is each language's runtime size, kept or still to come with its first shelf;
 * `runtimeBytes` is the part of `diskBytes` the kept runtimes take.
 */
export const PackagesStatus = S.Struct({
  available: S.Boolean,
  reason: S.optional(S.String),
  python: S.String,
  node: S.String,
  runtimes: S.Struct({ python: S.Finite, node: S.Finite }),
  runtimeBytes: S.Finite,
  diskBytes: S.Finite,
  allBytes: S.Finite,
  shelves: S.Array(PackageShelf),
  cells: S.Array(PackageCell),
});
export type PackagesStatus = typeof PackagesStatus.Type;

export const PackageCellRef = S.Struct({ shelf: S.String, language: PackageLanguage });
export type PackageCellRef = typeof PackageCellRef.Type;
