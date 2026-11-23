#!/usr/bin/env node
/**
 * Stub Adapter: "works" a Ticket by applying a canned diff in the current
 * worktree and committing it, instead of calling agy. Usage: stub-adapter.ts <diff-file>
 */
import { spawnSync } from "node:child_process";

const [diffFile] = process.argv.slice(2);
if (!diffFile) {
  console.error("usage: stub-adapter.ts <diff-file>");
  process.exit(2);
}

function git(...args: string[]): void {
  const r = spawnSync("git", args, { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) process.exit(1);
}

git("apply", "--index", diffFile);
git("commit", "-q", "-m", "stub Adapter: apply canned diff");
