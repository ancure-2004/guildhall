/**
 * PR delivery (day-4 ticket 10; ADR 0006): a Ticket that passed the Gate and the Reviewer is pushed and opened as a PR by this
 * script, at zero tokens. In order, and nothing leaves the machine before the privacy check:
 * 1. the Master's copy has an `origin` URL (github.com over https, or a local path) and, for a `visual: yes` Ticket whose Verifier left screenshots, the Evidence repo is set;
 * 2. the Ticket's copy still holds exactly what the Gate checked; the branch is bundled INSIDE the Box and fetched from the bundle
 *    into the Master's copy (delivery-git.ts), its net change is checked against the Gate's list and every one of its commits is
 *    held to that list too (delivery-scan.ts);
 * 3. the private list and the local folder paths are looked for in every blob of every commit, each commit's identity and message,
 *    the raw Worker text, the PR title, the finished body and the screenshots' bytes; a hit names a place, never the word, and Blocks with nothing pushed;
 * 4. the Master's copy pushes the branch to `origin` (login from the Home, delivery-git.ts), the screenshots go to the Evidence repo
 *    (delivery-evidence.ts; a `visual: yes` Ticket's base-run screenshots too, paired in the body by delivery-pairs.ts), and `gh pr create` opens the PR against main. The Runner never merges.
 * A cloud Ticket (C5.1) pushes nothing: its branch is already on origin, and the PR is opened only while origin's tip is still the commit the Gate checked.
 * A follow-up Ticket (`continues:`) pushes to its parent's branch after `gh pr view` shows the PR still open, and adds its body as a `gh pr comment` on that PR: the PR's own text and title stay, and no second PR is opened.
 * A Project with no `origin` is held as before (no PR is possible). Any failure Blocks with its reason and keeps the copy.
 */
import { readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { changesBetween, copyChanges, type CopyChanges } from "./copy-changes.ts";
import { githubActions, prBody } from "./delivery-body.ts";
import { plainTitle } from "./issue-body.ts";
import { bundleTip, cloudTipCheck, commitObjects, dropTip, entriesBetween, fetchBundle, originUrl, pushTip } from "./delivery-git.ts";
import { bytesHits, scanHistory, textHits, tipProblem, type Privacy } from "./delivery-scan.ts";
import { deliverySettings, EVIDENCE_REPO_HELP, MAX_SHOTS, recordUploads, shotTarget, uploadShot, type Shot } from "./delivery-evidence.ts";
import { issueNumber, repoOf } from "./delivery-issue.ts";
import { pairsFor } from "./delivery-pairs.ts";
import { screenshotsIn } from "./screenshots.ts";
import type { FollowUp } from "./follow-up.ts";
import { viewPr } from "./landed.ts";
import { HOME_ROOT } from "./home-root.ts";
import { noListWarning, privateMatchers } from "./private-words.ts";
import type { Records } from "./runner-review.ts";
import type { StepHomes } from "./runner-home.ts";
import { exec, howItEnded } from "./runner-steps.ts";
import { safeTail } from "./delivery-git.ts";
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
  /** The passing Attempt's Evidence folder, its records folder, and the Ticket's throwaway HOMEs (the boxed bundle step). */
  evidence: string;
  records: string;
  homes: StepHomes;
  /** A follow-up Ticket (day-4 ticket 11): its parent, whose branch `guild/<parent>` is pushed to and whose PR (a link) is updated instead of opening another. */
  followUp?: FollowUp;
  /** A cloud Ticket (C5.1): the commit its Cloud Worker pushed and the Gate checked; its branch is already on origin, so it is compared, never pushed. */
  cloudCommit?: string;
  say: (line: string) => void;
};

/** The note a Ticket with no PR possible is held with. */
export const NO_ORIGIN_NOTE = "Reviewed; the Project has no origin remote, so no PR is opened";

const blocked = (reason: string): Delivery => ({ kind: "blocked", reason });

/** How long `gh pr create` may take: 2 minutes. */
const GH_PR_TIMEOUT_MS = 120_000;


/** The `- [ ]` and `- [x]` lines of the Ticket file's text, after its front matter. */
function criteriaOf(ticketFile: string): string[] {
  const text = readFileSync(ticketFile, "utf8").split("\n");
  const end = text.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  return text.slice(end + 1).map((l) => /^\s*- \[[ xX]\] (.+)$/.exec(l)?.[1]).filter((c): c is string => c !== undefined);
}

/** The Ticket's own "What to fix" / "What to build" paragraph, up to three sentences, first letter capital: the plain "why and what" the Summary opens with ("" when the Ticket has none). */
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
function titleOf(ticket: string, heading: string, issue: number | undefined): string {
  const plain = plainTitle(heading, ticket);
  return (issue === undefined ? plain : `${plain} (#${issue})`).slice(0, 200);
}

