/**
 * `guild bridge slack`: Socket Mode bridge for inbound Requests, outbound `Ready`/`Blocked` alerts, `guild today` digests, and interactive `[Merge PR]`/`[Hold]` actions.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "../cli.ts";
import { readConfig } from "../config/config.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { renderToday } from "../board/today.ts";
import { handleBlockActions } from "../bridge/slack-actions.ts";
import { startOutboundPollLoop } from "../bridge/slack-outbound.ts";
import { saveRequest } from "../tickets/requests.ts";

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
  pollSeconds: number;
  digestTime: string;
}

function loadSlackConfig(): SlackConfig | string[] | string {
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]?.trim());
  if (missing.length > 0) return missing;

  const guildCfg = readConfig();
  if (typeof guildCfg === "string") return guildCfg;

  const botToken = process.env.SLACK_BOT_TOKEN!.trim();
  const appToken = process.env.SLACK_APP_TOKEN!.trim();
  const channelId = process.env.SLACK_CHANNEL_ID!.trim();
  const inboxChannelId = process.env.SLACK_INBOX_CHANNEL_ID?.trim() || channelId;
  const allowedUsers = new Set(
    process.env.SLACK_ALLOWED_USERS!.split(",").map((s) => s.trim()).filter(Boolean),
  );
  const apiBase = (process.env.SLACK_API_BASE?.trim() || "https://slack.com/api").replace(/\/+$/, "");

  return {
    botToken,
    appToken,
    channelId,
    inboxChannelId,
    allowedUsers,
    apiBase,
    pollSeconds: guildCfg.slack.pollSeconds,
    digestTime: guildCfg.slack.digestTime,
  };
}

/** Return lowercase -> canonical project name from `projects/` and `cards/`. */
function registeredProjects(): Map<string, string> {
  const map = new Map<string, string>();
  const projectsDir = join(HOME_ROOT, "projects");
  if (existsSync(projectsDir)) {
    for (const entry of readdirSync(projectsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) map.set(entry.name.toLowerCase(), entry.name);
    }
  }
  const cardsDir = join(HOME_ROOT, "cards");
  if (existsSync(cardsDir)) {
    for (const entry of readdirSync(cardsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".md")) {
        const name = entry.name.slice(0, -3);
        map.set(name.toLowerCase(), name);
      }
    }
  }
  return map;
}

/** Parse optional `<project>: <text>` prefix against registered projects; default to `"home"`. */
function parseProjectAndText(raw: string): { project: string; text: string } {
  const trimmed = raw.trim();
  const match = /^([a-z0-9._-]+):\s*(.+)$/is.exec(trimmed);
  if (match) {
    const canonical = registeredProjects().get(match[1].toLowerCase());
    if (canonical !== undefined) {
      return { project: canonical, text: match[2].trim() };
    }
  }
  return { project: "home", text: trimmed };
}

async function slackPost(apiBase: string, token: string, method: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(`${apiBase}/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Slack ${method} failed with HTTP ${res.status}`);
  }
  return (await res.json()) as Record<string, unknown>;
}

async function handleMessageEvent(cfg: SlackConfig, event: Record<string, unknown>): Promise<void> {
  if (event.type !== "message") return;
  if (event.channel !== cfg.inboxChannelId) return;
  if (event.bot_id !== undefined || event.subtype !== undefined) return;
  if (typeof event.ts !== "string") return;
  if (typeof event.thread_ts === "string" && event.thread_ts !== event.ts) return;
  if (typeof event.user !== "string" || !cfg.allowedUsers.has(event.user)) return;
  if (typeof event.text !== "string" || event.text.trim() === "") return;

  const trimmed = event.text.trim();
  if (trimmed.toLowerCase() === "today") {
    const output = await renderToday();
    await slackPost(cfg.apiBase, cfg.botToken, "chat.postMessage", {
      channel: cfg.inboxChannelId,
      thread_ts: event.ts,
      text: output,
    });
    return;
  }

  const { project, text } = parseProjectAndText(trimmed);
  const id = saveRequest(text, project);
  await slackPost(cfg.apiBase, cfg.botToken, "chat.postMessage", {
    channel: cfg.inboxChannelId,
    thread_ts: event.ts,
    text: `Saved Request ${id} for ${project}.`,
  });
}

async function connectOnce(cfg: SlackConfig, signal: AbortSignal): Promise<void> {
  const open = await slackPost(cfg.apiBase, cfg.appToken, "apps.connections.open", {});
  const url = open.url;
  if (typeof url !== "string" || url === "") {
    throw new Error("apps.connections.open returned no WebSocket URL");
  }

  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(url);
    let stopOutbound: (() => void) | undefined;
    const onAbort = () => {
      stopOutbound?.();
      ws.close();
      resolve();
    };
    if (signal.aborted) {
      ws.close();
      resolve();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });

    ws.addEventListener("open", () => {
      stopOutbound = startOutboundPollLoop(cfg, signal);
    });

    ws.addEventListener("message", (ev) => {
      void (async () => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (typeof msg.envelope_id === "string") {
            ws.send(JSON.stringify({ envelope_id: msg.envelope_id }));
          }
          if (msg.type === "disconnect") {
            ws.close();
            return;
          }
          if (msg.type === "events_api" && msg.payload && typeof msg.payload === "object") {
            const event = (msg.payload as Record<string, unknown>).event;
            if (event && typeof event === "object") {
              await handleMessageEvent(cfg, event as Record<string, unknown>);
            }
          } else if (msg.type === "interactive" && msg.payload && typeof msg.payload === "object") {
            await handleBlockActions(cfg, msg.payload as Record<string, unknown>);
          }
        } catch (err) {
          console.error(`guild bridge slack: ${err instanceof Error ? err.message : String(err)}`);
        }
      })();
    });

    ws.addEventListener("close", () => {
      stopOutbound?.();
      signal.removeEventListener("abort", onAbort);
      resolve();
    });
    ws.addEventListener("error", () => {
      stopOutbound?.();
      signal.removeEventListener("abort", onAbort);
      reject(new Error("WebSocket error"));
    });
  });
}

async function runSlackBridge(): Promise<number> {
  const cfg = loadSlackConfig();
  if (typeof cfg === "string") {
    console.error(`guild bridge slack: ${cfg}`);
    return 1;
  }
  if (Array.isArray(cfg)) {
    console.error(`guild bridge slack: missing required env var(s): ${cfg.join(", ")}`);
    return 1;
  }

  const ac = new AbortController();
  const stop = () => ac.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  try {
    while (!ac.signal.aborted) {
      try {
        await connectOnce(cfg, ac.signal);
      } catch (err) {
        if (ac.signal.aborted) break;
        console.error(`guild bridge slack: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!ac.signal.aborted) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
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
