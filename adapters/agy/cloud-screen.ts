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

/**
 * The commands the Worker started, in order, one per start: agy shows a running command as a status line `● [hh:mm:ss] <command>… running`
 * that it redraws in place while the command runs (FACTS [PR]), so a line is counted once per timestamp and command. Lines without a
 * timestamp (`● Running (<command>)`) are not counted: they may be redraws.
 */
export function commandLines(stripped: string): string[] {
  const seen = new Set<string>();
  const commands: string[] = [];
  for (const m of stripped.matchAll(/● \[(\d{2}:\d{2}:\d{2})\] (.+?)(?:\.\.\.|…| running|\r|\n|$)/g)) {
    const command = m[2].trim();
    if (seen.has(`${m[1]} ${command}`)) continue;
    seen.add(`${m[1]} ${command}`);
    commands.push(command);
  }
  return commands;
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

/** A line that is only a spinner: a braille or ◐◓◑◒ glyph with an optional short status (`⣯  Running command... 1s`), or a bare ASCII spinner glyph (| / - \). */
const SPINNER_LINE = /^(?:[\u2800-\u28FF◐◓◑◒](?:\s+(?:[A-Za-z.…()]+|\d+s)){0,4}|[|/\\-])\s*$/;

/** A footer line agy shows under its input box (`esc to cancel`, `? for shortcuts`). */
const FOOTER_LINE = /esc to cancel|\? for shortcuts/;

/** Whether a stripped screen line is a spinner redraw: after trimming, only a spinner glyph with an optional short status. Never a `● Running` line or GUILD-DONE. */
export function isSpinnerLine(line: string): boolean {
  const t = line.trim();
  if (t.length === 0 || t.length > 80 || /● Running|GUILD-DONE/.test(t)) return false;
  return SPINNER_LINE.test(t);
}

/** The lines with spinner-only lines dropped and each run of identical consecutive lines collapsed to one. Footers are kept unless `footers` is false. */
export function cleanScreenLines(lines: string[], footers = true): string[] {
  const kept: string[] = [];
  for (const line of lines) {
    if (isSpinnerLine(line)) continue;
    if (!footers && FOOTER_LINE.test(line)) continue;
    if (kept.length > 0 && kept[kept.length - 1] === line) continue;
    kept.push(line);
  }
  return kept;
}

/**
 * The Worker's final message from the stripped screen after GUILD-DONE was seen: the lines after the prompt echo (the last line
 * holding GUILD-DONE inside other text, since the prompt names it) up to the final line that is GUILD-DONE alone. Footers and
 * spinner lines are dropped. Delivery reads its PR summary and FOUND section from this text (worker.log).
 */
export function finalMessage(stripped: string): string {
  const lines = stripped.split(/\r?\n/);
  let end = lines.length;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*GUILD-DONE\s*$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  let start = 0;
  for (let i = 0; i < end; i++) if (lines[i].includes("GUILD-DONE")) start = i + 1;
  return cleanScreenLines(lines.slice(start, end), false).join("\n").trim();
}
