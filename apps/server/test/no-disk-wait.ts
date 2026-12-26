import { DatabaseSync } from "node:sqlite";

/**
 * Databases `open` opens never wait for the disk. For a test whose data nothing reads after a power
 * cut; one about what survives a cut opens its store plainly.
 */
export function noDiskWait<T>(open: () => T): T {
  const exec = DatabaseSync.prototype.exec;
  const seen = new WeakSet<DatabaseSync>();
  DatabaseSync.prototype.exec = function (this: DatabaseSync, sql: string) {
    if (!seen.has(this)) { seen.add(this); exec.call(this, "PRAGMA synchronous = OFF"); }
    exec.call(this, sql.replace("synchronous = FULL", "synchronous = OFF"));
  };
  try { return open(); } finally { DatabaseSync.prototype.exec = exec; }
}
