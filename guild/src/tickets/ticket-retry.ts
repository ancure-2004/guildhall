/**
 * `guild ticket retry <id>`: put a Blocked Ticket back in the queue under the same id, with the same Issue.
 * Only a Blocked Ticket can be retried; queued, in flight, held, Ready, done, an unknown id, a Request, or a Ticket the
 * Runner is working right now are refused in one line naming the state, with exit 1.
 * The Ticket's copy (`<project>--<ticket>` in the projects folder) is deleted first, then its old Attempt and review records are moved aside
 * to `runs/<ticket>/previous-<timestamp>/` (runner/state.ts moveAttemptsAside, carrying open must-fix findings forward), then the Backlog hold is released and the item reopened
 * (unhold alone puts a Ticket the Runner had started back in flight, which `guild run` refuses)
 * with `tasks-axi unhold <id>`. If the copy cannot be removed, the Ticket is left as it was.
 * Prints `Ticket <id> is queued again (try <n>)`, where <n> is 1 plus the lines for that Ticket in state/outcomes.jsonl.
 */
import { join, resolve } from "node:path";
import { HOME_ROOT } from "../config/home-root.ts";
import { findItem, tasksAxi } from "./backlog.ts";
import { readTicket } from "./ticket.ts";
import { projectsDir } from "./copies.ts";
import { readOutcomes } from "../board/outcomes-read.ts";
import { liveRunner, moveAttemptsAside } from "../runner/state.ts";
import { deleteCopy } from "./ticket-close.ts";

const USAGE = "usage: guild ticket retry <id>";

/** How many times this Ticket has been tried (1 plus lines in outcomes.jsonl). */
function tryCount(ticketId: string): number {
  return 1 + readOutcomes().filter((o) => o.ticket === ticketId).length;
}

/** `guild ticket retry`: returns the exit code. */
export function retryTicket(args: string[]): number {
  const refuse = (reason: string) => {
    console.error(`guild ticket retry: ${reason}`);
    return 1;
  };
  let id: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (id === undefined) id = args[i];
    else return refuse(`unexpected argument: ${args[i]}\n${USAGE}`);
  }
  if (!id) return refuse(`which Ticket? give its id (see guild today)\n${USAGE}`);

  const found = findItem(id, "ticket");
  if ("problem" in found) return refuse(found.problem);
  const { item } = found;

  if (liveRunner()?.inFlight.includes(id)) {
    return refuse(`${id} is being worked by the Runner right now; wait for it to finish`);
  }
  if (item.state !== "blocked") {
    return refuse(`${id} is ${item.state}; only a Blocked Ticket can be retried`);
  }
  if (/[\\/]/.test(id) || /[\\/]/.test(item.project) || item.project.includes("--")) {
    return refuse(`${id}: its Project name has no safe copy name (no / or -- allowed)`);
  }

  const header = readTicket(resolve(HOME_ROOT, item.body));
  if (typeof header === "string") return refuse(header);

  try {
    deleteCopy(join(projectsDir(), `${item.project}--${id}`));
  } catch (e) {
    return refuse(`the Ticket's copy could not be removed, so ${id} is left as it was: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    moveAttemptsAside(id);
  } catch (e) {
    return refuse(`the old Attempt records could not be moved aside, so ${id} stays Blocked: ${e instanceof Error ? e.message : String(e)}`);
  }

  const tries = tryCount(id);
  tasksAxi(["unhold", id]);
  tasksAxi(["reopen", id]);
  console.log(`Ticket ${id} is queued again (try ${tries})`);
  return 0;
}
