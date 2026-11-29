/**
 * Project install hashes and store paths (IB.2, IB.3).
 * Reads Project settings and git objects only through safe doors.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, normalize } from "node:path";
import { projectsDir } from "./copies.ts";
import { gitSync, trustedGitDir } from "./git-safe.ts";
import { stateDir } from "./state.ts";

/** What `projectInstalls` returns: the status line, or the refusal reason. */
export type InstallsResult = { line: string } | { refused: string };

/** A Project settings file structure relevant to installs. */
export type ProjectSettings = {
  installs?: unknown;
  lockfiles?: unknown;
};

/** A plain Project name without directory traversal. */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Check if path is a safe relative path (no absolute path, no leading or intermediate '..'). */
function isSafeRelative(path: unknown): path is string {
  if (typeof path !== "string" || path.trim() === "") return false;
  if (isAbsolute(path)) return false;
  const parts = normalize(path).split(/[\\/]/);
  return !parts.includes("..");
}

/** Validate `installs` and `lockfiles` in Project settings. */
export function validateList(list: unknown, keyName: "installs" | "lockfiles"): string[] | string {
  if (!Array.isArray(list)) return `bad ${keyName} in Project settings: expected a list of relative paths`;
  for (const item of list) {
    if (!isSafeRelative(item)) return `bad ${keyName} in Project settings: '${String(item)}' is not a relative path`;
  }
  return list as string[];
}

/** Read Project settings from state/projects/<name>.json, or undefined if missing/invalid. */
export function readProjectSettings(name: string): ProjectSettings | undefined {
  if (!PLAIN_NAME.test(name)) return undefined;
  const settingsFile = join(stateDir(), "projects", `${name}.json`);
  if (!existsSync(settingsFile)) return undefined;
  try {
    return JSON.parse(readFileSync(settingsFile, "utf8")) as ProjectSettings;
  } catch {
    return undefined;
  }
}

/** The root folder of an install hash under $GUILD_STATE/installs/<project>/<hash>. */
export function installStorePath(project: string, hash: string): string {
  return join(stateDir(), "installs", project, hash);
}

/** Whether an install hash has completed building: $GUILD_STATE/installs/<project>/<hash>/.complete exists. */
export function isInstallBuilt(project: string, hash: string): boolean {
  return existsSync(join(installStorePath(project, hash), ".complete"));
}

/**
 * Compute the 16-hex sha256 hash of a Project's lockfiles at origin/main.
 * Format hashed: for each lockfile in listed order, its relative path + '\n' + its file content + '\n'.
 */
export function computeInstallHash(projectDir: string, lockfiles: string[]): { hash: string } | { refused: string } {
  if (lockfiles.length === 0) return { refused: "bad lockfiles in Project settings: expected at least one file" };
  const trusted = trustedGitDir(projectDir);
  if (trusted === undefined) return { refused: `${projectDir} is not a valid git repository` };

  const hasher = createHash("sha256");
  for (const file of lockfiles) {
    const typeCheck = gitSync(projectDir, trusted, ["cat-file", "-t", `origin/main:${file}`]);
    if (typeCheck.status !== 0 || typeCheck.stdout.trim() === "") {
      return { refused: `lockfile '${file}' not found at origin/main in ${projectDir}` };
    }
    const objType = typeCheck.stdout.trim();
    if (objType !== "blob") {
      return { refused: `lockfile '${file}' at origin/main in ${projectDir} is a ${objType}, not a file` };
    }
    const r = gitSync(projectDir, trusted, ["cat-file", "-p", `origin/main:${file}`]);
    if (r.status !== 0) {
      return { refused: `lockfile '${file}' not found at origin/main in ${projectDir}` };
    }
    hasher.update(`${file}\n`);
    hasher.update(r.stdout);
    hasher.update("\n");
  }

  const hash = hasher.digest("hex").slice(0, 16);
  return { hash };
}

/** Parsed and validated install configuration for a Project, or undefined/refusal. */
export function projectInstallConfig(name: string): { installs: string[]; lockfiles: string[]; hash: string } | { refused: string } | undefined {
  if (!PLAIN_NAME.test(name)) return { refused: `bad Project name: ${name}` };
  const settings = readProjectSettings(name);
  if (settings === undefined || settings.installs === undefined) return undefined;

  const installs = validateList(settings.installs, "installs");
  if (typeof installs === "string") return { refused: installs };
  if (installs.length === 0) return undefined;

  if (settings.lockfiles === undefined) {
    return { refused: "bad lockfiles in Project settings: lockfiles missing while installs is set" };
  }
  const lockfiles = validateList(settings.lockfiles, "lockfiles");
  if (typeof lockfiles === "string") return { refused: lockfiles };
  if (lockfiles.length === 0) {
    return { refused: "bad lockfiles in Project settings: lockfiles is empty while installs is set" };
  }

  const projectDir = join(projectsDir(), name);
  const hashResult = computeInstallHash(projectDir, lockfiles);
  if ("refused" in hashResult) return { refused: hashResult.refused };

  return { installs, lockfiles, hash: hashResult.hash };
}

/**
 * Read Project settings and determine the install hash and build state (IB.2).
 */
export function projectInstalls(name: string): InstallsResult {
  const config = projectInstallConfig(name);
  if (config === undefined) return { line: "no installs set" };
  if ("refused" in config) return { refused: config.refused };
  const built = isInstallBuilt(name, config.hash);
  return { line: `${config.hash} ${built ? "built" : "missing"}` };
}
