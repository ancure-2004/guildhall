/**
 * `guild bridge slack`: Socket Mode bridge for inbound Requests and `guild today`.
 */
import type { Command } from "../cli.ts";

const USAGE = "bridge slack";

const REQUIRED_ENV = [
  "SLACK_BOT_TOKEN",
  "SLACK_APP_TOKEN",
  "SLACK_CHANNEL_ID",
  "SLACK_ALLOWED_USERS",
] as const;

interface SlackConfig {
  botToken: string;
  appToken: string;
  channelId: string;
  inboxChannelId: string;
  allowedUsers: Set<string>;
  apiBase: string;
}

function loadSlackConfig(): SlackConfig | string[] {
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]?.trim());
  if (missing.length > 0) return missing;

  const botToken = process.env.SLACK_BOT_TOKEN!.trim();
  const appToken = process.env.SLACK_APP_TOKEN!.trim();
  const channelId = process.env.SLACK_CHANNEL_ID!.trim();
  const inboxChannelId = process.env.SLACK_INBOX_CHANNEL_ID?.trim() || channelId;
  const allowedUsers = new Set(
    process.env.SLACK_ALLOWED_USERS!.split(",").map((s) => s.trim()).filter(Boolean),
  );
  const apiBase = (process.env.SLACK_API_BASE?.trim() || "https://slack.com/api").replace(/\/+$/, "");

  return { botToken, appToken, channelId, inboxChannelId, allowedUsers, apiBase };
}

async function runSlackBridge(): Promise<number> {
  const cfg = loadSlackConfig();
  if (Array.isArray(cfg)) {
    console.error(`guild bridge slack: missing required env var(s): ${cfg.join(", ")}`);
    return 1;
  }
  return 0;
}

async function bridge(args: string[]): Promise<number> {
  if (args.length === 1 && args[0] === "slack") {
    return runSlackBridge();
  }
  console.error(`guild bridge: usage: guild ${USAGE}`);
  return 1;
}

const bridgeCommand: Command = {
  name: "bridge",
  usage: USAGE,
  summary: "Run a chat bridge (e.g. Slack Socket Mode)",
  run: bridge,
};

export default bridgeCommand;
