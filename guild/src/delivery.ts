/**
 * PR delivery (day-4 ticket 10; ADR 0006): a Ticket that passed the Gate and the Reviewer is pushed and opened as a PR by this
 * script, at zero tokens. In order, and nothing leaves the machine before the privacy check:
 * 1. the Master's copy has an `origin` URL (https or a local path) and, when the Verifier left screenshots, the Evidence repo is set;
 * 2. the Ticket's copy still holds exactly what the Gate checked, the branch is fetched from it as objects into the Master's copy
 *    and its tree is checked against the Gate's list (delivery-git.ts);
 * 3. the private list is run over the diff (every changed file's new content and name), each commit's identity and message, the PR
 *    title and the finished body (delivery-body.ts); a hit names a place, never the word, and Blocks with nothing pushed;
 * 4. the Master's copy pushes the branch to `origin` (login from the Home, delivery-git.ts), the screenshots go to the Evidence repo
 *    (delivery-evidence.ts), and `gh pr create` opens the PR against main. The Runner never merges.
 * A Project with no `origin` is held as before (no PR is possible). Any failure Blocks with its reason and keeps the copy.
 */
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changesBetween, copyChanges, type CopyChanges } from "./copy-changes.ts";
import { prBody } from "./delivery-body.ts";
import { blobText, commitTexts, dropTip, fetchTip, originUrl, pushTip, tipEntries, tipProblem } from "./delivery-git.ts";
import { deliverySettings, EVIDENCE_REPO_HELP, MAX_SHOTS, screenshotsIn, shotTarget, uploadShot } from "./delivery-evidence.ts";
import { hitLines, holdsWord, noListWarning, privateMatchers } from "./private-words.ts";
import type { Records } from "./runner-review.ts";
import { exec, howItEnded, reasonTail } from "./runner-steps.ts";
import { writeRunFile } from "./runner-state.ts";
import type { TicketHeader } from "./ticket.ts";

/** How delivery ended: the PR's link, no PR possible (held), or a reason it was Blocked. */
export type Delivery = { kind: "ready"; pr: string } | { kind: "held"; reason: string } | { kind: "blocked"; reason: string };

/** What delivery needs of one passed Ticket. */
export type DeliveryInput = {
  ticket: string;
  header: TicketHeader;
  ticketFile: string;
  /** The Master's copy: where git runs. */
  projectDir: string;
  copy: string;
  base: string;
  attempt: number;
  /** What the Gate checked on the passing Attempt. */
  checked: CopyChanges | undefined;
  verifierExit: number | undefined;
  review: Records;
  /** The passing Attempt's Evidence folder. */
  evidence: string;
  say: (line: string) => void;
};

/** The note a Ticket with no PR possible is held with. */
export const NO_ORIGIN_NOTE = "Reviewed; the Project has no origin remote, so no PR is opened";

const blocked = (reason: string): Delivery => ({ kind: "blocked", reason });

/** `owner/name` from an origin URL: its last two parts (a GitHub URL, or a local path in tests); undefined when it has none or the URL is of a kind that is never pushed to. */
function repoOf(url: string): string | undefined {
  if (!/^(https:\/\/|file:\/\/\/|\/)/.test(url)) return undefined;
  const parts = url.replace(/\/+$/, "").replace(/\.git$/, "").split("/");
  const [owner, name] = parts.slice(-2);
  return owner !== undefined && name !== undefined && /^[\w.-]+$/.test(owner) && /^[\w.-]+$/.test(name) ? `${owner}/${name}` : undefined;
}

/** The `- [ ]` and `- [x]` lines of the Ticket file's text, after its front matter. */
function criteriaOf(ticketFile: string): string[] {
  const text = readFileSync(ticketFile, "utf8").split("\n");
  const end = text.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  return text.slice(end + 1).map((l) => /^\s*- \[[ xX]\] (.+)$/.exec(l)?.[1]).filter((c): c is string => c !== undefined).slice(0, 30);
}

/** The PR title: the Ticket's id and its heading (the heading is not prefixed again when it starts with the id). */
function titleOf(ticket: string, heading: string): string {
  const one = heading.replace(/\s+/g, " ").trim();
  return (one.startsWith(ticket) ? one : `${ticket}: ${one}`).slice(0, 200);
}

