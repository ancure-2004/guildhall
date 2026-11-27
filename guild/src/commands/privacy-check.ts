/**
 * `guild privacy-check`: refuse a commit whose staged content holds a word from
 * the Master's private list (ticket 08; AGENTS.md, Privacy). Run by the
 * pre-commit hook in the repo being committed, against the index git is using.
 */
import { spawnSync } from "node:child_process";
import type { Command } from "../cli.ts";
import { hitLines, noListWarning, privateMatchers } from "../private-words.ts";

function git(args: string[]): Buffer {
  const r = spawnSync("git", args, { maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString().trim()}`);
  return r.stdout;
}

/** `file:line` for every listed word in the staged content of added, copied, modified or renamed files; binary files skipped. */
function findings(matchers: RegExp[]): string[] {
  const files = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).toString().split("\0").filter(Boolean);
  const found: string[] = [];
  for (const file of files) {
    const content = git(["show", `:${file}`]);
    if (content.includes(0)) continue;
    for (const line of hitLines(matchers, content.toString("utf8"))) found.push(`${file}:${line}`);
  }
  return found;
}

const privacyCheck: Command = {
  name: "privacy-check",
  usage: "privacy-check",
  summary: "Refuse staged content holding a word from the private list (run by pre-commit)",
  run() {
    const matchers = privateMatchers();
    if (matchers === undefined) {
      console.error(noListWarning());
      return 0;
    }
    const found = findings(matchers);
    if (found.length === 0) return 0;
    for (const where of found) console.error(`${where}: holds a word from the private list`);
    console.error(
      "guild privacy-check: commit refused. Write it in generic terms, or keep it in a private path (ABOUT_ME.md, cards/, the Backlog); see AGENTS.md, Privacy.",
    );
    return 1;
  },
};

export default privacyCheck;
