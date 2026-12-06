import * as S from "effect/Schema";

/** What Apply does with one workspace file: makes it, changes it, or leaves it out and says why. */
export const ApplyItem = S.Struct({
  path: S.String,
  change: S.Literals(["new", "changed", "skipped"]),
  why: S.optional(S.String),
  bytes: S.Finite,
  kind: S.Literals(["html", "markdown", "text", "code", "image", "pdf", "other"]),
  // why: the workspace file can run but the file Apply leaves in the folder cannot
  runDropped: S.optional(S.Literal(true)),
  diff: S.optional(S.String),
});
export type ApplyItem = typeof ApplyItem.Type;

/** The list Apply shows before it writes; `token` names exactly this list for the confirm. */
export const ApplyPlan = S.Struct({
  target: S.String,
  items: S.Array(ApplyItem),
  unchanged: S.Finite,
  token: S.String,
});
export type ApplyPlan = typeof ApplyPlan.Type;

const ThreadId = S.String.check(S.isMinLength(1), S.isMaxLength(200));
const FolderPath = S.String.check(S.isMinLength(1), S.isMaxLength(4096));
export const ApplyAsk = S.Struct({ threadId: ThreadId, target: FolderPath });
export const ApplyConfirm = S.Struct({ threadId: ThreadId, target: FolderPath, token: S.String.check(S.isMaxLength(128)) });
/** `kept` names the files the owner changed or made in the folder after the list; Apply left them as they are. */
export const ApplyDone = S.Struct({ written: S.Finite, target: S.String, kept: S.Array(S.Struct({ path: S.String, why: S.String })) });
