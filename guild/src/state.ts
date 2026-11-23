/** The Home's state folder: runtime records that are never committed. */
import { join, resolve } from "node:path";
import { HOME_ROOT } from "./home-root.ts";

/** $GUILD_STATE (tests point it at a temp folder), else the Home's gitignored state/. */
export function stateDir(): string {
  return resolve(process.env.GUILD_STATE || join(HOME_ROOT, "state"));
}
