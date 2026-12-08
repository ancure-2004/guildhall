/**
 * The Project's setup in a Ticket's copy (Day 6 ticket C4.2; IB.3; spec 0003 story 14): its own ./setup or the private
 * setup command from state/projects, run inside the box (ADR 0008) with a single retry on a network error.
 * When a Project configures `installs`, its install store is built once per hash at a fixed build path.
 * Calls `exec` through runner/steps.ts without importing node:child_process.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { projectsDir } from "../tickets/copies.ts";
import { installStoreBinds, installStorePath, isInstallBuilt, projectInstallConfig } from "../config/installs.ts";
import { asObject, readJson } from "../config/json.ts";
import { isLiveGuild } from "../board/live-guild.ts";
import { interrupted } from "../sandbox/process-group.ts";
import { reachableWithoutLinks } from "../sandbox/regular-file.ts";
import { newHome, stepCaches, ticketHomes, type StepHomes } from "../runner/home.ts";
import { claimFileExclusive, moveInstallFolder, removeRunnerPath, writeFresh } from "../runner/state.ts";
import { addCopy, baseOf, exec, gateStepTimeoutMs, howItEnded, inheritedEnv, reasonTail } from "../runner/steps.ts";
import { setupQuietMs, SETUP_NETWORK_ENV } from "../runner/steps.ts";
import { boxBinary, boxMissingMessage, boxedCommand, projectBinds } from "../sandbox/sandbox.ts";
import { stateDir } from "../config/state.ts";

/** What npm and pip print when the network fails, matched against the failure's reason (its last output lines). */
const NETWORK_ERROR = /npm error network|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|Could not find a version that satisfies the requirement|Connection reset by peer|connection broken|printed nothing for/i;

/** How long to wait before the retry: 30 s, or GUILD_SETUP_RETRY_MS (tests only) when it is a number of milliseconds. */
function setupRetryMs(): number {
  const raw = process.env.GUILD_SETUP_RETRY_MS;
  const ms = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(ms) && ms >= 0 ? ms : 30_000;
}

/** Run `step` (a setup run: why it failed, or undefined when it passed); a failure that is a network error is run once more after the wait, and its reason then says so. */
async function retryOnNetworkError(step: () => Promise<string | undefined>): Promise<string | undefined> {
  const first = await step();
  if (first === undefined || !NETWORK_ERROR.test(first) || interrupted()) return first;
  await new Promise<void>((done) => setTimeout(done, setupRetryMs()));
  const second = await step();
  return second === undefined ? undefined : `${second} [retried once after a network error]`;
}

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
async function runBoxedSetup(argv: string[], label: string, copy: string, homes: StepHomes, writable = false): Promise<string | undefined> {
  if (boxBinary() === undefined) return boxMissingMessage();
  const boxed = boxedCommand(argv, projectBinds(copy), copy, { ...inheritedEnv(), ...SETUP_NETWORK_ENV }, { home: newHome(homes), ...stepCaches(homes, writable) });
  const e = await exec(boxed.file, boxed.args, copy, boxed.env, { detached: true, timeoutMs: gateStepTimeoutMs(), quietMs: setupQuietMs(), stopGroupOnExit: true });
  if (e.status === 0 && e.error === undefined) return undefined;
  return `${label}${howItEnded(e)}: ${reasonTail(e.output)}`;
}

/** Run one setup plan inside the box, retrying once on a network error. */
export function runBoxedSetupWithRetry(argv: string[], label: string, copy: string, homes: StepHomes, writable = false): Promise<string | undefined> {
  return retryOnNetworkError(() => runBoxedSetup(argv, label, copy, homes, writable));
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

/** Run setup in copy directly without store check. */
async function runSetupDirect(project: string, copy: string, homes: StepHomes, writable: boolean): Promise<string | undefined> {
  const plan = setupPlan(project, copy);
  if (plan === undefined) return undefined;
  return "error" in plan ? plan.error : runBoxedSetupWithRetry(plan.argv, plan.label, copy, homes, writable);
}

/** Try to acquire an exclusive lock file with the current PID using claimFileExclusive. */
function tryAcquireLock(file: string): boolean {
  if (claimFileExclusive(file, `${process.pid}\n`)) return true;
  try {
    const pid = parseInt(readFileSync(file, "utf8").trim(), 10);
    if (!isNaN(pid) && !isLiveGuild(pid)) {
      removeRunnerPath(file);
      return claimFileExclusive(file, `${process.pid}\n`);
    }
  } catch {
    return false;
  }
  return false;
}

/** The active building promises within this process. */
const buildingPromises = new Map<string, Promise<boolean>>();

/**
 * Build the install store for `hash` once under $GUILD_STATE/installs/<project>/<hash> (IB.3).
 * Builds in a fixed build clone path, moves installed folders into `<hash>.building`, writes `.complete`,
 * and atomically renames to `<hash>`. Two Tickets needing the same hash wait for the lock.
 * Returns true if store is built and valid, false if building failed or installs is not configured.
 */
export async function ensureInstallStore(project: string): Promise<boolean> {
  const config = projectInstallConfig(project);
  if (config === undefined || "refused" in config) return false;
  const { hash, installs } = config;
  const storeRoot = installStorePath(project, hash);
  if (isInstallBuilt(project, hash)) return true;

  const inFlight = buildingPromises.get(hash);
  if (inFlight !== undefined) {
    return inFlight;
  }

  const runPromise = (async (): Promise<boolean> => {
    const installsDir = join(stateDir(), "installs", project);
    mkdirSync(installsDir, { recursive: true });
    const lockFile = join(installsDir, `${hash}.lock`);

    while (!isInstallBuilt(project, hash)) {
      if (tryAcquireLock(lockFile)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (isInstallBuilt(project, hash)) return true;

    const buildClone = join(installsDir, `build-${hash}`);
    const building = join(installsDir, `${hash}.building`);
    removeRunnerPath(buildClone);
    removeRunnerPath(building);

    try {
      const projectMaster = join(projectsDir(), project);
      const base = await baseOf(projectMaster);
      if ("error" in base) return false;
      const added = await addCopy(projectMaster, undefined, base.commit, buildClone);
      if (added !== undefined) return false;

      const buildHomes = ticketHomes(`build-store-${hash}`, project);
      const setupResult = await runSetupDirect(project, buildClone, buildHomes, true);
      if (setupResult !== undefined) return false;

      mkdirSync(building, { recursive: true });
      for (const rel of installs) {
        const src = join(buildClone, rel);
        const dst = join(building, rel);
        if (existsSync(src)) {
          moveInstallFolder(src, dst);
        }
      }
      writeFresh(join(building, "build-path"), `${buildClone}\n`);
      writeFresh(join(building, ".complete"), "");
      moveInstallFolder(building, storeRoot);
      return true;
    } finally {
      removeRunnerPath(building);
      removeRunnerPath(lockFile);
    }
  })();

  buildingPromises.set(hash, runPromise);
  try {
    return await runPromise;
  } finally {
    buildingPromises.delete(hash);
  }
}

/** Run the Project's setup (setupPlan) in the Ticket's copy, boxed (`writable`: a trusted run that may write the shared npm cache). Returns why it failed, or undefined when it passed (or there is none); a network failure is retried once. */
export async function runSetup(project: string, copy: string, homes: StepHomes, writable = false): Promise<string | undefined> {
  await ensureInstallStore(project);
  if (installStoreBinds(project, copy) !== undefined) return undefined;
  return runSetupDirect(project, copy, homes, writable);
}
