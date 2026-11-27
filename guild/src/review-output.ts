/** How hard it is to undo a change: the Ticket's door. */
export type Door = "one-way" | "two-way";

/** The Reviewer's MERGE DANGER section. */
export type MergeDanger = { door: Door; blastRadius: string; couldBreak: string; safeBecause: string };

/** One readable review: its must-fix and suggestion items, the Merge Danger and the check ideas. */
export type Review = { mustFix: string[]; suggestions: string[]; mergeDanger: MergeDanger; checkIdeas: string[] };

/** The template a Reviewer fills in and ends its final message with (ticket 18): the Runner saves it as `template.md` in the review folder, and the Adapter's prompt carries it. */
export const REVIEW_TEMPLATE = [
  "MUST-FIX",
  "- [spec|standards] <file>:<line> | <problem> | <fix>   (or: - none)",
  "SUGGESTIONS",
  "- [spec|standards] <file>:<line> | <suggestion>   (or: - none)",
  "MERGE DANGER",
  "door: <one-way|two-way, never less strict than the Ticket's>",
  "blast radius: <one word>",
  "could break: <one line>",
  "safe because: <the one fact the change is safe because of>",
  "CHECK IDEAS",
  "- <a mistake here that a Check could catch>   (or: - none)",
  "",
].join("\n");

/** The four headings of a review, in order, as patterns (matched whole-line, any case). */
const SECTIONS = ["MUST[- ]FIX", "SUGGESTIONS", "MERGE DANGER", "CHECK IDEAS"] as const;
const FENCE_LINE = /^\s*(`{3,}|~{3,})(.*)$/;
const FENCE = /^\s*(```|~~~)/;
const ITEM = /^(?:[-*+]|\d+[.)])\s+(.*)$/;
const INDENTED = /^\s+\S/;
const NONE = /^none\.?$/i;
const FOUND_HEADING = /^[#*\s]*FOUND \(not fixed\)[*\s:]*$/;
const PR_HEADING = /^[#*\s]*PR summary[*\s:]*$/i;

/** Why a log holds no readable review when it holds more than one. */
const SEVERAL = "more than one review in its output";

/** Why a log holds no readable review otherwise. */
const UNREADABLE = "its output was not readable";

/** Whether a line is the heading `name` (a pattern) alone: any case, leading `#`, `*`, backtick or `_`, a trailing `:`. */
function isHeading(line: string, name: string): boolean {
  return new RegExp(`^[#*\\s\`_]*${name}[*\\s\`_:]*$`, "i").test(line);
}

/** The lines of a log, without line ends. */
const linesOf = (log: string): string[] => log.split("\n").map((l) => l.replace(/\r$/, ""));

/**
 * The lines outside code fences (``` or ~~~, closed by a line of the same character at least as long; a fence never closed runs to the
 * end). Everything inside a fence is dropped, so a review quoted from the diff or the PR summary is never read as the Reviewer's.
 */
function outsideFences(lines: string[]): string[] {
  const kept: string[] = [];
  let open: string | undefined;
  for (const line of lines) {
    const m = FENCE_LINE.exec(line);
    if (open === undefined) {
      if (m) open = m[1];
      else kept.push(line);
    } else if (m && m[1][0] === open[0] && m[1].length >= open.length && m[2].trim() === "") {
      open = undefined;
    }
  }
  return kept;
}

/**
 * The items of a list section, or undefined when it holds none (or `- none` beside others): `- `, `* `, `+ ` and `1.` / `1)` lines, an
 * indented line straight under an item continuing it. Prose before the first item and after a list is skipped.
 */
function items(lines: string[]): string[] | undefined {
  const found: string[][] = [];
  let open = false;
  for (const line of lines) {
    const item = ITEM.exec(line);
    if (item) {
      found.push([item[1].trim()]);
      open = true;
    } else if (open && INDENTED.test(line)) {
      found[found.length - 1].push(line.trim());
    } else {
      open = false;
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

/** The line index of each section heading in order within `lines` (the first MUST-FIX heading is at 0), or undefined when one is missing or out of order. */
function sectionStarts(lines: string[]): number[] | undefined {
  const starts = [0];
  for (const name of SECTIONS.slice(1)) {
    const next = lines.findIndex((line, i) => i > starts[starts.length - 1] && isHeading(line, name));
    if (next === -1) return undefined;
    starts.push(next);
  }
  return starts;
}

/** Whether a segment (a MUST-FIX heading up to the next one) holds the SUGGESTIONS and MERGE DANGER headings in order: a complete review block. */
function complete(segment: string[]): boolean {
  const suggestions = segment.findIndex((l) => isHeading(l, SECTIONS[1]));
  return suggestions !== -1 && segment.findIndex((l, i) => i > suggestions && isHeading(l, SECTIONS[2])) !== -1;
}

/**
 * The Reviewer's review in a Worker's worker.log (day-4 ticket 09; the format is roles/reviewer.md), or the reason it is unreadable.
 * Only lines outside code fences are looked at. The log must hold exactly one complete review block (MUST-FIX through MERGE DANGER): none, or
 * more than one, is unreadable, and none is ever picked. In that block the four headings come in order, any case, with leading `#` or `**` and a
 * trailing colon, and `must fix` also matches. A list section has at least one item (`- `, `* `, `+ `, `1.`, `1)`; an indented line under
 * an item continues it; prose before the first item and after a list is skipped), and `- none` alone means empty (`none` beside other items is
 * unreadable). MERGE DANGER has all four `key: value` lines with a value, and the door is one-way or two-way. Item text is kept as written:
 * nothing is checked inside an item. Unreadable output Blocks the Ticket, it is never guessed at.
 */
export function parseReview(log: string): Review | string {
  const lines = outsideFences(linesOf(log));
  const heads = lines.flatMap((line, i) => (isHeading(line, SECTIONS[0]) ? [i] : []));
  const blocks = heads.map((at, n) => lines.slice(at, heads[n + 1] ?? lines.length)).filter(complete);
  if (blocks.length > 1) return SEVERAL;
  if (blocks.length === 0) return UNREADABLE;
  const block = blocks[0];
  const starts = sectionStarts(block);
  if (starts === undefined) return UNREADABLE;
  const part = (n: number): string[] => block.slice(starts[n] + 1, starts[n + 1] ?? block.length);
  const mustFix = items(part(0));
  const suggestions = items(part(1));
  const danger = mergeDanger(part(2));
  const checkIdeas = items(part(3));
  if (mustFix === undefined || suggestions === undefined || danger === undefined || checkIdeas === undefined) return UNREADABLE;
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
