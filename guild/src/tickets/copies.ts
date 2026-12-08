/**
 * The Ticket copies on disk (day-4 ticket 11): `<project>--<ticket>` folders in the projects folder. `guild today` shows how many
 * there are (a top-level listing) and the disk they use (one `du -sk`, which never follows a link, under a short timeout).
 * The projects folder is $GUILD_PROJECTS_DIR, else the Home's projects/.
 */
import { runSync } from "../runner/steps.ts";
import { lstatSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { HOME_ROOT } from "../config/home-root.ts";

/** $GUILD_PROJECTS_DIR, else the Home's projects/. */
export function projectsDir(): string {
  return resolve(process.env.GUILD_PROJECTS_DIR || join(HOME_ROOT, "projects"));
}

/** How long `du` may take for all the copies together: 1.5 seconds, so `guild today` stays near-instant. */
const DU_TIMEOUT_MS = 1500;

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

/** The copies (the top-level `<project>--<ticket>` folders only) and their disk use in KB from one `du -sk` (it never follows links); `kb` is undefined when `du` did not finish in DU_TIMEOUT_MS. */
export function copyUse(dir = projectsDir()): { count: number; kb: number | undefined } {
  let folders: string[];
  try {
    folders = readdirSync(dir).filter((n) => n.includes("--")).map((n) => join(dir, n)).filter((p) => lstatSync(p, { throwIfNoEntry: false })?.isDirectory() === true);
  } catch {
    return { count: 0, kb: 0 };
  }
  if (folders.length === 0) return { count: 0, kb: 0 };
  const r = runSync("du", ["-sk", "--", ...folders], { encoding: "utf8", timeout: DU_TIMEOUT_MS, killSignal: "SIGKILL" });
  if (r.error !== undefined || r.signal !== null || r.stdout === "") return { count: folders.length, kb: undefined };
  return { count: folders.length, kb: r.stdout.split("\n").reduce((sum, line) => sum + (Number(line.split("\t")[0]) || 0), 0) };
}

/** The line `guild today` shows: "Ticket copies: 2, using 14.2 MB", "none", or the count with "disk use: not measured (took too long)". */
export function copiesLine(): string {
  const use = copyUse();
  if (use.count === 0) return "Ticket copies: none";
  return use.kb === undefined ? `Ticket copies: ${use.count}, disk use: not measured (took too long)` : `Ticket copies: ${use.count}, using ${sizeOf(use.kb * 1024)}`;
}
