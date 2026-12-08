/** `guild stats` (spec story 71): the outcome log summarised per Project over a period. Read-only, zero tokens. */
import type { Command } from "../cli.ts";
import { readOutcomeLog } from "./outcomes-read.ts";

const DAY_MS = 24 * 3600 * 1000;
const USAGE = "guild stats: usage: guild stats [--since <days> | --all]";
const REVERT_NOTE = "Revert rate: not recorded yet (reverts are not in the log)";

/** The outcome states the report reads: Landed, and the three ways a Ticket can end (the latest of them counts). */
const STATE = { landed: "landed", ready: "ready", blocked: "blocked", held: "held" };
const END_STATES = new Set([STATE.ready, STATE.blocked, STATE.held]);

type Line = Record<string, unknown>;

/** One row of the report: a Project, or every Project for the total. */
type Row = { name: string; s: Summary };

/** The period's numbers for one group. Landed Tickets' turns and attempts come from their latest Ready line; the rates count Tickets, not lines. */
type Summary = { landed: number; measured: number; turns: number; attempts: number; withEnd: number; blocked: number; mustFix: number; byWhere: Record<Where, { landed: number; blocked: number }> };

/** Where a Ticket's Worker ran; outcome lines written before `where` existed count as local. */
type Where = "local" | "cloud";

const emptySummary = (): Summary => ({ landed: 0, measured: 0, turns: 0, attempts: 0, withEnd: 0, blocked: 0, mustFix: 0, byWhere: { local: { landed: 0, blocked: 0 }, cloud: { landed: 0, blocked: 0 } } });

const whereOf = (o: Line | undefined): Where => (o !== undefined && str(o, "where") === "cloud" ? "cloud" : "local");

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

function at(o: Line): number {
  return Date.parse(str(o, "at"));
}

/** A Ticket's identity in the log: its Project and id (ids are only unique inside a Project). */
function ticketKey(o: Line): string {
  return `${str(o, "project")}\n${str(o, "ticket")}`;
}

/** The later of a Ticket's line so far and `o` (a line at the same time as the one before it is the later, as written). */
function later(prev: Line | undefined, o: Line): Line {
  return prev === undefined || at(o) >= at(prev) ? o : prev;
}

/** Lines whose own `at` is within `days` days before `now`; every line when `days` is undefined (all time). */
function inPeriod(lines: Line[], now: number, days: number | undefined): Line[] {
  if (days === undefined) return lines;
  return lines.filter((o) => now - at(o) <= days * DAY_MS);
}

/** Each Ticket's latest Ready line in the whole log: the turns and attempts a Landed Ticket is measured by. */
function latestReady(lines: Line[]): Map<string, Line> {
  const ready = new Map<string, Line>();
  for (const o of lines) if (str(o, "state") === STATE.ready) ready.set(ticketKey(o), later(ready.get(ticketKey(o)), o));
  return ready;
}

/** Each Ticket's latest end line (ready, blocked or held) in the whole log: where a Landed Ticket ran (its Landed line has no `where`). */
function latestEnds(lines: Line[]): Map<string, Line> {
  const ends = new Map<string, Line>();
  for (const o of lines) if (END_STATES.has(str(o, "state"))) ends.set(ticketKey(o), later(ends.get(ticketKey(o)), o));
  return ends;
}

/**
 * The period's numbers for a group of its lines. A Ticket counts once: its latest end (ready, blocked or held) in the period
 * decides its Blocked state and its must-fix count; a Ticket whose latest end is held has no end and is not in the rates.
 */
function summarise(lines: Line[], ready: Map<string, Line>, ends: Map<string, Line>): Summary {
  const s = emptySummary();
  const landed = new Set<string>();
  const latestEnd = new Map<string, Line>();
  for (const o of lines) {
    const state = str(o, "state");
    if (state === STATE.landed) landed.add(ticketKey(o));
    else if (END_STATES.has(state)) latestEnd.set(ticketKey(o), later(latestEnd.get(ticketKey(o)), o));
  }
  for (const key of landed) {
    s.landed++;
    s.byWhere[whereOf(ends.get(key))].landed++;
    const r = ready.get(key);
    if (r !== undefined) {
      s.measured++;
      s.turns += num(r, "turns");
      s.attempts += num(r, "attempts");
    }
  }
  for (const o of latestEnd.values()) {
    const state = str(o, "state");
    if (state === STATE.held) continue;
    s.withEnd++;
    if (state === STATE.blocked) {
      s.blocked++;
      s.byWhere[whereOf(o)].blocked++;
    }
    s.mustFix += sumOf(o, "reviewMustFix");
  }
  return s;
}

/** The cells of one row: Project, Landed, average turns, average attempts, Blocked rate, Reviewer must-fix. */
function cells({ name, s }: Row): string[] {
  const avg = (sum: number): string => (s.measured === 0 ? "-" : (sum / s.measured).toFixed(1));
  const blocked = s.withEnd === 0 ? "-" : `${Math.round((100 * s.blocked) / s.withEnd)}% (${s.blocked}/${s.withEnd})`;
  return [name, String(s.landed), avg(s.turns), avg(s.attempts), blocked, String(s.mustFix)];
}

/** The line under a Project's row: its Landed and Blocked Tickets split by where they ran. */
function whereLine({ s }: Row): string {
  const part = (w: Where) => `${w} ${s.byWhere[w].landed} landed, ${s.byWhere[w].blocked} blocked`;
  return `  where: ${part("local")} · ${part("cloud")}`;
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
      const ready = latestReady(log.outcomes);
      const ends = latestEnds(log.outcomes);
      const groups = [...Map.groupBy(period, (o) => str(o, "project"))];
      groups.sort(([a], [b]) => (a === "home" ? -1 : b === "home" ? 1 : a.localeCompare(b)));
      const rows: Row[] = groups.map(([name, group]) => ({ name, s: summarise(group, ready, ends) }));
      const total: Row = { name: "Total", s: summarise(period, ready, ends) };
      const printed = table([["Project", "Landed", "Avg turns", "Avg attempts", "Blocked", "Must-fix"], ...[...rows, total].map(cells)]);
      lines.push(printed[0], ...rows.flatMap((r, i) => [printed[i + 1], whereLine(r)]), printed[printed.length - 1]);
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
  summary: "Landed, turns, attempts, Blocked rate and must-fix per Project (default 7 days; each line counts by its own time)",
  run: stats,
};
