/** `guild board`'s frame: borderless side mode (< 95 cols) and wide 3-zone mode (>= 95 cols). Pure: data in, lines out. */
import { joinMeta, paint, progressTail, renderGridCard, renderInspector } from "./board-cards.ts";
import type { BoardData, BoardTicket, InspectorData } from "./board-data.ts";
import type { Colour } from "./board-mascot.ts";
import { columns, cutTo, padTo } from "./columns.ts";

export type FrameOptions = {
  width: number;
  height: number;
  colour: boolean;
  clock: string;
  tick?: number;
  selectedIndex?: number;
  inspector?: InspectorData;
};

/** 1-line top status bar: `● running` / `○ idle`, slot counts, and right-aligned clock. */
function statusBar(d: BoardData, o: FrameOptions): string {
  const left = d.runner.live ? (d.runner.watching ? `● watching (${d.runner.watching.intervalSeconds}s)` : "● running") : "○ idle";
  const slots = `slots ${d.runner.used}/${d.runner.slots} local · ${d.runner.cloudUsed}/${d.runner.cloudSlots} cloud`;
  const mid = `${left}  ${slots}`;
  const gap = " ".repeat(Math.max(1, o.width - columns(mid) - columns(o.clock)));
  const raw = padTo(cutTo(`${mid}${gap}${o.clock}`, o.width), o.width);
  return paint(raw, d.runner.live ? "green" : "dim", o.colour);
}

/** 1-line bottom keybinding footer. */
function footerBar(width: number, colour: boolean): string {
  return paint(padTo(cutTo("↑↓ select · q quit", width), width), "dim", colour);
}

/** Compact stage pill for narrow-mode Blocked/Active rows: `[● BLD ○ GATE ○ REV]`. */
function stagePill(stage: BoardTicket["stage"]): string {
  const idx = stage === "build" ? 0 : stage === "gate" ? 1 : stage === "review" ? 2 : stage === "ready" ? 3 : -1;
  const parts = ["BLD", "GATE", "REV"].map((l, i) => `${stage === "blocked" && i === 0 ? "✗" : i < idx ? "✓" : i === idx ? "●" : "○"} ${l}`);
  return `[${parts.join(" ")}]`;
}

/** Render narrow side-panel mode (`width < 95`). */
function renderSide(d: BoardData, o: FrameOptions): string[] {
  const w = o.width;
  const selectedIdx = d.tickets.length === 0 ? -1 : Math.min(Math.max(0, o.selectedIndex ?? 0), d.tickets.length - 1);
  const selected = selectedIdx >= 0 ? d.tickets[selectedIdx] : undefined;
  const indexById = new Map(d.tickets.map((t, i) => [t.id, i]));
  const marker = (id: string) => (indexById.get(id) === selectedIdx ? "▸" : " ");
  const line = (text: string, c?: Colour) => paint(padTo(cutTo(text, w), w), c, o.colour);

  const body: string[] = [];
  const active = d.tickets.filter((t) => t.stage === "build" || t.stage === "gate" || t.stage === "review");
  body.push(line(`ACTIVE (${active.length})`, "dim"));
  if (active.length === 0) {
    const vText = d.queue.length > 0 ? `Verifier ${d.queue[0].id}` : "Verifier idle";
    body.push(line(`  No active workers · ${vText}`, "dim"));
  } else {
    for (const t of active) {
      const c: Colour = t.stage === "gate" ? "magenta" : t.stage === "review" ? "blue" : t.where === "cloud" ? "cyan" : "yellow";
      const head = joinMeta([`${marker(t.id)} ● ${t.id}`, t.role, t.where === "cloud" ? "cloud" : ""]);
      body.push(line(head, c));
      body.push(line(`    ${progressTail(t)}  ${stagePill(t.stage)}`, "dim"));
    }
  }

  const blocked = d.tickets.filter((t) => t.stage === "blocked");
  if (blocked.length > 0) {
    body.push("");
    body.push(line(`BLOCKED (${blocked.length})`, "dim"));
    for (const t of blocked) {
      const title = t.title && t.title !== t.id ? `  ${t.title}` : "";
      body.push(line(`${marker(t.id)} ✗ ${t.id}${title}`, "red"));
      body.push(line(`    ${t.reason ?? "blocked"}  ${stagePill("blocked")}`, "dim"));
    }
  }

  const queued = d.tickets.filter((t) => t.stage === "queued");
  if (queued.length > 0) {
    body.push("");
    body.push(line(`QUEUED (${queued.length})`, "dim"));
    const maxQ = 3;
    for (const t of queued.slice(0, maxQ)) {
      const title = t.title && t.title !== t.id ? `  ${t.title}` : "";
      const wait = t.reason ? ` (${t.reason})` : "";
      body.push(line(`${marker(t.id)} ○ ${t.id}${wait}${title}`));
    }
    if (queued.length > maxQ) body.push(line(`  … +${queued.length - maxQ} more`, "dim"));
  }

  const ready = d.tickets.filter((t) => t.stage === "ready");
  if (ready.length > 0) {
    body.push("");
    body.push(line(`READY (${ready.length})`, "dim"));
    for (const t of ready) {
      const title = t.title && t.title !== t.id ? `  ${t.title}` : "";
      body.push(line(`${marker(t.id)} ✓ ${t.id}  ${t.pr ?? "ready"}${title}`, "green"));
    }
  }

  const rq = d.requests;
  const rqText = `Requests: ${rq.queued} queued${rq.foundToday > 0 ? ` · ${rq.foundToday} found (${rq.urgent} !)` : ""}`;
  body.push("");
  body.push(line(rqText, "dim"));

  const maxBody = Math.max(4, o.height - 2);
  const drawerMin = 4;
  const listLines = body.slice(0, Math.max(2, maxBody - drawerMin));
  const drawerHeight = Math.max(0, maxBody - listLines.length);
  const drawer: string[] = [];
  if (drawerHeight >= 2) {
    const label = selected ? `─ ${selected.id} Log ` : "─ Log ";
    drawer.push(paint(label + "─".repeat(Math.max(0, w - columns(label))), "dim", o.colour));
    const logs = o.inspector?.logTail.length ? o.inspector.logTail : ["(no log output)"];
    for (const l of logs.slice(-(drawerHeight - 1))) drawer.push(line(`  ${l}`, o.inspector?.logTail.length ? undefined : "dim"));
    while (drawer.length < drawerHeight) drawer.push(line(""));
  }
  return [statusBar(d, o), ...listLines, ...drawer, footerBar(w, o.colour)];
}

