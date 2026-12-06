import * as S from "effect/Schema";

/** What a file is drawn and previewed as. */
export const FileKind = S.Literals(["html", "markdown", "text", "code", "image", "pdf", "other"]);
export type FileKind = typeof FileKind.Type;

// why: relative, forward slashes, no empty, "." or ".." part, so it can never leave its workspace
const WORKSPACE_PATH = /^(?!\.{1,2}(?:\/|$))(?!.*\/\.{1,2}(?:\/|$))(?!.*\/\/)(?!.*\/$)[^/\0\\][^\0\\]*$/;

/** A file in a chat's workspace folder: its path there, its size and its kind. */
export const FileRef = S.Struct({
  path: S.String.check(S.isMaxLength(1024), S.isPattern(WORKSPACE_PATH)),
  bytes: S.Int.check(S.isGreaterThanOrEqualTo(0)),
  kind: FileKind,
});
export type FileRef = typeof FileRef.Type;

const KINDS: Readonly<Record<string, FileKind>> = {
  html: "html", htm: "html",
  md: "markdown", markdown: "markdown",
  txt: "text", log: "text", csv: "text", tsv: "text",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image",
  pdf: "pdf",
};
const CODE = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "py", "rs", "go", "c", "h", "cpp", "hpp", "java", "kt", "rb", "sh", "bash", "zsh", "css", "scss", "sql", "toml", "yaml", "yml", "xml", "svg", "lua", "php", "swift", "cs", "ini"]);

/** The kind a file's name says it is; a name with no known ending is "other". */
export function fileKindOf(name: string): FileKind {
  const dot = name.lastIndexOf(".");
  const ext = dot < 0 || dot < name.lastIndexOf("/") ? "" : name.slice(dot + 1).toLowerCase();
  return KINDS[ext] ?? (CODE.has(ext) ? "code" : "other");
}

/** A path's last part: what a file card and a Save dialog call the file. */
export const fileBaseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
