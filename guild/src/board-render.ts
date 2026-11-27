/** `guild board`'s frame: boxed sections for a tall, thin pane. Pure: data in, lines out. Width counts characters (the box glyphs and ✓ ✗ ● count as one column each). */
import type { BoardData } from "./board-data.ts";

const CODES = { green: "\x1b[32m", red: "\x1b[31m", yellow: "\x1b[33m", dim: "\x1b[2m" } as const;
type Colour = keyof typeof CODES;

/** One content row: its text and the colour it is shown in (when colour is on). */
type Row = { text: string; colour?: Colour };

export type FrameOptions = { width: number; height: number; colour: boolean; clock: string };

/** `text` cut to `max` characters, with a … when it was cut. */
function fit(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : chars.slice(0, Math.max(0, max - 1)).join("") + "…";
}

/** The rows of each section, before the pane's height is taken into account. */
function sections(d: BoardData): Array<{ title: string; rows: Row[]; keep: boolean }> {
  const none: Row[] = [{ text: "none", colour: "dim" }];
  const running = d.running.map((r): Row => ({ text: `${r.id} ${r.role}  att ${r.attempt}/${r.attempts}  turn ${r.turns}/${r.turnStop}`, colour: "yellow" }));
  const queue = d.queue.map((q, i): Row => ({ text: `${i + 1}. ${q.id} (${q.holding ? "verifying" : "waiting"})` }));
  const ready = d.ready.map((r): Row => ({ text: `✓ ${r.id}  ${r.pr}`, colour: "green" }));
  const blocked = d.blocked.map((b): Row => ({ text: `✗ ${b.id}  ${b.reason}`, colour: "red" }));
  const q = d.requests;
  const found = q.foundToday > 0 ? ` · ${q.foundToday} found today${q.urgent > 0 ? ` (${q.urgent} ⚠)` : ""}` : "";
  return [
    { title: "Running", rows: running.length > 0 ? running : none, keep: true },
    { title: "Verifier queue", rows: queue.length > 0 ? queue : none, keep: false },
    { title: "Ready (today)", rows: ready.length > 0 ? ready : none, keep: false },
    { title: "Blocked", rows: blocked.length > 0 ? blocked : none, keep: true },
    { title: "Requests", rows: [{ text: `${q.queued} queued${found}` }], keep: true },
  ];
}

/**
 * How many rows each section gets in `height` lines. Running, Blocked and Requests keep every row; the others
 * share what is left (the Verifier queue first), each at least one row, which holds "+N more" when rows were cut.
 * Fixed lines: the top, the Runner row, the bottom and one header per section.
 */
function budgets(secs: ReturnType<typeof sections>, height: number): number[] {
  const fixed = 3 + secs.length;
  const budget = secs.map((s) => (s.keep ? s.rows.length : 1));
  let spare = height - fixed - budget.reduce((a, b) => a + b, 0);
  for (let i = 0; i < secs.length && spare > 0; i++) {
    const more = Math.min(spare, secs[i].rows.length - budget[i]);
    if (!secs[i].keep && more > 0) {
      budget[i] += more;
      spare -= more;
    }
  }
  return budget;
}

/** The frame as lines, each exactly `width` characters (before colour codes). */
export function renderBoard(d: BoardData, o: FrameOptions): string[] {
  const inner = o.width - 4;
  const paint = (text: string, colour?: Colour) => (o.colour && colour !== undefined ? `${CODES[colour]}${text}\x1b[0m` : text);
  const row = (r: Row) => `│ ${paint(fit(r.text, inner).padEnd(inner), r.colour)} │`;
  const rule = (left: string, title: string, tail: string, right: string) => {
    const head = `${left}─ ${title} `;
    const end = tail === "" ? `─${right}` : ` ${tail} ─${right}`;
    return head + "─".repeat(Math.max(0, o.width - [...head].length - [...end].length)) + end;
  };
  const lines = [rule("╭", "guild board", o.clock, "╮")];
  const slots = `slots ${d.runner.used}/${d.runner.slots}`;
  const state = d.runner.live ? "● running" : "○ not running";
  const gap = " ".repeat(Math.max(1, inner - [...`Runner ${state}`].length - [...slots].length));
  lines.push(row({ text: `Runner ${state}${gap}${slots}`, colour: d.runner.live ? "green" : "dim" }));
  const secs = sections(d);
  const budget = budgets(secs, o.height);
  secs.forEach((s, i) => {
    lines.push(rule("├", s.title, "", "┤"));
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
