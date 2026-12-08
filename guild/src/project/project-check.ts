/**
 * `guild project check <name>` (spec 0003 story 15, P1.11): proves a Project's environment before its first Ticket, at zero tokens.
 * A throwaway full clone of the Master's copy is made as a Ticket's copy is (runner/steps.ts `baseOf`, `addCopy`: at `origin/main`
 * after a fetch, else `main`) in a folder of its own under `<state>/project-checks/`, never in the projects folder. In it the
 * Project's setup runs boxed as the Runner runs it (`runSetup`, with its one network retry), then its ./verify runs boxed as the
 * Gate runs it (`verify` in gate/run.ts, with VERIFY_BASE set to the base commit). The folder, clone and homes, is removed
 * whatever happened. This module starts no program and writes only that folder (removed through runner/state.ts).
 */
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { projectsDir } from "../tickets/copies.ts";
import { verify } from "../gate/run.ts";
import { removeRunnerPath } from "../runner/state.ts";
import { addCopy, baseOf, howItEnded, reasonTail } from "../runner/steps.ts";
import { runSetup } from "../gate/setup.ts";
import { projectBinds } from "../sandbox/sandbox.ts";
import { stateDir } from "../config/state.ts";

/** What a check found: one line per step that ran, and whether every step passed; or why the Project cannot be checked. */
export type CheckResult = { lines: string[]; passed: boolean } | { refused: string };

/** A Project name that is one plain folder name, so it cannot point outside the projects folder. */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Run setup, then verify, in the throwaway clone `copy` at `base`; the lines of the steps that ran. */
async function steps(name: string, copy: string, base: string, root: string): Promise<{ lines: string[]; passed: boolean }> {
  const homes = { homes: join(root, "homes"), cache: join(root, "cache") };
  mkdirSync(homes.homes, { recursive: true });
  mkdirSync(homes.cache, { recursive: true });
  const setup = await runSetup(name, copy, homes, true);
  if (setup !== undefined) return { lines: [`setup: FAILED: ${setup}`], passed: false };
  const evidence = join(root, "evidence");
  const exits: number[] = [];
  const ran = await verify({ project: name, copy, base, evidence, homes }, [...projectBinds(copy), { source: evidence }], exits, 1);
  if (ran.status === 0 && ran.error === undefined) return { lines: ["setup: passed", "verify: passed (exit 0)"], passed: true };
  return { lines: ["setup: passed", `verify: FAILED (${howItEnded(ran)}): ${reasonTail(ran.output)}`], passed: false };
}

/** Check one Project by name (see the file's header). */
export async function checkProject(name: string): Promise<CheckResult> {
  const master = join(projectsDir(), name);
  if (!PLAIN_NAME.test(name) || !existsSync(join(master, ".git"))) return { refused: `no Project named ${name} in ${projectsDir()}` };
  const checks = join(stateDir(), "project-checks");
  mkdirSync(checks, { recursive: true });
  const root = mkdtempSync(join(checks, `${name}-`));
  try {
    const base = await baseOf(master);
    if ("error" in base) return { refused: base.error };
    const copy = join(root, "copy");
    const added = await addCopy(master, undefined, base.commit, copy);
    if (added !== undefined) return { refused: added };
    if (!existsSync(join(copy, "verify"))) return { refused: `${name} has no ./verify at ${base.commit.slice(0, 8)}, so there is nothing to check` };
    return await steps(name, copy, base.commit, root);
  } finally {
    removeRunnerPath(root);
  }
}
