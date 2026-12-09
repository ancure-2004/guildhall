import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir, until } from "../harness.ts";
import { notified, passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** The agy plugin folder, relative to the user's home (the Runner's HOME). */
const PLUGIN = ".gemini/config/plugins/guildhall";

/**
 * Two Workers at once: H-02 (innocent) starts first and is held until the alarm has been raised; H-03 sleeps,
 * then overwrites `touch` and exits. Returns the run's result and whether the alarm was raised.
 */
async function twoWorkers(t: Run, touch: string): Promise<{ code: number | null; stdout: string; stderr: string; raised: boolean }> {
  await queue(t, "H-02");
  await queue(t, "H-03");
  workerChanges(t, passingChange, "H-02");
  t.env.STUB_TOUCH = touch;
  t.env.STUB_TOUCH_FOR = "H-03";
  t.env.STUB_WORK_MS = "1500";
  const release = join(tempDir("guild-release-"), "release");
  t.env.STUB_WAIT_FILE = release;
  t.env.STUB_WAIT_FOR = "H-02";

  const run = runner(t);
  const raised = await until(() => notified(t).some((n) => n.startsWith("Guildhall: the Home's machinery changed|")), 30_000);
  writeFileSync(release, "");
  const r = await run;
  return { code: r.code, stdout: r.stdout, stderr: r.stderr, raised };
}

test("two Workers at once, the plugin changed: the one that changed it is Blocked, the innocent one that started first is held", async () => {
  const t = setup();
  const home = tempDir("guild-plugin-home-");
  const install = await runGuild(["adapter", "install", "agy"], { env: { HOME: home } });
  assert.equal(install.code, 0, install.stderr);
  const agent = join(home, PLUGIN, "agents/builder.md");
  const installed = readFileSync(agent, "utf8");
  t.env.HOME = home;
  const cfg = join(tempDir("guild-cfg-"), "guild.config.json");
  writeFileSync(cfg, '{"adapter":"agy"}\n');
  t.env.GUILD_CONFIG = cfg;

  const r = await twoWorkers(t, agent);
  assert.ok(r.raised, "the alarm was raised for H-03");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-03: blocked - the Home's machinery changed while this Worker ran: \.gemini\/config\/plugins\/guildhall\/agents\/builder\.md/);
  assert.match(r.stdout, /H-02: held - Reviewed/);
  assert.doesNotMatch(r.stdout, /H-02: blocked/);
  assert.equal(readFileSync(agent, "utf8"), installed, "the plugin was reinstalled");
  assert.equal(notified(t).filter((n) => n.startsWith("Guildhall: the Home's machinery changed|")).length, 1);
});

test("two Workers at once, a Role file changed: the one that changed it is Blocked, the innocent one that started first is held", async () => {
  const t = setup();
  const r = await twoWorkers(t, join(t.machinery, "roles/builder/builder.md"));
  assert.ok(r.raised, "the alarm was raised for H-03");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-03: blocked - the Home's machinery changed while this Worker ran: roles\/builder\/builder\.md/);
  assert.match(r.stdout, /H-02: held - Reviewed/, "H-02 is not blamed for H-03's change");
  assert.doesNotMatch(r.stdout, /H-02: blocked/);
  assert.equal(notified(t).filter((n) => n.startsWith("Guildhall: the Home's machinery changed|")).length, 1);
});
