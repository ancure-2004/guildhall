/**
 * The Gate's Seam steps (ADR 0007; docs/tickets/day-3 ticket 06). Step 2 runs each Seam test
 * command on the branch in the Ticket's copy; each must exit 0. Step 3, only when red-on-base is yes,
 * makes a temporary checkout of the base commit under the Attempt's records folder, runs the
 * Project's setup there (runner-steps.ts runSetup: its own ./setup, boxed, else the private fallback), copies in the branch's test files, and runs the same commands:
 * each must fail. The checkout is removed afterwards, pass or fail. It is a temporary folder in
 * the Attempt's records rather than the system temp dir, so it sits on the Home's disk beside the
 * Attempt's other records and is never left behind by a shared temp folder. File copies and the
 * removal go through runner-state.ts (the one writer). A symlink or other non-regular file is never copied (regular-file.ts). These steps run Project code, so the Gate
 * calls them inside the Verifier queue (runner-queue.ts).
 */
import { join } from "node:path";
import { boxedCommand, type Bind } from "./sandbox.ts";
import { copyIntoBaseCheckout, removeBaseFolder } from "./runner-state.ts";
import { newHome, type StepHomes } from "./runner-home.ts";
import { addCopy, exec, gateStepTimeoutMs, howItEnded, inheritedEnv, runSetup } from "./runner-steps.ts";

/** The step a Seam test that fails on the branch is reported at. */
export const SEAM_STEP = "Seam tests";

/** The step a Seam test that passes on the base is reported at. */
export const RED_STEP = "red-on-base";

/** What the Seam steps decided: passed; failed at one step, with the failing command's output when one ran; or blocked (the environment). */
export type SeamStep =
  | { status: "passed" }
  | { status: "failed"; step: string; reason: string; output?: string }
  | { status: "blocked"; reason: string };

/** What the Seam steps need: the Project, its Master's copy and the Ticket's copy, the base commit, the files the Ticket's copy changed (copy-changes.ts), the Attempt's records folder, the Gate run's binds (sandbox.ts gateBinds: no Evidence, so a Seam test cannot forge it), and the Ticket's Seam tests and red-on-base. */
export type SeamInput = {
  project: string;
  master: string;
  copy: string;
  base: string;
  changed: string[];
  records: string;
  /** Where the Ticket's boxed steps get a fresh HOME each, and their shared cache (runner-home.ts). */
  homes: StepHomes;
  binds: Bind[];
  seamTests: string[];
  redOnBase: boolean;
};

/** The folder name of the red-on-base checkout inside the Attempt's records. */
const BASE_CHECKOUT = "base-checkout";

/**
 * A test by its place or name: under a test, tests or __tests__ folder, or named test_*.py, *_test.py,
 * *.test.* or *.spec.*, or conftest.py (pytest's shared fixtures, which red-on-base must copy too).
 */
export function isTestPath(path: string): boolean {
  const parts = path.split("/");
  const name = parts[parts.length - 1];
  if (parts.slice(0, -1).some((p) => p === "test" || p === "tests" || p === "__tests__")) return true;
  return name === "conftest.py" || /^test_.*\.py$/.test(name) || /_test\.py$/.test(name) || /\.(test|spec)\./.test(name);
}

/**
 * One Seam test command, as `sh -c <command>` in `cwd` inside bwrap (ADR 0008; the Gate run's binds), with the Runner's
 * environment minus its GUILD_* and VERIFY_* keys and its secrets (sandbox.ts boxEnv), in its own group with the Gate step timeout.
 */
function runCommand(command: string, cwd: string, binds: Bind[], homes: StepHomes) {
  const boxed = boxedCommand(["sh", "-c", command], binds, cwd, inheritedEnv(), { home: newHome(homes), cache: homes.cache });
  return exec(boxed.file, boxed.args, cwd, boxed.env, { detached: true, timeoutMs: gateStepTimeoutMs() });
}

/** Step 2: each Seam test exits 0 on the branch, in order; the first that does not ends the step with its output. */
async function seamsOnBranch(input: SeamInput): Promise<SeamStep> {
  for (const command of input.seamTests) {
    const e = await runCommand(command, input.copy, input.binds, input.homes);
    if (e.status !== 0) return { status: "failed", step: SEAM_STEP, reason: `${command}: ${howItEnded(e)}`, output: e.output };
  }
  return { status: "passed" };
}

/**
 * Make the red-on-base checkout: a clone of the Master's copy at the base commit (checked out from the Master's copy, never from
 * the Ticket's copy), sharing no file with it and attached to nothing; the Project's setup run in it (runSetup), and the
 * branch's test files copied in (files the branch added or changed since base, from the Ticket's copy). Returns why it could not
 * be made, or undefined.
 */
async function makeBaseCheckout(input: SeamInput, checkout: string): Promise<string | undefined> {
  const made = await addCopy(input.master, undefined, input.base, checkout);
  if (made !== undefined) return made;
  const setup = await runSetup(input.project, checkout, input.homes);
  if (setup !== undefined) return `project setup failed: ${setup}`;
  for (const file of input.changed) if (isTestPath(file)) copyIntoBaseCheckout(input.copy, checkout, file);
  return undefined;
}

/** Remove the red-on-base checkout's folder: it is a clone of its own, so nothing in the Master's copy refers to it. */
function removeBaseCheckout(checkout: string): void {
  removeBaseFolder(checkout);
}

/** Step 3: each Seam test fails on the base checkout; one that passes there fails the step, and the checkout is always removed. */
async function redOnBase(input: SeamInput): Promise<SeamStep> {
  const checkout = join(input.records, BASE_CHECKOUT);
  try {
    const notMade = await makeBaseCheckout(input, checkout);
    if (notMade !== undefined) return { status: "blocked", reason: `the base checkout for red-on-base could not be made: ${notMade}` };
    for (const command of input.seamTests) {
      if ((await runCommand(command, checkout, input.binds, input.homes)).status === 0) {
        return { status: "failed", step: RED_STEP, reason: `\`${command}\` passes on the old code, so it doesn't catch the problem; fix the test` };
      }
    }
    return { status: "passed" };
  } finally {
    removeBaseCheckout(checkout);
  }
}

/** The Seam steps in order: step 2 on the branch, then step 3 on the base when red-on-base is yes. No Seam tests: nothing to run. */
export async function judgeSeams(input: SeamInput): Promise<SeamStep> {
  if (input.seamTests.length === 0) return { status: "passed" };
  const onBranch = await seamsOnBranch(input);
  if (onBranch.status !== "passed" || !input.redOnBase) return onBranch;
  return redOnBase(input);
}