/** Render wide 3-zone mode (`width >= 95`). */
function renderWide(d: BoardData, o: FrameOptions): string[] {
  const tick = o.tick ?? 0;
  const gridWidth = Math.floor(o.width * 0.6);
  const inspWidth = o.width - gridWidth;
  const midHeight = Math.max(7, o.height - 5);
  const selectedIdx = d.tickets.length === 0 ? 0 : Math.min(Math.max(0, o.selectedIndex ?? 0), d.tickets.length - 1);
  const selected = d.tickets[selectedIdx];

  const cardWidth = Math.floor((gridWidth - 1) / 2);
  const gridLines: string[] = [];
  for (let i = 0; i < d.tickets.length; ) {
    const left = renderGridCard(d.tickets[i], cardWidth, i === selectedIdx, tick, o.colour);
    const right = i + 1 < d.tickets.length ? renderGridCard(d.tickets[i + 1], cardWidth, i + 1 === selectedIdx, tick, o.colour) : [];
    const rowH = Math.max(left.length, right.length);
    if (gridLines.length + rowH > midHeight) break;
    for (let r = 0; r < rowH; r++) {
      const l = left[r] ?? " ".repeat(cardWidth);
      const rt = right[r] ?? " ".repeat(cardWidth);
      gridLines.push(padTo(`${l} ${rt}`, gridWidth));
    }
    i += 2;
  }
  if (d.tickets.length === 0) gridLines.push(padTo("  No active Tickets.", gridWidth));
  while (gridLines.length < midHeight) gridLines.push(" ".repeat(gridWidth));

  const inspLines = renderInspector(selected, o.inspector, inspWidth, midHeight, o.colour);
  const middle = Array.from({ length: midHeight }, (_, i) => `${gridLines[i]}${inspLines[i]}`);

  const feedText = d.outcomes.length > 0 ? d.outcomes.map((x) => `${x.ticket} ${x.state}`).join(" · ") : "none";
  const qText = d.queue.length > 0 ? d.queue.map((q) => `${q.id}(${q.holding ? "verifying" : "wait"})`).join(", ") : "none";
  const rq = d.requests;
  const rqText = `${rq.queued} queued${rq.foundToday > 0 ? ` · ${rq.foundToday} found (${rq.urgent} !)` : ""}`;
  return [
    statusBar(d, o),
    ...middle,
    paint(padTo(cutTo(`Feed: ${feedText}`, o.width), o.width), "dim", o.colour),
    padTo(cutTo(`Verifier queue: ${qText}  ·  Requests: ${rqText}`, o.width), o.width),
    footerBar(o.width, o.colour),
  ];
}

/** The frame as lines, each `width` columns wide (before colour codes). */
export function renderBoard(d: BoardData, o: FrameOptions): string[] {
  return o.width >= 95 ? renderWide(d, o) : renderSide(d, o);
}
