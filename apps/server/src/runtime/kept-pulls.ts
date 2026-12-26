import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as S from "effect/Schema";

export const DOWNLOADS_FILE = "downloads.json";

const Bytes = S.Int.check(S.isGreaterThanOrEqualTo(0));
const KeptPull = S.Struct({
  name: S.String,
  completedBytes: Bytes,
  totalBytes: S.optional(Bytes),
  message: S.optional(S.String),
  updateOf: S.optional(S.String),
});
export type KeptPull = typeof KeptPull.Type;
const decodeFile = S.decodeUnknownSync(S.Struct({ downloads: S.Array(KeptPull) }));

export interface KeptPulls {
  read(): readonly KeptPull[];
  save(downloads: readonly KeptPull[]): void;
}

export function keptPulls(dataDir: string, log: (line: string) => void = () => undefined): KeptPulls {
  const file = path.join(dataDir, DOWNLOADS_FILE);
  return {
    read() {
      try {
        return decodeFile(JSON.parse(readFileSync(file, "utf8"))).downloads;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
        const aside = `${file}.unreadable-${Date.now()}`;
        try {
          renameSync(file, aside);
          log(`${DOWNLOADS_FILE} unreadable, moved to ${path.basename(aside)}: ${(e as Error).message}`);
        } catch (moving) {
          log(`${DOWNLOADS_FILE} unreadable and could not be moved aside: ${(moving as Error).message}`);
        }
        return [];
      }
    },
    save(downloads) {
      try {
        mkdirSync(dataDir, { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        writeFileSync(tmp, `${JSON.stringify({ downloads }, null, 2)}\n`);
        renameSync(tmp, file);
      } catch (e) {
        log(`writing ${DOWNLOADS_FILE} failed: ${(e as Error).message}`);
      }
    },
  };
}
