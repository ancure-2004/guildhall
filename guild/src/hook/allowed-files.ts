/**
 * Decides one write by the Roles' allowed files (guild/src/roles.ts).
 * Format and rules: roles/README.md.
 */
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { globMatch } from "./glob.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { loadHomeDeny, loadProjectDeny, loadRole } from "../config/roles.ts";

export type WriteVerdict = { allowed: true } | { allowed: false; reason: string };

/** Resolve symlinks on the longest existing prefix, so a link can't smuggle a path in or out. */
function realish(path: string): string {
  let head = resolve(path);
  const tail: string[] = [];
  while (!existsSync(head)) {
    const parent = dirname(head);
    if (parent === head) break;
    tail.unshift(basename(head));
    head = parent;
  }
  return join(realpathSync(head), ...tail);
}

/** `path` relative to `root` with `/`, or undefined when it is outside `root`. */
function inside(root: string, path: string): string | undefined {
  const rel = relative(root, path);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return rel.split(sep).join("/");
}

/**
 * The Project root: GUILD_PROJECT_DIR, the Worker's own folder (its copy of the Project),
 * set at launch. Never taken from the harness: agy's `cwd` can be another
 * folder (ticket 12). Undefined when unset, relative, or not an existing folder.
 */
export function projectRoot(projectDir: string | undefined): string | undefined {
  if (!projectDir || !isAbsolute(projectDir) || !existsSync(projectDir)) return undefined;
  return realish(projectDir);
}

export const NO_PROJECT_DIR =
  "GUILD_PROJECT_DIR is not set to the Worker's folder, so guild can't tell which Project this Worker is in";

/**
 * May `role` write `file` (absolute, or relative to the Project)? Order: the
 * Project must be known, then Home-wide denies (the Backlog), then the Project
 * boundary, then every Role's Project denies, then the Role's denies and allows.
 */
export function judgeWrite(role: string | undefined, file: string, projectDir: string | undefined): WriteVerdict {
  const root = projectRoot(projectDir);
  if (!root) return { allowed: false, reason: `${NO_PROJECT_DIR}; every write is blocked` };
  const path = realish(resolve(root, file));
  const fromHome = inside(realish(HOME_ROOT), path);
  if (fromHome !== undefined) {
    const rule = loadHomeDeny().find((d) => globMatch(d.glob, fromHome));
    if (rule) return { allowed: false, reason: `${fromHome}: ${rule.reason}` };
  }
  if (role === undefined) {
    return { allowed: false, reason: "no Role is set (GUILD_ROLE is empty), so every write is blocked; the Worker must be launched with its Role" };
  }
  const files = loadRole(role);
  if (!files) return { allowed: false, reason: `unknown Role "${role}" (GUILD_ROLE), so every write is blocked` };
  const rel = inside(root, path);
  if (rel === undefined) return { allowed: false, reason: `${path} is outside the Project (${root}); only edit files inside it` };
  const rule = [...loadProjectDeny(), ...files.deny].find((d) => globMatch(d.glob, rel));
  if (rule) return { allowed: false, reason: `${rel}: ${rule.reason}` };
  if (files.allow.length === 0) return { allowed: false, reason: `${rel}: the ${role} Role is read-only; it may not edit files` };
  if (!files.allow.some((g) => globMatch(g, rel))) {
    return { allowed: false, reason: `${rel} is outside the ${role} Role's allowed files (roles/${role}/${role}.json)` };
  }
  return { allowed: true };
}
