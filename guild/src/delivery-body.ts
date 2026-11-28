/**
 * The PR body (day-4 ticket 10), filled into a fixed template whose sections come in this order: Summary, Evidence, Merge Danger,
 * Acceptance criteria, Reviewer suggestions, Local Evidence (the shape of Matt's `pr` skill). Text a Worker wrote (the Builder's PR
 * summary, the Reviewer's findings) enters only through `slot`: absolute paths stripped, every line quoted and every character that
 * could make a heading, a link, an image, an HTML tag, a code fence or a mention escaped, so it can never become structure, a command, a mention, an auto-link or an issue-closing reference.
 */
import { HOME_ROOT } from "./home-root.ts";
import type { Pairs } from "./delivery-pairs.ts";
import type { Door, MergeDanger } from "./review-output.ts";

/** The most characters one Worker slot keeps. */
const SLOT_LIMIT = 4000;

/** An absolute path of two or more parts (`/home/x/y`), not part of a longer word or relative path. */
const ABSOLUTE_PATH = /(?<![\w.~:/-])\/(?:[\w.@+=,-]+\/)+[\w.@+=,-]*/g;

/** A GitHub closing keyword followed by an issue reference or an issue link: it would close that issue when the PR merges. */
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?=[\s:]+(?:[\w.-]+\/[\w.-]+)?#|[\s:]+https?:\/\/)/gi;

/** Whether a commit message would act on GitHub: a closing keyword before a reference or link, `#<digit>`, `GH-<digit>` or an @mention. */
export function githubActions(message: string): boolean {
  return /#\d|\bGH-\d|(?:^|[^\w])@\w/i.test(message) || new RegExp(CLOSING.source, "i").test(message);
}

