import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "./harness.ts";

const DAY = 24 * 3600 * 1000;

/** One outcome line written `daysAgo` days before now. */
function line(daysAgo: number, fields: Record<string, unknown>): string {
  return JSON.stringify({ at: new Date(Date.now() - daysAgo * DAY).toISOString(), ...fields });
}

/** An end line (ready or blocked) of a Ticket. */
function ended(daysAgo: number, ticket: string, project: string, state: "ready" | "blocked", turns: number, attempts: number, reviewMustFix: number[] = []): string {
  return line(daysAgo, { ticket, project, state, turns, attempts, reviewMustFix, reason: "" });
}

/** The Landed line of a Ticket (day-4 ticket 11). */
function landed(daysAgo: number, ticket: string, project: string): string {
  return line(daysAgo, { ticket, project, state: "landed", pr: `https://example.invalid/pr/${ticket}`, mergedAt: new Date().toISOString() });
}

/**
 * A Home whose outcome log holds two Projects (herald, home) over 40 days, plus one malformed line. Hand-worked:
 * - last 7 days: herald lands H-01 (20 turns, 1 attempt) and H-02 (40 turns, 2 attempts); must-fix 2+1 and 1; H-03 blocked
 *   (1 must-fix) and H-04 held (not an end). home blocks H-10. Totals: landed 2, 30.0 turns, 1.5 attempts, 2 of 4 blocked, 4 must-fix.
 * - last 30 days adds herald H-05 (landed, 100 turns, 1 attempt) and home H-11 (blocked 10 days ago).
 * - all time adds home H-12 (blocked 40 days ago).
 */
function fixtureHome(): string {
  const state = tempDir("guild-stats-state-");
  const lines = [
    ended(2, "H-01", "herald", "ready", 20, 1, [2, 1]),
    landed(1, "H-01", "herald"),
    ended(3, "H-02", "herald", "ready", 40, 2),
    landed(3, "H-02", "herald"),
    ended(4, "H-03", "herald", "blocked", 60, 3, [1]),
    line(1, { ticket: "H-04", project: "herald", state: "held", reason: "waiting" }),
    ended(2, "H-10", "home", "blocked", 10, 1),
    ended(20, "H-05", "herald", "ready", 100, 1),
    landed(20, "H-05", "herald"),
    ended(10, "H-11", "home", "blocked", 99, 3),
    ended(40, "H-12", "home", "blocked", 5, 1),
  ];
  writeFileSync(join(state, "outcomes.jsonl"), [...lines.slice(0, 6), "{not json", ...lines.slice(6)].join("\n") + "\n");
  return state;
}

/** The output row of one Project (or Total), as its cells split on runs of spaces. */
function row(out: string, name: string): string[] {
  const found = out.split("\n").find((l) => l.trimStart().startsWith(`${name} `) || l.startsWith(`${name}  `));
  assert.ok(found, `no ${name} row in:\n${out}`);
  return found.trim().split(/\s{2,}/);
}

test("guild stats: the default period is 7 days, with hand-worked numbers per Project and in total", async () => {
  const r = await runGuild(["stats"], { env: { GUILD_STATE: fixtureHome() } });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^guild stats: last 7 days/m);
  assert.deepEqual(row(r.stdout, "home"), ["home", "0", "-", "-", "100% (1/1)", "0"]);
  assert.deepEqual(row(r.stdout, "herald"), ["herald", "2", "30.0", "1.5", "33% (1/3)", "4"]);
  assert.deepEqual(row(r.stdout, "Total"), ["Total", "2", "30.0", "1.5", "50% (2/4)", "4"]);
  const herald = r.stdout.split("\n").findIndex((l) => l.startsWith("herald"));
  const home = r.stdout.split("\n").findIndex((l) => l.startsWith("home"));
  assert.ok(home < herald, "home is listed first, then Projects by name");
});

test("guild stats: --since 30 and --all change the period, with the numbers of the fixture", async () => {
  const state = fixtureHome();
  const thirty = await runGuild(["stats", "--since", "30"], { env: { GUILD_STATE: state } });
  assert.equal(thirty.code, 0, thirty.stderr);
  assert.match(thirty.stdout, /^guild stats: last 30 days/m);
  assert.deepEqual(row(thirty.stdout, "herald"), ["herald", "3", "53.3", "1.3", "25% (1/4)", "4"]);
  assert.deepEqual(row(thirty.stdout, "home"), ["home", "0", "-", "-", "100% (2/2)", "0"]);
  assert.deepEqual(row(thirty.stdout, "Total"), ["Total", "3", "53.3", "1.3", "50% (3/6)", "4"]);

  const all = await runGuild(["stats", "--all"], { env: { GUILD_STATE: state } });
  assert.equal(all.code, 0, all.stderr);
  assert.match(all.stdout, /^guild stats: all time/m);
  assert.deepEqual(row(all.stdout, "home"), ["home", "0", "-", "-", "100% (3/3)", "0"]);
  assert.deepEqual(row(all.stdout, "Total"), ["Total", "3", "53.3", "1.3", "57% (4/7)", "4"]);
});

test("guild stats: the revert rate says not recorded yet, never 0%", async () => {
  const r = await runGuild(["stats"], { env: { GUILD_STATE: fixtureHome() } });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^Revert rate: not recorded yet/m);
  assert.doesNotMatch(r.stdout, /Revert rate: 0/);
});

test("guild stats: a malformed line is skipped and named in one note line", async () => {
  const r = await runGuild(["stats", "--all"], { env: { GUILD_STATE: fixtureHome() } });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^1 line of state\/outcomes\.jsonl could not be read and was skipped\.$/m);
  assert.equal(r.stderr, "");
});

test("guild stats: a missing or empty log prints no outcomes yet", async () => {
  const missing = await runGuild(["stats"], { env: { GUILD_STATE: tempDir("guild-stats-empty-") } });
  assert.equal(missing.code, 0, missing.stderr);
  assert.equal(missing.stdout.trim(), "no outcomes yet");

  const state = tempDir("guild-stats-blank-");
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, "outcomes.jsonl"), "");
  const empty = await runGuild(["stats"], { env: { GUILD_STATE: state } });
  assert.equal(empty.code, 0, empty.stderr);
  assert.equal(empty.stdout.trim(), "no outcomes yet");
});

test("guild stats: a bad period is refused with its usage and exit 1", async () => {
  const env = { GUILD_STATE: fixtureHome() };
  for (const args of [["stats", "--since"], ["stats", "--since", "0"], ["stats", "--since", "soon"], ["stats", "--weekly"]]) {
    const r = await runGuild(args, { env });
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.stderr, /^guild stats: usage: guild stats \[--since <days> \| --all\]$/m);
  }
});
