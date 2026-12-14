/**
 * Owner of `state/slack-bridge.json`: persisted Slack bridge notification and digest state.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stateDir } from "../config/state.ts";

/** Persisted Slack bridge state. */
export interface SlackBridgeState {
  notified: Record<string, string>;
  lastDigestDate?: string;
}

/** Path to state/slack-bridge.json. */
export function slackStateFile(): string {
  return join(stateDir(), "slack-bridge.json");
}

/** Read state/slack-bridge.json, returning default empty state when missing. */
export function readSlackState(): SlackBridgeState {
  const file = slackStateFile();
  if (!existsSync(file)) return { notified: {} };
  const raw = readFileSync(file, "utf8").trim();
  if (!raw) return { notified: {} };
  const parsed = JSON.parse(raw) as Partial<SlackBridgeState>;
  const notified =
    parsed.notified && typeof parsed.notified === "object" && !Array.isArray(parsed.notified)
      ? parsed.notified
      : {};
  return typeof parsed.lastDigestDate === "string"
    ? { notified, lastDigestDate: parsed.lastDigestDate }
    : { notified };
}

/** Atomically write state/slack-bridge.json via temp file and rename. */
export function writeSlackState(state: SlackBridgeState): void {
  const file = slackStateFile();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  renameSync(tmp, file);
}
