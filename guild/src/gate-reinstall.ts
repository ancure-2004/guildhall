/**
 * The Gate puts the Project's installed tools back (day-5 ticket 02). `./setup` runs once, before the Worker; the Worker (or a Seam
 * test the Gate runs) can then change what it installed from the shell (`npm install`, an edit inside `node_modules` or the backend's
 * virtual environment), and the Gate's change list ignores what the base's `.gitignore` files ignore, so a tampered linter, compiler or
 * test runner could pass a Ticket. Running setup again over the same folders would not undo that (an install that finds a file in place
 * may keep it), so first every file the copy holds that the base does not have and the base's `.gitignore` files ignore is removed
 * (at most IGNORED_CAP of them), the package cache is emptied, then the Project's setup runs again, boxed like the first one, with the Project's npm cache read-only
 * (a Seam test may have written to it; only the Ticket's first setup may). When that fails (the Ticket changed the lock file, so a package is not in the cache), the Ticket's own cache is emptied and setup runs once more with no shared npm cache. The Gate
 * calls it inside the Verifier queue before the lint check and again before each ./verify run (the Seam tests run in between). Before
 * anything runs, the copy's root `setup`, `verify` and `checks/` must match the base unless the Role may change them: a script rewritten
 * or swapped for a link to plant a tool and put itself back would otherwise run. A Project with no setup is left alone: nothing could put the tools back.
 * Returns why it failed (a Block), or undefined.
 */
import { chmodSync, lstatSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { copyChanges } from "./copy-changes.ts";
import { judgeWrite } from "./hook/allowed-files.ts";
import { installStoreBinds } from "./installs.ts";
import { emptyCache, type StepHomes } from "./runner-home.ts";
import { reachableWithoutLinks } from "./regular-file.ts";
import { runBoxedSetup, setupPlan } from "./runner-steps-setup.ts";
import { retryOnNetworkError } from "./runner-steps-retry.ts";

/** The most ignored files one re-run clears (a hung or huge clearing is a Block); GUILD_IGNORED_FILES_CAP overrides it, for tests only. */
function ignoredCap(): number {
  const raw = Number(process.env.GUILD_IGNORED_FILES_CAP);
  return Number.isInteger(raw) && raw > 0 ? raw : 200_000;
}

/** What a re-run needs: the Project and its Master copy, the Ticket's copy and base, the Role, and the step homes. */
export type ReinstallInput = { project: string; master: string; copy: string; base: string; role: string; homes: StepHomes; say?: (line: string) => void };

/** The scripts the Gate trusts to put the tools back, as they were at the base. */
const GUARDED = (file: string): boolean => file === "setup" || file === "verify" || file.startsWith("checks/");

/** Remove one file or link (never followed); a folder the Worker made unwritable is made writable first. */
function removeOne(copy: string, path: string): void {
  const full = join(copy, path);
  try {
    unlinkSync(full);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    chmodSync(dirname(full), 0o700);
    unlinkSync(full);
  }
}

/** Remove the folders that held removed files, deepest first, when they are empty now; a folder that still holds something (a tracked or changed file) stays, and a failed rmdir is skipped. */
function removeEmptyFolders(copy: string, files: string[]): void {
  const folders = new Set<string>();
  for (const file of files) for (let dir = dirname(file); dir !== "."; dir = dirname(dir)) folders.add(dir);
  for (const dir of [...folders].sort((a, b) => b.length - a.length)) {
    try {
      if (lstatSync(join(copy, dir)).isDirectory()) rmdirSync(join(copy, dir));
    } catch {
      continue;
    }
  }
}

/** Clear what the base's `.gitignore` files ignore in the copy and empty the package cache, then run the Project's setup again there. */
export async function reinstall(input: ReinstallInput): Promise<string | undefined> {
  const { project, master, copy, base, role, homes } = input;
  const plan = setupPlan(project, copy);
  if (plan === undefined) return undefined;
  if ("error" in plan) return `project setup failed before ./verify: ${plan.error}`;
  const changes = copyChanges(master, copy, base);
  if (changes === undefined) return `the Gate could not list the installed tools in ${copy} to clear them before ./verify; nothing passes`;
  const edited = changes.files.find((file) => GUARDED(file) && (!reachableWithoutLinks(copy, file, false) || !judgeWrite(role, join(copy, file), copy).allowed));
  if (edited !== undefined) return `the Gate refused: ${edited} differs from the base and the ${role} Role may not change it (a link or a missing file counts); setup is not run on it`;
  if (changes.ignored.length > ignoredCap()) return `too many ignored files to clear in ${copy} (${changes.ignored.length}, the limit is ${ignoredCap()}); nothing passes`;
  const store = installStoreBinds(project, copy);
  const boundTargets = new Set(store?.binds.map((b) => b.target ?? b.source) ?? []);
  const ignoredToClear = changes.ignored.filter((f) => !boundTargets.has(join(copy, f)) && ![...boundTargets].some((t) => join(copy, f).startsWith(`${t}/`)));
  try {
    for (const file of ignoredToClear) removeOne(copy, file);
    removeEmptyFolders(copy, ignoredToClear);
    emptyCache(homes);
  } catch (error) {
    return `the Gate could not clear the installed tools in ${copy} before ./verify: ${(error as Error).message}`;
  }
  if (store !== undefined) return undefined;
  let failed = await retryOnNetworkError(() => runBoxedSetup(plan.argv, plan.label, copy, homes));
  if (failed !== undefined && homes.npmCache !== undefined) {
    const own = { homes: homes.homes, cache: homes.cache };
    try {
      emptyCache(own);
    } catch (error) {
      return `the Gate could not clear the installed tools in ${copy} before ./verify: ${(error as Error).message}`;
    }
    input.say?.("setup with the Project's read-only npm cache failed; the Gate ran it again with the Ticket's own npm cache");
    failed = await retryOnNetworkError(() => runBoxedSetup(plan.argv, plan.label, copy, own, true));
  }
  return failed === undefined ? undefined : `project setup failed before ./verify: ${failed}`;
}
