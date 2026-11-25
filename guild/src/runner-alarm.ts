/**
 * What a change to the Home's machinery or to the agy plugin during a Worker's run means (day-3 ticket 10):
 * the Ticket is Blocked (the reason is returned), the Master is notified once (notify.ts), the plugin is
 * reinstalled in-process with the same context `guild adapter install agy` uses, before any new Worker
 * starts, and a change to the machinery stops new Tickets for the rest of this run (runner-pool.ts).
 * Workers already running finish normally. fingerprint.ts only reads; this module does the writes.
 */
import { installAgy } from "../../adapters/agy/install.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import { changedPaths, takeFingerprint, userHome, type Snapshot } from "./fingerprint.ts";
import { HOME_ROOT } from "./home-root.ts";
import { errorMessage } from "./errors.ts";
import { notify } from "./notify.ts";

/** How many changed paths a reason or a notification names before "and N more". */
const NAMED_PATHS = 10;

/** The line printed, and the reason the run ends with, once the machinery changed. */
const NO_NEW_TICKETS = "the Home's machinery changed; no new Tickets this run: check git status in the Home";

/** Why this run starts no new Ticket, or undefined while it may start them. */
let halted: string | undefined;

/** The reason this run starts no new Ticket (the machinery changed, or the plugin could not be reinstalled), or undefined. */
export function newTicketsHalt(): string | undefined {
  return halted;
}

/** Stop new Tickets for the rest of this run, saying why once. */
function halt(reason: string): void {
  halted ??= reason;
  console.log(halted);
}

/** Reinstall the agy plugin as `guild adapter install agy` does; a failure stops new Tickets, since Workers would run on a plugin nobody checked. */
function reinstallPlugin(id: string, say: (line: string) => void): void {
  const log = new InstallLog();
  try {
    installAgy({ homeRoot: HOME_ROOT, userHome: userHome() }, log);
  } catch (err) {
    halt(`the agy plugin could not be reinstalled (${errorMessage(err)}); no new Tickets this run`);
    return;
  }
  if (log.conflicts.length > 0) {
    halt(`the agy plugin could not be reinstalled (${log.conflicts[0]}); no new Tickets this run`);
    return;
  }
  say("reinstalled the agy plugin");
}

/**
 * After a Worker exits: compare the Home's machinery and the agy plugin with `before` (taken right before it
 * started). Undefined when nothing changed. Otherwise the Ticket's Blocked reason, after notifying the Master,
 * reinstalling the plugin (when it changed) and stopping new Tickets (when the machinery did).
 */
export function checkAfterWorker(id: string, before: Snapshot, say: (line: string) => void): string | undefined {
  const after = takeFingerprint();
  const machinery = changedPaths(before.machinery, after.machinery);
  const plugin = changedPaths(before.plugin, after.plugin);
  if (machinery.length === 0 && plugin.length === 0) return undefined;

  const all = [...machinery, ...plugin];
  const named = all.slice(0, NAMED_PATHS).join(", ") + (all.length > NAMED_PATHS ? `, and ${all.length - NAMED_PATHS} more` : "");
  notify("Guildhall: the Home's machinery changed", `Ticket ${id} is Blocked; changed: ${named}`);
  if (plugin.length > 0) reinstallPlugin(id, say);
  if (machinery.length > 0) halt(NO_NEW_TICKETS);
  return `the Home's machinery changed while this Worker ran: ${named}`;
}
