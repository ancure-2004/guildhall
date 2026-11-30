/**
 * The Ticket's Issue on GitHub (day 6, C1; ADR 0010): the one-way copy of a Ticket, written when `guild ticket add` queues it.
 * Every `gh` call for Issues lives here (lint lets only `delivery*.ts` call `gh`), and this module alone writes
 * `<state>/runs/<ticket>/issue.json`, the Issue's number and link, which `guild today` shows and delivery closes with `Closes #N`, and the
 * sha256 of the Ticket file it was written from, so the Runner can rewrite an Issue whose Ticket changed since (refreshIssue, C5.2).
 * The Gate never reads an Issue.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { originUrl, safeTail } from "./delivery-git.ts";
import { errorMessage } from "./errors.ts";
import { issueFor, privateProblem } from "./issue-body.ts";
import { exec, howItEnded } from "./runner/steps.ts";
import { stateDir } from "./state.ts";

/** How long `gh issue create` or `gh issue edit` may take: 2 minutes. */
const GH_ISSUE_TIMEOUT_MS = 2 * 60 * 1000;

/** `owner/repo` of a GitHub https URL or a local path (a bare repo standing in for GitHub in tests), else undefined. */
export function repoOf(url: string): string | undefined {
  if (!/^(https:\/\/github\.com\/|file:\/\/\/|\/)/.test(url)) return undefined;
  const parts = url.replace(/\/+$/, "").replace(/\.git$/, "").split("/");
  const [owner, name] = parts.slice(-2);
  return owner !== undefined && name !== undefined && /^[\w.-]+$/.test(owner) && /^[\w.-]+$/.test(name) ? `${owner}/${name}` : undefined;
}

/** The record of a Ticket's Issue. */
function issueFile(ticket: string): string {
  return join(stateDir(), "runs", ticket, "issue.json");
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
  try {
    const data = JSON.parse(readFileSync(issueFile(ticket), "utf8")) as { number?: unknown };
    return typeof data.number === "number" && Number.isInteger(data.number) && data.number > 0 ? data.number : undefined;
  } catch {
    return undefined;
  }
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
  let record: { number?: unknown; url?: unknown; hash?: unknown };
  try {
    record = JSON.parse(readFileSync(issueFile(ticket), "utf8")) as typeof record;
  } catch {
    return undefined;
  }
  const number = issueNumber(ticket);
  if (number === undefined || typeof record.hash !== "string" || typeof record.url !== "string") return undefined;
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
