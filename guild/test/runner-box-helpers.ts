import { writeFileSync } from "node:fs";
import { join } from "node:path";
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

/** A guild run stopped after 60 s if it has not ended. */
export async function runBounded(t: Run) {
  const run = startGuild(["run"], { env: t.env });
  const r = await endedWithin(run.result, 60_000);
  if (r === undefined) run.child.kill("SIGKILL");
  return r;
}
