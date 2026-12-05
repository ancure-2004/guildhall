/** Card and Inspector rendering helpers for `guild board`. Pure: data in, fixed-width lines out. */
import type { BoardTicket, InspectorData } from "./board-data.ts";
import { mascotFor, stageBar, type Colour } from "./board-mascot.ts";
import { columns, cutTo, padTo } from "./columns.ts";

const CODES: Record<Colour, string> = {
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  blue: "\x1b[34m",
};

/** Wrap `text` in ANSI colour codes when `enabled` is true and `colour` is set. */
export function paint(text: string, colour: Colour | undefined, enabled: boolean): string {
  return enabled && colour !== undefined ? `${CODES[colour]}${text}\x1b[0m` : text;
}

/** Progress or status tail for a Ticket card. */
export function progressTail(t: BoardTicket): string {
  if (t.stage === "blocked") return t.reason ?? "blocked";
  if (t.stage === "ready") return t.pr ?? "ready";
  if (t.stage === "queued") return "queued";
  if (t.where === "cloud") {
    const last = t.sinceLastPush === undefined ? "" : ` ${t.sinceLastPush}m`;
    return `cloud ${t.attempt}/${t.attempts}  ${t.minutes ?? 0}/${t.minutesStop ?? 0}m  ${t.pushes ?? 0}↑${last}`;
  }
  return `att ${t.attempt}/${t.attempts}  turn ${t.turns}/${t.turnStop}`;
}

/** Format a 3-line inner block for a Running or Blocked Ticket in narrow mode (`inner` columns wide). */
export function renderNarrowCard(t: BoardTicket, inner: number, tick: number, colour: boolean): string[] {
  const m = mascotFor(t.stage, t.where, tick);
  const tail = progressTail(t);
  const ultra = inner < 38;
  if (ultra) {
    const l1 = padTo(cutTo(`${m.badge} ${t.id}  ${t.role}`, inner), inner);
    const l2 = padTo(cutTo(tail, inner), inner);
    const l3 = padTo(cutTo(stageBar(t.stage, true), inner), inner);
    return [paint(l1, m.colour, colour), paint(l2, m.colour, colour), paint(l3, "dim", colour)];
  }
  const right = inner - 7;
  const topRight = `${cutTo(t.id, Math.max(1, right - columns(t.role) - 2))}  ${t.role}`;
  const l1 = `${paint(m.lines[0], m.colour, colour)} ${paint(padTo(cutTo(topRight, right), right), m.colour, colour)}`;
  const l2 = `${paint(m.lines[1], m.colour, colour)} ${paint(padTo(cutTo(tail, right), right), m.colour, colour)}`;
  const l3 = `       ${paint(padTo(cutTo(stageBar(t.stage, false), right), right), "dim", colour)}`;
  return [l1, l2, l3];
}

/** Format a 5-line bordered Ticket card for the full-screen 2-column grid (`cardWidth` columns wide). */
export function renderGridCard(t: BoardTicket, cardWidth: number, selected: boolean, tick: number, colour: boolean): string[] {
  const m = mascotFor(t.stage, t.where, tick);
  const inner = Math.max(10, cardWidth - 4);
  const right = Math.max(4, inner - 7);
  const [tl, tr, bl, br, v, h] = selected ? ["┏", "┓", "┗", "┛", "┃", "━"] : ["╭", "╮", "╰", "╯", "│", "─"];
  const prefix = selected ? `${tl}${h}▶ ` : `${tl}${h} `;
  const head = cutTo(`${prefix}${t.id} `, cardWidth - 2);
  const top = head + h.repeat(Math.max(0, cardWidth - columns(head) - 1)) + tr;
  const line = (text: string, c?: Colour) => `${v} ${paint(padTo(cutTo(text, inner), inner), c, colour)} ${v}`;
  const l1 = `${paint(m.lines[0], m.colour, colour)} ${paint(padTo(cutTo(`${t.role}  ${t.project}`, right), right), m.colour, colour)}`;
  const l2 = `${paint(m.lines[1], m.colour, colour)} ${paint(padTo(cutTo(progressTail(t), right), right), m.colour, colour)}`;
  const l3 = line(`       ${cutTo(stageBar(t.stage, false), right)}`, "dim");
  const bottom = bl + h.repeat(Math.max(0, cardWidth - 2)) + br;
  return [paint(top, selected ? "cyan" : undefined, colour), `${v} ${l1} ${v}`, `${v} ${l2} ${v}`, l3, paint(bottom, selected ? "cyan" : undefined, colour)];
}

/** Format the right-hand Inspector panel (`width` columns, `height` lines) for full-screen mode. */
export function renderInspector(t: BoardTicket | undefined, info: InspectorData | undefined, width: number, height: number, colour: boolean): string[] {
  const inner = Math.max(10, width - 4);
  const title = t ? `Inspector: ${t.id}` : "Inspector · none";
  const head = cutTo(`╭─ ${title} `, width - 2);
  const top = head + "─".repeat(Math.max(0, width - columns(head) - 1)) + "╮";
  const row = (text: string, c?: Colour) => `│ ${paint(padTo(cutTo(text, inner), inner), c, colour)} │`;
  const rule = (label: string) => {
    const h = cutTo(`├─ ${label} `, width - 2);
    return h + "─".repeat(Math.max(0, width - columns(h) - 1)) + "┤";
  };
  const body: string[] = [];
  if (!t || !info) {
    body.push(row("Select a Ticket to inspect.", "dim"));
  } else {
    body.push(row(`${info.meta.project} · ${info.meta.role} · ${info.meta.door} · ${info.meta.where}`, "cyan"));
    body.push(rule("Live Log"));
    const logs = info.logTail.length > 0 ? info.logTail : ["(no log output)"];
    for (const l of logs.slice(-8)) body.push(row(l, info.logTail.length > 0 ? undefined : "dim"));
    body.push(rule("Git Commits"));
    const commits = info.commits.length > 0 ? info.commits : ["(no commits)"];
    for (const c of commits.slice(0, 5)) body.push(row(c, info.commits.length > 0 ? "green" : "dim"));
  }
  const maxBody = Math.max(0, height - 2);
  const trimmed = body.slice(0, maxBody);
  while (trimmed.length < maxBody) trimmed.push(row(""));
  return [top, ...trimmed, "╰" + "─".repeat(Math.max(0, width - 2)) + "╯"];
}
