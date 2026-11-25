import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { runGuild, tempDir } from "./harness.ts";

/** A fresh, empty temporary Backlog; never the Home's real backlog/. */
function tempBacklog(): { file: string; env: Record<string, string> } {
  const file = join(tempDir("guild-backlog-"), "backlog.md");
  return { file, env: { GUILD_BACKLOG: file } };
}

test("a Request added for a Project shows in guild today under that Project", async () => {
  const { env } = tempBacklog();
  const add = await runGuild(["request", "add", "fix the login bug", "--project", "herald"], { env });
  assert.equal(add.code, 0, add.stderr);

  const today = await runGuild(["today"], { env });
  assert.equal(today.code, 0, today.stderr);
  assert.match(today.stdout, /^herald$/m);
  assert.match(today.stdout, /^ {2}.*request.*fix the login bug/m);
});

/** Run tasks-axi itself on the temp Backlog: an independent view of what guild stored. */
function tasksAxi(file: string, ...args: string[]): string {
  const r = spawnSync("tasks-axi", [...args, "--file", file], {
    encoding: "utf8",
    env: { ...process.env, HOME: tempDir("ta-home-") },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout;
}

test("a Request is stored verbatim, kind request, tagged with its Project", async () => {
  const { file, env } = tempBacklog();
  const said = 'tomorrow fix X in herald,\n\n  and clean "the" codebase (repo: evil) & #more  ';
  const add = await runGuild(["request", "add", said, "--project", "home"], { env });
  assert.equal(add.code, 0, add.stderr);

  const list = tasksAxi(file, "list");
  const id = list.match(/^ {2}(rq-[^,]+),queued,request,home,/m)?.[1];
  assert.ok(id, list);
  const shown = tasksAxi(file, "show", id, "--full");
  assert.ok(shown.includes(`body: ${JSON.stringify(said)}`), shown);
});

test("guild today lists active Requests and Tickets grouped by Project, not done ones", async () => {
  const { file, env } = tempBacklog();
  await runGuild(["request", "add", "clean the herald codebase", "--project", "herald"], { env });
  await runGuild(["request", "add", "tidy the Home skills", "--project", "home"], { env });
  /** Tickets are written by planning (a later ticket); seed them with tasks-axi directly. */
  tasksAxi(file, "add", "tk-login", "Fix login redirect", "--kind", "ticket", "--repo", "herald", "--start");
  tasksAxi(file, "add", "tk-old", "Already shipped", "--kind", "ticket", "--repo", "herald");
  tasksAxi(file, "done", "tk-old");
  tasksAxi(file, "add", "tk-wait", "Waiting on the Master", "--kind", "ticket", "--repo", "blog");
  tasksAxi(file, "hold", "tk-wait", "--reason", "needs a decision");

  const r = await runGuild(["today"], { env });
  assert.equal(r.code, 0, r.stderr);
  const out = r.stdout;
  assert.doesNotMatch(out, /Already shipped/);
  /** Each Project is a heading line followed by its indented items. */
  const section = (p: string) => out.split(/^(?=\S)/m).find((s) => s.startsWith(`${p}\n`)) ?? "";
  assert.match(section("herald"), /in flight +ticket +tk-login +Fix login redirect/);
  assert.match(section("herald"), /queued +request +rq-\S+ +clean the herald codebase/);
  assert.match(section("home"), /queued +request +rq-\S+ +tidy the Home skills/);
  assert.match(section("blog"), /held +ticket +tk-wait +Waiting on the Master/);
});

test("guild today shows the Runner as not running when no run is live", async () => {
  const { env } = tempBacklog();
  env.GUILD_STATE = tempDir("guild-state-");
  const r = await runGuild(["today"], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^Runner: not running$/m);
  assert.match(r.stdout, /Nothing active in the Backlog/);
});

test("guild request add rejects a missing or invalid Project and empty text", async () => {
  const { file, env } = tempBacklog();
  const noProject = await runGuild(["request", "add", "something"], { env });
  assert.equal(noProject.code, 1);
  assert.match(noProject.stderr, /--project/);

  const badProject = await runGuild(["request", "add", "something", "--project", "Her ald"], { env });
  assert.equal(badProject.code, 1);
  assert.match(badProject.stderr, /not a Project name/);

  const empty = await runGuild(["request", "add", "  ", "--project", "home"], { env });
  assert.equal(empty.code, 1);

  assert.match(tasksAxi(file, "list"), /count: 0/);
});

/** The id guild printed for a Request it saved ("Saved Request <id> for <project>."). */
function savedId(stdout: string): string {
  const id = stdout.match(/Saved Request (\S+) for/)?.[1];
  assert.ok(id, stdout);
  return id;
}

test("a Request marked done leaves guild today and keeps the note on what was done", async () => {
  const { file, env } = tempBacklog();
  const add = await runGuild(["request", "add", "lint notes are dropped at stop", "--project", "home"], { env });
  const id = savedId(add.stdout);
  await runGuild(["request", "add", "still open", "--project", "home"], { env });

  const done = await runGuild(["request", "done", id, "--note", "the Gate lints changed files before a stop"], { env });
  assert.equal(done.code, 0, done.stderr);
  assert.match(done.stdout, new RegExp(`Request ${id} is done`));

  const today = await runGuild(["today"], { env });
  assert.doesNotMatch(today.stdout, /lint notes are dropped/);
  assert.match(today.stdout, /still open/);
  assert.match(tasksAxi(file, "show", id, "--full"), /the Gate lints changed files before a stop/);
});

test("request done refuses an unknown id, a Ticket and a missing id, naming the problem", async () => {
  const { file, env } = tempBacklog();
  tasksAxi(file, "add", "tk-login", "Fix login redirect", "--kind", "ticket", "--repo", "herald");

  const unknown = await runGuild(["request", "done", "rq-nope"], { env });
  assert.equal(unknown.code, 1);
  assert.match(unknown.stderr, /rq-nope/);

  const ticket = await runGuild(["request", "done", "tk-login"], { env });
  assert.equal(ticket.code, 1);
  assert.match(ticket.stderr, /tk-login is a ticket, not a Request/);
  assert.match((await runGuild(["today"], { env })).stdout, /Fix login redirect/);

  const missing = await runGuild(["request", "done"], { env });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /usage: guild request done/);
});
