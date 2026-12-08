/**
 * The Gate's before run (day-4 ticket 12, part A): for a `visual: yes` Ticket, once ./verify passes on the branch, the Verifier runs
 * on the base commit too, in a checkout of the base (`runs/<ticket>/before-attempt-<n>`, removed afterwards), with the same box as the
 * red-on-base Seam tests, inside the Verifier queue (gate/run.ts calls this there). Its screenshots go to `<evidence>/before/`,
 * and `<evidence>/before.json` pairs each screenshot of the branch's run with its base screenshot, or "new". The base run never
 * fails the Ticket: whatever it does, only the branch's ./verify decides. Before it runs, whatever an earlier run or the branch's own
 * Verifier left at those paths (before.json, before/, the checkout; a link included, never followed) is removed. The journeys it runs
 * are the branch run's screenshot names without their extension (`VERIFY_JOURNEYS`, comma-separated); what a Project's Verifier must do
 * with them is in guild/README.md.
 */
import { existsSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { errorMessage } from "../config/errors.ts";
import { newHome, stepCaches, type StepHomes } from "../runner/home.ts";
import { boxedCommand, projectBinds } from "../sandbox/sandbox.ts";
import { appendLog, closeLog, openVerifyLog, removeRunnerPath, writeFresh } from "../runner/state.ts";
import { addCopy, exec, gateStepTimeoutMs, howItEnded, inheritedEnv } from "../runner/steps.ts";
import { runSetup } from "./setup.ts";
import { BEFORE_FOLDER, journeyOf, screenshotsIn } from "../tickets/screenshots.ts";

/** One screenshot of the branch's run and its base screenshot (a path under `before/`), or "new" when the base run made none. */
export type BeforePair = { after: string; before: string };

/** What before.json holds: how the base run went ("ran", "failed: ...", "not run: ..."), and each branch screenshot's pair. */
export type BeforeIndex = { baseRun: string; journeys: BeforePair[] };

/** What the before run needs: the Project, its Master's copy, the base commit, the Attempt's Evidence and records folders, and the Gate's step homes. */
export type BeforeInput = {
  project: string;
  master: string;
  base: string;
  evidence: string;
  records: string;
  homes: StepHomes;
  say: (line: string) => void;
};

/** The base run's folder under the Attempt's Evidence folder: its screenshots and verify.log. */
export function beforeFolder(evidence: string): string {
  return join(evidence, BEFORE_FOLDER);
}

/** Where the base checkout goes: beside the Attempt's records folder (`attempt-1` gives `before-attempt-1`), outside every bind a box has but its own. */
function beforeCheckoutPath(records: string): string {
  return join(dirname(records), `before-${basename(records)}`);
}

/** The base run's Verifier, boxed in the checkout alone, its screenshots going to `beforeDir`; returns how it went. */
async function verifyBase(input: BeforeInput, checkout: string, beforeDir: string, journeys: string[]): Promise<string> {
  if (!existsSync(join(checkout, "verify"))) return "not run: the base has no ./verify";
  const log = openVerifyLog(beforeDir, 1);
  const boxed = boxedCommand([join(checkout, "verify")], [...projectBinds(checkout), { source: beforeDir }], checkout, {
    ...inheritedEnv(),
    VERIFY_BASE: input.base,
    VERIFY_EVIDENCE_DIR: `${beforeDir}/`,
    VERIFY_JOURNEYS: journeys.join(","),
  }, { home: newHome(input.homes), ...stepCaches(input.homes) });
  const e = await exec(boxed.file, boxed.args, checkout, boxed.env, { log: (text) => appendLog(log, text), detached: true, timeoutMs: gateStepTimeoutMs() });
  closeLog(log, `\n== Verifier run 1 (${howItEnded(e)}) ==\n`);
  return e.status === 0 ? "ran" : `failed: Verifier ${howItEnded(e)}`;
}

/** Removes what an earlier run or the branch's own Verifier left at the before paths: a file, a link or a folder, never followed. The reason it could not, or undefined. */
function clearLeftovers(input: BeforeInput): string | undefined {
  try {
    for (const path of [join(input.evidence, "before.json"), beforeFolder(input.evidence), beforeCheckoutPath(input.records)]) removeRunnerPath(path);
    return undefined;
  } catch (err) {
    return `could not clear an earlier before run (${errorMessage(err)})`;
  }
}

/** The base run: a checkout of the base commit with the Project's setup run in it, the Verifier, then the checkout removed. Returns how it went. */
async function baseRun(input: BeforeInput, journeys: string[]): Promise<string> {
  if (journeys.length === 0) return "not run: the branch's run left no screenshots";
  const beforeDir = beforeFolder(input.evidence);
  const checkout = beforeCheckoutPath(input.records);
  try {
    const made = await addCopy(input.master, undefined, input.base, checkout);
    if (made !== undefined) return `not run: ${made}`;
    const setup = await runSetup(input.project, checkout, input.homes);
    if (setup !== undefined) return `not run: project setup failed: ${setup}`;
    return await verifyBase(input, checkout, beforeDir, journeys);
  } finally {
    try {
      removeRunnerPath(checkout);
    } catch (err) {
      input.say(`before run: the base checkout could not be removed (${errorMessage(err)})`);
    }
  }
}

/** before.json in the Attempt's Evidence folder, written through runner/state.ts (a link or file already there is replaced). */
function writeIndex(evidence: string, index: BeforeIndex): void {
  writeFresh(join(evidence, "before.json"), `${JSON.stringify(index, null, 2)}\n`, evidence);
}

/**
 * The before run for one Attempt, after its ./verify passed (inside the Verifier queue). Pairs come from the branch's screenshots
 * (screenshotsIn, the same list delivery reads) matched to the base run's by journey name; a base run that failed pairs nothing.
 */
export async function runBeforeRun(input: BeforeInput): Promise<void> {
  const after = screenshotsIn(input.evidence);
  const journeys = after.map(journeyOf).filter((j) => !j.includes(","));
  const cleared = clearLeftovers(input);
  const run = cleared === undefined ? await baseRun(input, journeys) : `not run: ${cleared}`;
  const beforeShots = run === "ran" ? screenshotsIn(beforeFolder(input.evidence)) : [];
  const byJourney = new Map(beforeShots.map((rel) => [journeyOf(rel), rel]));
  const pairs = after.map((rel) => ({ after: rel, before: byJourney.get(journeyOf(rel)) ?? "new" }));
  const made = pairs.filter((p) => p.before !== "new").length;
  input.say(run === "ran" ? `before run: ${made} of ${pairs.length} screenshots have a base screenshot` : `before run: ${run}; every journey shows new`);
  try {
    writeIndex(input.evidence, { baseRun: run, journeys: pairs });
  } catch (err) {
    input.say(`before run: before.json could not be written (${errorMessage(err)})`);
  }
}
