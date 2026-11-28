/**
 * agy's data-sharing consent page, answered "no" (FACTS [PR]; the Master's choice, 2026-11-28). Inside the Box an interactive agy ends its
 * first-run welcome with "[x] Yes, I agree to help improve Antigravity CLI by allowing Google to collect and use my Interactions data",
 * ticked by default, then `[Previous] [Done]`. Space toggles the box (agy redraws just ` ]` or `x]`), Tab focuses Previous, Right focuses
 * Done, Enter confirms. Enter is sent only once the box is seen unticked and Done has the focus, so this can never confirm a "yes".
 */
import { stripAnsi } from "./cloud-screen.ts";

/** How many Spaces are tried before giving up (the checkpoint then stops the Worker as idle), and how long to wait for each redraw. */
const MAX_SPACES = 3;
const SPACE_WAIT_MS = 1500;

/** The box's redraws: a cursor move or two backspaces, then the new mark and `]`. */
const BOX_REDRAW = new RegExp(String.raw`(?:${String.fromCharCode(0x1b)}\[\d+;\d+H|${String.fromCharCode(8)}{2})([ x])\]`, "g");

/** One Cloud Worker's way through the consent page; `step` returns the keys to write now ("" for none). */
export class ConsentOptOut {
  private seenAt = -1;
  private spaces = 0;
  private lastSpaceAt = 0;
  private stage: "untick" | "previous" | "done" | "confirmed" = "untick";

  /** Write the next keys with `write`, only when there are any, so nothing is written to an agy that has nothing to be told (or has gone). */
  answer(raw: string, strippedWindow: string, write: (keys: string) => void): void {
    const keys = this.step(raw, strippedWindow, Date.now());
    if (keys !== "") write(keys);
  }

  /** The keys to write, given the whole raw output so far, its stripped recent window, and the time now. */
  step(raw: string, strippedWindow: string, now: number): string {
    if (this.stage === "confirmed") return "";
    if (this.seenAt < 0) {
      if (!strippedWindow.includes("Interactions data") || !strippedWindow.includes("[Done]")) return "";
      this.seenAt = raw.length;
    }
    const since = raw.slice(this.seenAt);
    const marks = [...since.matchAll(BOX_REDRAW)];
    const unticked = marks.length > 0 && marks[marks.length - 1][1] === " ";
    if (this.stage === "untick") {
      if (unticked) {
        this.stage = "previous";
        return "\t";
      }
      if (this.spaces >= MAX_SPACES || now - this.lastSpaceAt < SPACE_WAIT_MS) return "";
      this.spaces++;
      this.lastSpaceAt = now;
      return " ";
    }
    const shown = stripAnsi(since);
    if (this.stage === "previous" && />\s+Previous/.test(shown)) {
      this.stage = "done";
      return "\x1b[C";
    }
    if (this.stage === "done" && />\s+Done/.test(shown) && unticked) {
      this.stage = "confirmed";
      return "\r";
    }
    return "";
  }
}
