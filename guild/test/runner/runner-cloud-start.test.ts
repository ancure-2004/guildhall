/**
 * The Runner starts the Cloud Adapter for a `where: cloud` Ticket (Day 6 ticket C4.4; ADR 0010), through `guild run` with a stub
 * cloud Adapter: its badges, a checkpoint or time-limit stop Blocking the Ticket after one Attempt, and `where` in the outcome line.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { outcomes, passingChange, queue, runner, setup, withCloudProject, workerChanges, type Run } from "../runner-setup.ts";

/** A stub cloud Adapter that records its environment to $STUB_CLOUD_ENV, writes `reason` to cloud-stop.txt and exits `code`. */
function stubCloudAdapter(t: Run, code: number, reason: string): string {
  const dir = tempDir("guild-cloud-stub-");
  const file = join(dir, "cloud-adapter.sh");
  writeFileSync(file, `#!/bin/sh\nenv > "$STUB_CLOUD_ENV"\nprintf '%s\\n' '${reason}' > "$GUILD_RECORDS/cloud-stop.txt"\nexit ${code}\n`);
  chmodSync(file, 0o755);
  t.env.GUILD_CLOUD_ADAPTER = file;
  t.env.STUB_CLOUD_ENV = join(dir, "env.txt");
  withCloudProject(t);
  return t.env.STUB_CLOUD_ENV;
}

/** Give a Ticket an Issue record, as `guild ticket add` writes for a Project on GitHub. */
function withIssue(t: Run, id: string, number: number): void {
  mkdirSync(join(t.state, "runs", id), { recursive: true });
  writeFileSync(join(t.state, "runs", id, "issue.json"), JSON.stringify({ number }) + "\n");
}

test("a cloud Ticket starts the Cloud Adapter with its badges; a checkpoint stop Blocks it after one Attempt with the reason", async () => {
  const t = setup();
  await queue(t, "H-02", "builder", { where: "cloud" });
  withIssue(t, "H-02", 17);
  const envFile = stubCloudAdapter(t, 4, "no new commit for 2 checkpoints");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const env = readFileSync(envFile, "utf8");
  assert.match(env, /^GUILD_ISSUE=17$/m);
  assert.match(env, /^GUILD_TICKET=H-02$/m);
  assert.match(env, /^GUILD_CLOUD_MINUTES=30$/m);
  assert.match(env, /^GUILD_CLOUD_PROJECT=herald-remote$/m);
  assert.match(env, new RegExp(`^GUILD_PROJECT_DIR=${join(t.projects, "herald")}$`, "m"), "the Cloud Adapter reads origin from the Master's copy, since the Ticket's copy has none");
  assert.match(env, new RegExp(`^GUILD_RECORDS=${join(t.state, "runs", "H-02", "attempt-1")}$`, "m"));
  assert.match(r.stdout, /H-02: blocked - cloud: no new commit for 2 checkpoints/);
  const [line] = outcomes(t);
  assert.equal(line.attempts, 1);
  assert.equal(line.where, "cloud");
});

test("a time-limit stop (exit 3) Blocks with its reason too, and a cloud Ticket with no Issue is Blocked before any Adapter", async () => {
  const t = setup();
  await queue(t, "H-02", "builder", { where: "cloud" });
  withIssue(t, "H-02", 5);
  await queue(t, "H-03", "builder", { where: "cloud" });
  const envFile = stubCloudAdapter(t, 3, "time limit 30 min reached");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - cloud: time limit 30 min reached/);
  assert.match(r.stdout, /H-03: blocked - a cloud Ticket needs its Issue/);
  assert.doesNotMatch(readFileSync(envFile, "utf8"), /GUILD_TICKET=H-03/);
});

test("a local Ticket's outcome line says where: local, and it still runs on the local Adapter", async () => {
  const t = setup();
  await queue(t, "H-02");
  workerChanges(t, passingChange, "H-02");
  stubCloudAdapter(t, 4, "should not run");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.equal(outcomes(t)[0].where, "local");
});

test("a cloud Ticket whose Project names no remote project is Blocked before any Adapter, saying what to set", async () => {
  const t = setup();
  await queue(t, "H-02", "builder", { where: "cloud" });
  withIssue(t, "H-02", 3);
  const envFile = stubCloudAdapter(t, 4, "should not run");
  writeFileSync(join(t.state, "projects", "herald.json"), "{}\n");

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - a cloud Ticket needs its Project's Antigravity remote project: set "cloudProject" in .*projects\/herald\.json/);
  assert.equal(existsSync(envFile), false, "the Cloud Adapter never started");
});
