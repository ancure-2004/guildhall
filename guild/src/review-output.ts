/** How hard it is to undo a change: the Ticket's door. */
export type Door = "one-way" | "two-way";

/** The Reviewer's MERGE DANGER section. */
export type MergeDanger = { door: Door; blastRadius: string; couldBreak: string; safeBecause: string };

/** One readable review: its must-fix and suggestion items, the Merge Danger and the check ideas. */
export type Review = { mustFix: string[]; suggestions: string[]; mergeDanger: MergeDanger; checkIdeas: string[] };

const SECTIONS = ["MUST-FIX", "SUGGESTIONS", "MERGE DANGER", "CHECK IDEAS"] as const;
const FENCE = /^\s*```/;
const ITEM = /^[-*+]\s+(.*)$/;
const INDENTED = /^\s+\S/;
const NONE = /^none\.?$/i;
const FOUND_HEADING = /^[#*\s]*FOUND \(not fixed\)[*\s:]*$/;
const PR_HEADING = /^[#*\s]*PR summary[*\s:]*$/i;

/** Whether a line is the heading `name` alone. */
function isHeading(line: string, name: string): boolean {
  return new RegExp(`^[#*\\s\`_]*${name}[*\\s\`_:]*$`).test(line);
}

/** The lines of a log, without line ends. */
const linesOf = (log: string): string[] => log.split("\n").map((l) => l.replace(/\r$/, ""));

/** The items of a list section, or undefined when it is unreadable; `last` lets prose after a blank line end the list. */
function items(lines: string[], last: boolean): string[] | undefined {
  const found: string[][] = [];
  let blank = false;
  for (const line of lines) {
    if (line.trim() === "") {
      blank = true;
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      found.push([item[1].trim()]);
      blank = false;
    } else if (INDENTED.test(line) && found.length > 0 && !blank) {
      found[found.length - 1].push(line.trim());
    } else if (last && found.length > 0) {
      break;
    } else {
      return undefined;
    }
  }
  const texts = found.map((parts) => parts.join(" ").trim());
  if (texts.length === 0 || texts.some((t) => t === "")) return undefined;
  if (texts.some((t) => NONE.test(t))) return texts.length === 1 ? [] : undefined;
  return texts;
}

/** The value of `key: value` in a MERGE DANGER section, or undefined when the line is missing or its value empty. */
function field(lines: string[], key: string): string | undefined {
  for (const line of lines) {
    const m = new RegExp(`^[-*\\s]*\\*{0,2}${key}\\*{0,2}\\s*:\\s*(.*)$`, "i").exec(line);
    if (m) return m[1].replace(/\*+$/, "").trim() || undefined;
  }
  return undefined;
}

/** The Merge Danger section's four fields, or undefined when one is missing or the door is neither one-way nor two-way. */
function mergeDanger(lines: string[]): MergeDanger | undefined {
  const door = field(lines, "door")?.toLowerCase().replace(/[`.]/g, "");
  const blastRadius = field(lines, "blast radius");
  const couldBreak = field(lines, "could break");
  const safeBecause = field(lines, "safe because");
  if ((door !== "one-way" && door !== "two-way") || blastRadius === undefined || couldBreak === undefined || safeBecause === undefined) return undefined;
  return { door, blastRadius, couldBreak, safeBecause };
}

/**
 * The Reviewer's review in a Worker's worker.log (day-4 ticket 09; the format is roles/reviewer.md), or undefined when it is unreadable.
 * The review must hold, in this order, the headings MUST-FIX, SUGGESTIONS, MERGE DANGER and CHECK IDEAS, each on a line of its own
 * (leading `#`, `*` or a backtick and a trailing `:` allowed); the last MUST-FIX heading in the log starts the review and code fence
 * lines are skipped. A list section has at least one `- ` item (a following indented line continues it), and `- none` alone means
 * empty (`none` next to other items is unreadable). MERGE DANGER has all four `key: value` lines with a value, and the door is
 * one-way or two-way. Item text is kept as written: nothing is checked inside an item. Unreadable output Blocks the Ticket, it is never guessed at.
 */
export function parseReview(log: string): Review | undefined {
  const lines = linesOf(log).filter((l) => !FENCE.test(l));
  let at = -1;
  lines.forEach((line, i) => {
    if (isHeading(line, SECTIONS[0])) at = i;
  });
  if (at === -1) return undefined;
  const starts: number[] = [at];
  for (const name of SECTIONS.slice(1)) {
    const next = lines.findIndex((line, i) => i > starts[starts.length - 1] && isHeading(line, name));
    if (next === -1) return undefined;
    starts.push(next);
  }
  const part = (n: number): string[] => lines.slice(starts[n] + 1, starts[n + 1] ?? lines.length);
  const mustFix = items(part(0), false);
  const suggestions = items(part(1), false);
  const danger = mergeDanger(part(2));
  const checkIdeas = items(part(3), true);
  if (mustFix === undefined || suggestions === undefined || danger === undefined || checkIdeas === undefined) return undefined;
  return { mustFix, suggestions, mergeDanger: danger, checkIdeas };
}

/** The stricter of two doors: one-way when either is; the Reviewer may tighten the Ticket's door, never loosen it. */
export function stricterDoor(ticket: Door, reviewer: Door): Door {
  return ticket === "one-way" || reviewer === "one-way" ? "one-way" : "two-way";
}

/** The Builder's PR summary in its log: the section under the last `PR summary` heading, up to the FOUND section or the next heading (code fences kept whole); "" when there is none. */
export function parsePrSummary(log: string): string {
  const lines = linesOf(log);
  let start = -1;
  lines.forEach((line, i) => {
    if (PR_HEADING.test(line)) start = i;
  });
  if (start === -1) return "";
  const kept: string[] = [];
  let fenced = false;
  for (const line of lines.slice(start + 1)) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && (line.startsWith("#") || FOUND_HEADING.test(line))) break;
    kept.push(line);
  }
  return kept.join("\n").trim();
}
