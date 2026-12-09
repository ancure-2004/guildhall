/**
 * `guild run` with the real agy Adapter (day-4 ticket 17): a Builder logs in from the Guild login file, a missing login
 * Blocks the Ticket before any agy starts, an expired one (agy waiting for a browser sign-in) Blocks it with no second
 * Attempt, and the token never reaches Evidence, the run's records, the outcomes or the Ticket's copy. The fake agy and
 * bwrap (agy-worker-fixture.ts) stand in for the real ones.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { outcomes, queue, runner, setup, type Run } from "../runner-setup.ts";
import { fakeProgram, FAKE_BWRAP_BODY, LOGIN_AGY_BODY, TOKEN_PATH } from "../agy-worker-fixture.ts";

const MARKER = "guild-leak-marker-17";

/** A Run whose Workers are the real agy Adapter, with a fake agy (`body`) and fake bwrap on PATH and a temp HOME. */
function realAdapter(t: Run, body: string): string {
  const bin = tempDir("fake-path-");
  const record = tempDir("record-");
  fakeProgram(bin, "agy", body);
  fakeProgram(bin, "bwrap", FAKE_BWRAP_BODY);
  t.env.GUILD_ADAPTER = "agy";
  t.env.PATH = `${bin}:${process.env.PATH ?? ""}`;
  t.env.FAKE_RECORD_DIR = record;
  t.env.HOME = tempDir("guild-login-home-");
  return record;
}

/** The Guild login folder of this Run, holding the token (the Master's sign-in leaves it there). */
function signIn(t: Run): string {
  const file = join(t.state, "agy-login", TOKEN_PATH);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `${MARKER}\n`);
  return file;
}

/** A recorded outcome's reason, or "" when it has none. */
function reasonOf(outcome: Record<string, unknown>): string {
  return typeof outcome.reason === "string" ? outcome.reason : "";
}

/** Whether `needle` is in the file at `path`, or in any file under it when it is a folder (a missing path has none). */
function holds(path: string, needle: string): boolean {
  if (!existsSync(path)) return false;
  if (!statSync(path).isDirectory()) return readFileSync(path, "utf8").includes(needle);
  return readdirSync(path).some((name) => holds(join(path, name), needle));
}

test("a Builder logs in from the Guild login file: agy runs with the token read-only, and the Ticket is not Blocked for the login", async () => {
  const t = setup();
  const record = realAdapter(t, LOGIN_AGY_BODY);
  signIn(t);
  await queue(t);
  await runner(t);
  assert.equal(existsSync(join(record, "agy.ok")), true, "agy logged in from the file");
  const last = outcomes(t).at(-1) ?? {};
  assert.doesNotMatch(reasonOf(last), /agy login/, `the Ticket is not Blocked for the login: ${reasonOf(last)}`);
});

test("the token never reaches Evidence, the run's records, the outcomes or the Ticket's copy", async () => {
  const t = setup();
  realAdapter(t, LOGIN_AGY_BODY);
  signIn(t);
  await queue(t);
  await runner(t);
  const copy = join(t.projects, "herald--H-02");
  for (const place of [t.evidence, join(t.state, "runs"), join(t.state, "outcomes.jsonl"), copy]) {
    assert.equal(holds(place, MARKER), false, `the token is in ${place}`);
  }
});

test("a missing Guild login Blocks the Ticket with the login line, with no Attempt after the first and no agy started", async () => {
  const t = setup();
  const record = realAdapter(t, `touch "$FAKE_RECORD_DIR/agy.started"\nexit 1`);
  await queue(t);
  await runner(t);
  assert.equal(existsSync(join(record, "agy.started")), false, "agy never starts");
  const last = outcomes(t).at(-1) ?? {};
  assert.equal(last.state, "blocked");
  const expected = `agy login is missing (${join(t.state, "agy-login", TOKEN_PATH)}): sign in once with: HOME=${join(t.state, "agy-login")} AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy`;
  assert.equal(reasonOf(last), expected);
  const perAttempt = last.perAttempt as Array<{ end: string }>;
  assert.equal(perAttempt.length, 1, "no further Attempt");
  assert.equal(perAttempt[0].end, "login");
});

test("an expired Guild login (agy waits for a browser sign-in) Blocks the Ticket with no second Attempt", async () => {
  const t = setup();
  const record = realAdapter(t, `echo x >> "$FAKE_RECORD_DIR/agy.runs"\necho "Waiting for authentication (timeout 60s)..."\necho "error: authentication failed or timed out"\nexit 1`);
  signIn(t);
  await queue(t);
  await runner(t);
  const runs = readFileSync(join(record, "agy.runs"), "utf8").trim().split("\n");
  assert.equal(runs.length, 1, "agy ran once");
  const last = outcomes(t).at(-1) ?? {};
  assert.equal(last.state, "blocked");
  assert.match(reasonOf(last), /^agy login has expired \(.*\): sign in once with: HOME=.* AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1 agy$/);
  assert.equal((last.perAttempt as unknown[]).length, 1, "no second Attempt");
});

test("a Worker that prints agy's waiting line but ends well is not Blocked for the login", async () => {
  const t = setup();
  realAdapter(t, `echo "Waiting for authentication (timeout 60s)..."\nexit 0`);
  signIn(t);
  await queue(t);
  await runner(t);
  const last = outcomes(t).at(-1) ?? {};
  assert.doesNotMatch(reasonOf(last), /agy login/);
  assert.ok((last.perAttempt as Array<{ end: string }>).every((a) => a.end !== "login"), JSON.stringify(last.perAttempt));
});
