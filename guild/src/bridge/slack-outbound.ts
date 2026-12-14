/**
 * Outbound Slack bridge alerts: `Ready` PR cards, `Blocked` diagnoses, and daily `guild today` digest.
 */
import { resolve } from "node:path";
import { renderToday } from "../board/today.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { listItems, prOf, type Item } from "../tickets/backlog.ts";
import type { Door } from "../review/review-output.ts";
import { readTicket } from "../tickets/ticket.ts";
import { readSlackState, writeSlackState } from "./slack-state.ts";

/** Configuration for outbound Slack polling and daily digests. */
export interface SlackOutboundConfig {
  apiBase: string;
  botToken: string;
  channelId: string;
  pollSeconds: number;
  digestTime: string;
}

async function postMessage(cfg: SlackOutboundConfig, payload: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${cfg.apiBase}/chat.postMessage`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.botToken}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify({ channel: cfg.channelId, ...payload }),
  });
  if (!res.ok) {
    throw new Error(`Slack chat.postMessage failed with HTTP ${res.status}`);
  }
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!data.ok) {
    throw new Error(`Slack chat.postMessage failed: ${data.error ?? "unknown_error"}`);
  }
}

function ticketDoor(item: Item): Door {
  if (!item.body) return "one-way";
  const header = readTicket(resolve(HOME_ROOT, item.body));
  return typeof header === "object" ? header.door : "one-way";
}

function buildReadyPayload(item: Item): Record<string, unknown> {
  const door = ticketDoor(item);
  const prUrl = prOf(item) ?? item.reason.replace(/^Ready:\s*/i, "").trim();
  const evidence = item.reason.trim() || "Evidence recorded";
  const summary = `*${item.id}* (${item.project}): ${item.title}\nDoor: \`${door}\` | PR: ${prUrl}\nEvidence: ${evidence}`;

  const blocks: Array<Record<string, unknown>> = [
    {
      type: "section",
      text: { type: "mrkdwn", text: summary },
    },
  ];

  if (door === "two-way") {
    blocks.push({
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "Merge PR" },
          style: "primary",
          action_id: "guild_merge_pr",
          value: item.id,
        },
        {
          type: "button",
          text: { type: "plain_text", text: "Hold" },
          action_id: "guild_hold_pr",
          value: item.id,
        },
      ],
    });
  }

  return { text: summary, blocks };
}

function buildBlockedPayload(item: Item): Record<string, unknown> {
  const firstLine = item.reason.split("\n")[0]?.trim() || "Blocked";
  return { text: `*${item.id}* (${item.project}) blocked: ${firstLine}` };
}

function localDateAndTime(now: Date): { date: string; hhmm: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return { date, hhmm };
}

/** Poll the Backlog once for newly Ready/Blocked Tickets and optional daily digest. */
export async function pollOutboundOnce(cfg: SlackOutboundConfig, now = new Date()): Promise<void> {
  const state = readSlackState();
  const items = listItems().filter((it) => it.kind === "ticket");

  for (const item of items) {
    if (item.state !== "ready" && item.state !== "blocked") continue;
    if (state.notified[item.id] === item.state) continue;

    const payload = item.state === "ready" ? buildReadyPayload(item) : buildBlockedPayload(item);
    await postMessage(cfg, payload);
    state.notified[item.id] = item.state;
    writeSlackState(state);
  }

  if (cfg.digestTime !== "off") {
    const { date, hhmm } = localDateAndTime(now);
    if (hhmm >= cfg.digestTime && state.lastDigestDate !== date) {
      const output = await renderToday();
      await postMessage(cfg, { text: output });
      state.lastDigestDate = date;
      writeSlackState(state);
    }
  }
}

/** Start the outbound poll loop immediately and every `pollSeconds`; returns a stop function. */
export function startOutboundPollLoop(cfg: SlackOutboundConfig, signal: AbortSignal): () => void {
  let running = false;
  const tick = () => {
    if (running || signal.aborted) return;
    running = true;
    void pollOutboundOnce(cfg)
      .catch((err) => {
        console.error(`guild bridge slack outbound: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        running = false;
      });
  };

  tick();
  const timer = setInterval(tick, cfg.pollSeconds * 1000);
  const stop = () => clearInterval(timer);
  signal.addEventListener("abort", stop, { once: true });
  return stop;
}
