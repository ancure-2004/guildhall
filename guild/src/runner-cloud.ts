/**
 * What the Runner does differently for a `where: cloud` Ticket (Day 6 ticket C4.4; ADR 0010): which Adapter it starts, the badges a
 * Cloud Worker gets on top of a local Worker's, and the reason a Cloud Worker stopped at a checkpoint or its time limit. It only reads.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { issueNumber } from "./delivery-issue.ts";
import { HOME_ROOT } from "./home-root.ts";

/** The Cloud Adapter: $GUILD_CLOUD_ADAPTER (tests), else the agy Cloud Adapter. */
export function cloudAdapter(): string {
  return process.env.GUILD_CLOUD_ADAPTER || join(HOME_ROOT, "adapters/agy/cloud-worker.ts");
}

/** The Cloud Adapter's exits that mean it stopped the Cloud Worker itself: 3 at the time limit, 4 at a checkpoint (cloud-worker.ts). */
export const CLOUD_STOP_EXITS: ReadonlySet<number | null> = new Set([3, 4]);

/** A Cloud Worker's extra badges: its Issue (the Worker reads it on GitHub) and its time limit; or why it cannot start. */
export function cloudBadges(ticket: string, minutes: number): NodeJS.ProcessEnv | { error: string } {
  const issue = issueNumber(ticket);
  if (issue === undefined) return { error: "a cloud Ticket needs its Issue, and runs/<ticket>/issue.json names none (its Project needs a GitHub origin)" };
  return { GUILD_ISSUE: String(issue), GUILD_CLOUD_MINUTES: String(minutes) };
}

/** Why the Cloud Adapter stopped its Worker: the first line of `<attempt>/cloud-stop.txt`, or a fallback naming the exit. */
export function cloudStopReason(attemptDir: string, status: number | null): string {
  const fallback = `the Cloud Adapter stopped its Worker (exit ${status}) and left no reason`;
  try {
    return readFileSync(join(attemptDir, "cloud-stop.txt"), "utf8").split("\n")[0].trim() || fallback;
  } catch {
    return fallback;
  }
}
