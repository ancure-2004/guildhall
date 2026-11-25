/**
 * Telling the Master something now, on the desktop (spec stories 59 and 85). One sender for every
 * notification guild sends, so tests and other machines can swap it: `$GUILD_NOTIFY` names a program
 * run as `<program> <title> <body>` (tests point it at a recorder); otherwise `notify-send` when it is
 * on PATH; otherwise one stderr line. Never throws and never waits long: a notification that cannot be
 * shown must not stop the Runner.
 */
import { spawnSync } from "node:child_process";
import { errorMessage } from "./errors.ts";

/** How long a sender may take before guild stops waiting for it. */
const SEND_TIMEOUT_MS = 5_000;

/** Show `title` and `body` to the Master; falls back to a stderr line when no sender works. */
export function notify(title: string, body: string): void {
  const program = process.env.GUILD_NOTIFY || "notify-send";
  try {
    const r = spawnSync(program, [title, body], { stdio: "ignore", timeout: SEND_TIMEOUT_MS });
    if (r.error === undefined && r.status === 0) return;
  } catch (err) {
    console.error(`guild: notification failed: ${errorMessage(err)}`);
  }
  console.error(`guild: ${title}: ${body}`);
}
