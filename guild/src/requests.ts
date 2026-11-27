/**
 * `guild request add|done` (Day 1): a Request is saved as said, in the Backlog, and closed
 * with the note of what was done. Tickets close through the Gate, not here.
 */
import type { Command } from "./cli.ts";
import { asObject } from "./json.ts";
import { BacklogError, guarded, listItems, tasksAxi } from "./backlog.ts";
import { PROJECT_NAME } from "./ticket.ts";

/** A one-line title for a Request; the verbatim text is kept in the body. */
function titleFor(text: string): string {
  const first = text.split("\n").map((l) => l.trim()).find((l) => l !== "") ?? "";
  return first.length > 80 ? first.slice(0, 79) + "…" : first;
}

const REQUEST_USAGE = "request add <text> --project <name|home> | request done <id> [--note <what was done>] | request show <id>";

function request(args: string[]): number {
  if (args[0] === "add") return addRequest(args);
  if (args[0] === "done") return doneRequest(args);
  if (args[0] === "show") return showRequest(args);
  console.error(`guild request: usage: guild ${REQUEST_USAGE}`);
  return 1;
}
/** Print one Request: its full saved text, then its Project, state and notes. */
function showRequest(args: string[]): number {
  const usage = "usage: guild request show <id>";
  if (args.length !== 2) {
    console.error(`guild request show: give exactly one Request id (see guild today)\n${usage}`);
    return 1;
  }
  const item = listItems().find((it) => it.id === args[1]);
  if (!item) {
    console.error(`guild request show: no Request ${args[1]} in the Backlog (see guild today)`);
    return 1;
  }
  if (item.kind !== "request") {
    console.error(`guild request show: ${args[1]} is a ${item.kind}, not a Request`);
    return 1;
  }
  console.log(`${item.id}\nProject: ${item.project}\nState: ${item.state}${item.reason ? `\nNotes: ${item.reason}` : ""}\n\n${item.body}`);
  return 0;
}
/** Mark a Request done; the note says what was done about it. */
function doneRequest(args: string[]): number {
  const usage = "usage: guild request done <id> [--note <what was done>]";
  let id: string | undefined;
  let note: string | undefined;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--note") note = args[++i];
    else if (args[i].startsWith("--note=")) note = args[i].slice("--note=".length);
    else if (id === undefined) id = args[i];
    else {
      console.error(`guild request done: unexpected argument: ${args[i]}\n${usage}`);
      return 1;
    }
  }
  if (!id) {
    console.error(`guild request done: which Request? give its id (see guild today)\n${usage}`);
    return 1;
  }
  const item = listItems().find((it) => it.id === id);
  if (!item) {
    console.error(`guild request done: no Request ${id} in the Backlog (see guild today)`);
    return 1;
  }
  /** Tickets close through the Gate, not by hand. */
  if (item.kind !== "request") {
    console.error(`guild request done: ${id} is a ${item.kind}, not a Request`);
    return 1;
  }
  tasksAxi(["done", id, ...(note ? ["--note", note] : [])]);
  console.log(`Request ${id} is done.`);
  return 0;
}
function addRequest(args: string[]): number {
  const usage = "usage: guild request add <text> --project <name|home>";
  let text: string | undefined;
  let project: string | undefined;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--project") project = args[++i];
    else if (args[i].startsWith("--project=")) project = args[i].slice("--project=".length);
    else if (text === undefined) text = args[i];
    else {
      console.error(`guild request add: unexpected argument: ${args[i]}\n${usage}`);
      return 1;
    }
  }
  if (text === undefined || text.trim() === "") {
    console.error(`guild request add: the Request text is empty\n${usage}`);
    return 1;
  }
  if (!project) {
    console.error(`guild request add: --project is required (a Project name or home)\n${usage}`);
    return 1;
  }
  if (!PROJECT_NAME.test(project)) {
    console.error(`guild request add: not a Project name: ${project} (use lowercase, digits, . _ -, or home)`);
    return 1;
  }
  const id = saveRequest(text, project);
  console.log(`Saved Request ${id} for ${project}.`);
  return 0;
}

/** Save a Request (its text kept verbatim) for a Project or home in the Backlog; returns its id. Throws BacklogError. */
export function saveRequest(text: string, project: string): string {
  const out = tasksAxi(["add", "--mint", "--prefix", "rq", titleFor(text), "--kind", "request", "--repo", project, "--body", text, "--json"]);
  const id = asObject(asObject(JSON.parse(out) as unknown)?.task)?.id;
  if (typeof id !== "string") throw new BacklogError("tasks-axi add printed no task id");
  return id;
}

export const requestCommand: Command = {
  name: "request",
  usage: REQUEST_USAGE,
  summary: "Save a Request, as said, in the Backlog; or mark one done",
  run: guarded(request),
};
