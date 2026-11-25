/**
 * The one place that builds a bwrap call (ADR 0008; day-3 ticket 11). A Worker (adapters/agy/worker.ts) and each
 * Gate step that runs Project code (gate-seams.ts, runner-gate.ts) start their program through here, so the rules
 * cannot drift: the root is read-only, /tmp is a fresh tmpfs, and only the listed binds are writable; the network
 * stays on. The binary is $GUILD_BWRAP, else `bwrap` on PATH. A Project's git common dir is bound writable (commits
 * are written there), but its hooks, config and info, and each worktree's config.worktree, are bound read-only on
 * top of it: git runs or obeys them outside the box (day-3 ticket 11). The hooks folder is made empty first
 * (git-guard.ts) so it exists to be bound. This module writes nothing itself.
 */
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync } from "node:fs";
import { delimiter, join } from "node:path";
import { ensureHooksFolder } from "./git-guard.ts";

/** A folder or file bound writable inside the box at the same path, or at `target` when it is given; `gitCommon` marks a Project's git common dir, which gets its read-only guards. */
export type Bind = { source: string; target?: string; gitCommon?: boolean };

/** The reason a sandboxed step blocks when bwrap cannot be found. */
export const BWRAP_MISSING = "bwrap is not installed";

/** Whether `file` is an executable file. */
function executable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return existsSync(file);
  } catch {
    return false;
  }
}

/** The file `name` on PATH, or undefined when no PATH folder holds it as an executable. */
export function onPath(name: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (dir !== "" && executable(join(dir, name))) return join(dir, name);
  }
  return undefined;
}

/** The bwrap binary: $GUILD_BWRAP when set (it must exist), else `bwrap` on PATH; undefined when neither. */
export function bwrapBinary(): string | undefined {
  const configured = process.env.GUILD_BWRAP;
  if (configured !== undefined && configured !== "") return executable(configured) ? configured : undefined;
  return onPath("bwrap");
}

/** The Project's git common dir, where a worktree's commits are written (absolute), or undefined when `dir` is no git checkout. */
export function gitCommonDir(dir: string): string | undefined {
  const r = spawnSync("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

/** The paths under a git common dir that stay read-only in the box: its hooks, config and info that exist, and each worktree's config.worktree that exists. */
export function gitGuardPaths(common: string): string[] {
  const paths = ["hooks", "config", "info"].map((name) => join(common, name)).filter((path) => existsSync(path));
  const worktrees = join(common, "worktrees");
  for (const name of existsSync(worktrees) ? readdirSync(worktrees) : []) {
    const file = join(worktrees, name, "config.worktree");
    if (existsSync(file)) paths.push(file);
  }
  return paths;
}

/** The writable bind of a Project's git common dir: its hooks folder made first, then marked so the box adds the read-only guards. */
export function gitCommonBind(common: string): Bind {
  ensureHooksFolder(common);
  return { source: common, gitCommon: true };
}

/** The options every box starts with: the whole root read-only, /dev and /proc, and a fresh /tmp (ADR 0008). */
export const BOX_BASE = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp"];

/** The bwrap options for a box: the base, each writable bind (after the tmpfs, so binds under /tmp show) with a git common dir's read-only guards right after it, the working folder, and die with the parent. */
export function boxOptions(binds: Bind[], cwd: string): string[] {
  const args = [...BOX_BASE];
  for (const bind of binds) {
    args.push("--bind", bind.source, bind.target ?? bind.source);
    if (bind.gitCommon === true) for (const path of gitGuardPaths(bind.source)) args.push("--ro-bind", path, path);
  }
  args.push("--chdir", cwd, "--die-with-parent");
  return args;
}

/** The writable binds a Gate step gets: its worktree (or base checkout, under records), the Project's git common dir, the Attempt's Evidence and records folders. */
export function gateBinds(worktree: string, evidence: string, records: string): Bind[] {
  const common = gitCommonDir(worktree);
  const binds: Bind[] = [{ source: worktree }, { source: evidence }, { source: records }];
  if (common !== undefined) binds.splice(1, 0, gitCommonBind(common));
  return binds;
}

/** The program and arguments that run `argv` inside the box: bwrap with its options, then the command. Callers check bwrapBinary() first. */
export function boxedCommand(argv: string[], binds: Bind[], cwd: string): { file: string; args: string[] } {
  return { file: bwrapBinary() ?? "bwrap", args: [...boxOptions(binds, cwd), ...argv] };
}
