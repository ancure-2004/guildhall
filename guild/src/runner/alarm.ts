/**
 * The fingerprint alarm (day-3 ticket 10; one shared baseline since the fix round). One Alarm per `guild run`,
 * taken when the run starts (after the claim). After each Worker exits and after each Ticket ends, the Home's
 * machinery and the agy plugin are compared with the baseline (raiseAlarmIfChanged). A change Blocks the Ticket
 * being checked, notifies the Master once, reinstalls the plugin when the plugin changed (as
 * `guild adapter install agy` does; a failed reinstall stops new Tickets), stops new Tickets when the machinery
 * changed, and then refreshes the baseline, so a Worker still running is not blamed for a change already handled.
 * Whichever check first sees a change handles it. Workers already running finish normally. Where agy discovers
 * the plugin: adapters/agy/FACTS.md. fingerprint.ts only reads; this module does the writes.
 */
import { installAgy } from "../../../adapters/agy/install.ts";
import type { AdapterName } from "../config/config.ts";
import { InstallLog } from "../../../adapters/install-log.ts";
import { changedPaths, takeFingerprint, userHome, type Snapshot } from "../config/fingerprint.ts";
import { PACKAGE_ROOT } from "../config/home-root.ts";
import { errorMessage } from "../config/errors.ts";
import { notify } from "../config/notify.ts";

/** How many changed paths a reason or a notification names before "and N more". */
const NAMED_PATHS = 10;

/** The line printed, and the reason no new Ticket starts, once the machinery changed. */
const NO_NEW_TICKETS = "the Home's machinery changed; no new Tickets this run: check git status in the Home";

/** The reason no new Ticket starts when the agy plugin could not be reinstalled. */
const reinstallFailed = (why: string): string => `the agy plugin could not be reinstalled (${why}); no new Tickets this run`;

/** The one baseline of a `guild run`, and the reason no new Ticket starts (undefined while they may start). */
export type Alarm = { adapter: AdapterName; baseline: Snapshot; halt?: string };

/** The alarm of a run that starts now: its baseline is the Home and the plugin as they are at this moment. */
export function startAlarm(adapter: AdapterName = "agy"): Alarm {
  return { adapter, baseline: takeFingerprint(adapter) };
}

/** Why this run starts no new Ticket, or undefined while it may start them. */
export function newTicketsHalt(alarm: Alarm): string | undefined {
  return alarm.halt;
}

/** Stop new Tickets for the rest of this run, saying why once. */
function haltNewTickets(alarm: Alarm, reason: string): void {
  if (alarm.halt !== undefined) return;
  alarm.halt = reason;
  console.log(reason);
}

/** Reinstall the agy plugin as `guild adapter install agy` does; a failure stops new Tickets, since Workers would run on a plugin nobody checked. */
function reinstallPlugin(alarm: Alarm, say: (line: string) => void): void {
  const log = new InstallLog();
  let why: string | undefined;
  try {
    installAgy({ homeRoot: PACKAGE_ROOT, userHome: userHome() }, log);
  } catch (err) {
    why = errorMessage(err);
  }
  why ??= log.conflicts[0];
  if (why !== undefined) {
    haltNewTickets(alarm, reinstallFailed(why));
    return;
  }
  say("reinstalled the agy plugin");
}

/**
 * Compare the Home's machinery and the agy plugin with the run's baseline. Undefined when nothing changed.
 * Otherwise the Ticket's Blocked reason (`when` says what was running), after notifying the Master, reinstalling
 * the plugin (when it changed), stopping new Tickets (when the machinery did), and refreshing the baseline.
 */
export function raiseAlarmIfChanged(alarm: Alarm, id: string, say: (line: string) => void, when: string): string | undefined {
  const now = takeFingerprint(alarm.adapter);
  const machinery = changedPaths(alarm.baseline.machinery, now.machinery);
  const plugin = changedPaths(alarm.baseline.plugin, now.plugin);
  if (machinery.length === 0 && plugin.length === 0) return undefined;

  const all = [...machinery, ...plugin];
  const named = all.slice(0, NAMED_PATHS).join(", ") + (all.length > NAMED_PATHS ? `, and ${all.length - NAMED_PATHS} more` : "");
  notify("Guildhall: the Home's machinery changed", `Ticket ${id} is Blocked; changed: ${named}`);
  if (plugin.length > 0 && alarm.adapter === "agy") reinstallPlugin(alarm, say);
  alarm.baseline = takeFingerprint(alarm.adapter);
  if (machinery.length > 0) haltNewTickets(alarm, NO_NEW_TICKETS);
  return `the Home's machinery changed ${when}: ${named}`;
}
