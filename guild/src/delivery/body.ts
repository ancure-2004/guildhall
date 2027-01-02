/**
 * The PR body and title (day-4 ticket 10; Phase 1.4 #231): a learning-friendly top half (natural prose, bullets, bold,
 * and preserved mermaid/diff code blocks without grey blockquotes) followed by conditional bottom sections (Surfaces, Verification
 * with inline `![name](url)` screenshots and optional Not tested, Caught & Fixed when retried, Merge Danger & Undo, Acceptance
 * criteria, Reviewer suggestions, Local Evidence). Also builds the unified Cloud Gate + local Independent Reviewer Evidence Pack
 * and the `must-fix` comment body (Step 3.2, Spec 0011). Worker text is sanitized to strip absolute paths and neutralize HTML,
 * mentions, issue references, and forged headings/links/images.
 */
import { readFileSync } from "node:fs";
import { HOME_ROOT } from "../config/home-root.ts";
import type { CloudGateReport } from "../gate/gate.ts";
import { plainTitle } from "../tickets/issue-body.ts";
import type { Door, MergeDanger } from "../review/review-output.ts";
import type { Pairs } from "./evidence.ts";

/** The most characters one Worker slot keeps. */
const SLOT_LIMIT = 4000;

/** The most acceptance criteria listed in the body. */
const MAX_CRITERIA = 30;

/** An absolute path of two or more parts (`/home/x/y`), not part of a longer word or relative path. */
const ABSOLUTE_PATH = /(?<![\w.~:/-])\/(?:[\w.@+=,-]+\/)+[\w.@+=,-]*/g;

/** A GitHub closing keyword followed by an issue reference or an issue link: it would close that issue when the PR merges. */
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?=[\s:]+(?:[\w.-]+\/[\w.-]+)?#|[\s:]+https?:\/\/)/gi;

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

