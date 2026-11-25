#!/usr/bin/env node
/**
 * Stub Adapter: "works" a Ticket by applying a canned diff in the current
 * worktree and committing it, instead of calling agy.
 * Usage: stub-adapter.ts <diff-file>. With no argument (how the Runner starts it),
 * it reads $STUB_DIFF_DIR/$GUILD_TICKET.diff, and changes nothing when that file is
 * missing. STUB_WAIT_FILE, when set, is waited for first (a test holds a run open).
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const [argDiff] = process.argv.slice(2);

const waitFile = process.env.STUB_WAIT_FILE;
if (!argDiff && waitFile) {
  while (!existsSync(waitFile)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
}

const diffFile = argDiff ?? join(process.env.STUB_DIFF_DIR ?? "", `${process.env.GUILD_TICKET ?? ""}.diff`);
if (!argDiff && !existsSync(diffFile)) process.exit(0);

function git(...args: string[]): void {
  const r = spawnSync("git", args, { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) process.exit(1);
}

git("apply", "--index", diffFile);
git("commit", "-q", "-m", "stub Adapter: apply canned diff");
