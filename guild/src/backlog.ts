/**
 * The Backlog: one private markdown file in the Home, managed through tasks-axi.
 * Only `guild` touches it. Tests point GUILD_BACKLOG at a temporary file.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { Command } from "./cli.ts";
import { HOME_ROOT } from "./home-root.ts";
import { asObject } from "./json.ts";
import { runnerLine } from "./runner-state.ts";
import { stateDir } from "./state.ts";
import { checkTicketFile, PROJECT_NAME } from "./ticket.ts";

/** The Backlog file: $GUILD_BACKLOG, else the Home's gitignored backlog/backlog.md. */
function backlogFile(): string {
  return resolve(process.env.GUILD_BACKLOG || join(HOME_ROOT, "backlog/backlog.md"));
}

/** The Backlog tool's hold kind for a Ticket that passed the Gate and waits. */
export const PASSED_HOLD = "parked";

/** The Backlog tool's hold kind for waiting on the human; the Master in our words. A Blocked Ticket is held this way. */
export const BLOCKED_HOLD = "captain";

/** One Backlog item; `reason` is the hold's reason (empty when not held). */
export type Item = { id: string; state: string; kind: string; project: string; title: string; body: string; reason: string };

class BacklogError extends Error {}

/** Run tasks-axi against the Backlog file; throws BacklogError on failure. */
function tasksAxi(args: string[]): string {
  const file = backlogFile();
  mkdirSync(dirname(file), { recursive: true });
  const r = spawnSync(process.env.GUILD_TASKS_AXI || "tasks-axi", [...args, "--file", file], {
    encoding: "utf8",
  });
  if (r.error) throw new BacklogError(`cannot run tasks-axi: ${r.error.message}`);
  if (r.status !== 0) {
    const msg = (r.stderr + r.stdout).match(/^error: (.*)$/m)?.[1] ?? `exit ${r.status}`;
    throw new BacklogError(`tasks-axi ${args[0]} failed: ${msg}`);
  }
  return r.stdout;
}

/** One CSV row of tasks-axi's TOON output: commas split, "quoted" cells with \" escapes. */
function parseRow(row: string): string[] {
  const cells: string[] = [];
  let i = 0;
  while (i <= row.length) {
    if (row[i] === '"') {
      let cell = "";
      i++;
      while (i < row.length && row[i] !== '"') {
        if (row[i] === "\\" && i + 1 < row.length) {
          const next = row[++i];
          cell += next === "n" ? "\n" : next === "t" ? "\t" : next;
        } else cell += row[i];
        i++;
      }
      cells.push(cell);
      i += 2;
    } else {
      const end = row.indexOf(",", i);
      cells.push(row.slice(i, end === -1 ? row.length : end));
      i = end === -1 ? row.length + 1 : end + 1;
    }
  }
  return cells;
}

/**
 * Every item from `tasks-axi list` (TOON: a `tasks[N]{fields}:` header, then indented rows).
 * tasks-axi reports held and blocked items as `queued`, so guild names them itself.
 */
