/** Block-art mascots and stage bars for `guild board`. Strict 1-column Unicode only. */
import type { TicketStage } from "./board-data.ts";

export type Colour = "green" | "red" | "yellow" | "dim" | "cyan" | "magenta" | "blue";

export type Mascot = { lines: [string, string]; colour: Colour; badge: string };

/** 2-line (6-col) block-art mascot for a Ticket's stage, alternating feet on `tick % 2` for active Tickets. */
export function mascotFor(stage: TicketStage, where: "local" | "cloud", tick: number): Mascot {
  const step = tick % 2 === 1;
  if (stage === "blocked") return { lines: [" ▛××▜ ", " ▙▄▄▟ "], colour: "red", badge: "××" };
  if (stage === "ready") return { lines: [" ▛✓✓▜ ", " ▙▄▄▟ "], colour: "green", badge: "✓" };
  if (stage === "queued") return { lines: [" ▛○○▜ ", " ▙▄▄▟ "], colour: "dim", badge: "○" };
  if (stage === "gate") return { lines: [" ▛▀▀▜ ", step ? " ▐▄▄▌ " : " ▙▄▄▟ "], colour: "magenta", badge: "▙▟" };
  if (stage === "review") return { lines: [" ▛oo▜ ", step ? "  ▙▟  " : " ▙▄▄▟ "], colour: "blue", badge: "oo" };
  if (where === "cloud") return { lines: ["~▛██▜ ", step ? "  ▙▟  " : " ▙▘▝▟ "], colour: "cyan", badge: "~▛" };
  return { lines: [" ▛██▜ ", step ? "  ▙▟  " : " ▙▘▝▟ "], colour: "yellow", badge: "▛▜" };
}

/** Compact stage progress bar: `● BLD ▸ ○ GATE ▸ ○ REV` (or `● B ▸ ○ G ▸ ○ R` when ultra-narrow). */
export function stageBar(stage: TicketStage, ultraNarrow: boolean): string {
  const labels = ultraNarrow ? ["B", "G", "R"] : ["BLD", "GATE", "REV"];
  const idx = stage === "build" ? 0 : stage === "gate" ? 1 : stage === "review" ? 2 : stage === "ready" ? 3 : -1;
  return labels
    .map((label, i) => {
      const mark = stage === "blocked" && i === 0 ? "✗" : i < idx ? "✓" : i === idx ? "●" : "○";
      return `${mark} ${label}`;
    })
    .join(" ▸ ");
}