/** The Ticket's id and heading, as the PR body's Summary names it (the heading is not prefixed again when it starts with the id). */
function summaryTitleOf(ticket: string, heading: string): string {
  const one = heading.replace(/\s+/g, " ").trim();
  return (one.startsWith(ticket) ? one : `${ticket}: ${one}`).slice(0, 200);
}


/** Whether a screenshot's bytes hold a private word or a local folder path (the bytes read as UTF-8, Latin-1 and UTF-16); an unreadable one counts as a hit. */
function bytesOfShot(p: Privacy, file: string): boolean {
  try {
    const hits = bytesHits(p, readFileSync(file));
    return hits.lines.length > 0 || hits.root;
  } catch {
    return true;
  }
}

/** The most acceptance criteria listed in the body. */
const MAX_CRITERIA = 30;

/** The places in raw (unescaped) text, `[label, text]` each, that hold a private word or a local folder path. */
function placesIn(p: Privacy, parts: Array<[string, string]>): string[] {
  return parts.flatMap(([label, text]) => {
    const hits = textHits(p, text);
    return [...hits.lines.map((n) => `${label}, line ${n}`), ...(hits.root ? [`${label} (a local folder path)`] : [])];
  });
}

/** The Block reason for a list of places, never the word. */
const hitReason = (hits: string[]): string => `a private word or a local folder path is in ${hits.slice(0, 10).join(", ")}${hits.length > 10 ? `, and ${hits.length - 10} more` : ""}; nothing pushed, nothing opened`;

/** Said after a failure that comes once the branch is on the remote: how the Master recovers. */
const pushed = (branchId: string): string => ` (guild/${branchId} is already pushed: delete that branch on the remote or open the PR by hand; the copy is kept)`;

