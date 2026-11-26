import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { endedWithin, passingChange, type Run } from "./runner-setup.ts";
import { makeDiff, startGuild, tempDir } from "./harness.ts";

/** A guild.config.json with one Attempt, so the first failure is the Ticket's end (GUILD_CONFIG reaches the Runner). */
export function oneAttempt(t: Run): void {
  const file = join(tempDir("guild-escape-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1, attempts: 1 }));
  t.env.GUILD_CONFIG = file;
}

/** Give the stub Worker a passing diff. */
export function passingWorker(t: Run): void {
  writeFileSync(join(t.diffs, "H-02.attempt-1.diff"), makeDiff(t.fixture, passingChange));
}

/** Every file under `dir` (recursive, no links followed) as path -> sha256 of its content. */
export function snapshot(dir: string): Map<string, string> {
  const seen = new Map<string, string>();
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) seen.set(relative(dir, path), createHash("sha256").update(readFileSync(path)).digest("hex"));
    }
  };
  walk(dir);
  return seen;
}

/** A guild run stopped after 60 s if it has not ended. */
export async function runBounded(t: Run) {
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, 60_000);
  if (r === undefined) run.child.kill("SIGKILL");
  return r;
}