/** Where the private list is found in the diff, the commits, the title and the body: places only, never the word. */
function privacyHits(input: DeliveryInput, tip: string, entries: NonNullable<ReturnType<typeof tipEntries>>, title: string, body: string, matchers: RegExp[]): string[] | string {
  const hits: string[] = [];
  entries.forEach((e, i) => {
    const nameHit = holdsWord(matchers, e.path);
    if (nameHit) hits.push(`the name of file #${i + 1} in the diff`);
    if (e.status === "D") return;
    const text = blobText(input.projectDir, e.id);
    if (text === undefined) return;
    for (const line of hitLines(matchers, text)) hits.push(`${nameHit ? `file #${i + 1}` : e.path}:${line}`);
  });
  const commits = commitTexts(input.projectDir, input.base, tip);
  if (commits === undefined) return "the commits could not be read for the privacy check";
  for (const [id, text] of commits) if (holdsWord(matchers, text)) hits.push(`commit ${id} (identity or message)`);
  if (holdsWord(matchers, title)) hits.push("the PR title");
  for (const line of hitLines(matchers, body)) hits.push(`the PR body, line ${line}`);
  return hits;
}

/** Deliver one reviewed Ticket: see the file's header. The tip ref fetched into the Master's copy is dropped on every path out. */
export async function deliver(input: DeliveryInput): Promise<Delivery> {
  const { ticket, say } = input;
  const url = originUrl(input.projectDir);
  if (url === undefined) return { kind: "held", reason: NO_ORIGIN_NOTE };
  const repo = repoOf(url);
  if (repo === undefined) return blocked("the Project's origin is not an https URL or a local path, so the push is not made from here");
  const settings = deliverySettings();
  if (typeof settings === "string") return blocked(settings);
  const shots = screenshotsIn(input.evidence);
  if (shots.length > 0 && settings.evidenceRepo === undefined) return blocked(EVIDENCE_REPO_HELP);
  if (input.checked === undefined) return blocked("the Gate left no list of what it checked, so nothing is pushed");
  const now = copyChanges(input.projectDir, input.copy, input.base);
  if (now === undefined || changesBetween(input.checked, now).length > 0) return blocked("the Ticket's copy no longer holds what the Gate checked, so nothing is pushed");

  const fetched = await fetchTip(input.projectDir, input.copy, ticket, input.base);
  if ("error" in fetched) return blocked(fetched.error);
  try {
    const entries = tipEntries(input.projectDir, input.base, fetched.tip);
    if (entries === undefined) return blocked("the branch's changes could not be listed, so nothing is pushed");
    const problem = tipProblem(entries, input.checked);
    if (problem !== undefined) return blocked(problem);

    const listed = shots.slice(0, MAX_SHOTS).map((file) => ({ file, ...shotTarget(settings.evidenceRepo ?? "", input.header.project, ticket, input.attempt, file) }));
    const last = input.review.rounds[input.review.rounds.length - 1];
    const strip = [input.copy, input.projectDir];
    const title = titleOf(ticket, input.header.title);
    const body = prBody({
      ticket,
      attempt: input.attempt,
      prSummary: input.review.prSummary,
      redOnBase: input.header.redOnBase,
      seamTests: input.header.seamTests,
      verifierExit: input.verifierExit,
      screenshots: listed.map((s) => ({ name: s.file, url: s.url })),
      moreScreenshots: shots.length - listed.length,
      door: input.review.door,
      mergeDanger: last?.mergeDanger,
      criteria: criteriaOf(input.ticketFile),
      suggestions: last?.suggestions ?? [],
      strip,
    });
    const matchers = privateMatchers();
    if (matchers === undefined) say(noListWarning());
    else {
      const hits = privacyHits(input, fetched.tip, entries, title, body, matchers);
      if (typeof hits === "string") return blocked(hits);
      if (hits.length > 0) return blocked(`a word from the private list is in ${hits.slice(0, 10).join(", ")}${hits.length > 10 ? `, and ${hits.length - 10} more` : ""}; nothing pushed, nothing opened`);
    }
    const bodyFile = writeRunFile(ticket, "pr-body.md", body);

    const pushed = await pushTip(input.projectDir, url, fetched.tip, ticket);
    if (pushed !== undefined) return blocked(pushed);
    say(`pushed guild/${ticket}`);
    for (const shot of listed) {
      const failed = await uploadShot(settings.evidenceRepo ?? "", shot.path, join(input.evidence, shot.file), ticket);
      if (failed !== undefined) return blocked(`${failed} (the branch is pushed)`);
    }
    const created = await exec("gh", ["pr", "create", "--repo", repo, "--base", "main", "--head", `guild/${ticket}`, "--title", title, "--body-file", bodyFile], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: 120_000 });
    if (created.status !== 0 || created.error !== undefined) return blocked(`gh pr create failed (the branch is pushed): ${reasonTail(created.output || howItEnded(created))}`);
    const link = created.output.match(/https?:\/\/\S+/g)?.pop();
    return link === undefined ? blocked("gh pr create printed no PR link (the branch is pushed)") : { kind: "ready", pr: link };
  } finally {
    dropTip(input.projectDir, ticket);
  }
}
