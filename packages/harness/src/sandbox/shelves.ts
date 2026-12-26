/** A package language as the shelves name it: Python wheels or npm packages. */
export type ShelfLanguage = "python" | "node";

/** One package the pinned list knows, with whether a switched-on shelf holds it, or else the first shelf that does. */
export interface CatalogLine {
  language: ShelfLanguage;
  name: string;
  on: boolean;
  shelf: string;
}

/**
 * What the shell sandbox mounts from the package shelves, all read-only. Host paths come from the
 * app's own store; the sandbox sees them under /opt/gates and /node_modules.
 *
 * `python` and `node`: the app's runtimes (a folder holding bin/python3 or bin/node), present when
 * a shelf of that language is on. `wheels`: one unpacked wheel per folder, on the Python path in
 * order. `modules`: top-level npm packages (`zod`, `@types/node`), each a folder with its own nested
 * node_modules. `bins`: commands under /node_modules/.bin, `target` relative to /node_modules.
 * `scripts`: a wheel's console commands, written by the app in that wheel's `.bin` folder.
 * `catalog`: every pinned package, for the install wrapper's answers and the shell's notes.
 * `shelves`: the switched-on shelves with the packages they name, for the tool description.
 * `asked`: called with the packages a command asked for and did not get.
 * `hold`: keeps the mounted folders on disk until the returned function is called.
 */
export interface ShelfMounts {
  python?: { root: string; exe: string; version: string };
  node?: { root: string; version: string };
  wheels: readonly { name: string; dir: string }[];
  modules: readonly { name: string; dir: string }[];
  bins: readonly { name: string; target: string }[];
  scripts: readonly { name: string; wheel: string }[];
  catalog: readonly CatalogLine[];
  shelves: readonly { label: string; python: readonly string[]; node: readonly string[] }[];
  asked?: (asks: readonly { language: ShelfLanguage; name: string }[]) => void;
  hold?: () => () => void;
}

export const PY_ROOT = "/opt/gates/python";
export const NODE_ROOT = "/opt/gates/node";
export const WHEELS = "/opt/gates/py";
const PY_BIN = "/opt/gates/pybin";
export const CATALOG = "/opt/gates/shelves.txt";
export const WRAPPER_PATH = "/opt/gates/bin/.install";
export const SETTINGS_PLACE = "Settings › Packages";

// why: every name reaches bwrap and a bash script, so only package-shaped names pass
const SAFE_NAME = /^(@[a-z0-9][\w.~-]*\/)?[A-Za-z0-9][\w.~-]*$/;
const SAFE_PATH = /^[\w@./+~-]+$/;

export function catalogText(lines: readonly CatalogLine[]): string {
  return lines.filter(line => SAFE_NAME.test(line.name) && !/[\n\r]/.test(line.shelf))
    .map(line => `${line.language} ${line.name} ${line.on ? "on" : "off"} ${line.shelf}\n`).join("");
}

