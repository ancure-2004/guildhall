/**
 * The Ticket's Issue on GitHub (day 6, C1; ADR 0010): the one-way copy of a Ticket, written when `guild ticket add` queues it.
 * Every `gh` call for Issues lives here (lint lets only `delivery/*.ts` call `gh`), and this module alone writes
 * `<state>/runs/<ticket>/issue.json`, the Issue's number and link, which `guild today` shows and delivery closes with `Closes #N`, and the
 * sha256 of the Ticket file it was written from, so the Runner can rewrite an Issue whose Ticket changed since (refreshIssue, C5.2).
 * `closeIssue` closes a Parent Ticket's Issue when all its child Tickets have landed, and `commentIssueMustFix` posts the Reviewer's
 * must-fix findings on a Ticket's Issue when the Reviewer asks for changes. The Gate never reads an Issue.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { errorMessage } from "../config/errors.ts";
import { trustedGitDir } from "../sandbox/git-safe.ts";
import { issueFor, privateProblem } from "../tickets/issue-body.ts";
import { exec, howItEnded } from "../runner/steps.ts";
import { stateDir } from "../config/state.ts";
import { originUrl, repoOf, safeTail } from "./git.ts";

/** How long `gh issue create` or `gh issue edit` may take: 2 minutes. */
const GH_ISSUE_TIMEOUT_MS = 2 * 60 * 1000;

/** How long `gh issue close` may take: 15 seconds (matching `viewPr` in landed.ts). */
const CLOSE_ISSUE_TIMEOUT_MS = 15_000;

type IssueRecord = { number?: unknown; url?: unknown; repo?: unknown; hash?: unknown };

/** The record of a Ticket's Issue. */
function issueFile(ticket: string): string {
  return join(stateDir(), "runs", ticket, "issue.json");
}

/** Read the Ticket's Issue record, or undefined when absent or unreadable. */
function readIssueRecord(ticket: string): IssueRecord | undefined {
  try {
    return JSON.parse(readFileSync(issueFile(ticket), "utf8")) as IssueRecord;
  } catch {
    return undefined;
  }
}

/** Positive whole Issue number from a parsed record, or undefined. */
function issueNumberFrom(record: IssueRecord | undefined): number | undefined {
  const n = record?.number;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
}

/** The sha256 (hex) of a Ticket file's text. */
function fileHash(file: string): string {
  return createHash("sha256").update(readFileSync(file, "utf8")).digest("hex");
}

/** Write the record of the Ticket's Issue. */
function writeRecord(ticket: string, record: { number: number; url: string; hash: string }): void {
  mkdirSync(join(stateDir(), "runs", ticket), { recursive: true });
  writeFileSync(issueFile(ticket), JSON.stringify(record) + "\n");
}

/** The number of the Ticket's Issue, or undefined when it has none (or the record is not a positive whole number). */
export function issueNumber(ticket: string): number | undefined {
  return issueNumberFrom(readIssueRecord(ticket));
}

/** What writing the Issue came to: its number, none because the Project's `origin` is missing or not on GitHub (nor a local stand-in), or why it failed. */
export type IssueResult = { number: number } | { none: true } | { error: string };

/**
 * Write the Ticket's Issue in the repo the Master's copy `projectDir` names as `origin`, with `title` and `body` (already through the
 * private-words check), and record its number, link and the hash of `ticketFile`. The body goes on stdin, so no file is written for it.
 */
export async function createIssue(projectDir: string, ticket: string, issue: { title: string; body: string }, ticketFile: string): Promise<IssueResult> {
  const { title, body } = issue;
  const hash = fileHash(ticketFile);
  const url = originUrl(projectDir);
  if (url === undefined) return { none: true };
  const repo = repoOf(url);
  if (repo === undefined) return { none: true };
  const r = await exec("gh", ["issue", "create", "--repo", repo, "--title", title, "--body-file", "-"], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { input: body, timeoutMs: GH_ISSUE_TIMEOUT_MS });
  if (r.status !== 0 || r.error !== undefined) return { error: `gh issue create failed: ${safeTail(r.output || howItEnded(r))}` };
  const link = r.output.match(/https?:\/\/\S+\/issues\/(\d+)/g)?.pop();
  const number = Number(link?.match(/\/issues\/(\d+)$/)?.[1]);
  if (link === undefined || !Number.isInteger(number) || number <= 0) return { error: "gh issue create printed no Issue link" };
  writeRecord(ticket, { number, url: link, hash });
  return { number };
}

/**
 * Keep the Ticket's Issue in step with its file (C5.2): when `ticketFile` changed since its Issue was written, format the Issue again as
 * `guild ticket add` does, check private words, `gh issue edit` it in the repo the Master's copy `projectDir` names as `origin`, and record
 * the new hash. No Issue, or a record with no hash (written before C5.2), or an unchanged file: nothing. Returns why it failed, or undefined.
 */