function listItems(): Item[] {
  const out = tasksAxi(["list", "--fields", "held,blocked,body,hold_kind,hold_reason"]);
  const lines = out.split("\n");
  const header = lines.findIndex((l) => /^tasks\[\d+\]\{/.test(l));
  const fieldList = lines[header]?.match(/\{(.*)\}/)?.[1];
  if (fieldList === undefined) return [];
  const fields = fieldList.split(",");
  const items: Item[] = [];
  for (const line of lines.slice(header + 1)) {
    if (!line.startsWith("  ")) break;
    const cells = parseRow(line.slice(2));
    const get = (f: string) => cells[fields.indexOf(f)] ?? "";
    /** A captain hold is a Blocked Ticket; any other hold is held. */
    const state =
      get("held") === "yes" ? (get("hold_kind") === BLOCKED_HOLD ? "blocked" : "held") : get("blocked") === "yes" ? "blocked" : get("state");
    items.push({ id: get("id"), state, kind: get("kind"), project: get("repo"), title: get("title"), body: get("body"), reason: get("hold_reason") });
  }
  return items;
}

/** The Tickets the Runner may start: queued (not held, blocked or in flight), in Backlog order. */
export function queuedTickets(): Item[] {
  return listItems().filter((it) => it.kind === "ticket" && it.state === "queued");
}

/** The Tickets in flight, in Backlog order (a Runner that stopped leaves them here). */
export function inFlightTickets(): Item[] {
  return listItems().filter((it) => it.kind === "ticket" && it.state === "in_flight");
}

/** Mark a Ticket in flight. */
export function startTicket(id: string): void {
  tasksAxi(["start", id]);
}

/**
 * Hold a Ticket: PASSED_HOLD (Gate passed, waiting) or BLOCKED_HOLD (Blocked, with the reason).
 * tasks-axi refuses parentheses in a reason, so they become square brackets.
 */
export function holdTicket(id: string, kind: typeof PASSED_HOLD | typeof BLOCKED_HOLD, reason: string): void {
  tasksAxi(["hold", id, "--kind", kind, "--reason", reason.replace(/\(/g, "[").replace(/\)/g, "]")]);
}

/** A one-line title for a Request; the verbatim text is kept in the body. */
function titleFor(text: string): string {
  const first = text.split("\n").map((l) => l.trim()).find((l) => l !== "") ?? "";
  return first.length > 80 ? first.slice(0, 79) + "…" : first;
}

const REQUEST_USAGE = "request add <text> --project <name|home> | request done <id> [--note <what was done>]";

function request(args: string[]): number {
  if (args[0] === "add") return addRequest(args);
  if (args[0] === "done") return doneRequest(args);
  console.error(`guild request: usage: guild ${REQUEST_USAGE}`);
  return 1;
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
  const out = tasksAxi(["add", "--mint", "--prefix", "rq", titleFor(text), "--kind", "request", "--repo", project, "--body", text, "--json"]);
  const id = asObject(asObject(JSON.parse(out) as unknown)?.task)?.id;
  if (typeof id !== "string") throw new BacklogError("tasks-axi add printed no task id");
  console.log(`Saved Request ${id} for ${project}.`);
  return 0;
}

const TICKET_USAGE = "ticket add <file>";

/** Where a Ticket's Backlog entry points (its body): the file's path relative to the Home when inside it, else absolute. */
function ticketFileRef(path: string): string {
  const rel = relative(HOME_ROOT, path);
  return rel.startsWith("..") || isAbsolute(rel) ? path : rel;
}

/** `guild ticket add <file>`: check the Ticket file, then add its Backlog entry, queued. */
function addTicket(args: string[]): number {
  const usage = `usage: guild ${TICKET_USAGE}`;
  const refuse = (reason: string) => {
    console.error(`guild ticket add: ${reason}`);
    return 1;
  };
  if (args.length === 0) return refuse(`which file? give the Ticket file\n${usage}`);
  if (args.length > 1) return refuse(`unexpected argument: ${args[1]}\n${usage}`);

  const path = resolve(args[0]);
  const header = checkTicketFile(path, join(stateDir(), "tickets"));
  if (typeof header === "string") return refuse(header);

  const id = basename(path, ".md");
  const body = ticketFileRef(path);
  try {
    const existing = listItems().find((it) => it.id === id || it.body === body);
    if (existing) return refuse(`already added as Ticket ${existing.id}: ${body}`);
    tasksAxi(["add", id, header.title, "--kind", "ticket", "--repo", header.project, "--body", body]);
  } catch (e) {
    if (e instanceof BacklogError) return refuse(e.message);
    throw e;
  }
  console.log(`Added Ticket ${id} for ${header.project} (queued).`);
  return 0;
}

function ticket(args: string[]): number {
  if (args[0] === "add") return addTicket(args.slice(1));
  console.error(`guild ticket: usage: guild ${TICKET_USAGE}`);
  return 1;
}

function today(): number {
  /** Active = everything not done: in flight, queued, blocked and held. */
  const items = listItems().filter((it) => it.state !== "done");
  const order = ["in_flight", "queued", "blocked", "held"];
  const lines = [runnerLine(), ""];
  if (items.length === 0) {
    lines.push("Nothing active in the Backlog.");
  } else {
    const byProject = [...Map.groupBy(items, (it) => it.project)];
    byProject.sort(([a], [b]) => (a === "home" ? -1 : b === "home" ? 1 : a.localeCompare(b)));
    for (const [p, group] of byProject) {
      lines.push(p);
      group.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
      for (const it of group) {
        lines.push(`  ${it.state.replace("_", " ").padEnd(9)} ${it.kind.padEnd(7)} ${it.id}  ${it.title}`);
        if ((it.state === "held" || it.state === "blocked") && it.reason !== "") {
          lines.push(`      ${it.reason.length > 100 ? it.reason.slice(0, 99) + "…" : it.reason}`);
        }
      }
    }
  }
  console.log(lines.join("\n"));
  return 0;
}

function guarded(run: (args: string[]) => number): (args: string[]) => number {
  return (args) => {
    try {
      return run(args);
    } catch (e) {
      if (e instanceof BacklogError) {
        console.error(`guild: ${e.message}`);
        return 1;
      }
      throw e;
    }
  };
}

export const requestCommand: Command = {
  name: "request",
  usage: REQUEST_USAGE,
  summary: "Save a Request, as said, in the Backlog; or mark one done",
  run: guarded(request),
};

export const ticketCommand: Command = {
  name: "ticket",
  usage: TICKET_USAGE,
  summary: "Queue a Ticket from its file in state/tickets/<project>/ in the Backlog",
  run: guarded(ticket),
};

export const todayCommand: Command = {
  name: "today",
  usage: "today",
  summary: "List active Requests and Tickets by Project",
  run: guarded(() => today()),
};
