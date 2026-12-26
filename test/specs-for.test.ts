import { describe, expect, it } from "vitest";
import { FEATURES } from "./feature-map.ts";
import { specsFor } from "./specs-for.ts";

const pick = (...changed: string[]) => specsFor(changed, FEATURES);

describe("the browser specs a change can touch", () => {
  it("are its features' own, and the rest are named as skipped", () => {
    const { run, skipped, everythingFor } = pick("apps/web/src/usage/usage-data.ts");
    expect(run).toContain("test/e2e/usage.spec.ts");
    expect(run).not.toContain("test/e2e/voice.spec.ts");
    expect(skipped).toContain("test/e2e/voice.spec.ts");
    expect(everythingFor).toEqual([]);
    const every = new Set(FEATURES.flatMap((f) => f.specs)).size;
    expect(run.length + skipped.length).toBe(every);
  });

  it("are every spec for a file no feature names, the wire, and what every screen shares, naming the file", () => {
    for (const file of ["apps/web/src/app/App.tsx", "apps/web/src/lib/session/server-state.ts", "packages/contracts/src/shapes.ts", "apps/web/vite.config.ts", "test/e2e/fixtures.ts", "pnpm-lock.yaml"]) {
      expect(pick(file, "docs/roadmap.md"), file).toMatchObject({ skipped: [], everythingFor: [file] });
    }
  });

  it("are none for a feature no browser spec drives, and the file is named so that is seen", () => {
    expect(pick("apps/desktop/src/installed-update/ack.ts")).toMatchObject({ run: [], everythingFor: [], undriven: ["apps/desktop/src/installed-update/ack.ts"] });
  });

  it("are a changed spec itself, and none for words and unit tests", () => {
    expect(pick("test/e2e/voice.spec.ts").run).toEqual(["test/e2e/voice.spec.ts"]);
    expect(pick("docs/changelog.md", "apps/web/src/app/styles.test.ts").run).toEqual([]);
  });
});
