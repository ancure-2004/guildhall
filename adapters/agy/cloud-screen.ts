/** Escape byte, for reading a Cloud Worker's terminal screen (Day 6 tickets C2-1c, C3.1; ADR 0010). */
const ESC = String.fromCharCode(0x1b);

/** Bell byte. */
const BEL = String.fromCharCode(0x07);

/** Matches ANSI escape sequences (CSI and OSC). */
const ANSI_REGEX = new RegExp(String.raw`${ESC}(?:][\s\S]*?(?:${BEL}|${ESC}\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])`, "g");

/** Matches terminal background-colour query (OSC 11;?). */
export const COLOR_QUERY_REGEX = new RegExp(String.raw`${ESC}\]\s*11\s*;\s*\?\s*(?:${BEL}|${ESC}\\)`);

/** Strip ANSI CSI and OSC escape sequences from terminal output. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

/** The commands named by `● Running (<command>) (ctrl+o to expand)` lines, in order; matched across the whole text, since agy's redraws may separate lines with a bare carriage return (FACTS [SC]). */
export function commandLines(stripped: string): string[] {
  return [...stripped.matchAll(/● Running \((.+?)\) \(ctrl\+o to expand\)/g)].map((m) => m[1]);
}

/** Determine whether the last footer in stripped screen text is "? for shortcuts" rather than "esc to cancel". */
export function waitingForInput(stripped: string): boolean {
  const lastShortcuts = stripped.lastIndexOf("? for shortcuts");
  const lastEsc = stripped.lastIndexOf("esc to cancel");
  return lastShortcuts !== -1 && lastShortcuts > lastEsc;
}

/** Return the last non-empty lines joined with " / ". */
export function lastNonEmptyLines(text: string, count = 3): string {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0).slice(-count).join(" / ");
}

/** How many first-run welcome pages agy has shown: `[Next]` pages whose footer says `enter Confirm` (FACTS [PR]); each waits for Enter. */
export function welcomePages(stripped: string): number {
  return stripped.includes("enter Confirm") ? stripped.split("[Next]").length - 1 : 0;
}

/** At most this many welcome pages are answered, so a page agy keeps showing cannot be answered for ever. */
export const MAX_WELCOME_ANSWERS = 6;

/** Match window for terminal screen checking: 64 KB. */
export const MATCH_WINDOW = 64 * 1024;
