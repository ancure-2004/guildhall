/**
 * `guild ticket close <id> --note "<why>"`: the Chief's way to end a Ticket by hand. Only a queued, held or Blocked Ticket
 * closes; a Ready one (its PR is open), one in flight and one already done are refused, naming the state.
 * The Ticket's copy (`<project>--<ticket>` in the projects folder) is deleted first, then the Backlog entry is marked done
 * with the note; if the copy cannot be removed the Ticket stays as it was. A link in the copy's place is unlinked, never
 * followed. The Master's copy and anything pushed are never touched.
 * Closing is one way: the Ticket's copy holds the Ticket's branch, so work in it that was never pushed is lost.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { findItem, tasksAxi } from "./backlog.ts";
import { projectsDir } from "./copies.ts";
import { liveRunner, removeRunnerPath } from "../runner/state.ts";

const USAGE = "usage: guild ticket close <id> --note <why>";

/** The states a Ticket may be closed from. */
const CLOSABLE = ["queued", "held", "blocked"];

/** Delete the Ticket's copy; true when something was there. Throws when it cannot be removed. */
export function deleteCopy(path: string): boolean {
  if (lstatSync(path, { throwIfNoEntry: false }) === undefined) return false;
  removeRunnerPath(path);
  return true;
}

/** `guild ticket close`: returns the exit code. */
export function closeTicket(args: string[]): number {
  const refuse = (reason: string) => {
    console.error(`guild ticket close: ${reason}`);
    return 1;
  };
  let id: string | undefined;
  let note: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--note") note = args[++i];
    else if (args[i].startsWith("--note=")) note = args[i].slice("--note=".length);
    else if (id === undefined) id = args[i];
    else return refuse(`unexpected argument: ${args[i]}\n${USAGE}`);
  }
  if (!id) return refuse(`which Ticket? give its id (see guild today)\n${USAGE}`);
  if (note === undefined || note.trim() === "") return refuse(`--note is required: say why the Ticket is closed\n${USAGE}`);
  const found = findItem(id, "ticket", "; request done is for Requests");
  if ("problem" in found) return refuse(found.problem);
  const { item } = found;
  if (liveRunner()?.inFlight.includes(id)) return refuse(`${id} is being worked by the Runner right now; wait for it to finish`);
  if (!CLOSABLE.includes(item.state)) return refuse(`${id} is ${item.state}; only a queued, held or Blocked Ticket can be closed`);
  if (/[\\/]/.test(id) || /[\\/]/.test(item.project) || item.project.includes("--")) return refuse(`${id}: its Project name has no safe copy name (no / or -- allowed)`);

  let copyDeleted: boolean;
  try {
    copyDeleted = deleteCopy(join(projectsDir(), `${item.project}--${id}`));
  } catch (e) {
    return refuse(`the Ticket's copy could not be removed, so ${id} is left as it was: ${e instanceof Error ? e.message : String(e)}`);
  }
  tasksAxi(["done", id, "--note", note]);
  console.log(`Ticket ${id} is closed.${copyDeleted ? " Its copy is deleted." : ""}`);
  return 0;
}
