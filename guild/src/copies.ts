/**
 * The Ticket copies on disk (day-4 ticket 11): `<project>--<ticket>` folders in the projects folder. `guild today` shows how many
 * there are and the disk they use, from a quick walk that never follows a link and stops after MAX_ENTRIES entries (the total is then
 * "at least"). The projects folder is $GUILD_PROJECTS_DIR, else the Home's projects/.
 */
import { lstatSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { HOME_ROOT } from "./home-root.ts";

/** $GUILD_PROJECTS_DIR, else the Home's projects/. */
export function projectsDir(): string {
  return resolve(process.env.GUILD_PROJECTS_DIR || join(HOME_ROOT, "projects"));
}

/** The most files and folders the walk looks at, in all copies together. */
const MAX_ENTRIES = 200_000;

/** The size of a number of bytes in the unit people read: B, KB, MB or GB. */
export function sizeOf(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024;
    u += 1;
  }
  return `${u === 0 ? n : n.toFixed(1)} ${units[u]}`;
}

/** The copies' count and their disk use in bytes (blocks actually allocated, links counted as themselves); `partial` when the walk stopped at its limit. */
export function copyUse(dir = projectsDir()): { count: number; bytes: number; partial: boolean } {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => n.includes("--"));
  } catch {
    return { count: 0, bytes: 0, partial: false };
  }
  let count = 0;
  let bytes = 0;
  let seen = 0;
  const walk = (path: string): void => {
    if (seen >= MAX_ENTRIES) return;
    seen += 1;
    const st = lstatSync(path, { throwIfNoEntry: false });
    if (st === undefined) return;
    bytes += st.blocks * 512;
    if (!st.isDirectory()) return;
    let kids: string[];
    try {
      kids = readdirSync(path);
    } catch {
      return;
    }
    for (const kid of kids) walk(join(path, kid));
  };
  for (const name of names) {
    const st = lstatSync(join(dir, name), { throwIfNoEntry: false });
    if (st === undefined || !st.isDirectory()) continue;
    count += 1;
    walk(join(dir, name));
  }
  return { count, bytes, partial: seen >= MAX_ENTRIES };
}

/** The line `guild today` shows: "Ticket copies: 2, using 14.2 MB", or "none". */
export function copiesLine(): string {
  const use = copyUse();
  return use.count === 0 ? "Ticket copies: none" : `Ticket copies: ${use.count}, using ${use.partial ? "at least " : ""}${sizeOf(use.bytes)}`;
}
