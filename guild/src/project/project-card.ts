/**
 * Project Card (`cards/<project>.md`) settings read by `guild`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { HOME_ROOT } from "../config/home-root.ts";

export type TicketsMode = "github" | "local";

/** Where Project Cards live: `GUILD_CARDS_DIR` when set (tests), else `<HOME_ROOT>/cards`. */
export function cardsDir(): string {
  const envDir = process.env.GUILD_CARDS_DIR;
  return envDir ? resolve(envDir) : join(HOME_ROOT, "cards");
}

/**
 * Read `tickets: github | local` from `cards/<project>.md`.
 * Returns `undefined` when the card or field is missing, or `{ error }` on an invalid value.
 */
export function projectTicketsMode(project: string): TicketsMode | undefined | { error: string } {
  const cardPath = join(cardsDir(), `${project}.md`);
  if (!existsSync(cardPath)) return undefined;
  const text = readFileSync(cardPath, "utf8");
  const match = text.match(/^tickets:\s*(.*)$/m);
  if (!match) return undefined;
  const value = match[1].trim();
  if (value === "github" || value === "local") return value;
  return { error: `cards/${project}.md: invalid tickets: "${value}" (expected github or local)` };
}
