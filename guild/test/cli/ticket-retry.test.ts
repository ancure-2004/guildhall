import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { queue, setup, tasksAxi, type Run } from "../runner-setup.ts";

function keepCopy(t: Run, id: string): string {
  const copy = join(t.projects, `herald--${id}`);
  t.fixture.git("clone", "-q", t.fixture.dir, copy);
  t.fixture.git("-C", copy, "checkout", "-q", "-b", `guild/${id}`);
  return copy;
}

test("ticket retry puts a Blocked Ticket back in the queue, deletes its copy, and keeps its issue record", async () => {
  const t = setup();
  await queue(t, "H-02");
  const copy = keepCopy(t, "H-02");
  assert.equal(existsSync(copy), true);

  const issueDir = join(t.state, "runs", "H-02");
  mkdirSync(issueDir, { recursive: true });
  const issueFile = join(issueDir, "issue.json");
  writeFileSync(issueFile, JSON.stringify({ number: 42 }));

  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "captain", "--reason", "blocked reason");
  const blockedToday = await runGuild(["today"], { env: t.env });
  assert.match(blockedToday.stdout, /blocked\s+ticket\s+H-02/);

  const r = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Ticket H-02 is queued again \(try 1\)/);

  assert.equal(existsSync(copy), false, "the copy should be deleted");
  assert.equal(existsSync(issueFile), true, "issue.json should be kept");
  assert.equal(readFileSync(issueFile, "utf8"), JSON.stringify({ number: 42 }));

  const queuedToday = await runGuild(["today"], { env: t.env });
  assert.match(queuedToday.stdout, /queued\s+ticket\s+H-02/);
  assert.doesNotMatch(queuedToday.stdout, /blocked\s+ticket\s+H-02/);
});

test("ticket retry counts outcomes.jsonl lines for that ticket plus 1", async () => {
  const t = setup();
  await queue(t, "H-02");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "captain", "--reason", "blocked");

  const outcomes = [
    JSON.stringify({ ticket: "H-02", at: "2026-11-28T00:00:00Z", state: "blocked" }),
    JSON.stringify({ ticket: "H-03", at: "2026-11-28T00:01:00Z", state: "blocked" }),
    JSON.stringify({ ticket: "H-02", at: "2026-11-28T00:02:00Z", state: "blocked" }),
  ];
  writeFileSync(join(t.state, "outcomes.jsonl"), outcomes.join("\n") + "\n");

  const r = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Ticket H-02 is queued again \(try 3\)/);
});

test("ticket retry refuses a Ticket that is not Blocked, naming its state", async () => {
  const t = setup();
  await queue(t, "H-02");

  const queued = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(queued.code, 1);
  assert.match(queued.stderr, /H-02 is queued; only a Blocked Ticket can be retried/);

  tasksAxi(t.env.GUILD_BACKLOG, "start", "H-02");
  const inFlight = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(inFlight.code, 1);
  assert.match(inFlight.stderr, /H-02 is in_flight; only a Blocked Ticket can be retried/);

  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "parked", "--reason", "waiting");
  const held = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(held.code, 1);
  assert.match(held.stderr, /H-02 is held; only a Blocked Ticket can be retried/);

  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "external", "--reason", "Ready: https://github.com/o/r/pull/1");
  const ready = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(ready.code, 1);
  assert.match(ready.stderr, /H-02 is ready; only a Blocked Ticket can be retried/);

  tasksAxi(t.env.GUILD_BACKLOG, "done", "H-02");
  const done = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(done.code, 1);
  assert.match(done.stderr, /H-02 is done; only a Blocked Ticket can be retried/);
});

test("ticket retry refuses an unknown id, a Request, and unexpected arguments", async () => {
  const t = setup();
  await queue(t, "H-02");

  const noId = await runGuild(["ticket", "retry"], { env: t.env });
  assert.equal(noId.code, 1);
  assert.match(noId.stderr, /which Ticket\? give its id/);

  const extra = await runGuild(["ticket", "retry", "H-02", "extra"], { env: t.env });
  assert.equal(extra.code, 1);
  assert.match(extra.stderr, /unexpected argument: extra/);

  const unknown = await runGuild(["ticket", "retry", "nope"], { env: t.env });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /no Ticket nope in the Backlog/);

  const req = await runGuild(["request", "add", "some request", "--project", "herald"], { env: t.env });
  const reqId = req.stdout.match(/Request (rq-\S+) for/)![1];
  const reqRetry = await runGuild(["ticket", "retry", reqId], { env: t.env });
  assert.equal(reqRetry.code, 1);
  assert.match(reqRetry.stderr, new RegExp(`${reqId} is a request, not a Ticket`));
});

