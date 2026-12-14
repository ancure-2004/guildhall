/** `guild bridge slack`: `[Merge PR]` and `[Hold]` interactive button actions. */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { startProcess, test, until } from "../harness.ts";
import { setup, tasksAxi } from "../runner-setup.ts";
import { startFakeSlack } from "../fixtures/fake-slack.ts";

const GUILD_BIN = resolve(import.meta.dirname, "../../bin/guild.ts");

function writeTicketFile(home: string, relPath: string, door: "two-way" | "one-way", title: string): void {
  mkdirSync(join(home, "roles"), { recursive: true });
  mkdirSync(join(home, "playbooks"), { recursive: true });
  writeFileSync(join(home, "roles", "builder.md"), "# Builder\n", "utf8");
  writeFileSync(join(home, "playbooks", "feature.md"), "# Feature\n", "utf8");
  const full = join(home, relPath);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(
    full,
    [
      "---",
      "project: herald",
      "who: worker",
      "role: builder",
      "playbook: feature",
      "model: gemini-4-hydrogen-low",
      "kind: build",
      "where: local",
      `door: ${door}`,
      "red-on-base: no",
      "seam-tests:",
      "  - npm test",
      "touches:",
      "  - src/app.ts",
      "---",
      `# ${title}`,
      "",
    ].join("\n"),
    "utf8",
  );
}

function writeSlackConfig(home: string, pollSeconds: number, digestTime: string): void {
  const cfgPath = join(home, "guild.config.json");
  writeFileSync(cfgPath, JSON.stringify({ slack: { pollSeconds, digestTime } }, null, 2), "utf8");
}

function slackEnv(home: string, env: Record<string, string>, slackUrl: string): Record<string, string> {
  return {
    ...env,
    GUILD_HOME: home,
    SLACK_BOT_TOKEN: "xoxb-test",
    SLACK_APP_TOKEN: "xapp-test",
    SLACK_CHANNEL_ID: "C1",
    SLACK_ALLOWED_USERS: "U1",
    SLACK_API_BASE: slackUrl,
  };
}

function blockActionsEnvelope(
  envelopeId: string,
  userId: string,
  actionId: string,
  ticketId: string,
  messageTs = "1700000001.000100",
): Record<string, unknown> {
  return {
    envelope_id: envelopeId,
    type: "interactive",
    payload: {
      type: "block_actions",
      user: { id: userId },
      channel: { id: "C1" },
      message: {
        ts: messageTs,
        text: `*${ticketId}*`,
        blocks: [
          { type: "section", text: { type: "mrkdwn", text: `*${ticketId}*` } },
          {
            type: "actions",
            elements: [
              { type: "button", action_id: "guild_merge_pr", value: ticketId },
              { type: "button", action_id: "guild_hold_pr", value: ticketId },
            ],
          },
        ],
      },
      actions: [{ action_id: actionId, value: ticketId }],
    },
  };
}

function readGhLog(logPath: string): string[] {
  try {
    return readFileSync(logPath, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const parsed = JSON.parse(l) as { argv?: string[] };
        return Array.isArray(parsed.argv) ? parsed.argv.join(" ") : l;
      });
  } catch {
    return [];
  }
}

function makeMergingGhBin(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const bin = join(dir, "gh");
  writeFileSync(
    bin,
    [
      "#!/usr/bin/env node",
      'const { appendFileSync } = require("node:fs");',
      'if (process.env.STUB_GH_LOG) appendFileSync(process.env.STUB_GH_LOG, JSON.stringify({ argv: process.argv.slice(2) }) + "\\n");',
      "process.exit(0);",
      "",
    ].join("\n"),
    "utf8",
  );
  chmodSync(bin, 0o755);
  return dir;
}

test("guild_merge_pr by allowed user on two-way Ticket merges PR via gh and removes buttons", async () => {
  const t = setup();
  const backlog = t.env.GUILD_BACKLOG;
  const home = resolve(backlog, "../..");
  const ghLog = join(home, "gh.log");
  t.env.STUB_GH_LOG = ghLog;
  const ghBinDir = makeMergingGhBin(join(home, "gh-merge-bin"));
  writeSlackConfig(home, 60, "off");

  writeTicketFile(home, "tickets/T-10.md", "two-way", "Two-way PR");
  tasksAxi(backlog, "add", "T-10", "--kind", "ticket", "--repo", "herald", "--title", "Two-way PR", "--body", "tickets/T-10.md");
  tasksAxi(backlog, "hold", "T-10", "--kind", "external", "--reason", "Ready: https://github.com/org/herald/pull/201");

  const slack = await startFakeSlack();
  try {
    const env = slackEnv(home, t.env, slack.url);
    env.PATH = `${ghBinDir}:${env.PATH ?? ""}`;
    const child = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
      env,
      stdio: "pipe",
    });

    try {
      await until(() => slack.apiCalls.some((c) => c.method === "apps.connections.open"), 5000);
      await new Promise((r) => setTimeout(r, 150));

      slack.pushEnvelope(blockActionsEnvelope("env-merge-1", "U1", "guild_merge_pr", "T-10", "1700000010.000100"));

      await until(() => slack.apiCalls.some((c) => c.method === "chat.update"), 5000);
      const ghCalls = readGhLog(t.env.STUB_GH_LOG);
      assert.equal(ghCalls.length, 1);
      assert.equal(ghCalls[0], "pr merge https://github.com/org/herald/pull/201 --squash --delete-branch");

      const updates = slack.apiCalls.filter((c) => c.method === "chat.update");
      assert.equal(updates.length, 1);
      assert.equal(updates[0].body.ts, "1700000010.000100");
      assert.doesNotMatch(JSON.stringify(updates[0].body.blocks ?? []), /"type":"actions"/);
      assert.match(JSON.stringify(updates[0].body), /Merged by <@U1>/);
    } finally {
      child.kill("SIGTERM");
    }
  } finally {
    await slack.close();
  }
});

