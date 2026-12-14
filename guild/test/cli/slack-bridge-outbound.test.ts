/** `guild bridge slack`: outbound `Ready` / `Blocked` alerts and daily `today` digest. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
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

test("guild bridge slack posts Ready (two-way vs one-way) and Blocked alerts without duplicates across restarts, and skips digest when off", async () => {
  const t = setup();
  const backlog = t.env.GUILD_BACKLOG;
  const home = resolve(backlog, "../..");
  writeSlackConfig(home, 1, "off");

  writeTicketFile(home, "tickets/T-01.md", "two-way", "Two-way feature");
  writeTicketFile(home, "tickets/T-02.md", "one-way", "One-way migration");
  writeTicketFile(home, "tickets/T-03.md", "two-way", "Blocked task");

  tasksAxi(backlog, "add", "T-01", "--kind", "ticket", "--repo", "herald", "--title", "Two-way feature", "--body", "tickets/T-01.md");
  tasksAxi(backlog, "hold", "T-01", "--kind", "external", "--reason", "Ready: https://github.com/org/herald/pull/101");

  tasksAxi(backlog, "add", "T-02", "--kind", "ticket", "--repo", "herald", "--title", "One-way migration", "--body", "tickets/T-02.md");
  tasksAxi(backlog, "hold", "T-02", "--kind", "external", "--reason", "Ready: https://github.com/org/herald/pull/102");

  tasksAxi(backlog, "add", "T-03", "--kind", "ticket", "--repo", "herald", "--title", "Blocked task", "--body", "tickets/T-03.md");
  tasksAxi(backlog, "hold", "T-03", "--kind", "captain", "--reason", "Tests failed on CI");

  const slack = await startFakeSlack();
  try {
    const child1 = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
      env: slackEnv(home, t.env, slack.url),
      stdio: "pipe",
    });

    try {
      await until(() => slack.apiCalls.filter((c) => c.method === "chat.postMessage").length === 3, 5000);
      await new Promise((r) => setTimeout(r, 200));

      const posts = slack.apiCalls.filter((c) => c.method === "chat.postMessage");
      assert.equal(posts.length, 3);

      const twoWay = posts.find((p) => JSON.stringify(p.body).includes("T-01"));
      assert.ok(twoWay, "expected T-01 Ready post");
      assert.equal(twoWay.body.channel, "C1");
      assert.match(JSON.stringify(twoWay.body), /https:\/\/github\.com\/org\/herald\/pull\/101/);
      assert.match(JSON.stringify(twoWay.body), /two-way/);
      assert.match(JSON.stringify(twoWay.body), /guild_merge_pr/);
      assert.match(JSON.stringify(twoWay.body), /guild_hold_pr/);

      const oneWay = posts.find((p) => JSON.stringify(p.body).includes("T-02"));
      assert.ok(oneWay, "expected T-02 Ready post");
      assert.equal(oneWay.body.channel, "C1");
      assert.match(JSON.stringify(oneWay.body), /https:\/\/github\.com\/org\/herald\/pull\/102/);
      assert.match(JSON.stringify(oneWay.body), /one-way/);
      assert.doesNotMatch(JSON.stringify(oneWay.body), /guild_merge_pr/);

      const blocked = posts.find((p) => JSON.stringify(p.body).includes("T-03"));
      assert.ok(blocked, "expected T-03 Blocked post");
      assert.equal(blocked.body.channel, "C1");
      assert.match(String(blocked.body.text), /T-03/);
      assert.match(String(blocked.body.text), /Tests failed on CI/);
    } finally {
      child1.kill("SIGTERM");
    }

    const countAfterFirst = slack.apiCalls.filter((c) => c.method === "chat.postMessage").length;
    const child2 = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
      env: slackEnv(home, t.env, slack.url),
      stdio: "pipe",
    });

    try {
      await until(() => slack.apiCalls.filter((c) => c.method === "apps.connections.open").length >= 2, 5000);
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(slack.apiCalls.filter((c) => c.method === "chat.postMessage").length, countAfterFirst);
    } finally {
      child2.kill("SIGTERM");
    }
  } finally {
    await slack.close();
  }
});

test("guild bridge slack posts daily digest once when digestTime is reached", async () => {
  const t = setup();
  const home = resolve(t.env.GUILD_BACKLOG, "../..");
  writeSlackConfig(home, 1, "00:00");

  const slack = await startFakeSlack();
  const child1 = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
    env: slackEnv(home, t.env, slack.url),
    stdio: "pipe",
  });

  try {
    await until(() => slack.apiCalls.filter((c) => c.method === "chat.postMessage").length === 1, 5000);
    await new Promise((r) => setTimeout(r, 200));
    const posts = slack.apiCalls.filter((c) => c.method === "chat.postMessage");
    assert.equal(posts.length, 1);
    assert.equal(posts[0].body.channel, "C1");
  } finally {
    child1.kill("SIGTERM");
  }

  const child2 = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
    env: slackEnv(home, t.env, slack.url),
    stdio: "pipe",
  });

  try {
    await until(() => slack.apiCalls.filter((c) => c.method === "apps.connections.open").length >= 2, 5000);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(slack.apiCalls.filter((c) => c.method === "chat.postMessage").length, 1);
  } finally {
    child2.kill("SIGTERM");
    await slack.close();
  }
});
