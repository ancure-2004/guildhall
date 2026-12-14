/**
 * Interactive Slack `block_actions` handler for `[Merge PR]` and `[Hold]` buttons.
 */
import { resolve } from "node:path";
import { HOME_ROOT } from "../config/home-root.ts";
import { ghPrMerge } from "../delivery/gh.ts";
import type { Door } from "../review/review-output.ts";
import { listItems, prOf, type Item } from "../tickets/backlog.ts";
import { readTicket } from "../tickets/ticket.ts";

/** Configuration needed to handle Slack interactive button actions. */
export interface SlackActionsConfig {
  apiBase: string;
  botToken: string;
  channelId: string;
  allowedUsers: Set<string>;
}

async function slackApi(
  cfg: SlackActionsConfig,
  method: string,
  body: Record<string, unknown>,
): Promise<void> {
  const res = await fetch(`${cfg.apiBase}/${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.botToken}`,
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Slack ${method} failed with HTTP ${res.status}`);
  }
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!data.ok) {
    throw new Error(`Slack ${method} failed: ${data.error ?? "unknown_error"}`);
  }
}

function ticketDoor(item: Item): Door {
  if (!item.body) return "one-way";
  const header = readTicket(resolve(HOME_ROOT, item.body));
  return typeof header === "object" ? header.door : "one-way";
}

function replaceActionsWithStatus(
  rawBlocks: unknown,
  statusText: string,
): Array<Record<string, unknown>> {
  const blocks = Array.isArray(rawBlocks)
    ? rawBlocks.filter(
        (b): b is Record<string, unknown> =>
          typeof b === "object" && b !== null && (b as Record<string, unknown>).type !== "actions",
      )
    : [];
  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: statusText }],
  });
  return blocks;
}

async function replyInThread(
  cfg: SlackActionsConfig,
  channel: string,
  threadTs: string,
  text: string,
): Promise<void> {
  await slackApi(cfg, "chat.postMessage", {
    channel,
    thread_ts: threadTs,
    text,
  });
}

async function updateCardStatus(
  cfg: SlackActionsConfig,
  channel: string,
  ts: string,
  rawBlocks: unknown,
  fallbackText: string,
  statusText: string,
): Promise<void> {
  await slackApi(cfg, "chat.update", {
    channel,
    ts,
    text: `${fallbackText}\n${statusText}`,
    blocks: replaceActionsWithStatus(rawBlocks, statusText),
  });
}

/** Handle a Socket Mode `interactive` (`block_actions`) payload. */
export async function handleBlockActions(
  cfg: SlackActionsConfig,
  payload: Record<string, unknown>,
): Promise<void> {
  if (payload.type !== "block_actions") return;

  const userObj = payload.user as Record<string, unknown> | undefined;
  const userId = typeof userObj?.id === "string" ? userObj.id : "";
  if (!userId || !cfg.allowedUsers.has(userId)) return;

  const channelObj = payload.channel as Record<string, unknown> | undefined;
  const channel = typeof channelObj?.id === "string" ? channelObj.id : cfg.channelId;
  const messageObj = payload.message as Record<string, unknown> | undefined;
  const messageTs = typeof messageObj?.ts === "string" ? messageObj.ts : "";
  const messageText = typeof messageObj?.text === "string" ? messageObj.text : "";
  if (!messageTs) return;

  const actions = Array.isArray(payload.actions) ? payload.actions : [];
  const first = actions[0] as Record<string, unknown> | undefined;
  const actionId = typeof first?.action_id === "string" ? first.action_id : "";
  const ticketId = typeof first?.value === "string" ? first.value.trim() : "";
  if (!actionId || !ticketId) return;

  if (actionId === "guild_hold_pr") {
    await updateCardStatus(
      cfg,
      channel,
      messageTs,
      messageObj?.blocks,
      messageText,
      `Held for GitHub review by <@${userId}>`,
    );
    return;
  }

  if (actionId !== "guild_merge_pr") return;

  const item = listItems().find((i) => i.id === ticketId);
  if (!item) {
    await replyInThread(cfg, channel, messageTs, `Refused merge: Ticket \`${ticketId}\` not found in Backlog.`);
    return;
  }

  const door = ticketDoor(item);
  if (door !== "two-way") {
    await replyInThread(
      cfg,
      channel,
      messageTs,
      `Refused merge: Ticket \`${ticketId}\` has \`door: ${door}\` (only \`two-way\` Tickets can merge from Slack).`,
    );
    return;
  }

  const prUrl = prOf(item);
  if (!prUrl) {
    await replyInThread(cfg, channel, messageTs, `Refused merge: Ticket \`${ticketId}\` has no valid PR URL.`);
    return;
  }

  const res = ghPrMerge(prUrl, 30_000);
  if (res.status !== 0) {
    const errText = [res.stderr, res.stdout].map((s) => (s ?? "").trim()).filter(Boolean).join("\n") || `gh exited with ${res.status ?? 1}`;
    await replyInThread(cfg, channel, messageTs, `Merge failed for \`${ticketId}\`:\n\`\`\`\n${errText}\n\`\`\``);
    return;
  }

  await updateCardStatus(
    cfg,
    channel,
    messageTs,
    messageObj?.blocks,
    messageText,
    `Merged by <@${userId}>`,
  );
}
