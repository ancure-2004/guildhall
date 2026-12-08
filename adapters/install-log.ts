/**
 * Idempotent file writes shared by every Adapter's install: each write records
 * whether it changed anything, so a second install reports "no changes".
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { readJson } from "../guild/src/config/json.ts";

export type Change = { action: "created" | "updated" | "linked" | "hid"; path: string };

export class InstallLog {
  readonly changes: Change[] = [];
  readonly conflicts: string[] = [];

  /** Record a change made some other way (e.g. by git). */
  note(action: Change["action"], path: string): void {
    this.changes.push({ action, path });
  }

  /** Write `content` to `path` unless it already holds exactly that. */
  writeFile(path: string, content: string): void {
    const before = existsSync(path) ? readFileSync(path, "utf8") : undefined;
    if (before === content) return;
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, content);
    renameSync(tmp, path);
    this.changes.push({ action: before === undefined ? "created" : "updated", path });
  }

  /**
   * Let `merge` change the JSON object in `path` (a missing file is `{}`) and
   * write it back only if its content changed. Whatever `merge` leaves alone,
   * such as the Master's own entries, is kept. A file that isn't a JSON object
   * is never overwritten; it is reported as a conflict.
   */
  mergeJson(path: string, merge: (obj: Record<string, unknown>) => void): void {
    let obj: unknown = {};
    if (existsSync(path) && readFileSync(path, "utf8").trim() !== "") {
      try {
        obj = readJson(path);
      } catch {
        obj = undefined;
      }
      if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
        this.conflicts.push(`${path}: not a JSON object; left as it is`);
        return;
      }
    }
    const before = JSON.stringify(obj);
    merge(obj as Record<string, unknown>);
    if (existsSync(path) && JSON.stringify(obj) === before) return;
    this.writeFile(path, JSON.stringify(obj, null, 2) + "\n");
  }

  /**
   * Make `path` a symlink to `target`. An existing link to `target` is fine;
   * anything else already at `path` is never replaced and is reported.
   */
  link(path: string, target: string): void {
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      mkdirSync(dirname(path), { recursive: true });
      symlinkSync(target, path);
      this.changes.push({ action: "linked", path: `${path} -> ${target}` });
      return;
    }
    if (stat.isSymbolicLink() && readlinkSync(path) === target) return;
    const what = stat.isSymbolicLink() ? `a link to ${readlinkSync(path)}` : "not our link";
    this.conflicts.push(`${path}: ${what}; left as it is (expected a link to ${target})`);
  }

  /** The report printed after an install, one line per change or conflict. */
  report(): string {
    const lines = this.changes.map((c) => `${c.action} ${c.path}`);
    lines.push(...this.conflicts.map((c) => `conflict ${c}`));
    if (this.changes.length === 0) lines.push("no changes");
    return lines.join("\n");
  }
}