// why: one script answers every package manager, so a refusal always names the shelf to switch on
export const INSTALL_WRAPPER = `#!/usr/bin/bash
tool=\${0##*/}
py=${PY_ROOT}/bin/python3
say() { printf 'gates: %s\\n' "$*" >&2; }
look() {
  local lang name state label
  while IFS=' ' read -r lang name state label; do
    if [[ $lang == "$1" && $name == "$2" ]]; then printf '%s %s' "$state" "$label"; return; fi
  done < ${CATALOG}
}
missing=0
check() {
  local lang=$1 name=$2 what found
  if [[ $lang == python ]]; then what="Python package"; else what="npm package"; fi
  found=$(look "$lang" "$name")
  case $found in
    on*) return ;;
    off*) say "$what $name is on the \${found#off } shelf, which is switched off in ${SETTINGS_PLACE}. Ask the person to switch it on." ;;
    *) say "$what $name is not on any shelf, so it cannot be installed here. Packages come only from the shelves switched on in ${SETTINGS_PLACE}." ;;
  esac
  missing=1
}
pyname() { local n=\${1%%[[<>=!~;@ ]*}; n=\${n,,}; n=\${n//_/-}; printf '%s' "\${n//./-}"; }
npmname() { local n=$1; if [[ $n == @*/*@* ]]; then n=\${n%@*}; elif [[ $n != @* ]]; then n=\${n%%@*}; fi; printf '%s' "$n"; }
case $tool in
pip|pip3)
  if [[ $1 != install ]]; then
    [[ -x $py ]] || { say "pip needs a Python shelf switched on in ${SETTINGS_PLACE}."; exit 1; }
    exec "$py" -m pip "$@"
  fi
  names=(); skip=""
  for arg in "\${@:2}"; do
    if [[ -n $skip ]]; then
      if [[ $skip == file ]]; then
        while IFS= read -r line || [[ -n $line ]]; do
          line=\${line%%#*}; line=\${line//[[:space:]]/}
          [[ -z $line || $line == -* ]] || names+=("$line")
        done < "$arg"
      fi
      skip=""; continue
    fi
    case $arg in
      -r|--requirement) skip=file ;;
      -c|--constraint|-t|--target|-i|--index-url|--extra-index-url|-f|--find-links|--prefix|--root|--src|--platform|--python-version|--implementation|--abi|--report|--log|--cache-dir|--progress-bar) skip=value ;;
      -e|--editable) say "Editable installs are not available here; only shelf packages install."; exit 1 ;;
      -*) ;;
      *) names+=("$arg") ;;
    esac
  done
  for name in "\${names[@]}"; do
    if [[ $name == */* || $name == *:* ]]; then say "Only packages from the shelves install here, not $name."; missing=1; continue; fi
    check python "$(pyname "$name")"
  done
  (( missing )) && exit 1
  [[ -x $py ]] || { say "pip needs a Python shelf switched on in ${SETTINGS_PLACE}."; exit 1; }
  exec "$py" -m pip "$@"
  ;;
npm)
  case $1 in
    install|i|add|ci|in|isntall)
      names=()
      for arg in "\${@:2}"; do [[ $arg == -* ]] || names+=("$(npmname "$arg")"); done
      if (( \${#names[@]} == 0 )) && [[ -f package.json && -x ${NODE_ROOT}/bin/node ]]; then
        mapfile -t names < <(${NODE_ROOT}/bin/node -e 'const p=JSON.parse(require("fs").readFileSync("package.json","utf8"));for(const k of Object.keys({...p.dependencies,...p.devDependencies}))console.log(k)')
      fi
      for name in "\${names[@]}"; do check node "$name"; done
      (( missing )) && exit 1
      if (( \${#names[@]} > 0 )); then say "Already in place from the shelves, nothing to install: \${names[*]}. Import them directly."; fi
      exit 0 ;;
  esac
  [[ -x ${NODE_ROOT}/bin/node ]] || { say "npm needs a JavaScript shelf switched on in ${SETTINGS_PLACE}."; exit 1; }
  exec ${NODE_ROOT}/bin/node ${NODE_ROOT}/lib/node_modules/npm/bin/npm-cli.js "$@"
  ;;
npx)
  args=("$@")
  while [[ \${args[0]} == -* ]]; do args=("\${args[@]:1}"); done
  cmd=\${args[0]}
  if [[ -n $cmd && $cmd != */* && -x /node_modules/.bin/$cmd ]]; then exec "/node_modules/.bin/$cmd" "\${args[@]:1}"; fi
  check node "$(npmname "$cmd")"
  (( missing )) && exit 1
  say "$cmd has no command to run."; exit 1
  ;;
*)
  say "$tool is not available here; pip and npm install from the shelves switched on in ${SETTINGS_PLACE}."; exit 1 ;;
esac
`;

export const WRAPPED = ["pip", "pip3", "npm", "npx", "pnpm", "yarn", "uv", "conda", "pipx", "poetry"] as const;

