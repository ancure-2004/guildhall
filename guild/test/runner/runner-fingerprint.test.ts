import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";
import { notified, oneAtATime, outcomes, passingChange, queue, runner, setup, today, workerChanges, type Run } from "../runner-setup.ts";

/** The fingerprint alarm's notifications only (every run also ends with ticket 09's "run finished" one). */
function alarms(t: Run): string[] {
  return notified(t).filter((n) => !n.startsWith("Guildhall: run finished|"));
}

/** The agy plugin folder, relative to the user's home (the Runner's HOME). */
const PLUGIN = ".gemini/config/plugins/guildhall";

test("an unchanged Home lets the run go on: the Ticket is held and nothing is notified", async () => {
  const t = setup();
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: held - Reviewed/);
  assert.doesNotMatch(r.stdout, /machinery changed/);
  assert.deepEqual(alarms(t), []);
});

test("a Worker that changes a Role file Blocks its Ticket, names the file to the Master, and starts no second Ticket this run", async () => {
  const t = setup();
  oneAtATime(t);
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy","workers":1}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t, "H-02");
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-03");
  t.env.STUB_TOUCH = join(t.machinery, "roles/builder/builder.md");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Home's machinery changed while this Worker ran: roles\/builder\/builder\.md/);
  assert.match(r.stdout, /the Home's machinery changed; no new Tickets this run: check git status in the Home/);
  assert.doesNotMatch(r.stdout, /H-03:/);

  const sent = alarms(t);
  assert.equal(sent.length, 1, sent.join("\n"));
  assert.match(sent[0], /^Guildhall: the Home's machinery changed\|/);
  assert.match(sent[0], /H-02/);
  assert.match(sent[0], /roles\/builder\/builder\.md/);

  assert.deepEqual(outcomes(t).map((o) => o.ticket), ["H-02"]);
  const board = await today(t.env, "herald");
  assert.match(board.section, /H-03/, "H-03 is still queued for the next guild run");
});

test("a Worker that changes the agy plugin Blocks its Ticket, the plugin is reinstalled before the next Worker starts, and the next Ticket runs", async () => {
  const t = setup();
  const home = tempDir("guild-plugin-home-");
  const install = await runGuild(["adapter", "install", "agy"], { env: { HOME: home } });
  assert.equal(install.code, 0, install.stderr);
  const agent = join(home, PLUGIN, "agents/builder.md");
  const installed = readFileSync(agent, "utf8");

  oneAtATime(t);
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy","workers":1}\n');
  t.env.GUILD_CONFIG = cfg;
  t.env.HOME = home;
  await queue(t, "H-02");
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-03");
  t.env.STUB_TOUCH = agent;
  t.env.STUB_TOUCH_FOR = "H-02";

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Home's machinery changed while this Worker ran: \.gemini\/config\/plugins\/guildhall\/agents\/builder\.md/);
  const reinstalled = r.stdout.indexOf("H-02: reinstalled the agy plugin");
  const nextStart = r.stdout.indexOf("H-03: attempt 1 of 3");
  assert.ok(reinstalled >= 0, r.stdout);
  assert.ok(nextStart > reinstalled, "the plugin is reinstalled before the next Worker starts");
  assert.match(r.stdout, /H-03: held - Reviewed/);

  assert.equal(readFileSync(agent, "utf8"), installed, "the changed file is back to what install writes");
  assert.equal(alarms(t).length, 1);
  assert.match(alarms(t)[0], /agents\/builder\.md/);
});

test("more than ten changed paths are named as ten and a count", async () => {
  const t = setup();
  oneAtATime(t);
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy","workers":1}\n');
  t.env.GUILD_CONFIG = cfg;
  await queue(t, "H-02");
  const extra = Array.from({ length: 12 }, (_, i) => join(t.machinery, `roles/extra-${String(i + 1).padStart(2, "0")}.md`));
  t.env.STUB_TOUCH = extra.join(",");

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: blocked - the Home's machinery changed while this Worker ran: roles\/extra-01\.md, .*roles\/extra-10\.md, and 2 more/);
  assert.doesNotMatch(r.stdout, /extra-11/);
});
