import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Pnpm } from "./apply.ts";
import { TEST_ROOT_ENV, guardTarget, inside } from "./guard.ts";
import { realRunner, type RunResult, type Runner } from "./run.ts";

export interface Repos {
  readonly base: string;
  readonly origin: string;
  readonly seed: string;
  readonly clone: string;
  readonly data: string;
}

// why: no test here cuts the power, so git neither waits for the disk nor tidies up after itself.
const GIT_CONFIG = "[core]\n\tfsync = none\n[maintenance]\n\tauto = false\n[init]\n\ttemplateDir =\n";

/**
 * The environment every git in these tests sees, the updater's included (the
 * caller stubs process.env with it): no global or system config, so a
 * developer's hooks, signing or aliases never run against the test repos.
 */
export function testEnv(base: string): Record<string, string> {
  const config = path.join(base, "gitconfig");
  writeFileSync(config, GIT_CONFIG);
  return {
    [TEST_ROOT_ENV]: base,
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: base,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  };
}

let current: string | undefined;

/** git in a test repo; throws on a non-zero exit. */
export function git(cwd: string, ...args: string[]): string {
  if (current === undefined || !inside(current, realpathSync(cwd))) throw new Error(`test git refused outside the test root: ${cwd}`);
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...testEnv(current) }, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

const reposIn = (base: string): Repos => ({ base, origin: path.join(base, "origin.git"), seed: path.join(base, "seed"), clone: path.join(base, "clone"), data: path.join(base, "data") });
const freshRoot = (prefix: string) => realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));

function buildRepos(): string {
  const base = freshRoot("gl-made-");
  current = base;
  const { origin, seed, clone, data } = reposIn(base);
  mkdirSync(data);
  git(base, "init", "--quiet", "--bare", "--initial-branch=main", origin);
  git(base, "clone", "--quiet", origin, seed);
  writeFileSync(path.join(seed, ".gitignore"), "ignored/\n");
  writeFileSync(path.join(seed, "app.txt"), "one\n");
  git(seed, "add", ".");
  git(seed, "commit", "--quiet", "-m", "First commit");
  git(seed, "push", "--quiet", "origin", "HEAD:main");
  git(base, "clone", "--quiet", origin, clone);
  return base;
}

let made: string | undefined;

/** A fresh root with origin, seed and clone; set process.env from testEnv(base) before running the updater. */
export function makeRepos(): Repos {
  // why: ten git commands build the same three repositories every time, so each test copies one set.
  made ??= buildRepos();
  const r = reposIn(freshRoot("gl-update-"));
  current = r.base;
  cpSync(made, r.base, { recursive: true });
  for (const repo of [r.seed, r.clone]) git(repo, "remote", "set-url", "origin", r.origin);
  return r;
}

/** Removes the root makeRepos made; only a folder this module made. */
export function removeRepos(r: Repos): void {
  if (r.base !== current || !path.basename(r.base).startsWith("gl-update-")) throw new Error(`test cleanup refused: ${r.base}`);
  rmSync(r.base, { recursive: true, force: true });
  current = undefined;
}

/** One commit in repo that changes app.txt; returns its full hash. */
export function commit(repo: string, subject: string): string {
  writeFileSync(path.join(repo, "app.txt"), `${subject}\n`);
  git(repo, "commit", "--quiet", "-am", subject);
  return git(repo, "rev-parse", "HEAD");
}

/** Push the seed's main and tags to origin. */
export function publish(seed: string): void {
  git(seed, "push", "--quiet", "--follow-tags", "origin", "HEAD:main");
  git(seed, "push", "--quiet", "--tags", "origin");
}

export const head = (repo: string) => git(repo, "rev-parse", "HEAD");

/** The fake with a runner that throws at the first matching command, before it runs: the way a power cut ends an update there. */
export function crashAt<F extends { readonly runner: Runner }>(fake: F, when: (command: string, args: readonly string[]) => boolean): F {
  let crashed = false;
  const runner: Runner = async (command, args, options) => {
    if (!crashed && when(command, args)) {
      crashed = true;
      throw new Error("the power went out");
    }
    return fake.runner(command, args, options);
  };
  return { ...fake, runner };
}

export interface PnpmCall {
  readonly args: readonly string[];
  readonly head: string;
}

/**
 * A pnpm that runs nothing: it records each call and the commit it ran on,
 * and fails when fail(args, call number) says so. Every other command (git)
 * goes to the real runner, guard included.
 */
export function fakePnpm(fail: (args: readonly string[], n: number) => boolean = () => false): { pnpm: Pnpm; runner: Runner; calls: PnpmCall[]; commands: string[] } {
  const calls: PnpmCall[] = [];
  const commands: string[] = [];
  const runner: Runner = async (command, args, options) => {
    commands.push(`${command} ${args.join(" ")}`);
    if (command !== "fake-pnpm") return realRunner(command, args, options);
    guardTarget(options.cwd);
    calls.push({ args, head: git(options.cwd, "rev-parse", "HEAD") });
    const failed = fail(args, calls.length);
    const result: RunResult = failed ? { code: 1, stdout: "", stderr: "ERR_PNPM_TEST the fake pnpm failed here" } : { code: 0, stdout: "", stderr: "" };
    return result;
  };
  return { pnpm: { command: "fake-pnpm", prefix: [], shell: false }, runner, calls, commands };
}
