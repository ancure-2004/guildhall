#!/usr/bin/env node
/**
 * Stub Adapter: "works" a Ticket by applying a canned diff in the current
 * worktree and committing it, instead of calling agy.
 * Usage: stub-adapter.ts <diff-file>. With no argument (how the Runner starts it),
 * it reads $STUB_DIFF_DIR/$GUILD_TICKET.diff, and changes nothing when that file is
 * missing. Test hooks: STUB_WAIT_FILE is waited for first (a test holds a run open);
 * STUB_ENV_DIR gets <ticket>.json with the env it was started with; STUB_QUEUE_CMD
 * runs (through sh) while it works the Ticket named by STUB_QUEUE_FOR.
 */
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [argDiff] = process.argv.slice(2);
const ticket = process.env.GUILD_TICKET ?? "";

const waitFile = process.env.STUB_WAIT_FILE;
if (!argDiff && waitFile) {
  while (!existsSync(waitFile)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
}

if (process.env.STUB_ENV_DIR) {
  writeFileSync(join(process.env.STUB_ENV_DIR, `${ticket}.json`), JSON.stringify(process.env));
}

if (process.env.STUB_QUEUE_CMD && process.env.STUB_QUEUE_FOR === ticket) {
  const r = spawnSync("sh", ["-c", process.env.STUB_QUEUE_CMD], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) process.exit(1);
}

const diffFile = argDiff ?? join(process.env.STUB_DIFF_DIR ?? "", `${ticket}.diff`);
if (!argDiff && !existsSync(diffFile)) process.exit(0);

function git(...args: string[]): void {
  const r = spawnSync("git", args, { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) process.exit(1);
}

git("apply", "--index", diffFile);
git("commit", "-q", "-m", "stub Adapter: apply canned diff");