test("ticket retry refuses a Ticket worked by a live Runner", async () => {
  const t = setup();
  await queue(t, "H-02");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "captain", "--reason", "blocked");

  writeFileSync(
    join(t.state, "runner.json"),
    JSON.stringify({ pid: process.pid, inFlight: ["H-02"], workers: 1, startedAt: new Date().toISOString() }),
  );

  const r = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /H-02 is being worked by the Runner right now; wait for it to finish/);
});

test("ticket retry leaves the Ticket as it was when its copy cannot be deleted", async (ctx) => {
  const t = setup();
  await queue(t, "H-02");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "captain", "--reason", "blocked");
  const copy = keepCopy(t, "H-02");
  writeFileSync(join(copy, "x"), "x");

  chmodSync(t.projects, 0o555);
  ctx.after(() => chmodSync(t.projects, 0o755));

  const r = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  chmodSync(t.projects, 0o755);

  assert.equal(r.code, 1);
  assert.match(r.stderr, /the Ticket's copy could not be removed, so H-02 is left as it was/);
  assert.equal(existsSync(copy), true);

  const today = await runGuild(["today"], { env: t.env });
  assert.match(today.stdout, /blocked\s+ticket\s+H-02/);
});

test("guild --help lists ticket retry", async () => {
  const r = await runGuild(["--help"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /ticket retry <id>/);
});

test("ticket retry moves the old Attempt folders aside, so a stale cloud-stop.txt is not read as the new try's", async () => {
  const t = setup();
  await queue(t, "H-02");
  tasksAxi(t.env.GUILD_BACKLOG, "hold", "H-02", "--kind", "captain", "--reason", "blocked");

  const attempt1 = join(t.state, "runs", "H-02", "attempt-1");
  mkdirSync(attempt1, { recursive: true });
  writeFileSync(join(attempt1, "cloud-stop.txt"), "time limit 20 min reached\n");
  writeFileSync(join(attempt1, "worker.log"), "old log\n");

  const r = await runGuild(["ticket", "retry", "H-02"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);

  assert.equal(existsSync(join(attempt1, "cloud-stop.txt")), false, "the old attempt's cloud-stop.txt is no longer at its old path");
  assert.equal(existsSync(join(attempt1, "worker.log")), false, "the old attempt folder is moved aside");
  const runDir = join(t.state, "runs", "H-02");
  const previous = readdirSync(runDir).filter((n) => n.startsWith("previous-"));
  assert.equal(previous.length, 1, "one previous-<timestamp> folder holds the old attempt");
  assert.equal(readFileSync(join(runDir, previous[0], "attempt-1", "cloud-stop.txt"), "utf8"), "time limit 20 min reached\n", "the old records are kept as Evidence");
});

test("ticket retry re-validates frontmatter and refuses invalid edited Ticket file", async () => {
  const t = setup();
  const ticketPath = join(t.state, "tickets/herald/H-01.md");
  mkdirSync(join(t.state, "tickets/herald"), { recursive: true });
  const makeTicket = (extra: string[]) => [
    "---",
    "project: herald",
    "role: builder",
    "playbook: feature",
    "door: two-way",
    "red-on-base: no",
    ...extra,
    "touches:",
    "  - src/a.ts",
    "---",
    "# H-01",
    "",
  ].join("\n");
  writeFileSync(ticketPath, makeTicket([]));
  assert.equal((await runGuild(["ticket", "add", ticketPath], { env: t.env })).code, 0);
  tasksAxi(t.env.GUILD_BACKLOG, "add", "blocker-1", "--title", "Blocker");
  tasksAxi(t.env.GUILD_BACKLOG, "block", "H-01", "--by", "blocker-1");

  writeFileSync(ticketPath, makeTicket(["blocked-by: [bad id!]"]));
  const badRetry = await runGuild(["ticket", "retry", "H-01"], { env: t.env });
  assert.equal(badRetry.code, 1);
  assert.match(badRetry.stderr, /blocked-by: not a Ticket id/);

  writeFileSync(ticketPath, makeTicket(["blocked-by: none"]));
  const okRetry = await runGuild(["ticket", "retry", "H-01"], { env: t.env });
  assert.equal(okRetry.code, 0, okRetry.stderr);
  assert.match(okRetry.stdout, /Ticket H-01 is queued again/);
});
