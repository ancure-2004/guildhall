/**
 * The one place that builds a bwrap call (ADR 0008; day-3 ticket 11). A Worker (adapters/agy/worker.ts) and each
 * Gate step that runs Project code (gate-seams.ts, runner-gate.ts) start their program through here, so the rules
 * cannot drift: the root is read-only, /tmp is a fresh tmpfs, and only the listed binds are writable; the network
 * stays on. The binary is $GUILD_BWRAP, else `bwrap` on PATH. This module writes nothing.
 */
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, join } from "node:path";

/** A folder or file bound writable inside the box at the same path, or at `target` when it is given. */
export type Bind = { source: string; target?: string };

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

/** The options every box starts with: the whole root read-only, /dev and /proc, and a fresh /tmp (ADR 0008). */
export const BOX_BASE = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp"];

/** The bwrap options for a box: the base, each writable bind (after the tmpfs, so binds under /tmp show), the working folder, and die with the parent. */
export function boxOptions(binds: Bind[], cwd: string): string[] {
  const args = [...BOX_BASE];
  for (const bind of binds) args.push("--bind", bind.source, bind.target ?? bind.source);
  args.push("--chdir", cwd, "--die-with-parent");
  return args;
}

/** The writable binds a Gate step gets: its worktree (or base checkout, under records), the Project's git common dir, the Attempt's Evidence and records folders. */
export function gateBinds(worktree: string, evidence: string, records: string): Bind[] {
  const common = gitCommonDir(worktree);
  const binds: Bind[] = [{ source: worktree }, { source: evidence }, { source: records }];
  if (common !== undefined) binds.splice(1, 0, { source: common });
  return binds;
}

/** The program and arguments that run `argv` inside the box: bwrap with its options, then the command. Callers check bwrapBinary() first. */
export function boxedCommand(argv: string[], binds: Bind[], cwd: string): { file: string; args: string[] } {
  return { file: bwrapBinary() ?? "bwrap", args: [...boxOptions(binds, cwd), ...argv] };
}
