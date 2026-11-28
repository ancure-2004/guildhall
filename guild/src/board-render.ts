/** `guild board`'s frame: boxed sections for a tall, thin pane. Pure: data in, lines out. Widths are terminal columns (columns.ts). */
import type { BoardData } from "./board-data.ts";
import { columns, cutTo, padTo } from "./columns.ts";

const CODES = { green: "\x1b[32m", red: "\x1b[31m", yellow: "\x1b[33m", dim: "\x1b[2m" } as const;
type Colour = keyof typeof CODES;

/** One content row: its text, the colour it is shown in (when colour is on), and a `tail` that is never cut (`text` is cut to leave room for it). */
type Row = { text: string; colour?: Colour; tail?: string };

type Section = { title: string; rows: Row[]; keep: boolean };

export type FrameOptions = { width: number; height: number; colour: boolean; clock: string };

/** The sections, each with its rows before the pane's height is taken into account. */
function sections(d: BoardData): Section[] {
  const tail = (r: BoardData["running"][number]) =>
    r.where === "cloud"
      ? `${r.role}  cloud ${r.attempt}/${r.attempts}  ${r.minutes ?? 0}/${r.minutesStop ?? 0}m  ${r.pushes ?? 0}↑${r.sinceLastPush === undefined ? "" : ` ${r.sinceLastPush}m`}`
      : `${r.role}  att ${r.attempt}/${r.attempts}  turn ${r.turns}/${r.turnStop}`;
  const running = d.running.map((r): Row => ({ text: r.id, tail: tail(r), colour: "yellow" }));
  const queue = d.queue.map((q, i): Row => ({ text: `${i + 1}. ${q.id} (${q.holding ? "verifying" : "waiting"})` }));
  const ready = d.ready.map((r): Row => ({ text: `✓ ${r.id}  ${r.pr}`, colour: "green" }));
  const blocked = d.blocked.map((b): Row => ({ text: `✗ ${b.id}  ${b.reason}`, colour: "red" }));
  const q = d.requests;
  const found = q.foundToday > 0 ? ` · ${q.foundToday} found today${q.urgent > 0 ? ` (${q.urgent} !)` : ""}` : "";
  return [
    { title: "Running", rows: running, keep: true },
    { title: "Verifier queue", rows: queue, keep: false },
    { title: "Ready (today)", rows: ready, keep: false },
    { title: "Blocked", rows: blocked, keep: true },
    { title: "Requests", rows: [{ text: `${q.queued} queued${found}` }], keep: true },
  ];
}

/**
 * How many rows each section gets in `height` lines. Running, Blocked and Requests keep every row; the others
 * share what is left (the Verifier queue first). A section with several rows gets at least two (one row and its
 * "+N more" line), one with a single row gets that row, and an empty one gets none (its header says "none").
 * Fixed lines: the top, the Runner row, the bottom and one header per section.
 */
function budgets(secs: Section[], height: number): number[] {
  const budget = secs.map((s) => (s.keep || s.rows.length <= 1 ? s.rows.length : 2));
  let spare = height - (3 + secs.length) - budget.reduce((a, b) => a + b, 0);
  secs.forEach((s, i) => {
    const more = Math.max(0, Math.min(spare, s.rows.length - budget[i]));
    budget[i] += more;
    spare -= more;
  });
  return budget;
}

/** The frame as lines, each exactly `width` columns (before colour codes). */
export function renderBoard(d: BoardData, o: FrameOptions): string[] {
  const inner = o.width - 4;
  const paint = (text: string, colour?: Colour) => (o.colour && colour !== undefined ? `${CODES[colour]}${text}\x1b[0m` : text);
  const row = (r: Row) => {
    const text = r.tail === undefined ? cutTo(r.text, inner) : `${cutTo(r.text, inner - columns(r.tail) - 1)} ${r.tail}`;
    return `│ ${paint(padTo(cutTo(text, inner), inner), r.colour)} │`;
  };
  const rule = (left: string, title: string, tail: string, right: string) => {
    const head = cutTo(`${left}─ ${title} `, o.width - 3);
    const end = tail === "" ? `─${right}` : ` ${tail} ─${right}`;
    return head + "─".repeat(Math.max(0, o.width - columns(head) - columns(end))) + end;
  };
  const lines = [rule("╭", "guild board", o.clock, "╮")];
  const slots = `slots ${d.runner.used}/${d.runner.slots}  cloud ${d.runner.cloudUsed}/${d.runner.cloudSlots}`;
  const state = d.runner.live ? "● running" : "○ not running";
  const gap = " ".repeat(Math.max(1, inner - columns(`Runner ${state}`) - columns(slots)));
  lines.push(row({ text: `Runner ${state}${gap}${slots}`, colour: d.runner.live ? "green" : "dim" }));
  const secs = sections(d);
  const budget = budgets(secs, o.height);
  secs.forEach((s, i) => {
    lines.push(rule("├", s.rows.length === 0 ? `${s.title} · none` : s.title, "", "┤"));
    const cut = s.rows.length - budget[i];
    if (cut <= 0) lines.push(...s.rows.map(row));
    else {
      lines.push(...s.rows.slice(0, budget[i] - 1).map(row));
      lines.push(row({ text: `+${cut + 1} more`, colour: "dim" }));
    }
  });
  lines.push("╰" + "─".repeat(o.width - 2) + "╯");
  return lines;
}
