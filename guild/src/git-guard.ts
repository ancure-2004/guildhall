/**
 * The one writer of a Project's git common dir inside the Home (ADR 0006; day-3 ticket 11). It makes the
 * hooks folder, empty, when the Project has none, so the box can bind it read-only and a Worker cannot create
 * it. Called outside the box, before the box starts (sandbox.ts, gitCommonBind).
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/** Create `<common>/hooks` as an empty folder when it is missing; an existing one is left as it is. */
export function ensureHooksFolder(common: string): void {
  const hooks = join(common, "hooks");
  if (!existsSync(hooks)) mkdirSync(hooks);
}
