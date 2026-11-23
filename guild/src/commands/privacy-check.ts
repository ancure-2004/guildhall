/**
 * `guild privacy-check`: refuse a commit whose staged content holds a word from
 * the Master's private list (ticket 08; AGENTS.md, Privacy). Run by the
 * pre-commit hook in the repo being committed, against the index git is using.
 */
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { Command } from "../cli.ts";
import { HOME_ROOT } from "../home-root.ts";

/** The private list: GUILD_PRIVATE_WORDS, or the Home's gitignored `.private-words`. */
function listFile(): string {
  return process.env.GUILD_PRIVATE_WORDS || join(HOME_ROOT, ".private-words");
}

/** One word or phrase per line; blank lines and `#` comments are skipped. */
function readWords(file: string): string[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
}

/** A whole word or phrase, any case: `bluebird` matches "Bluebird," but not "bluebirds". */
function pattern(word: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
}

function git(args: string[]): Buffer {
  const r = spawnSync("git", args, { maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString().trim()}`);
  return r.stdout;
}

/** `file:line` for every listed word in the staged content of added, copied, modified or renamed files; binary files skipped. */
function findings(words: string[]): string[] {
  const patterns = words.map(pattern);
  const files = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).toString().split("\0").filter(Boolean);
  const found: string[] = [];
  for (const file of files) {
    const content = git(["show", `:${file}`]);
    if (content.includes(0)) continue;
    content
      .toString("utf8")
      .split("\n")
      .forEach((line, i) => {
        if (patterns.some((p) => p.test(line))) found.push(`${file}:${i + 1}`);
      });
  }
  return found;
}

const privacyCheck: Command = {
  name: "privacy-check",
  usage: "privacy-check",
  summary: "Refuse staged content holding a word from the private list (run by pre-commit)",
  run() {
    const file = listFile();
    if (!existsSync(file)) {
      console.error(`guild privacy-check: no private list at ${file}, so nothing checked. Start one: names, clients and prices that must never be committed, one per line.`);
      return 0;
    }
    const found = findings(readWords(file));
    if (found.length === 0) return 0;
    for (const where of found) console.error(`${where}: holds a word from the private list`);
    console.error(
      "guild privacy-check: commit refused. Write it in generic terms, or keep it in a private path (ABOUT_ME.md, cards/, the Backlog); see AGENTS.md, Privacy.",
    );
    return 1;
  },
};

export default privacyCheck;
