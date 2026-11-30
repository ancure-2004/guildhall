import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

const DAY = 24 * 3600 * 1000;

/** One outcome line written `daysAgo` days before now. */
function line(daysAgo: number, fields: Record<string, unknown>): string {
  return JSON.stringify({ at: new Date(Date.now() - daysAgo * DAY).toISOString(), ...fields });
}

/** An end line (ready, blocked or held) of a Ticket. */
function ended(daysAgo: number, ticket: string, project: string, state: "ready" | "blocked", turns: number, attempts: number, reviewMustFix: number[] = []): string {
  return line(daysAgo, { ticket, project, state, turns, attempts, reviewMustFix, reason: "" });
}

/** The Landed line of a Ticket (day-4 ticket 11). */
function landed(daysAgo: number, ticket: string, project: string): string {
  return line(daysAgo, { ticket, project, state: "landed", pr: `https://example.invalid/pr/${ticket}`, mergedAt: new Date().toISOString() });
}

/** A state folder whose outcomes.jsonl is the given lines, plus one malformed line when `malformed` is set. */
function stateWith(lines: string[], malformed = false): string {
  const state = tempDir("guild-stats-state-");
  const all = malformed ? [lines[0], "{not json", ...lines.slice(1)] : lines;
  writeFileSync(join(state, "outcomes.jsonl"), all.join("\n") + "\n");
  return state;
}

/**
 * A Home whose outcome log holds two Projects (herald, home) over 40 days, plus one malformed line. A Ticket counts once, by its
 * latest end (ready, blocked or held) in the period; a line counts by its own time. Hand-worked:
 * - H-01 ready (2 days ago, 20 turns, 1 attempt, must-fix 2+1), landed 1 day ago; H-02 ready (40 turns, 2 attempts), landed 3 days ago.
 * - H-03 blocked 4 days ago (must-fix 1). H-04 held 1 day ago (not an end, so not counted).
 * - H-13A blocked 5 days ago (must-fix 5), then blocked 3 days ago (must-fix 1): one blocked Ticket, with must-fix 1.
 * - H-06 blocked 10 days ago, then ready 2 days ago: a ready Ticket.
 * - home H-10 blocked 6 days ago, then blocked 2 days ago: one blocked Ticket.
 * - last 30 days adds herald H-05 (ready 20 days ago, 100 turns, 1 attempt; landed 20 days ago) and home H-11 (blocked 10 days ago).
 * - all time adds home H-12 (blocked 40 days ago).
 */
function fixtureHome(): string {
  return stateWith(
    [
      ended(2, "H-01", "herald", "ready", 20, 1, [2, 1]),
      landed(1, "H-01", "herald"),
      ended(3, "H-02", "herald", "ready", 40, 2),
      landed(3, "H-02", "herald"),
      ended(4, "H-03", "herald", "blocked", 60, 3, [1]),
      line(1, { ticket: "H-04", project: "herald", state: "held", reason: "waiting" }),
      ended(5, "H-13A", "herald", "blocked", 30, 2, [5]),
      ended(3, "H-13A", "herald", "blocked", 30, 3, [1]),
      ended(10, "H-06", "herald", "blocked", 15, 1),
      ended(2, "H-06", "herald", "ready", 30, 2),
      ended(6, "H-10", "home", "blocked", 8, 1),
      ended(2, "H-10", "home", "blocked", 10, 1),
      ended(20, "H-05", "herald", "ready", 100, 1),
      landed(20, "H-05", "herald"),
      ended(10, "H-11", "home", "blocked", 99, 3),
      ended(40, "H-12", "home", "blocked", 5, 1),
    ],
    true,
  );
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
  assert.deepEqual(row(r.stdout, "herald"), ["herald", "2", "30.0", "1.5", "40% (2/5)", "5"]);
  assert.deepEqual(row(r.stdout, "Total"), ["Total", "2", "30.0", "1.5", "50% (3/6)", "5"]);
  const herald = r.stdout.split("\n").findIndex((l) => l.startsWith("herald"));
  const home = r.stdout.split("\n").findIndex((l) => l.startsWith("home"));
  assert.ok(home < herald, "home is listed first, then Projects by name");
});

test("guild stats: --since 30 and --all change the period, with the numbers of the fixture", async () => {
  const state = fixtureHome();
  const thirty = await runGuild(["stats", "--since", "30"], { env: { GUILD_STATE: state } });
  assert.equal(thirty.code, 0, thirty.stderr);
  assert.match(thirty.stdout, /^guild stats: last 30 days/m);
  assert.deepEqual(row(thirty.stdout, "herald"), ["herald", "3", "53.3", "1.3", "33% (2/6)", "5"]);
  assert.deepEqual(row(thirty.stdout, "home"), ["home", "0", "-", "-", "100% (2/2)", "0"]);
  assert.deepEqual(row(thirty.stdout, "Total"), ["Total", "3", "53.3", "1.3", "50% (4/8)", "5"]);

  const all = await runGuild(["stats", "--all"], { env: { GUILD_STATE: state } });
  assert.equal(all.code, 0, all.stderr);
  assert.match(all.stdout, /^guild stats: all time/m);
  assert.deepEqual(row(all.stdout, "home"), ["home", "0", "-", "-", "100% (3/3)", "0"]);
  assert.deepEqual(row(all.stdout, "Total"), ["Total", "3", "53.3", "1.3", "56% (5/9)", "5"]);
});

test("guild stats: a line counts by its own time: a Blocked line 10 days old is out of 7 days and in 30", async () => {
  const state = stateWith([ended(10, "H-20", "home", "blocked", 9, 1)]);
  const week = await runGuild(["stats"], { env: { GUILD_STATE: state } });
  assert.equal(week.code, 0, week.stderr);
  assert.match(week.stdout, /^no outcomes in the last 7 days$/m);
  const month = await runGuild(["stats", "--since", "30"], { env: { GUILD_STATE: state } });
  assert.equal(month.code, 0, month.stderr);
  assert.deepEqual(row(month.stdout, "home"), ["home", "0", "-", "-", "100% (1/1)", "0"]);
});

test("guild stats: a Ticket counts once, by its latest end: blocked then Ready is not blocked; blocked twice is one, with the latest must-fix", async () => {
  const state = stateWith([
    ended(5, "X-1", "tiny", "blocked", 10, 1, [5]),
    ended(2, "X-1", "tiny", "blocked", 12, 2, [1]),
    ended(4, "Y-1", "tiny", "blocked", 10, 1),
    ended(1, "Y-1", "tiny", "ready", 14, 2),
  ]);
  const r = await runGuild(["stats"], { env: { GUILD_STATE: state } });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(row(r.stdout, "tiny"), ["tiny", "0", "-", "-", "50% (1/2)", "1"]);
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

test("guild stats: the help line says each line counts by its own time", async () => {
  const r = await runGuild(["--help"]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^ {2}stats \[--since <days> \| --all\] +.*each line counts by its own time/m);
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
