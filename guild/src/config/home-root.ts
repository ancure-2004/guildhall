/** Package install root and active Home root resolution. */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";

const CANDIDATE_ROOT = resolve(import.meta.dirname, "../../..");

/** The Guildhall package install root (holds package.json, guild/, roles/, etc.). */
export const PACKAGE_ROOT = existsSync(join(CANDIDATE_ROOT, "package.json"))
  ? CANDIDATE_ROOT
  : resolve(import.meta.dirname, "../../../..");

/**
 * Resolve the active Home root in order:
 * 1. `GUILD_HOME` environment variable
 * 2. Walk up from `process.cwd()` looking for `guild.config.json`
 * 3. Saved pointer at `~/.config/guildhall/home`
 * 4. Fallback to `PACKAGE_ROOT`
 */
export function resolveHomeRoot(): string {
  const envHome = process.env.GUILD_HOME?.trim();
  if (envHome) return resolve(envHome);

  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, "guild.config.json"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const pointerFile = join(homedir(), ".config", "guildhall", "home");
  if (existsSync(pointerFile)) {
    const target = readFileSync(pointerFile, "utf8").trim();
    if (target) return resolve(target);
  }

  return PACKAGE_ROOT;
}

export const HOME_ROOT = resolveHomeRoot();

/** Resolve an asset path, checking `HOME_ROOT` first then `PACKAGE_ROOT`. */
export function resolveAsset(relPath: string): string {
  const inHome = join(HOME_ROOT, relPath);
  if (existsSync(inHome)) return inHome;
  return join(PACKAGE_ROOT, relPath);
}

/** Resolve an adapter entrypoint (`adapters/...` in source `.ts`, `dist/adapters/...` in compiled `.js`). */
export function resolveAdapterScript(relPath: string, callerFilename: string): string {
  const ext = extname(callerFilename);
  const prefix = ext === ".js" ? "dist/adapters" : "adapters";
  return join(PACKAGE_ROOT, `${prefix}/${relPath}${ext}`);
}