/** Deliver one reviewed Ticket: see the file's header. The bundle folder and the scratch ref are dropped on every path out. */
export async function deliver(input: DeliveryInput): Promise<Delivery> {
  const { ticket, say } = input;
  const url = originUrl(input.projectDir);
  if (url === undefined) return { kind: "held", reason: NO_ORIGIN_NOTE };
  const repo = repoOf(url);
  if (repo === undefined) return blocked("the Project's origin is not a github.com https URL or a local path, so the push is not made from here");
  const settings = deliverySettings();
  if (typeof settings === "string") return blocked(settings);
  const shots = input.header.visual ? screenshotsIn(input.evidence) : [];
  if (shots.length > 0 && settings.evidenceRepo === undefined) return blocked(EVIDENCE_REPO_HELP);
  if (input.checked === undefined) return blocked("the Gate left no list of what it checked, so nothing is pushed");
  const now = copyChanges(input.projectDir, input.copy, input.base);
  if (now === undefined || changesBetween(input.checked, now).length > 0) return blocked("the Ticket's copy no longer holds what the Gate checked, so nothing is pushed");
  const matchers = privateMatchers();
  if (matchers === undefined) say(noListWarning());
  const roots = [HOME_ROOT, input.copy, input.projectDir, homedir()].filter((r) => r.length > 3);
  const privacy: Privacy = { matchers, roots };

  const branchId = input.followUp?.branch ?? ticket;
  const bundle = await bundleTip(input.copy, ticket, input.base, input.records, input.homes, branchId);
  if ("error" in bundle) return blocked(bundle.error);
  try {
    const fetched = await fetchBundle(input.projectDir, bundle.file, ticket, input.base, branchId);
    if ("error" in fetched) return blocked(fetched.error);
    const net = entriesBetween(input.projectDir, input.base, fetched.tip);
    if (net === undefined) return blocked("the branch's changes could not be listed, so nothing is pushed");
    const problem = tipProblem(net, input.checked, privacy);
    if (problem !== undefined) return blocked(problem);
    const history = scanHistory(input.projectDir, input.base, fetched.commits, input.checked, privacy);
    if ("problem" in history) return blocked(history.problem);
    const hits = [...history.hits];
    const commits = commitObjects(input.projectDir, fetched.commits);
    if (commits === undefined) return blocked("the commits could not be read for the privacy check");
    for (const [id, raw] of commits) {
      const found = bytesHits(privacy, raw);
      if (found.lines.length > 0 || found.root) hits.push(`commit ${id} (identity, headers or message)`);
      if (githubActions(raw.toString("utf8").split("\n\n").slice(1).join("\n\n"))) hits.push(`commit ${id} (its message would close an issue, link a reference or mention someone on GitHub)`);
    }

    const shotOf = (file: string): Shot => ({ file, ...shotTarget(settings.evidenceRepo ?? "", input.header.project, ticket, input.attempt, file) });
    const listed = shots.slice(0, MAX_SHOTS).map(shotOf);
    const pairs = listed.length > 0 ? pairsFor(input.evidence, listed, shotOf) : undefined;
    if (typeof pairs === "string") return blocked(pairs);
    const uploads = new Map<string, Shot>();
    for (const s of [...listed, ...(pairs?.rows.flatMap((r) => (r.before === undefined ? [] : [r.before])) ?? [])]) uploads.set(s.file, s);
    const firstAt = new Map<string, number>();
    for (const [i, s] of [...uploads.values()].entries()) {
      const first = firstAt.get(s.path);
      if (first !== undefined) return blocked(`screenshots #${first} and #${i + 1} would both upload to the same Evidence path; nothing pushed, nothing uploaded`);
      firstAt.set(s.path, i + 1);
    }
    const last = input.review.rounds[input.review.rounds.length - 1];
    const danger = last?.mergeDanger;
    const criteria = criteriaOf(input.ticketFile);
    const title = titleOf(ticket, input.header.title, issueNumber(ticket));
    const summaryTitle = summaryTitleOf(ticket, input.header.title);
    hits.push(...placesIn(privacy, [
      ["the Builder's PR summary", input.review.prSummary],
      ["the Reviewer's Merge Danger", [danger?.blastRadius, danger?.couldBreak, danger?.safeBecause].join("\n")],
      ["the Reviewer's suggestions", (last?.suggestions ?? []).join("\n")],
      ["the PR title", title],
    ]));
    const body = prBody({
      ticket, attempt: input.attempt, about: { title: summaryTitle, what: whatOf(input.ticketFile) }, prSummary: input.review.prSummary, redOnBase: input.header.redOnBase, seamTests: input.header.seamTests, verifierExit: input.verifierExit,
      screenshots: listed.map((s) => ({ name: s.name, url: s.url })), moreScreenshots: shots.length - listed.length, screenshotsOn: input.header.visual, pairs,
      door: input.review.door, mergeDanger: danger, criteria: criteria.slice(0, MAX_CRITERIA), moreCriteria: Math.max(0, criteria.length - MAX_CRITERIA),
      suggestions: last?.suggestions ?? [], strip: [input.copy, input.projectDir], issue: issueNumber(ticket),
    });
    hits.push(...placesIn(privacy, [["the PR body", body]]));
    [...uploads.values()].forEach((s, i) => {
      const found = bytesOfShot(privacy, join(input.evidence, s.file));
      if (found) hits.push(`screenshot #${i + 1}`);
    });
    if (hits.length > 0) return blocked(hitReason(hits));
    const bodyFile = writeRunFile(ticket, "pr-body.md", body);

    if (input.followUp !== undefined) {
      const seen = viewPr(input.followUp.pr);
      if (seen.state === "unreachable") return blocked(`could not check that the PR is still open (${seen.why.slice(0, 100)}), so nothing is pushed`);
      if (seen.state !== "open") return blocked(`the parent's PR is ${seen.state === "merged" ? "merged" : "closed"}, so this follow-up is not pushed; nothing pushed, nothing commented`);
    }
    if (input.cloudCommit !== undefined) {
      const onOrigin = await cloudTipCheck(input.projectDir, url, branchId, fetched.tip, input.cloudCommit);
      if (onOrigin !== undefined) return blocked(onOrigin);
      say(`guild/${branchId} is on origin at ${fetched.tip.slice(0, 8)}, the commit the Gate checked; nothing pushed`);
    } else {
      const failedPush = await pushTip(input.projectDir, url, fetched.tip, branchId, input.followUp !== undefined);
      if (failedPush !== undefined) return blocked(failedPush);
      say(`pushed guild/${branchId}`);
    }
    writeRunFile(ticket, "pushed.json", JSON.stringify({ branch: branchId, tip: fetched.tip }));
    for (const shot of uploads.values()) {
      recordUploads(ticket, settings.evidenceRepo ?? "", shot.path);
      const failed = await uploadShot(settings.evidenceRepo ?? "", shot.path, join(input.evidence, shot.file), ticket);
      if (failed !== undefined) return blocked(`${failed}${pushed(branchId)}`);
    }
    if (input.followUp !== undefined) {
      const commented = await exec("gh", ["pr", "comment", input.followUp.pr, "--body-file", bodyFile], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: GH_PR_TIMEOUT_MS });
      return commented.status === 0 && commented.error === undefined ? { kind: "ready", pr: input.followUp.pr } : blocked(`gh pr comment failed: ${safeTail(commented.output || howItEnded(commented))}${pushed(branchId)}`);
    }
    const created = await exec("gh", ["pr", "create", "--repo", repo, "--base", "main", "--head", `guild/${ticket}`, "--title", title, "--body-file", bodyFile], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: GH_PR_TIMEOUT_MS });
    if (created.status !== 0 || created.error !== undefined) return blocked(`gh pr create failed: ${safeTail(created.output || howItEnded(created))}${pushed(branchId)}`);
    const link = created.output.match(/https?:\/\/\S+/g)?.pop();
    return link === undefined ? blocked(`gh pr create printed no PR link${pushed(branchId)}`) : { kind: "ready", pr: link };
  } finally {
    dropTip(input.projectDir, ticket, bundle.folder);
  }
}
