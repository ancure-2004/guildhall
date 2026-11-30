/**
 * The Runner reads the Project's server list at the Ticket's base commit (day-4 ticket 07, reviewed), not from the
 * worktree: a valid list goes to the Worker as GUILD_SERVERS, no list at base sends none, and a list that is not a
 * regular, small, valid file at base Blocks the Ticket before any Worker starts, naming checks/servers.json.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir, test } from "../harness.ts";
import { passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** Commit a file (or a symlink) at checks/servers.json on the fixture's main, so the Ticket's base commit has it. */
function commitServers(t: Run, make: (abs: string) => void): void {
  const abs = join(t.fixture.dir, "checks/servers.json");
  mkdirSync(dirname(abs), { recursive: true });
  make(abs);
  t.fixture.git("add", "--", "checks/servers.json");
  t.fixture.git("commit", "-q", "-m", "add the server list");
}

/** The environment the first Attempt's Worker was started with (the stub writes it to STUB_ENV_DIR). */
function workerEnv(t: Run): Record<string, string> | undefined {
  const file = join(t.env.STUB_ENV_DIR, "H-02.attempt-1.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : undefined;
}

test("a valid list at the base commit reaches the Worker as GUILD_SERVERS, in one line", async () => {
  const t = setup();
  commitServers(t, (abs) => writeFileSync(abs, '{\n  "servers": ["uvicorn", "npm run dev"]\n}\n'));
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  const env = workerEnv(t);
  assert.ok(env, "the Worker started");
  assert.equal(env.GUILD_SERVERS, '{"servers":["uvicorn","npm run dev"]}');
});

test("no list at the base commit: the Worker gets no GUILD_SERVERS, so the Rail denies no server", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);
  t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held/);
  assert.equal(workerEnv(t)?.GUILD_SERVERS, undefined);
});

for (const [name, make] of [
  ["malformed JSON", (abs: string) => writeFileSync(abs, "not json")],
  ["a wrong shape", (abs: string) => writeFileSync(abs, JSON.stringify({ servers: "uvicorn" }))],
  ["over 16 KB", (abs: string) => writeFileSync(abs, JSON.stringify({ servers: ["x".repeat(17_000)] }))],
  ["a symlink", (abs: string) => symlinkSync("/dev/zero", abs)],
] as const) {
  test(`a list at the base commit that is ${name} Blocks the Ticket before the Worker starts, naming checks/servers.json`, async () => {
    const t = setup();
    commitServers(t, make);
    await queue(t);
    workerChanges(t, passingChange);
    t.env.STUB_ENV_DIR = tempDir("guild-stub-env-");

    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02: blocked - checks\/servers\.json/);
    assert.equal(workerEnv(t), undefined, "no Worker was started");
  });
}
