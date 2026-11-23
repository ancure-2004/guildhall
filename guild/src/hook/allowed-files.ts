// Reads the Roles' allowed files (roles/<role>.json, roles/home.json) and
// decides one write. Format and rules: roles/README.md.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { globMatch } from "./glob.ts";

export const HOME_ROOT = resolve(import.meta.dirname, "../../..");
const ROLES_DIR = join(HOME_ROOT, "roles");

type DenyRule = { glob: string; reason: string };
type RoleFiles = { role: string; allow: string[]; deny: DenyRule[] };

export type Verdict = { allowed: true } | { allowed: false; reason: string };

function readJson(path: string): any {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Known Roles are the `roles/*.json` files other than home.json. */
function loadRole(role: string): RoleFiles | undefined {
  if (!/^[a-z][a-z-]*$/.test(role) || role === "home") return undefined;
  const path = join(ROLES_DIR, `${role}.json`);
  if (!existsSync(path)) return undefined;
  const data = readJson(path);
  return { role, allow: data.allow ?? [], deny: data.deny ?? [] };
}

function loadHomeDeny(): DenyRule[] {
  return readJson(join(ROLES_DIR, "home.json")).deny ?? [];
}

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

/** The Project root: the git top level of the Worker's folder (its worktree), else the folder itself. */
export function projectRoot(cwd: string): string {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  return realish(r.status === 0 ? r.stdout.trim() : cwd);
}

/**
 * May `role` write `file`? Order: Home-wide denies (the Backlog), then the
 * Project boundary, then the Role's denies, then the Role's allows.
 */
export function judgeWrite(role: string | undefined, file: string, cwd: string): Verdict {
  const path = realish(resolve(cwd, file));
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
  const root = projectRoot(cwd);
  const rel = inside(root, path);
  if (rel === undefined) return { allowed: false, reason: `${path} is outside the Project (${root}); only edit files inside it` };
  const rule = files.deny.find((d) => globMatch(d.glob, rel));
  if (rule) return { allowed: false, reason: `${rel}: ${rule.reason}` };
  if (files.allow.length === 0) return { allowed: false, reason: `${rel}: the ${role} Role is read-only; it may not edit files` };
  if (!files.allow.some((g) => globMatch(g, rel))) {
    return { allowed: false, reason: `${rel} is outside the ${role} Role's allowed files (roles/${role}.json)` };
  }
  return { allowed: true };
}
