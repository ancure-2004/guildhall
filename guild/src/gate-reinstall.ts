/**
 * The Gate puts the Project's installed tools back before ./verify (day-5 ticket 02). `./setup` runs once, before the Worker; the
 * Worker (or a Seam test the Gate runs) can then change what it installed from the shell (`npm install`, an edit inside
 * `node_modules` or the backend's virtual environment), and the Gate's change list ignores what the base's `.gitignore` files ignore,
 * so a tampered linter, compiler or test runner could pass a Ticket. Running setup again over the same folders would not undo that
 * (an install that finds a file in place may keep it), so first every file the copy holds that the base does not have and the
 * base's `.gitignore` files ignore is removed, then the Project's setup runs again, boxed like the first one. Called right before
 * each ./verify run, inside the Verifier queue, after the Seam steps. A Project with no ./setup and no private setup command is left
 * alone: nothing could put the tools back. Returns why it failed (a Block), or undefined.
 */
import { chmodSync, lstatSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { copyChanges } from "./copy-changes.ts";
import type { StepHomes } from "./runner-home.ts";
import { ownSetup, projectSetup, runSetup } from "./runner-steps.ts";

/** Whether the Project has a setup to run in `copy`: its own ./setup, or the private command; a string is why it is refused. */
function hasSetup(project: string, copy: string): boolean | string {
  const own = ownSetup(copy);
  if (own === "refused") return "./setup is not a regular file, so it does not run";
  if (own === "present") return true;
  const argv = projectSetup(project);
  return typeof argv === "string" ? argv : argv.length > 0;
}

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

/** Clear what the base's `.gitignore` files ignore in `copy`, then run the Project's setup again there. */
export async function reinstall(project: string, master: string, copy: string, base: string, homes: StepHomes): Promise<string | undefined> {
  const has = hasSetup(project, copy);
  if (typeof has === "string") return `project setup failed before ./verify: ${has}`;
  if (!has) return undefined;
  const changes = copyChanges(master, copy, base);
  if (changes === undefined) return `the Gate could not list the installed tools in ${copy} to clear them before ./verify; nothing passes`;
  try {
    for (const file of changes.ignored) removeOne(copy, file);
    removeEmptyFolders(copy, changes.ignored);
  } catch (error) {
    return `the Gate could not clear the installed tools in ${copy} before ./verify: ${(error as Error).message}`;
  }
  const failed = await runSetup(project, copy, homes);
  return failed === undefined ? undefined : `project setup failed before ./verify: ${failed}`;
}