export async function refreshIssue(ticket: string, ticketFile: string, projectDir: string): Promise<string | undefined> {
  const record = readIssueRecord(ticket);
  const number = issueNumberFrom(record);
  if (record === undefined || number === undefined || typeof record.hash !== "string" || typeof record.url !== "string") return undefined;
  const hash = fileHash(ticketFile);
  if (hash === record.hash) return undefined;
  let issue: { title: string; body: string };
  try {
    issue = issueFor(ticketFile);
  } catch (e) {
    return errorMessage(e);
  }
  const problem = privateProblem(issue);
  if (problem !== undefined) return problem;
  const origin = originUrl(projectDir);
  const repo = origin === undefined ? undefined : repoOf(origin);
  if (repo === undefined) return "the Project has no GitHub origin to edit the Issue in";
  const r = await exec("gh", ["issue", "edit", String(number), "--repo", repo, "--title", issue.title, "--body-file", "-"], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { input: issue.body, timeoutMs: GH_ISSUE_TIMEOUT_MS });
  if (r.status !== 0 || r.error !== undefined) return `gh issue edit failed: ${safeTail(r.output || howItEnded(r))}`;
  writeRecord(ticket, { number, url: record.url, hash });
  return undefined;
}

/** Link the Issue `child` as a sub-issue of the Issue `parent` in the repo the Master's copy `projectDir` names as `origin`. Returns why it failed, or undefined. */
export async function linkSubIssue(projectDir: string, parent: number, child: number): Promise<string | undefined> {
  const url = originUrl(projectDir);
  const repo = url === undefined ? undefined : repoOf(url);
  if (repo === undefined) return "the Project has no GitHub origin";
  const env = { ...process.env, GH_PROMPT_DISABLED: "1" };
  const opts = { timeoutMs: GH_ISSUE_TIMEOUT_MS };
  const found = await exec("gh", ["api", `repos/${repo}/issues/${child}`, "--jq", ".id"], tmpdir(), env, opts);
  const id = found.output.trim();
  if (found.status !== 0 || found.error !== undefined || !/^\d+$/.test(id)) return `could not read the Issue's id: ${safeTail(found.output || howItEnded(found))}`;
  const r = await exec("gh", ["api", "--method", "POST", `repos/${repo}/issues/${parent}/sub_issues`, "-F", `sub_issue_id=${id}`], tmpdir(), env, opts);
  return r.status !== 0 || r.error !== undefined ? safeTail(r.output || howItEnded(r)) : undefined;
}

/** Resolve the `owner/repo` (or local bare repo stand-in) for a Ticket's Issue record. */
function issueRepo(projectDir: string, record: IssueRecord): string | undefined {
  if (typeof record.repo === "string" && /^[\w.-]+\/[\w.-]+$/.test(record.repo)) return record.repo;
  if (trustedGitDir(projectDir) !== undefined) {
    const origin = originUrl(projectDir);
    const repo = origin === undefined ? undefined : repoOf(origin);
    if (repo !== undefined) return repo;
  }
  const match = typeof record.url === "string" ? /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/\d+$/.exec(record.url) : null;
  return match?.[1];
}

/** What closing a Ticket's Issue came to: closed (or already closed), none when the Ticket has no Issue, or why it failed. */
export type CloseIssueResult = { closed: true; number: number } | { none: true } | { error: string };

/** Close the Ticket's GitHub Issue when it has one (`runs/<ticket>/issue.json`). An already-closed Issue counts as closed. */
export async function closeIssue(projectDir: string, ticket: string): Promise<CloseIssueResult> {
  const record = readIssueRecord(ticket);
  const number = issueNumberFrom(record);
  if (record === undefined || number === undefined) return { none: true };
  const repo = issueRepo(projectDir, record);
  if (repo === undefined) return { error: `could not find the GitHub repo for Issue #${number}` };
  const r = await exec("gh", ["issue", "close", String(number), "--repo", repo, "--comment", "All child Tickets landed."], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: CLOSE_ISSUE_TIMEOUT_MS });
  if ((r.status === 0 || /already closed/i.test(r.output)) && r.error === undefined) return { closed: true, number };
  return { error: `gh issue close #${number} failed: ${safeTail(r.output || howItEnded(r))}` };
}

/** What commenting on a Ticket's Issue came to: commented, none when the Ticket has no Issue or no findings, or why it failed. */
export type CommentIssueResult = { commented: true; number: number } | { none: true } | { error: string };

/** Format the Reviewer's must-fix findings as a Markdown comment body. */
function mustFixCommentBody(round: number, attempt: number, findings: string[]): string {
  return `## Reviewer must-fix (round ${round}, attempt ${attempt})\n\n${findings.map((f) => `- ${f}`).join("\n")}\n`;
}

/** Post the Reviewer's must-fix list on the Ticket's GitHub Issue (`runs/<ticket>/issue.json`), after checking private words. */
export async function commentIssueMustFix(
  projectDir: string,
  ticket: string,
  round: number,
  attempt: number,
  findings: string[],
): Promise<CommentIssueResult> {
  if (findings.length === 0) return { none: true };
  const record = readIssueRecord(ticket);
  const number = issueNumberFrom(record);
  if (record === undefined || number === undefined) return { none: true };
  const body = mustFixCommentBody(round, attempt, findings);
  const problem = privateProblem({ title: "", body });
  if (problem !== undefined) return { error: problem };
  const repo = issueRepo(projectDir, record);
  if (repo === undefined) return { error: `could not find the GitHub repo for Issue #${number}` };
  const r = await exec("gh", ["issue", "comment", String(number), "--repo", repo, "--body-file", "-"], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { input: body, timeoutMs: CLOSE_ISSUE_TIMEOUT_MS });
  if (r.status === 0 && r.error === undefined) return { commented: true, number };
  return { error: `gh issue comment #${number} failed: ${safeTail(r.output || howItEnded(r))}` };
}
