/**
 * `guild sync [roles|playbooks|skills|standards|all]`: sync starter assets from
 * `PACKAGE_ROOT` into `HOME_ROOT`, adding missing files and skipping modified ones
 * unless `--force` is passed (with `--dry-run` preview).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Command } from "../cli.ts";
import { HOME_ROOT, PACKAGE_ROOT } from "../config/home-root.ts";

const CATEGORIES = ["roles", "playbooks", "skills", "standards"] as const;
type Category = (typeof CATEGORIES)[number];
type CategoryArg = Category | "all";

const VALID_CATEGORIES = new Set<string>([...CATEGORIES, "all"]);

type SyncOptions = {
  category: CategoryArg;
  dryRun: boolean;
  force: boolean;
};

function parseArgs(args: string[]): SyncOptions | { error: string } | "help" {
  let category: CategoryArg | undefined;
  let dryRun = false;
  let force = false;

  for (const arg of args) {
    if (arg === "--help" || arg === "-h") return "help";
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--force") {
      force = true;
    } else if (arg.startsWith("-")) {
      return { error: `unknown option: ${arg}` };
    } else if (category === undefined) {
      if (!VALID_CATEGORIES.has(arg)) {
        return { error: `unknown category "${arg}". Valid categories: roles, playbooks, skills, standards, all.` };
      }
      category = arg as CategoryArg;
    } else {
      return { error: `unexpected argument: ${arg}` };
    }
  }

  return { category: category ?? "all", dryRun, force };
}

function collectFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

function syncCategory(category: Category, opts: SyncOptions): { added: number; overwritten: number; skipped: number } {
  const srcRoot = join(PACKAGE_ROOT, category);
  const files = collectFiles(srcRoot);
  let added = 0;
  let overwritten = 0;
  let skipped = 0;

  for (const srcFile of files) {
    const rel = join(category, relative(srcRoot, srcFile));
    const destFile = join(HOME_ROOT, rel);

    if (!existsSync(destFile)) {
      if (!opts.dryRun) {
        mkdirSync(dirname(destFile), { recursive: true });
        cpSync(srcFile, destFile);
      }
      console.log(`${opts.dryRun ? "would add" : "add"} ${rel}`);
      added++;
      continue;
    }

    const srcBuf = readFileSync(srcFile);
    const destBuf = readFileSync(destFile);
    if (srcBuf.equals(destBuf)) continue;

    if (opts.force) {
      if (!opts.dryRun) {
        cpSync(srcFile, destFile);
      }
      console.log(`${opts.dryRun ? "would overwrite" : "overwrite"} ${rel}`);
      overwritten++;
    } else {
      console.log(`skip (modified) ${rel}`);
      skipped++;
    }
  }

  return { added, overwritten, skipped };
}

const syncCommand: Command = {
  name: "sync",
  usage: "sync [roles|playbooks|skills|standards|all] [--dry-run] [--force]",
  summary: "Sync starter roles, playbooks, skills, and standards from the package into the active Home",
  run(args) {
    const parsed = parseArgs(args);
    if (parsed === "help") {
      console.log("Usage: guild sync [roles|playbooks|skills|standards|all] [--dry-run] [--force]");
      return 0;
    }
    if ("error" in parsed) {
      console.error(`guild sync: ${parsed.error}`);
      return 1;
    }

    const targets: readonly Category[] = parsed.category === "all" ? CATEGORIES : [parsed.category];
    let added = 0;
    let overwritten = 0;
    let skipped = 0;
    for (const cat of targets) {
      const res = syncCategory(cat, parsed);
      added += res.added;
      overwritten += res.overwritten;
      skipped += res.skipped;
    }
    console.log(`sync${parsed.dryRun ? " (dry-run)" : ""}: ${added} added, ${overwritten} overwritten, ${skipped} skipped.`);
    return 0;
  },
};

export default syncCommand;
