/**
 * Reads and copies the Runner does outside the box never follow a link or open a non-regular file (day-3 ticket 11;
 * ADR 0008): a Worker's committed symlink to /dev/zero or a secret, or a FIFO, would hang the Runner or copy what it
 * points at. `reachableWithoutLinks` walks the path one component at a time with lstat: every folder on the way is
 * a real folder, and the last part is a regular file when `mustExist` is set (a missing one is fine when it is not).
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";

/** Whether `rel` under `root` can be reached without following a symlink, and is a regular file when `mustExist` is set (or absent and fine when not). */
export function reachableWithoutLinks(root: string, rel: string, mustExist: boolean): boolean {
  const parts = rel.split("/").filter((part) => part !== "");
  let at = root;
  for (const [i, part] of parts.entries()) {
    at = join(at, part);
    const last = i === parts.length - 1;
    let stat;
    try {
      stat = lstatSync(at);
    } catch {
      return !mustExist;
    }
    if (last ? !stat.isFile() : !stat.isDirectory()) return false;
  }
  return parts.length > 0;
}
