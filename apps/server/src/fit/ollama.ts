import * as S from "effect/Schema";

export const TagsResponse = S.Struct({
  models: S.Array(
    S.Struct({
      name: S.String,
      model: S.optional(S.String),
      size: S.Number,
      digest: S.optional(S.String),
    }),
  ),
});
export type TagsResponse = typeof TagsResponse.Type;

export const ShowResponse = S.Struct({
  system: S.optional(S.String),
  parameters: S.optional(S.String),
  model_info: S.optional(S.Record(S.String, S.Unknown)),
  capabilities: S.optional(S.Array(S.String)),
});
export type ShowResponse = typeof ShowResponse.Type;

// external: Ollama's verbose /api/show carries the whole vocabulary beside the tensor list, about 12 MB for a gemma4 file.
export const TensorsResponse = S.Struct({
  tensors: S.optional(S.Array(S.Struct({ name: S.String, type: S.String, shape: S.Array(S.Number) }))),
});
export type TensorsResponse = typeof TensorsResponse.Type;

const PsEntry = S.Struct({
  name: S.String,
  model: S.optional(S.String),
  size: S.Number,
  size_vram: S.Number,
  context_length: S.optional(S.Number),
  expires_at: S.optional(S.String),
});
export type PsEntry = typeof PsEntry.Type;

export const PsResponse = S.Struct({ models: S.Array(PsEntry) });
export type PsResponse = typeof PsResponse.Type;

// external: Ollama reads a name with no tag as that name with ":latest".
const withTag = (name: string) => (name.includes(":") ? name : `${name}:latest`);

export function sameModel(a: string, b: string): boolean {
  return withTag(a) === withTag(b);
}

export function isCopyOf(listed: PsEntry, model: string): boolean {
  const underItsOwnName = sameModel(listed.name, model);
  const underAnotherName = listed.model !== undefined && sameModel(listed.model, model);
  return underItsOwnName || underAnotherName;
}

export function findLoaded(ps: PsResponse, model: string): PsEntry | undefined {
  return ps.models.find((m) => isCopyOf(m, model));
}