/** A fence line: three or more backticks or tildes at the start of a line. */
const FENCE = /^\s*(`{3,}|~{3,})/;

/** One line of Worker prose with markdown structure escaped, so it never becomes a heading, link, image, tag, mention or issue reference. */
function escapeLine(line: string): string {
  return line
    .replace(/[\\<>[\]`]/g, (c) => `\\${c}`)
    .replace(/@/g, "@\u200b")
    .replace(/#(?=\d)/g, "#\u200b")
    .replace(/\bGH-(?=\d)/gi, (gh) => `${gh.slice(0, 2)}\u200b-`)
    .replace(/^(\s*)([#=~-]|\d+[.)]|\*|\+)/, "$1\\$2");
}

/** Whether a code block is a diff (a hunk header, file headers, or most lines starting with + or -): Guild, never the Worker, then marks it `diff` so GitHub colours removed lines red and added lines green. */
function looksLikeDiff(code: string[]): boolean {
  if (code.some((l) => l.startsWith("@@")) || (code.some((l) => l.startsWith("--- ")) && code.some((l) => l.startsWith("+++ ")))) return true;
  const marked = code.filter((l) => /^[+-]/.test(l)).length;
  return marked > 0 && marked * 2 >= code.filter((l) => l.trim() !== "").length;
}

/**
 * Worker lines with each fenced block kept as code (GitHub renders no link, mention, issue reference or heading inside one) and
 * the rest escaped. A block's fence is one backtick longer than any backtick run inside it (at least three), and its info
 * string is dropped, so the Worker's own backticks can never close it early; an unclosed block runs to the end.
 */
function withCodeBlocks(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i])?.[1][0];
    if (open === undefined) {
      out.push(escapeLine(lines[i]));
      continue;
    }
    const code: string[] = [];
    let j = i + 1;
    while (j < lines.length && FENCE.exec(lines[j])?.[1][0] !== open) code.push(lines[j++]);
    const longest = Math.max(2, ...code.map((l) => Math.max(0, ...(l.match(/`+/g) ?? []).map((run) => run.length))));
    const fence = "`".repeat(longest + 1);
    out.push(`${fence}${looksLikeDiff(code) ? "diff" : ""}`, ...code, fence);
    i = j;
  }
  return out;
}

/** Worker text made safe for the body: paths stripped (the Home's and any `extra` folder too), then quoted line by line, fenced blocks kept as code and the rest with markdown structure escaped (`code` false: no blocks, for one-line text). */
export function slot(text: string, extra: string[] = [], code = true): string {
  let clean = [...text.replace(/\r/g, "")].filter((c) => c === "\n" || c === "\t" || (c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)).join("");
  for (const folder of [HOME_ROOT, ...extra]) if (folder.length > 1) clean = clean.split(folder).join("(path removed)");
  clean = clean.replace(CLOSING, (word) => `${word[0]}\u200b${word.slice(1)}`).replace(/file:\/\/\S*/gi, "(path removed)").replace(ABSOLUTE_PATH, "(path removed)");
  if (clean.length > SLOT_LIMIT) clean = `${clean.slice(0, SLOT_LIMIT)} ... (cut)`;
  const lines = code ? withCodeBlocks(clean.split("\n")) : clean.split("\n").map(escapeLine);
  return lines.map((line) => `> ${line}`.trimEnd()).join("\n");
}

/** One-line Worker text (a title, a criterion), escaped like a slot but kept on one line, without the quote mark. */
export function inline(text: string, extra: string[] = []): string {
  return slot(text.replace(/\s+/g, " ").trim(), extra, false).replace(/^> ?/, "").replace(/\n> ?/g, " ");
}

/** What the body is built from. */
export type BodyInput = {
  ticket: string;
  attempt: number;
  /** The Ticket's title and its "What to fix" lines: the plain "why and what" the Summary opens with. */
  about: { title: string; what: string };
  prSummary: string;
  /** The number of the Ticket's Issue (delivery-issue.ts), which the PR closes; undefined when it has none. */
  issue?: number;
  redOnBase: boolean;
  seamTests: string[];
  verifierExit: number | undefined;
  /** Screenshot name and link, one each; `more` is how many were left out. */
  screenshots: Array<{ name: string; url: string }>;
  moreScreenshots: number;
  /** False for a Ticket that is not `visual: yes`: its screenshots are not uploaded at all. */
  screenshotsOn: boolean;
  /** The before and after pairs (delivery-pairs.ts) when the Attempt has a before.json; the Evidence table is then built from them instead of `screenshots`. */
  pairs?: Pairs;
  door: Door;
  mergeDanger: MergeDanger | undefined;
  criteria: string[];
  moreCriteria: number;
  suggestions: string[];
  /** Folders to strip from Worker text besides the Home (the Ticket's copy, the Master's copy). */
  strip: string[];
};

/** The Evidence table: one row per journey, its before screenshot ("new" when the base made none) beside its after one, and a line for a base run that did not run. */
function pairLines(p: Pairs, strip: string[], more: number): string[] {
  const cell = (text: string) => inline(text, strip).replace(/\|/g, "\\|");
  const rows = p.rows.map((r) => `| ${cell(r.journey)} | ${r.before === undefined ? "new" : `[${r.before.name}](${r.before.url})`} | [${r.after.name}](${r.after.url}) |`);
  const note = p.baseRun === "ran" ? [] : [`- The before run did not run (${inline(p.baseRun, strip)}); every journey shows new.`];
  const left = more > 0 ? [`- and ${more} more in the local Evidence`] : [];
  return ["- **Screenshots:** before and after for each journey (before: the base commit's run).", "", "| Journey | Before | After |", "| --- | --- | --- |", ...rows, "", ...note, ...left];
}

/** The Evidence section's lines: red-on-base before and after, the screenshots, the Verifier result. */
function evidenceLines(i: BodyInput): string[] {
  const red = i.redOnBase
    ? [`- **Red on base:** before, the Seam tests fail on the base; after, they pass on the branch (${i.seamTests.length} ${i.seamTests.length === 1 ? "test" : "tests"}).`]
    : ["- **Red on base:** not asked for by this Ticket."];
  const shots =
    !i.screenshotsOn
      ? ["- **Screenshots:** off for this Ticket (it is not `visual: yes`)."]
      : i.pairs !== undefined && i.pairs.rows.length > 0
      ? pairLines(i.pairs, i.strip, i.moreScreenshots)
      : i.screenshots.length === 0
      ? ["- **Screenshots:** none."]
      : ["- **Screenshots:**", ...i.screenshots.map((s) => `  - [${s.name.replace(/[[\]\\]/g, "_")}](${s.url})`), ...(i.moreScreenshots > 0 ? [`  - and ${i.moreScreenshots} more in the local Evidence`] : [])];
  const verifier = i.verifierExit === 0 ? "passed (exit 0)" : `exit ${i.verifierExit ?? "unknown"}`;
  return [...red, ...shots, `- **Verifier:** ${verifier}.`];
}

/** The Merge Danger section's lines. */
function dangerLines(i: BodyInput): string[] {
  const d = i.mergeDanger;
  if (d === undefined) return [`- **Door:** ${i.door}`, "- The Reviewer gave no Merge Danger."];
  return [`- **Door:** ${i.door}`, `- **Blast radius:** ${inline(d.blastRadius, i.strip)}`, `- **Could break:** ${inline(d.couldBreak, i.strip)}`, `- **Safe because:** ${inline(d.safeBecause, i.strip)}`];
}

/** The whole body, sections in the fixed order. */
export function prBody(i: BodyInput): string {
  const criteria = i.criteria.length === 0 ? ["The Ticket lists no acceptance criteria."] : ["The Gate (Seam tests, red-on-base, `./verify`) and the Reviewer passed this Ticket as a whole; its criteria are not judged one by one.", "", ...i.criteria.map((c) => `- ${inline(c, i.strip)}`), ...(i.moreCriteria > 0 ? [`- and ${i.moreCriteria} more in the Ticket`] : [])];
  const suggestions = i.suggestions.length === 0 ? ["None."] : i.suggestions.map((s) => `- ${inline(s, i.strip)}`);
  return [
    "## Summary",
    "",
    `**${inline(i.about.title, i.strip).replace(/[.!?]$/, "")}.**${i.about.what === "" ? "" : ` ${inline(i.about.what, i.strip)}`}`,
    "",
    i.prSummary.trim() === "" ? "The Builder wrote no PR summary." : slot(i.prSummary, i.strip),
    "",
    ...(i.issue === undefined ? [] : [`Closes #${i.issue}.`, ""]),
    "## Evidence",
    "",
    ...evidenceLines(i),
    "",
    "## Merge Danger",
    "",
    ...dangerLines(i),
    "",
    "## Acceptance criteria",
    "",
    ...criteria,
    "",
    "## Reviewer suggestions",
    "",
    ...suggestions,
    "",
    "## Local Evidence",
    "",
    `evidence/${i.ticket}/attempt-${i.attempt} in the Home (not published).`,
    "",
  ].join("\n");
}
