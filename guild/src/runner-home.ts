/**
 * The one writer of a Ticket's throwaway homes (ADR 0006; day-4 ticket 14): every boxed step of the Ticket gets its own fresh,
 * empty HOME on disk under `<state>/runs/<ticket>/homes`, so nothing a step leaves in its HOME is seen by the next one, and
 * package caches go in one shared cache folder, `<state>/runs/<ticket>/cache`, named to npm and pip by environment (never
 * HOME). Called outside the box, before each boxed step starts.
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { stateDir } from "./state.ts";

/** Where a Ticket's boxed steps get their HOME (a fresh folder each, in `homes`) and keep their package caches (`cache`). */
export type StepHomes = { homes: string; cache: string };

/** The Ticket's folders for step homes and cache, made when missing. */
export function ticketHomes(ticket: string): StepHomes {
  const run = join(stateDir(), "runs", ticket);
  const made = { homes: join(run, "homes"), cache: join(run, "cache") };
  mkdirSync(made.homes, { recursive: true });
  mkdirSync(made.cache, { recursive: true });
  return made;
}

/** A new empty HOME for one boxed step. */
export function newHome(homes: StepHomes): string {
  return mkdtempSync(join(homes.homes, "home-"));
}

/** Empty the Ticket's shared package cache, so a step that wrote to it cannot feed a later one (the Gate's re-run of setup, gate-reinstall.ts); the folder stays. */
export function emptyCache(homes: StepHomes): void {
  for (const name of readdirSync(homes.cache)) rmSync(join(homes.cache, name), { recursive: true, force: true });
}
