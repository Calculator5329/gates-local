import { call } from "../lib/session/index.ts";

// why: the server builds a new table when its last could not be read, and pushes what changed
export const checkMemoryAgain = (): Promise<void> => call("fit.table", {}).then(() => undefined, () => undefined);
