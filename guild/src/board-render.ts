/** `guild board`'s frame: narrow side-panel mode (< 95 cols) and full-screen 3-zone mode (>= 95 cols). Pure: data in, lines out. */
import { paint, renderGridCard, renderInspector, renderNarrowCard } from "./board-cards.ts";
import type { BoardData, BoardTicket, InspectorData } from "./board-data.ts";
import type { Colour } from "./board-mascot.ts";
import { columns, cutTo, padTo } from "./columns.ts";

type Row = { lines: string[]; colour?: Colour };
type Section = { title: string; rows: Row[]; keep: boolean };

export type FrameOptions = {
  width: number;
  height: number;
  colour: boolean;
  clock: string;
  tick?: number;
  selectedIndex?: number;
  inspector?: InspectorData;
};

/** Draw a horizontal rule `left─ title ─── tail ─right` of exact `width` columns. */
function rule(left: string, title: string, tail: string, right: string, width: number): string {
  const head = cutTo(`${left}─ ${title} `, width - 3);
  const end = tail === "" ? `─${right}` : ` ${tail} ─${right}`;
  return head + "─".repeat(Math.max(0, width - columns(head) - columns(end))) + end;
}

/** Build narrow-mode sections from `BoardData`. */
function narrowSections(d: BoardData, inner: number, tick: number, colour: boolean): Section[] {
  const byId = new Map(d.tickets.map((t) => [t.id, t]));
  const fallback = (id: string, stage: BoardTicket["stage"], extra: Partial<BoardTicket>): BoardTicket => ({
    id,
    stage,
    title: id,
    project: "?",
    role: "?",
    playbook: "?",
    door: "?",
    where: "local",
    attempt: 1,
    attempts: 3,
    turns: 0,
    turnStop: 80,
    ...extra,
  });
  const running = d.running.map((r): Row => ({ lines: renderNarrowCard(byId.get(r.id) ?? fallback(r.id, "build", r), inner, tick, colour) }));
  const queue = d.queue.map((q, i): Row => ({ lines: [paint(padTo(cutTo(`${i + 1}. ${q.id} (${q.holding ? "verifying" : "waiting"})`, inner), inner), undefined, colour)] }));
  const ready = d.ready.map((r): Row => ({ lines: [paint(padTo(cutTo(`✓ ${r.id}  ${r.pr}`, inner), inner), "green", colour)] }));
  const blocked = d.blocked.map((b): Row => ({ lines: renderNarrowCard(byId.get(b.id) ?? fallback(b.id, "blocked", { reason: b.reason }), inner, tick, colour) }));
  const q = d.requests;
  const found = q.foundToday > 0 ? ` · ${q.foundToday} found today${q.urgent > 0 ? ` (${q.urgent} !)` : ""}` : "";
  return [
    { title: "Running", rows: running, keep: true },
    { title: "Verifier queue", rows: queue, keep: false },
    { title: "Ready (today)", rows: ready, keep: false },
    { title: "Blocked", rows: blocked, keep: true },
    { title: "Requests", rows: [{ lines: [paint(padTo(cutTo(`${q.queued} queued${found}`, inner), inner), undefined, colour)] }], keep: true },
  ];
}

/** Allocate line budgets for narrow-mode sections within `height`. */
function budgets(secs: Section[], height: number): number[] {
  const budget = secs.map((s) => (s.keep || s.rows.length <= 1 ? s.rows.length : 2));
  const usedLines = budget.reduce((sum, count, i) => sum + secs[i].rows.slice(0, count).reduce((a, r) => a + r.lines.length, 0), 0);
  let spare = height - (3 + secs.length) - usedLines;
  secs.forEach((s, i) => {
    while (spare > 0 && budget[i] < s.rows.length) {
      const nextCost = s.rows[budget[i]].lines.length;
      if (nextCost > spare) break;
      budget[i] += 1;
      spare -= nextCost;
    }
  });
  return budget;
}

