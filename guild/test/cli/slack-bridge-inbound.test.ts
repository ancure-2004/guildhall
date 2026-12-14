/** `guild bridge slack`: Socket Mode client and inbound Request / `today` handler. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runGuild, startProcess, test, until } from "../harness.ts";
import { setup, today } from "../runner-setup.ts";
import { startFakeSlack } from "../fixtures/fake-slack.ts";

const GUILD_BIN = resolve(import.meta.dirname, "../../bin/guild.ts");

test("guild bridge slack exits non-zero naming missing required env vars", async () => {
  const t = setup();
  const res = await runGuild(["bridge", "slack"], { env: t.env });
  assert.notEqual(res.code, 0);
  assert.match(res.stderr, /SLACK_BOT_TOKEN/);
  assert.match(res.stderr, /SLACK_APP_TOKEN/);
  assert.match(res.stderr, /SLACK_CHANNEL_ID/);
  assert.match(res.stderr, /SLACK_ALLOWED_USERS/);
});

test("guild bridge slack acks envelopes, routes Requests, replies with today, and ignores unauthorized/bot/thread messages", async () => {
  const t = setup();
  const home = resolve(t.env.GUILD_BACKLOG, "../..");
  writeFileSync(join(home, "guild.config.json"), JSON.stringify({ slack: { pollSeconds: 10, digestTime: "off" } }), "utf8");
  const slack = await startFakeSlack();
  const child = startProcess(process.execPath, [GUILD_BIN, "bridge", "slack"], {
    env: {
      ...t.env,
      GUILD_HOME: home,
      SLACK_BOT_TOKEN: "xoxb-test",
      SLACK_APP_TOKEN: "xapp-test",
      SLACK_CHANNEL_ID: "C1",
      SLACK_ALLOWED_USERS: "U1",
      SLACK_API_BASE: slack.url,
    },
    stdio: "pipe",
  });

  try {
    await until(() => slack.apiCalls.some((c) => c.method === "apps.connections.open"), 5000);
    await new Promise((r) => setTimeout(r, 150));

    const pushMessage = (envelopeId: string, event: Record<string, unknown>) => {
      slack.pushEnvelope({
        envelope_id: envelopeId,
        type: "events_api",
        payload: { event: { type: "message", channel: "C1", ...event } },
      });
    };

    pushMessage("env-1", { user: "U1", text: "herald: fix login", ts: "100.1" });
    await until(() => slack.acks.includes("env-1") && slack.apiCalls.filter((c) => c.method === "chat.postMessage").length === 1, 5000);
    const reply1 = slack.apiCalls.filter((c) => c.method === "chat.postMessage")[0];
    assert.equal(reply1.body.channel, "C1");
    assert.equal(reply1.body.thread_ts, "100.1");
    assert.match(String(reply1.body.text), /rq-/);
    assert.match(String(reply1.body.text), /herald/);

    pushMessage("env-2", { user: "U1", text: "buy milk", ts: "100.2" });
    await until(() => slack.acks.includes("env-2") && slack.apiCalls.filter((c) => c.method === "chat.postMessage").length === 2, 5000);
    const reply2 = slack.apiCalls.filter((c) => c.method === "chat.postMessage")[1];
    assert.equal(reply2.body.thread_ts, "100.2");
    assert.match(String(reply2.body.text), /rq-/);
    assert.match(String(reply2.body.text), /home/);

    pushMessage("env-3", { user: "U1", text: "today", ts: "100.3" });
    await until(() => slack.acks.includes("env-3") && slack.apiCalls.filter((c) => c.method === "chat.postMessage").length === 3, 5000);
    const reply3 = slack.apiCalls.filter((c) => c.method === "chat.postMessage")[2];
    assert.equal(reply3.body.thread_ts, "100.3");
    assert.match(String(reply3.body.text), /herald/);
    assert.match(String(reply3.body.text), /fix login/);
    assert.match(String(reply3.body.text), /buy milk/);

    pushMessage("env-4", { user: "U1", bot_id: "B1", text: "herald: bot msg", ts: "100.4" });
    pushMessage("env-5", { user: "U1", text: "herald: thread reply", ts: "100.5", thread_ts: "100.1" });
    pushMessage("env-6", { user: "U999", text: "herald: unauthorized", ts: "100.6" });
    await until(() => slack.acks.includes("env-4") && slack.acks.includes("env-5") && slack.acks.includes("env-6"), 5000);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(slack.apiCalls.filter((c) => c.method === "chat.postMessage").length, 3);

    const board = await today(t.env, "herald");
    assert.match(board.all, /fix login/);
    assert.match(board.all, /buy milk/);
    assert.doesNotMatch(board.all, /bot msg/);
    assert.doesNotMatch(board.all, /thread reply/);
    assert.doesNotMatch(board.all, /unauthorized/);
  } finally {
    child.kill("SIGTERM");
    await slack.close();
  }
});
