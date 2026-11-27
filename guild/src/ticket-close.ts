/**
 * `guild ticket close <id> --note "<why>"`: the Chief's way to end a Ticket by hand, whatever its state (queued, held, Blocked).
 * The Backlog entry is marked done with the note, and the Ticket's kept copy (`<project>--<ticket>` in the projects folder,
 * with the local branch it holds) is deleted. A link in the copy's place is unlinked, never followed. The Master's copy and
 * anything pushed are never touched. A Ticket the Runner is working right now is refused.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { listItems, tasksAxi } from "./backlog.ts";
import { projectsDir } from "./copies.ts";
import { liveRunner, removeRunnerPath } from "./runner-state.ts";

const USAGE = "usage: guild ticket close <id> --note <why>";

/** Delete a kept copy through its owner (removing a link removes the link, never its target); true when something was there. */
function deleteCopy(path: string): boolean {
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
  const item = listItems().find((it) => it.id === id);
  if (!item) return refuse(`no Ticket ${id} in the Backlog (see guild today)`);
  if (item.kind !== "ticket") return refuse(`${id} is a ${item.kind}, not a Ticket (request done is for Requests)`);
  if (item.state === "done") return refuse(`${id} is already done`);
  if (liveRunner()?.inFlight.includes(id)) return refuse(`${id} is being worked by the Runner right now; wait for it to finish`);
  if (/[\\/]/.test(id) || /[\\/]/.test(item.project)) return refuse(`${id} has no safe copy name`);

  tasksAxi(["done", id, "--note", note]);
  const gone = deleteCopy(join(projectsDir(), `${item.project}--${id}`));
  console.log(`Ticket ${id} is closed.${gone ? " Its kept copy is deleted." : ""}`);
  return 0;
}
