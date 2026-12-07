/**
 * Terminal driver and screen-reading helpers for an interactive agy Cloud Worker (Day 6 tickets C2-1c, C3.1; ADR 0010; FACTS [PR]).
 * Owns ANSI stripping, TUI prompt answering (background-colour query, welcome pages, data-sharing consent opt-out, project trust),
 * `GUILD-DONE` detection, command/idle/footer parsing, spinner filtering, and `Esc`-before-stop cancellation.
 */
const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

/** Matches ANSI escape sequences (CSI and OSC). */
const ANSI_REGEX = new RegExp(String.raw`${ESC}(?:][\s\S]*?(?:${BEL}|${ESC}\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])`, "g");

/** Matches terminal background-colour query (OSC 11;?). */
const COLOR_QUERY_REGEX = new RegExp(String.raw`${ESC}\]\s*11\s*;\s*\?\s*(?:${BEL}|${ESC}\\)`);

/** The consent checkbox's redraws: a cursor move or two backspaces, then the new mark and `]`. */
const BOX_REDRAW = new RegExp(String.raw`(?:${ESC}\[\d+;\d+H|${String.fromCharCode(8)}{2})([ x])\]`, "g");

/** At most this many welcome pages are answered, so a page agy keeps showing cannot be answered for ever. */
const MAX_WELCOME_ANSWERS = 6;

/** Match window for terminal screen checking: 64 KB. */
const MATCH_WINDOW = 64 * 1024;

/** How many Spaces are tried on the consent page before giving up, and how long to wait for each redraw. */
const MAX_SPACES = 3;
const SPACE_WAIT_MS = 1500;

/** A line that is only a spinner: a braille or ◐◓◑◒ glyph with an optional short status, or a bare ASCII spinner glyph. */
const SPINNER_LINE = /^(?:[\u2800-\u28FF◐◓◑◒](?:\s+(?:[A-Za-z.…()]+|\d+s)){0,4}|[|/\\-])\s*$/;

/** A footer line agy shows under its input box (`esc to cancel`, `? for shortcuts`). */
const FOOTER_LINE = /esc to cancel|\? for shortcuts/;

/** Strip ANSI CSI and OSC escape sequences from terminal output. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_REGEX, "");
}

/**
 * The commands the Worker started, in order, one per start: agy shows a running command as `● [hh:mm:ss] <command>… running`
 * that it redraws in place while the command runs (FACTS [PR]), so a line is counted once per timestamp and command.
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

/** Whether a stripped screen line is a spinner redraw. Never a `● Running` line or GUILD-DONE. */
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
 * The Worker's final message from the stripped screen after GUILD-DONE was seen: the lines after the prompt echo up to
 * the final line that is GUILD-DONE alone. Footers and spinner lines are dropped.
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

/** How many first-run welcome pages agy has shown: `[Next]` pages whose footer says `enter Confirm` (FACTS [PR]). */
function welcomePages(stripped: string): number {
  return stripped.includes("enter Confirm") ? stripped.split("[Next]").length - 1 : 0;
}

/** One Cloud Worker's way through agy's data-sharing consent page (FACTS [PR]; opted out). */
class ConsentOptOut {
  private seenAt = -1;
  private spaces = 0;
  private lastSpaceAt = 0;
  private stage: "untick" | "previous" | "done" | "confirmed" = "untick";

  answer(raw: string, strippedWindow: string, write: (keys: string) => void): void {
    const keys = this.step(raw, strippedWindow, Date.now());
    if (keys !== "") write(keys);
  }

  private step(raw: string, strippedWindow: string, now: number): string {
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

/** How long to wait after Esc before closing the client: 3 s, or GUILD_CLOUD_ESC_MS (tests only). */
function escWaitMs(): number {
  const ms = Number(process.env.GUILD_CLOUD_ESC_MS);
  return Number.isFinite(ms) && ms >= 0 && process.env.GUILD_CLOUD_ESC_MS !== undefined ? ms : 3000;
}

/** Press Esc in the agy client, wait, then stop it (its process group). */
export async function cancelThenStop(proc: { write: (text: string) => void; stop: () => Promise<void> }): Promise<void> {
  proc.write(ESC);
  await new Promise((done) => setTimeout(done, escWaitMs()));
  await proc.stop();
}

/** Terminal driver that buffers PTY output, answers agy's interactive startup prompts, and detects GUILD-DONE. */
export function createScreenDriver(write: (keys: string) => void, onDone: () => void) {
  let rawOutput = "";
  let colorAnswered = false;
  let trustAnswered = false;
  let welcomeAnswered = 0;
  let promptDoneOffset: number | undefined;
  let doneDetected = false;
  const consent = new ConsentOptOut();

  const recentWindow = () => stripAnsi(rawOutput.slice(-MATCH_WINDOW * 2)).slice(-MATCH_WINDOW);

  return {
    feed(chunk: string): void {
      rawOutput += chunk;
      const strippedWindow = recentWindow();
      if (!colorAnswered && COLOR_QUERY_REGEX.test(chunk)) {
        colorAnswered = true;
        write("\x1b]11;rgb:0000/0000/0000\x1b\\");
      }
      const pages = Math.min(welcomePages(strippedWindow), MAX_WELCOME_ANSWERS);
      for (; welcomeAnswered < pages; welcomeAnswered++) write("\r");
      consent.answer(rawOutput, strippedWindow, write);
      if (!trustAnswered && strippedWindow.includes("Do you trust the contents of this project?")) {
        trustAnswered = true;
        write("\r");
      }
      if (!doneDetected) {
        if (promptDoneOffset === undefined) {
          const idx = rawOutput.indexOf("GUILD-DONE");
          if (idx !== -1) promptDoneOffset = idx;
        }
        if (promptDoneOffset !== undefined) {
          const past = rawOutput.length - promptDoneOffset > MATCH_WINDOW
            ? strippedWindow
            : strippedWindow.slice(strippedWindow.indexOf("GUILD-DONE") + "GUILD-DONE".length);
          const cleaned = past.replace(/^[ \t]*(?:└ Tip:[^\r\n]*|>|─+)[ \t]*[\r\n]*/gm, "");
          if (/(?:^|[\r\n])[ \t]*GUILD(?:[ \t]*[\r\n]+[ \t]*)?-DONE[ \t]*(?:[\r\n]|$)/.test(cleaned)) {
            doneDetected = true;
            onDone();
          }
        }
      }
    },
    tickConsent(): void {
      consent.answer(rawOutput, recentWindow(), write);
    },
    stripped(): string {
      return stripAnsi(rawOutput);
    },
    hasDone(): boolean {
      return doneDetected;
    },
  };
}