test("guild_hold_pr by allowed user skips gh and updates card to Held for GitHub review", async () => {
  const t = setup();
  const backlog = t.env.GUILD_BACKLOG;
  const home = resolve(backlog, "../..");
  t.env.STUB_GH_LOG = join(resolve(backlog, ".."), "gh.log");
  writeSlackConfig(home, 60, "off");

  writeTicketFile(home, "tickets/T-11.md", "two-way", "Holdable PR");
  tasksAxi(backlog, "add", "T-11", "--kind", "ticket", "--repo", "herald", "--title", "Holdable PR", "--body", "tickets/T-11.md");
  tasksAxi(backlog, "hold", "T-11", "--kind", "external", "--reason", "Ready: https://github.com/org/herald/pull/202");

  const slack = await startFakeSlack();
  try {
    const child = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
      env: slackEnv(home, t.env, slack.url),
      stdio: "pipe",
    });

    try {
      await until(() => slack.apiCalls.some((c) => c.method === "apps.connections.open"), 5000);
      await new Promise((r) => setTimeout(r, 150));

      slack.pushEnvelope(blockActionsEnvelope("env-hold-1", "U1", "guild_hold_pr", "T-11", "1700000011.000100"));

      await until(() => slack.apiCalls.some((c) => c.method === "chat.update"), 5000);
      assert.equal(readGhLog(t.env.STUB_GH_LOG).length, 0);

      const updates = slack.apiCalls.filter((c) => c.method === "chat.update");
      assert.equal(updates.length, 1);
      assert.doesNotMatch(JSON.stringify(updates[0].body.blocks ?? []), /"type":"actions"/);
      assert.match(JSON.stringify(updates[0].body), /Held for GitHub review/);
    } finally {
      child.kill("SIGTERM");
    }
  } finally {
    await slack.close();
  }
});

test("unauthorized user, forged one-way merge, and failing gh are handled safely", async () => {
  const t = setup();
  const backlog = t.env.GUILD_BACKLOG;
  const home = resolve(backlog, "../..");
  t.env.STUB_GH_LOG = join(resolve(backlog, ".."), "gh.log");
  writeSlackConfig(home, 60, "off");

  writeTicketFile(home, "tickets/T-12.md", "one-way", "One-way migration");
  tasksAxi(backlog, "add", "T-12", "--kind", "ticket", "--repo", "herald", "--title", "One-way migration", "--body", "tickets/T-12.md");
  tasksAxi(backlog, "hold", "T-12", "--kind", "external", "--reason", "Ready: https://github.com/org/herald/pull/203");

  writeTicketFile(home, "tickets/T-13.md", "two-way", "Failing merge PR");
  tasksAxi(backlog, "add", "T-13", "--kind", "ticket", "--repo", "herald", "--title", "Failing merge PR", "--body", "tickets/T-13.md");
  tasksAxi(backlog, "hold", "T-13", "--kind", "external", "--reason", "Ready: https://github.com/org/herald/pull/204");

  const slack = await startFakeSlack();
  try {
    const child = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
      env: { ...slackEnv(home, t.env, slack.url), STUB_GH_FAIL: "pr merge" },
      stdio: "pipe",
    });

    try {
      await until(() => slack.apiCalls.some((c) => c.method === "apps.connections.open"), 5000);
      await new Promise((r) => setTimeout(r, 150));

      slack.pushEnvelope(blockActionsEnvelope("env-unauth", "U999", "guild_merge_pr", "T-13", "1700000013.000100"));
      await until(() => slack.acks.includes("env-unauth"), 5000);
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(readGhLog(t.env.STUB_GH_LOG).length, 0);
      assert.equal(slack.apiCalls.filter((c) => c.method === "chat.update").length, 0);

      slack.pushEnvelope(blockActionsEnvelope("env-oneway", "U1", "guild_merge_pr", "T-12", "1700000012.000100"));
      await until(
        () => slack.apiCalls.some((c) => c.method === "chat.postMessage" && c.body.thread_ts === "1700000012.000100"),
        5000,
      );
      assert.equal(readGhLog(t.env.STUB_GH_LOG).length, 0);
      assert.equal(slack.apiCalls.filter((c) => c.method === "chat.update").length, 0);

      slack.pushEnvelope(blockActionsEnvelope("env-fail", "U1", "guild_merge_pr", "T-13", "1700000013.000100"));
      await until(
        () => slack.apiCalls.some((c) => c.method === "chat.postMessage" && c.body.thread_ts === "1700000013.000100"),
        5000,
      );
      assert.equal(readGhLog(t.env.STUB_GH_LOG).length, 1);
      assert.equal(slack.apiCalls.filter((c) => c.method === "chat.update").length, 0);
    } finally {
      child.kill("SIGTERM");
    }
  } finally {
    await slack.close();
  }
});
