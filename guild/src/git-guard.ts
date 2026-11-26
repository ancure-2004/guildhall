/**
 * The one writer of a Project's git common dir inside the Home (ADR 0006; day-3 ticket 11, day-4 ticket 14). The box binds the
 * common dir read-only and re-binds only what one checkout's commits need, so those must exist before it starts: the `logs`
 * folder, and an empty `config.worktree` in the checkout's own worktree entry (bound read-only, so a Worker cannot create
 * one). Called outside the box, before the box starts (sandbox.ts, projectBinds).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Create `<common>/logs` and `<entry>/config.worktree` (empty) when they are missing; existing ones are left as they are. */
export function ensureGitBoxFiles(common: string, entry: string): void {
  const logs = join(common, "logs");
  if (!existsSync(logs)) mkdirSync(logs);
  const config = join(entry, "config.worktree");
  if (!existsSync(config)) writeFileSync(config, "");
}
