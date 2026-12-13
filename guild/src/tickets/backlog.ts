/**
 * The Backlog tool: one private markdown file in the Home, managed through tasks-axi.
 * Only `guild` touches it. Tests point GUILD_BACKLOG at a temporary file. The jobs
 * built on it live in requests.ts (Requests), tickets.ts (Tickets and the Runner's
 * Ticket states) and today.ts (`guild today`).
 */
import { runSync } from "../runner/steps.ts";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { HOME_ROOT, PACKAGE_ROOT } from "../config/home-root.ts";

/** The Backlog file: $GUILD_BACKLOG, else the Home's gitignored backlog/backlog.md. */
function backlogFile(): string {
  return resolve(process.env.GUILD_BACKLOG || join(HOME_ROOT, "backlog/backlog.md"));
}

/** The Home's Backlog directory (respecting GUILD_BACKLOG in tests). */
export function backlogDir(): string {
  return dirname(backlogFile());
}

/** The Backlog tool's hold kind for a Ticket that passed the Gate and waits. */
export const PASSED_HOLD = "parked";

/** The Backlog tool's hold kind for a Ticket whose PR is open and waits for the Master's merge on GitHub: Ready (external: the next move is outside the Home). */
export const READY_HOLD = "external";

/** The Backlog tool's hold kind for waiting on the human; the Master in our words. A Blocked Ticket is held this way. */
export const BLOCKED_HOLD = "captain";
/** One Backlog item; `reason` is the hold's reason (empty when not held). */
export type Item = { id: string; state: string; kind: string; project: string; title: string; body: string; reason: string };
export class BacklogError extends Error {}

/** A Ready Ticket's PR link, from its Backlog note `Ready: <link>`: only a `https://github.com/<owner>/<name>/pull/<n>` link counts. */
export function prOf(item: Item): string | undefined {
  const link = /\bhttps:\/\/\S+/.exec(item.reason)?.[0];
  return link !== undefined && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(link) ? link : undefined;
}

/** Resolve the tasks-axi binary: $GUILD_TASKS_AXI, then local/hoisted node_modules/.bin, else PATH. */
function tasksAxiBin(): string {
  const override = process.env.GUILD_TASKS_AXI;
  if (override) return override;
  for (const dir of [join(PACKAGE_ROOT, "node_modules", ".bin"), join(PACKAGE_ROOT, "..", ".bin")]) {
    const bin = join(dir, "tasks-axi");
    if (existsSync(bin)) return bin;
  }
  return "tasks-axi";
}

/** Run tasks-axi against the Backlog file; throws BacklogError on failure. */
export function tasksAxi(args: string[]): string {
  const file = backlogFile();
  mkdirSync(dirname(file), { recursive: true });
  const r = runSync(tasksAxiBin(), [...args, "--file", file], {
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
export function listItems(): Item[] {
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
    /** A captain hold is a Blocked Ticket, an external hold a Ready one (its PR is open); any other hold is held. */
    const state =
      get("held") === "yes" ? (get("hold_kind") === BLOCKED_HOLD ? "blocked" : get("hold_kind") === READY_HOLD ? "ready" : "held") : get("blocked") === "yes" ? "blocked" : get("state");
    items.push({ id: get("id"), state, kind: get("kind"), project: get("repo"), title: get("title"), body: get("body"), reason: get("hold_reason") });
  }
  return items;
}

/** The Backlog item `id` when it is of `kind` (request or ticket), else the one-line problem; `hint` is added to a wrong-kind problem. */
export function findItem(id: string, kind: "request" | "ticket", hint = ""): { item: Item } | { problem: string } {
  const name = kind === "request" ? "Request" : "Ticket";
  const item = listItems().find((it) => it.id === id);
  if (!item) return { problem: `no ${name} ${id} in the Backlog (see guild today)` };
  if (item.kind !== kind) return { problem: `${id} is a ${item.kind}, not a ${name}${hint}` };
  return { item };
}

export function guarded(run: (args: string[]) => number): (args: string[]) => number;
export function guarded(run: (args: string[]) => Promise<number>): (args: string[]) => Promise<number>;
/** Run a command handler, catching `BacklogError` (sync or async) and exiting 1 with a one-line message. */
export function guarded(run: (args: string[]) => Promise<number> | number): (args: string[]) => Promise<number> | number {
  return (args) => {
    const handle = (e: unknown): number => {
      if (e instanceof BacklogError) {
        console.error(`guild: ${e.message}`);
        return 1;
      }
      throw e;
    };
    try {
      const result = run(args);
      return result instanceof Promise ? result.catch(handle) : result;
    } catch (e) {
      return handle(e);
    }
  };
}
