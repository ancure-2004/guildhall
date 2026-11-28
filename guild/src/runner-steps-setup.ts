/**
 * The Project's setup in a Ticket's copy (split out of runner-steps.ts, Day 6 ticket C4.2): its own ./setup or the private
 * setup command from state/projects, run inside the box (ADR 0008) with a retry on a network error. It writes no guild records.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { asObject, readJson } from "./json.ts";
import { reachableWithoutLinks } from "./regular-file.ts";
import { newHome, stepCaches, type StepHomes } from "./runner-home.ts";
import { exec, gateStepTimeoutMs, howItEnded, inheritedEnv, reasonTail } from "./runner-steps.ts";
import { retryOnNetworkError } from "./runner-steps-retry.ts";
import { setupQuietMs, SETUP_NETWORK_ENV } from "./runner-steps-quiet.ts";
import { bwrapBinary, BWRAP_MISSING, boxedCommand, projectBinds } from "./sandbox.ts";
import { stateDir } from "./state.ts";

/**
 * The Project's setup command from state/projects/<project>.json, `{"setup": ["argv", ...]}`:
 * [] when there is none (the default), or the reason the file is refused.
 */
export function projectSetup(project: string): string[] | string {
  const file = join(stateDir(), "projects", `${project}.json`);
  if (!existsSync(file)) return [];
  let setup: unknown;
  try {
    setup = asObject(readJson(file))?.setup;
  } catch {
    return `cannot read ${file}`;
  }
  if (setup === undefined) return [];
  if (!Array.isArray(setup) || !setup.every((s): s is string => typeof s === "string")) {
    return `setup in ${file} must be a list of strings`;
  }
  return setup;
}

/**
 * The Project's own ./setup at its root, in `copy`: "absent" when there is none, "refused" when the
 * path exists but is a symlink or other non-regular file (never followed, regular-file.ts), else "present".
 */
function ownSetup(copy: string): "absent" | "refused" | "present" {
  if (!reachableWithoutLinks(copy, "setup", false)) return "refused";
  return existsSync(join(copy, "setup")) ? "present" : "absent";
}

/**
 * A Project setup command (its own ./setup, or the private fallback), run inside the box (ADR 0008) with the same binds as the
 * Gate's Project-code steps (projectBinds), in its own group with the Gate step timeout; that group is stopped when setup exits,
 * so nothing it left running survives. Returns why it failed (`label`, its exit or signal, or the timeout, then its last output
 * lines), or undefined when it passed.
 */
export async function runBoxedSetup(argv: string[], label: string, copy: string, homes: StepHomes, writable = false): Promise<string | undefined> {
  if (bwrapBinary() === undefined) return BWRAP_MISSING;
  const boxed = boxedCommand(argv, projectBinds(copy), copy, { ...inheritedEnv(), ...SETUP_NETWORK_ENV }, { home: newHome(homes), ...stepCaches(homes, writable) });
  const e = await exec(boxed.file, boxed.args, copy, boxed.env, { detached: true, timeoutMs: gateStepTimeoutMs(), quietMs: setupQuietMs(), stopGroupOnExit: true });
  if (e.status === 0 && e.error === undefined) return undefined;
  return `${label}${howItEnded(e)}: ${reasonTail(e.output)}`;
}

/** What setup to run in a copy: the command and its failure label, `undefined` when there is none, or `error` (the reason none can run). */
export type SetupPlan = { argv: string[]; label: string } | { error: string } | undefined;

/** The Project's setup for `copy`: its own ./setup when it has one, else the private setup command from state/projects, else none. */
export function setupPlan(project: string, copy: string): SetupPlan {
  const own = ownSetup(copy);
  if (own === "refused") return { error: "./setup is not a regular file, so it does not run" };
  if (own === "present") return { argv: [join(copy, "setup")], label: "./setup " };
  const argv = projectSetup(project);
  if (typeof argv === "string") return { error: argv };
  return argv.length === 0 ? undefined : { argv, label: "" };
}

/** Run the Project's setup (setupPlan) in the Ticket's copy, boxed (`writable`: a trusted run that may write the shared npm cache). Returns why it failed, or undefined when it passed (or there is none); a network failure is retried once (runner-steps-retry.ts). */
export async function runSetup(project: string, copy: string, homes: StepHomes, writable = false): Promise<string | undefined> {
  const plan = setupPlan(project, copy);
  if (plan === undefined) return undefined;
  return "error" in plan ? plan.error : retryOnNetworkError(() => runBoxedSetup(plan.argv, plan.label, copy, homes, writable));
}
