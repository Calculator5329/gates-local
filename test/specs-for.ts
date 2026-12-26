// Which browser specs a change can touch, read from the feature map. When a path belongs to no one
// feature, or to what every screen shares, the answer is every spec: a guess would be a silent skip.
import { SHARED_WINDOW, type Feature } from "./feature-map.ts";

export interface Picked { readonly run: readonly string[]; readonly skipped: readonly string[]; readonly everythingFor: readonly string[]; readonly undriven: readonly string[] }

const SHARED_GROUP = "Across the app";
const SHARED_PACKAGES = new Set(["contracts"]);
const shared = (file: string) => SHARED_WINDOW.some(([folder]) => file.startsWith(`apps/web/src/${folder}/`));
const specPath = (spec: string) => (spec.includes("/") ? spec : `test/e2e/${spec}`);
/** Nothing a browser draws: words, unit tests, lint and the formal models. */
const noScreen = (file: string) => /\.(?:md|test\.tsx?)$|^(?:docs|lint|model|LICENSES|test\/mistakes)\//.test(file);

const roots = (f: Feature): readonly string[] => [
  ...f.window.map((p) => `apps/web/src/${p}`),
  ...f.server.map((p) => `apps/server/src/${p}`),
  ...(f.desktop ?? []).map((p) => `apps/desktop/src/${p}`),
  ...(f.packages ?? []).filter((p) => !SHARED_PACKAGES.has(p)).map((p) => `packages/${p}`),
];

export function specsFor(changed: readonly string[], features: readonly Feature[]): Picked {
  const all = [...new Set(features.flatMap((f) => f.specs.map(specPath)))].toSorted();
  const run = new Set<string>();
  const everythingFor: string[] = [];
  const undriven: string[] = [];
  for (const file of changed) {
    if (noScreen(file)) continue;
    if (all.includes(file)) {
      run.add(file);
      continue;
    }
    const owners = features.filter((f) => roots(f).some((root) => file === root || file.startsWith(`${root}/`)));
    const specs = owners.flatMap((f) => f.specs);
    if (owners.length === 0 || shared(file) || owners.some((f) => f.group === SHARED_GROUP)) everythingFor.push(file);
    else if (specs.length === 0) undriven.push(file);
    for (const spec of specs) run.add(specPath(spec));
  }
  const picked = everythingFor.length > 0 ? all : all.filter((s) => run.has(s));
  return { run: picked, skipped: all.filter((s) => !picked.includes(s)), everythingFor, undriven };
}