export function shelfArgs(mounts: ShelfMounts, wrapper: string): string[] {
  const args: string[] = [];
  for (const name of WRAPPED) args.push("--symlink", wrapper, `/opt/gates/bin/${name}`);
  if (mounts.python) {
    // external: fontconfig reads /etc/fonts and matplotlib warns on every run without it
    args.push("--ro-bind", mounts.python.root, PY_ROOT, "--ro-bind-try", "/etc/fonts", "/etc/fonts");
    for (const name of ["python", "python3"]) args.push("--symlink", `${PY_ROOT}/${mounts.python.exe}`, `/opt/gates/bin/${name}`);
    for (const wheel of mounts.wheels) if (SAFE_NAME.test(wheel.name)) args.push("--ro-bind", wheel.dir, `${WHEELS}/${wheel.name}`);
    args.push("--dir", PY_BIN);
    for (const script of mounts.scripts) if (SAFE_NAME.test(script.name) && SAFE_NAME.test(script.wheel)) args.push("--symlink", `${WHEELS}/${script.wheel}/.bin/${script.name}`, `${PY_BIN}/${script.name}`);
  }
  if (mounts.node) {
    args.push("--ro-bind", mounts.node.root, NODE_ROOT, "--symlink", `${NODE_ROOT}/bin/node`, "/opt/gates/bin/node");
    for (const module of mounts.modules) if (SAFE_NAME.test(module.name)) args.push("--ro-bind", module.dir, `/node_modules/${module.name}`);
    args.push("--dir", "/node_modules/.bin");
    for (const bin of mounts.bins) if (SAFE_NAME.test(bin.name) && SAFE_PATH.test(bin.target) && !bin.target.split("/").includes("..")) args.push("--symlink", `../${bin.target}`, `/node_modules/.bin/${bin.name}`);
  }
  return args;
}

export function shelfEnv(mounts: ShelfMounts): string[] {
  const path = ["/opt/gates/bin", ...(mounts.python ? [PY_BIN] : []), ...(mounts.node ? ["/node_modules/.bin"] : []), "/usr/bin"].join(":");
  const env: Record<string, string> = { PATH: path };
  if (mounts.python) Object.assign(env, {
    PYTHONPATH: mounts.wheels.filter(w => SAFE_NAME.test(w.name)).map(w => `${WHEELS}/${w.name}`).join(":"),
    PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1",
    PIP_NO_INDEX: "1", PIP_DISABLE_PIP_VERSION_CHECK: "1", PIP_NO_CACHE_DIR: "1", PIP_ROOT_USER_ACTION: "ignore",
    MPLCONFIGDIR: "/tmp/mpl", XDG_CACHE_HOME: "/tmp/cache",
    // why: the scope allows 64 tasks; numeric libraries would start one thread per core
    OPENBLAS_NUM_THREADS: "4", OMP_NUM_THREADS: "4", MKL_NUM_THREADS: "4", POLARS_MAX_THREADS: "4", RAYON_NUM_THREADS: "4",
  });
  if (mounts.node) Object.assign(env, {
    npm_config_cache: "/tmp/npm-cache", npm_config_offline: "true", npm_config_update_notifier: "false",
    npm_config_audit: "false", npm_config_fund: "false", npm_config_logs_dir: "/tmp/npm-logs",
  });
  return Object.entries(env).flatMap(([key, value]) => ["--setenv", key, value]);
}

const REFUSED = /^gates: (Python|npm) package (\S+) is (?:not on any shelf|on the )/gm;
const PIP_MISSING = /No matching distribution found for ([A-Za-z0-9][\w.-]*)/g;
const PY_MODULE = /ModuleNotFoundError: No module named '([A-Za-z0-9_]+)/g;
const NODE_MODULE = /Cannot find (?:module|package) '((?:@[\w.-]+\/)?[\w.-]+)'/g;

export function shelfNotes(output: string, catalog: readonly CatalogLine[]): { asks: { language: ShelfLanguage; name: string }[]; note: string } {
  const asks = new Map<string, { language: ShelfLanguage; name: string }>();
  const answered = new Set<string>();
  const add = (language: ShelfLanguage, name: string) => { if (name.length <= 100) asks.set(`${language} ${name}`, { language, name }); };
  for (const m of output.matchAll(REFUSED)) { const language = m[1] === "Python" ? "python" : "node"; add(language, m[2]!); answered.add(`${language} ${m[2]!}`); }
  for (const m of output.matchAll(PIP_MISSING)) add("python", m[1]!.toLowerCase().replace(/[-_.]+/g, "-"));
  for (const m of output.matchAll(PY_MODULE)) add("python", m[1]!.toLowerCase().replace(/_/g, "-"));
  for (const m of output.matchAll(NODE_MODULE)) if (!m[1]!.startsWith("node:")) add("node", m[1]!);
  const notes = [...asks.values()].filter(a => !answered.has(`${a.language} ${a.name}`)).flatMap(a => {
    const line = catalog.find(c => c.language === a.language && c.name === a.name && !c.on);
    return line ? [`gates: ${a.name} is on the ${line.shelf} shelf, which is switched off in ${SETTINGS_PLACE}.`] : [];
  });
  return { asks: [...asks.values()], note: notes.length > 0 ? `\n${notes.join("\n")}` : "" };
}
