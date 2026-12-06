// external: llama.cpp names a file's quantization last, as in name-Q4_K_M.gguf or name.IQ3_S.gguf
const FILE_QUANT = /[-_.]((?:I?Q\d[\w]*)|BF16|F16|F32|MXFP4)$/i;

// why: a quantization inside a name ("x-Q8_0-hardlinked") stays one word, its "_" kept
const NAME_WORD = /I?Q\d+(?:_[A-Z0-9]{1,2}(?![A-Z0-9]))*(?![A-Z0-9])|[^-_\s]+/gi;

const fileStem = (tag: string): string => (tag.split("/").at(-1) ?? tag).replace(/(-\d{5}-of-\d{5})?\.gguf$/i, "");

/** True for a model file from the owner's folder, which is named by its path, never an Ollama tag. */
export const isModelFile = (tag: string): boolean => /\.gguf$/i.test(tag);

/** The quantization a model file's name ends with, as in "Q4_K_M", when it names one. */
export const fileQuant = (tag: string): string | undefined => FILE_QUANT.exec(fileStem(tag))?.[1];

/**
 * A model file's name as people read it: the file name without its folder, quantization or
 * extension, dashes as spaces ("models/Made-Up-7B-Q4_K_M.gguf" is "Made Up 7B"). A quantization
 * inside the name keeps its "_" ("x-Q8_0-y.gguf" is "x Q8_0 y"). The picker, the settings and the
 * server's labels all use this, so one file has one name everywhere.
 */
export function fileLabel(tag: string): string {
  const stem = fileStem(tag).replace(FILE_QUANT, "");
  return stem.match(NAME_WORD)?.join(" ") || fileStem(tag);
}
