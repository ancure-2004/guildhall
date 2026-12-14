/** `guild bridge slack`: Socket Mode client and inbound Request / `today` handler. */
import assert from "node:assert/strict";
import { runGuild, test } from "../harness.ts";
import { setup } from "../runner-setup.ts";

test("guild bridge slack exits non-zero naming missing required env vars", async () => {
  const t = setup();
  const res = await runGuild(["bridge", "slack"], { env: t.env });
  assert.notEqual(res.code, 0);
  assert.match(res.stderr, /SLACK_BOT_TOKEN/);
  assert.match(res.stderr, /SLACK_APP_TOKEN/);
  assert.match(res.stderr, /SLACK_CHANNEL_ID/);
  assert.match(res.stderr, /SLACK_ALLOWED_USERS/);
});