/** Sanitize one line of learning-friendly Worker prose: keeps bullets, bold, and inline code intact while neutralizing HTML, mentions, issue refs, forged headings, and Worker links/images. */
function sanitizeProseLine(line: string): string {
  return line
    .replace(/[<>]/g, (c) => `\\${c}`)
    .replace(/(!?)\[([^\]]*)\]\(([^)]*)\)/g, (_m, bang: string, alt: string, url: string) => `${bang}\\[${alt}\\]\\(${url}\\)`)
    .replace(/@/g, "@\u200b")
    .replace(/#(?=\d)/g, "#\u200b")
    .replace(/\bGH-(?=\d)/gi, (gh) => `${gh.slice(0, 2)}\u200b-`)
    .replace(/^(\s*)(#{1,6})(\s+)/, "$1\\$2$3");
}

/** Whether a code block is a diff (a hunk header, file headers, or most lines starting with + or -). */
function looksLikeDiff(code: string[]): boolean {
  if (code.some((l) => l.startsWith("@@")) || (code.some((l) => l.startsWith("--- ")) && code.some((l) => l.startsWith("+++ ")))) return true;
  const marked = code.filter((l) => /^[+-]/.test(l)).length;
  return marked > 0 && marked * 2 >= code.filter((l) => l.trim() !== "").length;
}

/** Worker lines with each fenced block kept as code (preserving mermaid/diff/lang tags) and prose kept unquoted. */
function withCodeBlocks(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const openMatch = FENCE.exec(lines[i]);
    const open = openMatch?.[1][0];
    if (open === undefined) {
      out.push(sanitizeProseLine(lines[i]));
      continue;
    }
    const lang = lines[i].slice(openMatch![0].length).trim().split(/\s+/)[0] ?? "";
    const code: string[] = [];
    let j = i + 1;
    while (j < lines.length && FENCE.exec(lines[j])?.[1][0] !== open) code.push(lines[j++]);
    const longest = Math.max(2, ...code.map((l) => Math.max(0, ...(l.match(/`+/g) ?? []).map((run) => run.length))));
    const fence = "`".repeat(longest + 1);
    const info = lang === "mermaid" || lang === "diff" ? lang : looksLikeDiff(code) ? "diff" : lang;
    out.push(`${fence}${info}`, ...code, fence);
    i = j;
  }
  return out;
}

/** Worker text made safe for the body: paths stripped; clean markdown kept when `code` is true, escaped single-line when false. */
function slot(text: string, extra: string[] = [], code = true): string {
  let clean = [...text.replace(/\r/g, "")].filter((c) => c === "\n" || c === "\t" || (c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)).join("");
  for (const folder of [HOME_ROOT, ...extra]) if (folder.length > 1) clean = clean.split(folder).join("(path removed)");
  clean = clean.replace(CLOSING, (word) => `${word[0]}\u200b${word.slice(1)}`).replace(/file:\/\/\S*/gi, "(path removed)").replace(ABSOLUTE_PATH, "(path removed)");
  if (clean.length > SLOT_LIMIT) clean = `${clean.slice(0, SLOT_LIMIT)} ... (cut)`;
  const lines = code ? withCodeBlocks(clean.split("\n")) : clean.split("\n").map(escapeLine);
  return lines.map((line) => line.trimEnd()).join("\n");
}

/** One-line Worker text (a title, a criterion), escaped like a slot but kept on one line, without the quote mark. */
function inline(text: string, extra: string[] = []): string {
  return slot(text.replace(/\s+/g, " ").trim(), extra, false).replace(/^> ?/, "").replace(/\n> ?/g, " ");
}

/** One-line prose keeping inline code and bold intact while stripping paths and neutralizing HTML, mentions, issue refs, and links. */
function inlineProse(text: string, extra: string[] = []): string {
  let clean = [...text.replace(/\s+/g, " ").trim()].filter((c) => c === "\t" || (c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)).join("");
  for (const folder of [HOME_ROOT, ...extra]) if (folder.length > 1) clean = clean.split(folder).join("(path removed)");
  clean = clean.replace(CLOSING, (word) => `${word[0]}\u200b${word.slice(1)}`).replace(/file:\/\/\S*/gi, "(path removed)").replace(ABSOLUTE_PATH, "(path removed)");
  if (clean.length > SLOT_LIMIT) clean = `${clean.slice(0, SLOT_LIMIT)} ... (cut)`;
  return sanitizeProseLine(clean).trim();
}

/** The `- [ ]` and `- [x]` lines of the Ticket file's text, after its front matter. */
function criteriaOf(ticketFile: string): string[] {
  const text = readFileSync(ticketFile, "utf8").split("\n");
  const end = text.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  return text.slice(end + 1).map((l) => /^\s*- \[[ xX]\] (.+)$/.exec(l)?.[1]).filter((c): c is string => c !== undefined);
}

/** The Ticket's own "What to fix" / "What to build" paragraph, up to three sentences. */
function whatOf(ticketFile: string): string {
  const lines = readFileSync(ticketFile, "utf8").split("\n");
  const start = lines.findIndex((l) => /^\*\*What to (fix|build):\*\*/i.test(l));
  if (start < 0) return "";
  const end = lines.findIndex((l, i) => i > start && l.trim() === "");
  const text = lines.slice(start, end < 0 ? undefined : end).join(" ").replace(/^\*\*What to (fix|build):\*\*\s*/i, "").trim();
  const three = text.split(/(?<=[.!?])\s+/).slice(0, 3).join(" ");
  return three.charAt(0).toUpperCase() + three.slice(1);
}

/** The PR title: the Ticket's plain heading (no id), then the Issue number when the Ticket has an Issue, capped at 200 characters. */
export function titleOf(ticket: string, heading: string, issue: number | undefined): string {
  const plain = plainTitle(heading, ticket);
  return (issue === undefined ? plain : `${plain} (#${issue})`).slice(0, 200);
}

/** The Ticket's id and heading, as the PR body's Summary names it. */
function summaryTitleOf(ticket: string, heading: string): string {
  const one = heading.replace(/\s+/g, " ").trim();
  return (one.startsWith(ticket) ? one : `${ticket}: ${one}`).slice(0, 200);
}

/** What the body is built from. */
export type BodyInput = {
  ticket: string;
  ticketFile: string;
  heading: string;
  attempt: number;
  prSummary: string;
  issue?: number;
  redOnBase: boolean;
  seamTests: string[];
  verifierExit: number | undefined;
  screenshots: Array<{ name: string; url: string }>;
  moreScreenshots: number;
  screenshotsOn: boolean;
  pairs?: Pairs;
  door: Door;
  mergeDanger: MergeDanger | undefined;
  suggestions: string[];
  strip: string[];
  cloudGate?: CloudGateReport;
  surfaces?: { touched?: string[]; untouched?: string[] };
  notTested?: string[];
  caughtAndFixed?: string[];
  undo?: string;
};

/** The Evidence table: one row per journey, its inline before screenshot ("new" when the base made none) beside its after one. */
function pairLines(p: Pairs, strip: string[], more: number): string[] {
  const cell = (text: string) => inline(text, strip).replace(/\|/g, "\\|");
  const rows = p.rows.map((r) => `| ${cell(r.journey)} | ${r.before === undefined ? "new" : `![${r.before.name}](${r.before.url})`} | ![${r.after.name}](${r.after.url}) |`);
  const note = p.baseRun === "ran" ? [] : [`- The before run did not run (${inline(p.baseRun, strip)}); every journey shows new.`];
  const left = more > 0 ? [`- and ${more} more in the local Evidence`] : [];
  return ["- **Screenshots:** before and after for each journey (before: the base commit's run).", "", "| Journey | Before | After |", "| --- | --- | --- |", ...rows, "", ...note, ...left];
}

/** The Verification section's lines: red-on-base, inline screenshots (omitted when off), Cloud Gate, Verifier, and Not tested. */
function evidenceLines(i: BodyInput): string[] {
  const red = i.redOnBase
    ? [`- **Red on base:** before, the Seam tests fail on the base; after, they pass on the branch (${i.seamTests.length} ${i.seamTests.length === 1 ? "test" : "tests"}).`]
    : [];
  const shots =
    !i.screenshotsOn
      ? []
      : i.pairs !== undefined && i.pairs.rows.length > 0
      ? pairLines(i.pairs, i.strip, i.moreScreenshots)
      : i.screenshots.length === 0
      ? ["- **Screenshots:** none."]
      : ["- **Screenshots:**", ...i.screenshots.map((s) => `  - ![${s.name.replace(/[[\]\\]/g, "_")}](${s.url})`), ...(i.moreScreenshots > 0 ? [`  - and ${i.moreScreenshots} more in the local Evidence`] : [])];
  const verifier = i.verifierExit === 0 ? "passed (exit 0)" : i.verifierExit === undefined ? "pending GitHub CI" : `exit ${i.verifierExit}`;
  const cloud =
    i.cloudGate === undefined
      ? []
      : [`- **Cloud Gate:** ${i.cloudGate.status.toUpperCase()} (exit ${i.cloudGate.exitCode}, \`${inline(i.cloudGate.verifyCmd, i.strip)}\`, ${i.cloudGate.durationMs}ms).`];
  const notTested =
    i.notTested === undefined || i.notTested.length === 0
      ? []
      : [`- **Not tested:** ${i.notTested.map((n) => inline(n, i.strip)).join("; ")}`];
  return [...red, ...shots, ...cloud, `- **Verifier:** ${verifier}.`, ...notTested];
}

/** The Merge Danger & Undo section's lines. */
function dangerLines(i: BodyInput): string[] {
  const d = i.mergeDanger;
  const undo =
    i.undo !== undefined
      ? `- **Undo:** ${inlineProse(i.undo, i.strip)}`
      : i.door === "two-way"
      ? "- **Undo:** Revert this PR (`git revert <merge-sha>`)."
      : "- **Undo:** Requires explicit rollback steps; see Merge Danger above.";
  if (d === undefined) return [`- **Door:** ${i.door}`, "- The Reviewer gave no Merge Danger.", undo];
  return [`- **Door:** ${i.door}`, `- **Blast radius:** ${inline(d.blastRadius, i.strip)}`, `- **Could break:** ${inline(d.couldBreak, i.strip)}`, `- **Safe because:** ${inline(d.safeBecause, i.strip)}`, undo];
}

/** The whole PR body: learning-friendly top half plus conditional bottom sections (empty ones omitted). */
export function prBody(i: BodyInput): string {
  const allCriteria = criteriaOf(i.ticketFile);
  const shownCriteria = allCriteria.slice(0, MAX_CRITERIA);
  const moreCriteria = Math.max(0, allCriteria.length - MAX_CRITERIA);
  const what = whatOf(i.ticketFile);

  const sections: string[] = [
    "## Summary",
    "",
    `**${inline(summaryTitleOf(i.ticket, i.heading), i.strip).replace(/[.!?]$/, "")}.**${what === "" ? "" : ` ${inline(what, i.strip)}`}`,
    "",
    i.prSummary.trim() === "" ? "The Builder wrote no PR summary." : slot(i.prSummary, i.strip),
    "",
    ...(i.issue === undefined ? [] : [`Closes #${i.issue}.`, ""]),
  ];

  const touched = i.surfaces?.touched ?? [];
  const untouched = i.surfaces?.untouched ?? [];
  if (touched.length > 0 || untouched.length > 0) {
    sections.push("## Surfaces", "");
    if (touched.length > 0) sections.push(`- **Touched:** ${touched.map((p) => `\`${inline(p, i.strip)}\``).join(", ")}`);
    if (untouched.length > 0) sections.push(`- **Untouched:** ${untouched.map((p) => `\`${inline(p, i.strip)}\``).join(", ")}`);
    sections.push("");
  }

  sections.push("## Verification", "", ...evidenceLines(i), "");

  if ((i.caughtAndFixed !== undefined && i.caughtAndFixed.length > 0) || i.attempt > 1) {
    sections.push("## Caught & Fixed", "");
    if (i.caughtAndFixed !== undefined && i.caughtAndFixed.length > 0) {
      sections.push(...i.caughtAndFixed.map((c) => `- ${inline(c, i.strip)}`));
    } else {
      sections.push(`- Resolved after ${i.attempt} attempts.`);
    }
    sections.push("");
  }

  sections.push("## Merge Danger & Undo", "", ...dangerLines(i), "");

  if (shownCriteria.length > 0) {
    sections.push(
      "## Acceptance criteria",
      "",
      "The Gate (Seam tests, red-on-base, `./verify`) and the Reviewer passed this Ticket as a whole; its criteria are not judged one by one.",
      "",
      ...shownCriteria.map((c) => `- ${inlineProse(c, i.strip)}`),
      ...(moreCriteria > 0 ? [`- and ${moreCriteria} more in the Ticket`] : []),
      "",
    );
  }

  if (i.suggestions.length > 0) {
    sections.push("## Reviewer suggestions", "", ...i.suggestions.map((s) => `- ${inline(s, i.strip)}`), "");
  }

  sections.push("## Local Evidence", "", `evidence/${i.ticket}/attempt-${i.attempt} in the Home (not published).`, "");
  return sections.join("\n");
}

/** Inputs for the unified PR Evidence Pack posted after Cloud Gate pass and Reviewer approval (Step 3.2, Spec 0011). */
export type CloudEvidencePackInput = {
  ticket: string;
  report: CloudGateReport;
  reviewerModel: string;
  door: Door;
  mergeDanger: MergeDanger | undefined;
  suggestions: string[];
  screenshotUrls?: Array<{ name: string; url: string }>;
  strip?: string[];
};

/** Unified PR Evidence Pack combining a passing Cloud Gate report and local Independent Reviewer approval. */
export function cloudEvidencePackBody(input: CloudEvidencePackInput): string {
  if (input.report.exitCode !== 0) {
    throw new Error(`Cannot build an approved Evidence Pack for a non-passing Cloud Gate report (exit ${input.report.exitCode}).`);
  }
  const strip = input.strip ?? [];
  const commitSuffix = input.report.commit ? `, commit \`${inline(input.report.commit, strip)}\`` : "";
  const shots =
    input.screenshotUrls !== undefined && input.screenshotUrls.length > 0
      ? ["- **Screenshots:**", ...input.screenshotUrls.map((s) => `  - ![${inline(s.name, strip).replace(/[[\]\\]/g, "_")}](${s.url})`)]
      : input.report.screenshots.length > 0
      ? ["- **Screenshots:**", ...input.report.screenshots.map((s) => `  - \`${inline(s, strip)}\``)]
      : ["- **Screenshots:** none."];
  const suggestions = input.suggestions.length === 0 ? ["None."] : input.suggestions.map((s) => `- ${inline(s, strip)}`);
  const danger = dangerLines({
    ticket: input.ticket,
    ticketFile: "",
    heading: "",
    attempt: 0,
    prSummary: "",
    redOnBase: false,
    seamTests: [],
    verifierExit: undefined,
    screenshots: [],
    moreScreenshots: 0,
    screenshotsOn: false,
    door: input.door,
    mergeDanger: input.mergeDanger,
    suggestions: input.suggestions,
    strip,
  });
  return [
    "## Guildhall Evidence Pack",
    "",
    `- **Ticket:** \`${inline(input.ticket, strip)}\``,
    `- **Cloud Gate:** PASSED (exit 0, \`${inline(input.report.verifyCmd, strip)}\`, ${input.report.durationMs}ms${commitSuffix})`,
    `- **Independent Reviewer:** APPROVED (\`${inline(input.reviewerModel, strip)}\`)`,
    ...shots,
    "",
    "## Merge Danger",
    "",
    ...danger,
    "",
    "## Reviewer suggestions",
    "",
    ...suggestions,
    "",
  ].join("\n");
}

/** PR comment body for Reviewer must-fix findings when rejecting after a passing Cloud Gate report. */
export function formatMustFixComment(findings: string[], opts?: { ticket?: string; round?: number; strip?: string[] }): string {
  const strip = opts?.strip ?? [];
  const headingParts = ["Reviewer Must-Fix"];
  if (opts?.ticket) headingParts.push(`(${inline(opts.ticket, strip)}${opts.round !== undefined ? `, round ${opts.round}` : ""})`);
  else if (opts?.round !== undefined) headingParts.push(`(round ${opts.round})`);
  const lines = findings.map((f) => `- ${inline(f, strip)}`);
  return [
    `## ${headingParts.join(" ")}`,
    "",
    "The local Independent Reviewer requested these changes after Cloud Gate mechanical checks passed:",
    "",
    ...lines,
    "",
  ].join("\n");
}
