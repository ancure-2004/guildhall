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

/** Join non-empty metadata fields with ` · `, omitting missing values. */
export function joinMeta(parts: Array<string | undefined>): string {
  return parts.map((p) => (p ?? "").trim()).filter((p) => p !== "").join(" · ");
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

/** Format a Ticket card for the full-screen 2-column grid (`cardWidth` columns wide). */
export function renderGridCard(t: BoardTicket, cardWidth: number, selected: boolean, tick: number, colour: boolean): string[] {
  const inner = Math.max(10, cardWidth - 4);
  const [tl, tr, bl, br, v, h] = selected ? ["┏", "┓", "┗", "┛", "┃", "━"] : ["╭", "╮", "╰", "╯", "│", "─"];
  const prefix = selected ? `${tl}${h}▶ ` : `${tl}${h} `;
  const head = cutTo(`${prefix}${t.id} `, cardWidth - 2);
  const top = head + h.repeat(Math.max(0, cardWidth - columns(head) - 1)) + tr;
  const bottom = bl + h.repeat(Math.max(0, cardWidth - 2)) + br;
  if (t.stage === "queued") {
    const meta = joinMeta(["○ queued", t.role, t.project]);
    const mid = `${v} ${paint(padTo(cutTo(meta, inner), inner), selected ? "cyan" : "dim", colour)} ${v}`;
    return [paint(top, selected ? "cyan" : "dim", colour), mid, paint(bottom, selected ? "cyan" : "dim", colour)];
  }
  const m = mascotFor(t.stage, t.where, tick);
  const right = Math.max(4, inner - 7);
  const metaLine = joinMeta([t.role, t.project]);
  const l1 = `${paint(m.lines[0], m.colour, colour)} ${paint(padTo(cutTo(metaLine, right), right), m.colour, colour)}`;
  const l2 = `${paint(m.lines[1], m.colour, colour)} ${paint(padTo(cutTo(progressTail(t), right), right), m.colour, colour)}`;
  const l3 = `${v} ${paint(padTo(cutTo(`       ${stageBar(t.stage, false)}`, inner), inner), "dim", colour)} ${v}`;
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
    if (info.meta.title && info.meta.title !== t.id) body.push(row(info.meta.title));
    const meta = joinMeta([info.meta.stage.toUpperCase(), info.meta.project, info.meta.role, info.meta.door, info.meta.where]);
    if (meta !== "") body.push(row(meta, "cyan"));
    body.push(row(progressTail(t), "dim"));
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
