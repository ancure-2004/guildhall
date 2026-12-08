/**
 * Project install hashes and store paths (IB.2, IB.3).
 * Reads Project settings and git objects only through safe doors.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, normalize } from "node:path";
import { projectsDir } from "../tickets/copies.ts";
import { gitSync, trustedGitDir } from "../sandbox/git-safe.ts";
import { boxPlatform } from "../sandbox/sandbox.ts";
import { stateDir } from "./state.ts";

/** What `projectInstalls` returns: the status line, or the refusal reason. */
export type InstallsResult = { line: string } | { refused: string };

/** A Project settings file structure relevant to installs. */
export type ProjectSettings = {
  installs?: unknown;
  lockfiles?: unknown;
  pythonPaths?: unknown;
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

/** Validate `installs`, `lockfiles`, and `pythonPaths` in Project settings. */
export function validateList(list: unknown, keyName: "installs" | "lockfiles" | "pythonPaths"): string[] | string {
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
 * Compute the 16-hex sha256 hash of a Project's lockfiles at `ref` (default origin/main).
 * Format hashed: for each lockfile in listed order, its relative path + '\n' + its file content + '\n'.
 */
export function computeInstallHash(projectDir: string, lockfiles: string[], ref = "origin/main"): { hash: string } | { refused: string } {
  if (lockfiles.length === 0) return { refused: "bad lockfiles in Project settings: expected at least one file" };
  const trusted = trustedGitDir(projectDir);
  if (trusted === undefined) return { refused: `${projectDir} is not a valid git repository` };

  const hasher = createHash("sha256");
  for (const file of lockfiles) {
    const typeCheck = gitSync(projectDir, trusted, ["cat-file", "-t", `${ref}:${file}`]);
    if (typeCheck.status !== 0 || typeCheck.stdout.trim() === "") {
      return { refused: `lockfile '${file}' not found at ${ref} in ${projectDir}` };
    }
    const objType = typeCheck.stdout.trim();
    if (objType !== "blob") {
      return { refused: `lockfile '${file}' at ${ref} in ${projectDir} is a ${objType}, not a file` };
    }
    const r = gitSync(projectDir, trusted, ["cat-file", "-p", `${ref}:${file}`]);
    if (r.status !== 0) {
      return { refused: `lockfile '${file}' not found at ${ref} in ${projectDir}` };
    }
    hasher.update(`${file}\n`);
    hasher.update(r.stdout);
    hasher.update("\n");
  }

  const hash = hasher.digest("hex").slice(0, 16);
  return { hash };
}

/**
 * Returns install binds and environment when the Ticket's branch lockfiles match a built store.
 * - Each folder in `installs` is bound read-only into `copy` at its relative path.
 * - If `<hash>/build-path` exists, each folder is also bound read-only at that original build path.
 * - Sets PYTHONPATH to each configured `pythonPaths` entry under `copy` (when present) and `copy` so editable installs import current code.
 * - Sets PYTHONDONTWRITEBYTECODE=1.
 */
export function installStoreBinds(project: string, copy: string): { binds: Array<{ source: string; target?: string; readOnly?: boolean }>; env: NodeJS.ProcessEnv; hash: string } | undefined {
  if (boxPlatform() === "darwin") return undefined;
  const settings = readProjectSettings(project);
  if (settings === undefined || settings.installs === undefined || settings.lockfiles === undefined) return undefined;
  const installs = validateList(settings.installs, "installs");
  if (typeof installs === "string" || installs.length === 0) return undefined;
  const lockfiles = validateList(settings.lockfiles, "lockfiles");
  if (typeof lockfiles === "string" || lockfiles.length === 0) return undefined;

  const branchHash = computeInstallHash(copy, lockfiles, "HEAD");
  if ("refused" in branchHash) return undefined;

  const hash = branchHash.hash;
  if (!isInstallBuilt(project, hash)) return undefined;

  const storeRoot = installStorePath(project, hash);
  const binds: Array<{ source: string; target?: string; readOnly?: boolean }> = [];
  let buildPath: string | undefined;
  const buildPathFile = join(storeRoot, "build-path");
  if (existsSync(buildPathFile)) {
    try {
      buildPath = readFileSync(buildPathFile, "utf8").trim();
    } catch {
      buildPath = undefined;
    }
  }

  for (const rel of installs) {
    const storeFolder = join(storeRoot, rel);
    if (existsSync(storeFolder)) {
      mkdirSync(join(copy, rel), { recursive: true });
      binds.push({ source: storeFolder, target: join(copy, rel), readOnly: true });
      if (buildPath !== undefined && buildPath !== "") {
        mkdirSync(join(buildPath, rel), { recursive: true });
        binds.push({ source: storeFolder, target: join(buildPath, rel), readOnly: true });
      }
    }
  }

  const configuredPaths = settings.pythonPaths === undefined ? [] : validateList(settings.pythonPaths, "pythonPaths");
  if (typeof configuredPaths === "string") return undefined;
  const pythonPaths: string[] = [];
  for (const rel of configuredPaths) {
    const abs = join(copy, rel);
    if (existsSync(abs)) pythonPaths.push(abs);
  }
  pythonPaths.push(copy);

  const env: NodeJS.ProcessEnv = {
    PYTHONPATH: pythonPaths.join(":"),
    PYTHONDONTWRITEBYTECODE: "1",
  };

  return { binds, env, hash };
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
