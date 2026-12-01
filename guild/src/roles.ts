/**
 * The Roles' allowed files: roles/<role>/<role>.json and the Home-wide roles/home.json.
 * Format and rules: roles/README.md.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HOME_ROOT } from "./home-root.ts";
import { asObject, readJson } from "./json.ts";

const ROLES_DIR = join(HOME_ROOT, "roles");

export type DenyRule = { glob: string; reason: string };
export type RoleFiles = { role: string; allow: string[]; deny: DenyRule[] };

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function denyRules(value: unknown): DenyRule[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => {
    const o = asObject(v);
    return o && typeof o.glob === "string" && typeof o.reason === "string" ? [{ glob: o.glob, reason: o.reason }] : [];
  });
}

/** The shared deny files in roles/, which are not Roles. */
const NOT_ROLES = new Set(["home", "project"]);

/** Known Roles are the `roles/<role>/<role>.json` files (home.json and project.json at roles/ root are not Roles). */
export function loadRole(role: string): RoleFiles | undefined {
  if (!/^[a-z][a-z-]*$/.test(role) || NOT_ROLES.has(role)) return undefined;
  const path = join(ROLES_DIR, role, `${role}.json`);
  if (!existsSync(path)) return undefined;
  const data = asObject(readJson(path)) ?? {};
  return { role, allow: strings(data.allow), deny: denyRules(data.deny) };
}

/** Denies that apply to every Role, relative to the Home root. */
export function loadHomeDeny(): DenyRule[] {
  return denyRules(asObject(readJson(join(ROLES_DIR, "home.json")))?.deny);
}

/** Denies that apply to every Role, relative to the Project root (roles/project.json). */
export function loadProjectDeny(): DenyRule[] {
  return denyRules(asObject(readJson(join(ROLES_DIR, "project.json")))?.deny);
}

/** A known Role with an empty `allow` list may edit no file. */
export function isReadOnly(role: string): boolean {
  return loadRole(role)?.allow.length === 0;
}
