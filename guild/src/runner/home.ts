/**
 * The one writer of a Ticket's throwaway homes (ADR 0006; day-4 ticket 14): every boxed step of the Ticket gets its own fresh,
 * empty HOME on disk under `<state>/runs/<ticket>/homes`, so nothing a step leaves in its HOME is seen by the next one, and
 * package caches go in one shared cache folder, `<state>/runs/<ticket>/cache`, named to npm and pip by environment (never
 * HOME). npm's cache is the Project's instead, `<state>/caches/<project>/npm`, kept across Tickets and never emptied, and written only by trusted steps (the Ticket's first setup, `guild project check`),
 * every other step gets it read-only (npm ci checks packages against the lock file, other npm commands trust cached metadata); pip does
 * not check, so its cache stays the Ticket's and is emptied (emptyCache). Called outside the box, before each boxed step starts.
 */
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MKTEMP_SHIM } from "../sandbox/sandbox-seatbelt.ts";
import { stateDir } from "../config/state.ts";

/** Where a Ticket's boxed steps get their HOME (a fresh folder each, in `homes`) and keep their package caches (`cache`). */
export type StepHomes = { homes: string; cache: string; npmCache?: string };

/** The Ticket's folders for step homes and cache, and its Project's npm cache, made when missing. */
export function ticketHomes(ticket: string, project: string): StepHomes {
  const run = join(stateDir(), "runs", ticket);
  const made = { homes: join(run, "homes"), cache: join(run, "cache"), npmCache: join(stateDir(), "caches", project, "npm") };
  for (const dir of Object.values(made)) mkdirSync(dir, { recursive: true });
  return made;
}

/** The cache options a boxed step of these homes gets (sandbox.ts BoxOptions). The Project's npm cache is read-only unless `writable`: only a trusted step (the Ticket's first setup, `guild project check`) may write it, since a Gate step runs Worker-written code. */
export function stepCaches(homes: StepHomes, writable = false): { cache: string; npmCache?: string; npmCacheReadOnly?: boolean } {
  return homes.npmCache === undefined ? { cache: homes.cache } : { cache: homes.cache, npmCache: homes.npmCache, npmCacheReadOnly: !writable };
}

/** A new empty HOME for one boxed step, with `tmp` and `bin/mktemp` shim for Seatbelt `TMPDIR`. */
export function newHome(homes: StepHomes): string {
  const dir = mkdtempSync(join(homes.homes, "home-"));
  mkdirSync(join(dir, "tmp"), { recursive: true });
  mkdirSync(join(dir, "bin"), { recursive: true });
  const mktemp = join(dir, "bin", "mktemp");
  writeFileSync(mktemp, MKTEMP_SHIM);
  chmodSync(mktemp, 0o755);
  return dir;
}

/** Make every folder under `dir` (and `dir`) readable and writable, never following a link, so a folder a step locked cannot stop its removal. */
function unlockTree(dir: string): void {
  chmodSync(dir, 0o700);
  for (const entry of readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) unlockTree(join(dir, entry.name));
}

/** Empty the Ticket's shared package cache, so a step that wrote to it cannot feed a later one (the Gate's re-run of setup, gate/reinstall.ts); the folder stays. Locked folders are unlocked first. */
export function emptyCache(homes: StepHomes): void {
  for (const name of readdirSync(homes.cache)) {
    const path = join(homes.cache, name);
    if (lstatSync(path).isDirectory()) unlockTree(path);
    rmSync(path, { recursive: true, force: true });
  }
}