/** Render narrow side-panel mode (`width < 95`). */
function renderNarrow(d: BoardData, o: FrameOptions): string[] {
  const inner = Math.max(10, o.width - 4);
  const tick = o.tick ?? 0;
  const wrap = (content: string) => `│ ${content} │`;
  const lines = [rule("╭", "guild board", o.clock, "╮", o.width)];
  const slots = `slots ${d.runner.used}/${d.runner.slots}  cloud ${d.runner.cloudUsed}/${d.runner.cloudSlots}`;
  const state = d.runner.live ? "● running" : "○ not running";
  const gap = " ".repeat(Math.max(1, inner - columns(`Runner ${state}`) - columns(slots)));
  lines.push(wrap(paint(padTo(cutTo(`Runner ${state}${gap}${slots}`, inner), inner), d.runner.live ? "green" : "dim", o.colour)));
  const secs = narrowSections(d, inner, tick, o.colour);
  const budget = budgets(secs, o.height);
  secs.forEach((s, i) => {
    lines.push(rule("├", s.rows.length === 0 ? `${s.title} · none` : s.title, "", "┤", o.width));
    const cut = s.rows.length - budget[i];
    if (cut <= 0) {
      for (const r of s.rows) lines.push(...r.lines.map(wrap));
    } else {
      for (const r of s.rows.slice(0, Math.max(0, budget[i] - 1))) lines.push(...r.lines.map(wrap));
      lines.push(wrap(paint(padTo(cutTo(`+${cut + 1} more`, inner), inner), "dim", o.colour)));
    }
  });
  lines.push("╰" + "─".repeat(Math.max(0, o.width - 2)) + "╯");
  return lines;
}

/** Render full-screen 3-zone mode (`width >= 95`). */
function renderFull(d: BoardData, o: FrameOptions): string[] {
  const tick = o.tick ?? 0;
  const inner = o.width - 4;
  const gridWidth = Math.floor(o.width * 0.6);
  const inspWidth = o.width - gridWidth;
  const midHeight = Math.max(7, o.height - 8);
  const selectedIdx = d.tickets.length === 0 ? 0 : Math.min(Math.max(0, o.selectedIndex ?? 0), d.tickets.length - 1);
  const selected = d.tickets[selectedIdx];

  const lines = [rule("╭", "guild board", o.clock, "╮", o.width)];
  const slots = `slots ${d.runner.used}/${d.runner.slots}  cloud ${d.runner.cloudUsed}/${d.runner.cloudSlots}`;
  const state = d.runner.live ? "● running" : "○ not running";
  const gap = " ".repeat(Math.max(1, inner - columns(`Runner ${state}`) - columns(slots)));
  lines.push(`│ ${paint(padTo(cutTo(`Runner ${state}${gap}${slots}`, inner), inner), d.runner.live ? "green" : "dim", o.colour)} │`);

  const cardWidth = Math.floor((gridWidth - 1) / 2);
  const gridLines: string[] = [];
  for (let i = 0; i < d.tickets.length && gridLines.length + 5 <= midHeight; i += 2) {
    const left = renderGridCard(d.tickets[i], cardWidth, i === selectedIdx, tick, o.colour);
    const right = i + 1 < d.tickets.length ? renderGridCard(d.tickets[i + 1], cardWidth, i + 1 === selectedIdx, tick, o.colour) : Array.from({ length: 5 }, () => " ".repeat(cardWidth));
    for (let row = 0; row < 5; row++) gridLines.push(padTo(`${left[row]} ${right[row]}`, gridWidth));
  }
  if (d.tickets.length === 0) gridLines.push(padTo("  No active Tickets.", gridWidth));
  while (gridLines.length < midHeight) gridLines.push(" ".repeat(gridWidth));

  const inspLines = renderInspector(selected, o.inspector, inspWidth, midHeight, o.colour);
  for (let i = 0; i < midHeight; i++) lines.push(`${gridLines[i]}${inspLines[i]}`);

  lines.push(rule("├", "Factory Feed & Queue", "", "┤", o.width));
  const feedText = d.outcomes.length > 0 ? d.outcomes.map((x) => `${x.ticket} ${x.state}`).join(" · ") : "none";
  const qText = d.queue.length > 0 ? d.queue.map((q) => `${q.id}(${q.holding ? "verifying" : "wait"})`).join(", ") : "none";
  const rq = d.requests;
  const rqText = `${rq.queued} queued${rq.foundToday > 0 ? ` · ${rq.foundToday} found (${rq.urgent} !)` : ""}`;
  lines.push(`│ ${paint(padTo(cutTo(`Feed: ${feedText}`, inner), inner), "dim", o.colour)} │`);
  lines.push(`│ ${padTo(cutTo(`Verifier queue: ${qText}`, inner), inner)} │`);
  lines.push(`│ ${padTo(cutTo(`Requests: ${rqText}   [↑↓←→/hjkl: select · q: quit]`, inner), inner)} │`);
  lines.push("╰" + "─".repeat(Math.max(0, o.width - 2)) + "╯");
  return lines;
}

/** The frame as lines, each `width` columns wide (before colour codes). */
export function renderBoard(d: BoardData, o: FrameOptions): string[] {
  return o.width >= 95 ? renderFull(d, o) : renderNarrow(d, o);
}
