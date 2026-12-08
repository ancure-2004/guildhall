/**
 * The fingerprint alarm's reads (day-3 ticket 10): a sha256 of every file under the Home's machinery
 * folders (guild/, roles/, adapters/, playbooks/, skills/; node_modules and dot-folders skipped) and of
 * every file of the installed agy plugin folder. Machinery keys are relative to the machinery root
 * ("roles/builder/builder.md"); plugin keys are relative to the user's home, so the Master reads the full path.
 * $GUILD_MACHINERY_ROOT moves the machinery root (tests only). Where agy discovers the plugin folder:
 * adapters/agy/FACTS.md. This module only reads; runner/alarm.ts decides what a change means.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { agyPluginDir } from "../../../adapters/agy/install.ts";
import type { AdapterName } from "./config.ts";
import { HOME_ROOT, PACKAGE_ROOT } from "./home-root.ts";

/** The package's folders that make up its engine machinery. */
const MACHINERY_FOLDERS = ["guild", "roles", "adapters", "playbooks", "skills"];

/** The active Home's folders that can override package machinery. */
const HOME_MACHINERY_FOLDERS = ["roles", "playbooks"];

/** Relative path -> sha256 of the file's content. */
export type Fingerprint = Map<string, string>;

/** One reading of both: the Home's machinery, and the agy plugin. */
export type Snapshot = { machinery: Fingerprint; plugin: Fingerprint };

/** The user's home folder, from HOME (as `guild adapter install agy` reads it). */
export function userHome(): string {
  return process.env.HOME || homedir();
}

/** $GUILD_MACHINERY_ROOT (tests only), else the package root. */
function machineryRoot(): string {
  return resolve(process.env.GUILD_MACHINERY_ROOT || PACKAGE_ROOT);
}

/** The stat of a path, or undefined when it cannot be read (missing, or a broken link). */
function statOf(path: string): Stats | undefined {
  try {
    return statSync(path);
  } catch {
    return undefined;
  }
}

/** Hash every file under `dir` into `into`, keyed relative to `base`; `skipFolders` leaves out node_modules and dot-folders. */
function hashFiles(dir: string, base: string, skipFolders: boolean, into: Fingerprint): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const stat = statOf(path);
    if (stat?.isDirectory()) {
      if (skipFolders && (entry.name.startsWith(".") || entry.name === "node_modules")) continue;
      hashFiles(path, base, skipFolders, into);
    } else if (stat?.isFile()) {
      into.set(relative(base, path), createHash("sha256").update(readFileSync(path)).digest("hex"));
    }
  }
}

/** The fingerprint of the package's machinery, the active Home's overrides/config, and the active adapter's plugin, right now. */
export function takeFingerprint(adapter: AdapterName = "agy"): Snapshot {
  const root = machineryRoot();
  const machinery: Fingerprint = new Map();
  for (const folder of MACHINERY_FOLDERS) {
    const dir = join(root, folder);
    if (statOf(dir)?.isDirectory()) hashFiles(dir, root, true, machinery);
  }
  if (!process.env.GUILD_MACHINERY_ROOT) {
    for (const folder of HOME_MACHINERY_FOLDERS) {
      const dir = join(HOME_ROOT, folder);
      if (statOf(dir)?.isDirectory()) hashFiles(dir, HOME_ROOT, true, machinery);
    }
    const configPath = join(HOME_ROOT, "guild.config.json");
    if (statOf(configPath)?.isFile()) {
      machinery.set("guild.config.json", createHash("sha256").update(readFileSync(configPath)).digest("hex"));
    }
  }
  const home = userHome();
  const plugin: Fingerprint = new Map();
  if (adapter === "agy") {
    const pluginDir = agyPluginDir(home);
    if (statOf(pluginDir)?.isDirectory()) hashFiles(pluginDir, home, false, plugin);
  }
  return { machinery, plugin };
}

/** The paths whose content differs between two fingerprints (changed, added or removed), sorted. */
export function changedPaths(before: Fingerprint, after: Fingerprint): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((path) => before.get(path) !== after.get(path)).sort();
}
