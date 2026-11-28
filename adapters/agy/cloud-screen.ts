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

/** Match window for terminal screen checking: 64 KB. */
export const MATCH_WINDOW = 64 * 1024;
