/** `guild stats` (spec story 71): the outcome log summarised per Project over a period. Read-only, zero tokens. */
import type { Command } from "./cli.ts";
import { readOutcomeLog } from "./outcomes-read.ts";

const DAY_MS = 24 * 3600 * 1000;
const USAGE = "guild stats: usage: guild stats [--since <days> | --all]";
const REVERT_NOTE = "Revert rate: not recorded yet (reverts are not in the log)";

type Line = Record<string, unknown>;

/** The period's numbers for one Project (or the total). Landed Tickets' turns and attempts come from their last Ready line. */
type Summary = { landed: number; measured: number; turns: number; attempts: number; ended: number; blocked: number; mustFix: number };

const EMPTY: Summary = { landed: 0, measured: 0, turns: 0, attempts: 0, ended: 0, blocked: 0, mustFix: 0 };

function str(o: Line, key: string): string {
  const v = o[key];
  return typeof v === "string" ? v : "";
}

function num(o: Line, key: string): number {
  const v = o[key];
  return typeof v === "number" ? v : 0;
}

function sumOf(o: Line, key: string): number {
  const v = o[key];
  return Array.isArray(v) ? v.reduce((a: number, n: unknown) => a + (typeof n === "number" ? n : 0), 0) : 0;
}

/** Lines whose `at` is within `days` days before `now`; every line when `days` is undefined (all time). */
function inPeriod(lines: Line[], now: number, days: number | undefined): Line[] {
  if (days === undefined) return lines;
  return lines.filter((o) => now - Date.parse(str(o, "at")) <= days * DAY_MS);
}

/** Each Ticket's last line that ended it Ready (the Ready line whose turns and attempts a Landed Ticket is measured by). */
function lastReady(lines: Line[]): Map<string, Line> {
  const ready = new Map<string, Line>();
  for (const o of lines) if (str(o, "state") === "ready") ready.set(str(o, "ticket"), o);
  return ready;
}

/** The period's lines of one group (a Project, or every Project): Landed Tickets counted once each, ends Ready or Blocked. */
function summarise(lines: Line[], ready: Map<string, Line>): Summary {
  const s = { ...EMPTY };
  const landedTickets = new Set<string>();
  for (const o of lines) {
    const state = str(o, "state");
    if (state === "landed" && !landedTickets.has(str(o, "ticket"))) {
      const ticket = str(o, "ticket");
      landedTickets.add(ticket);
      s.landed++;
      const r = ready.get(ticket);
      if (r !== undefined) {
        s.measured++;
        s.turns += num(r, "turns");
        s.attempts += num(r, "attempts");
      }
    }
    if (state === "ready" || state === "blocked") {
      s.ended++;
      if (state === "blocked") s.blocked++;
      s.mustFix += sumOf(o, "reviewMustFix");
    }
  }
  return s;
}

function total(rows: Summary[]): Summary {
  const t = { ...EMPTY };
  for (const r of rows) {
    t.landed += r.landed;
    t.measured += r.measured;
    t.turns += r.turns;
    t.attempts += r.attempts;
    t.ended += r.ended;
    t.blocked += r.blocked;
    t.mustFix += r.mustFix;
  }
  return t;
}

/** The cells of one row: Project, Landed, average turns, average attempts, Blocked rate, Reviewer must-fix. */
function cells(name: string, s: Summary): string[] {
  const avg = (sum: number): string => (s.measured === 0 ? "-" : (sum / s.measured).toFixed(1));
  const blocked = s.ended === 0 ? "-" : `${Math.round((100 * s.blocked) / s.ended)}% (${s.blocked}/${s.ended})`;
  return [name, String(s.landed), avg(s.turns), avg(s.attempts), blocked, String(s.mustFix)];
}

/** Columns padded to their widest cell: the Project column left, the numbers right, two spaces between. */
function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)));
  return rows.map((r) => r.map((cell, c) => (c === 0 ? cell.padEnd(widths[c]) : cell.padStart(widths[c]))).join("  "));
}

/** The report of the log's lines for a period (`days` undefined: all time), as printed lines. */
export function statsReport(log: { outcomes: Line[]; malformed: number }, now: number, days: number | undefined): string[] {
  const label = days === undefined ? "all time" : `last ${days} day${days === 1 ? "" : "s"}`;
  const lines: string[] = [];
  if (log.outcomes.length === 0) lines.push("no outcomes yet");
  else {
    const period = inPeriod(log.outcomes, now, days);
    lines.push(`guild stats: ${label}`);
    if (period.length === 0) lines.push(`no outcomes in the ${label}`);
    else {
      const ready = lastReady(log.outcomes);
      const groups = [...Map.groupBy(period, (o) => str(o, "project"))];
      groups.sort(([a], [b]) => (a === "home" ? -1 : b === "home" ? 1 : a.localeCompare(b)));
      const rows = groups.map(([name, group]) => ({ name, s: summarise(group, ready) }));
      const all = total(rows.map((r) => r.s));
      lines.push(...table([["Project", "Landed", "Avg turns", "Avg attempts", "Blocked", "Must-fix"], ...rows.map((r) => cells(r.name, r.s)), cells("Total", all)]));
      lines.push(REVERT_NOTE);
    }
  }
  if (log.malformed > 0) lines.push(`${log.malformed} line${log.malformed === 1 ? "" : "s"} of state/outcomes.jsonl could not be read and ${log.malformed === 1 ? "was" : "were"} skipped.`);
  return lines;
}

/** `--since <days>` (default 7) or `--all`; undefined days means all time. `ok: false` means the arguments are not valid. */
function parseArgs(args: string[]): { ok: true; days: number | undefined } | { ok: false } {
  if (args.length === 0) return { ok: true, days: 7 };
  if (args.length === 1 && args[0] === "--all") return { ok: true, days: undefined };
  if (args.length === 2 && args[0] === "--since" && /^[1-9]\d*$/.test(args[1])) return { ok: true, days: Number(args[1]) };
  return { ok: false };
}

function stats(args: string[]): number {
  const parsed = parseArgs(args);
  if (!parsed.ok) {
    console.error(USAGE);
    return 1;
  }
  console.log(statsReport(readOutcomeLog(), Date.now(), parsed.days).join("\n"));
  return 0;
}

export const statsCommand: Command = {
  name: "stats",
  usage: "stats [--since <days> | --all]",
  summary: "Summarise the outcome log: Landed, turns, attempts, Blocked rate (default 7 days)",
  run: stats,
};
