/**
 * PR delivery (day-4 ticket 10; ADR 0006): a Ticket that passed the Gate and the Reviewer is pushed and opened as a PR by this
 * script, at zero tokens, orchestrating git bundling/pushing (delivery/git.ts), privacy scanning (delivery/scan.ts),
 * screenshot pairing/upload (delivery/evidence.ts), PR body formatting (delivery/body.ts), and Issue lookup (delivery/issue.ts).
 * A Project with no `origin` is held as before (no PR is possible). Any failure Blocks with its reason and keeps the copy.
 */
import { homedir, tmpdir } from "node:os";
import { changesBetween, copyChanges, type CopyChanges } from "../tickets/copy-changes.ts";
import type { FollowUp } from "../tickets/follow-up.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { viewPr } from "../tickets/landed.ts";
import { noListWarning, privateMatchers } from "../config/private-words.ts";
import type { StepHomes } from "../runner/home.ts";
import type { Records } from "../runner/review.ts";
import { writeRunFile } from "../runner/state.ts";
import { exec, howItEnded } from "../runner/steps.ts";
import { screenshotsIn } from "../tickets/screenshots.ts";
import type { TicketHeader } from "../tickets/ticket.ts";
import { prBody, titleOf } from "./body.ts";
import { deliverySettings, EVIDENCE_REPO_HELP, prepareEvidence, uploadEvidence } from "./evidence.ts";
import { branchNameForTicket, bundleTip, cloudTipCheck, commitObjects, dropTip, entriesBetween, fetchBundle, originUrl, pushTip, repoOf, resolveBranchName, safeTail } from "./git.ts";
import { issueNumber } from "./issue.ts";
import { hitReason, scanCommits, scanHistory, scanTextAndShots, tipProblem, type Privacy } from "./scan.ts";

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

/** Said after a failure that comes once the branch is on the remote: how the Master recovers. */
const pushed = (branchId: string): string => ` (${resolveBranchName(branchId)} is already pushed: delete that branch on the remote or open the PR by hand; the copy is kept)`;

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
  const privacy: Privacy = { matchers, roots: [HOME_ROOT, input.copy, input.projectDir, homedir()].filter((r) => r.length > 3) };

  const branchId = input.followUp?.branch ?? (input.cloudCommit !== undefined ? ticket : branchNameForTicket(input.header, ticket));
  const branchName = resolveBranchName(branchId);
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
    const commits = commitObjects(input.projectDir, fetched.commits);
    if (commits === undefined) return blocked("the commits could not be read for the privacy check");

    const ev = prepareEvidence(shots, settings.evidenceRepo ?? "", input.header.project, ticket, input.attempt, input.evidence);
    if (typeof ev === "string") return blocked(ev);
    const last = input.review.rounds[input.review.rounds.length - 1];
    const danger = last?.mergeDanger;
    const issue = issueNumber(ticket);
    const title = titleOf(ticket, input.header.title, issue);
    const body = prBody({
      ticket, ticketFile: input.ticketFile, heading: input.header.title, attempt: input.attempt, prSummary: input.review.prSummary,
      redOnBase: input.header.redOnBase, seamTests: input.header.seamTests, verifierExit: input.verifierExit,
      screenshots: ev.listed.map((s) => ({ name: s.name, url: s.url })), moreScreenshots: ev.moreScreenshots, screenshotsOn: input.header.visual,
      pairs: ev.pairs, door: input.review.door, mergeDanger: danger, suggestions: last?.suggestions ?? [], strip: [input.copy, input.projectDir], issue,
      surfaces: input.checked.files.length > 0 ? { touched: input.checked.files } : undefined,
    });
    const hits = [
      ...history.hits,
      ...scanCommits(privacy, commits),
      ...scanTextAndShots(privacy, [
        ["the Builder's PR summary", input.review.prSummary],
        ["the Reviewer's Merge Danger", [danger?.blastRadius, danger?.couldBreak, danger?.safeBecause].join("\n")],
        ["the Reviewer's suggestions", (last?.suggestions ?? []).join("\n")],
        ["the PR title", title],
        ["the PR body", body],
      ], input.evidence, ev.uploads.map((s) => s.file)),
    ];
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
      say(`${branchName} is on origin at ${fetched.tip.slice(0, 8)}, the commit the Gate checked; nothing pushed`);
    } else {
      const failedPush = await pushTip(input.projectDir, url, fetched.tip, branchId, input.followUp !== undefined);
      if (failedPush !== undefined) return blocked(failedPush);
      say(`pushed ${branchName}`);
    }
    writeRunFile(ticket, "pushed.json", JSON.stringify({ branch: branchId, tip: fetched.tip }));
    const uploadFailed = await uploadEvidence(ticket, settings.evidenceRepo ?? "", input.evidence, ev.uploads);
    if (uploadFailed !== undefined) return blocked(`${uploadFailed}${pushed(branchId)}`);
    if (input.followUp !== undefined) {
      const commented = await exec("gh", ["pr", "comment", input.followUp.pr, "--body-file", bodyFile], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: GH_PR_TIMEOUT_MS });
      return commented.status === 0 && commented.error === undefined ? { kind: "ready", pr: input.followUp.pr } : blocked(`gh pr comment failed: ${safeTail(commented.output || howItEnded(commented))}${pushed(branchId)}`);
    }
    const created = await exec("gh", ["pr", "create", "--repo", repo, "--base", "main", "--head", branchName, "--title", title, "--body-file", bodyFile], tmpdir(), { ...process.env, GH_PROMPT_DISABLED: "1" }, { timeoutMs: GH_PR_TIMEOUT_MS });
    if (created.status !== 0 || created.error !== undefined) return blocked(`gh pr create failed: ${safeTail(created.output || howItEnded(created))}${pushed(branchId)}`);
    const link = created.output.match(/https?:\/\/\S+/g)?.pop();
    return link === undefined ? blocked(`gh pr create printed no PR link${pushed(branchId)}`) : { kind: "ready", pr: link };
  } finally {
    dropTip(input.projectDir, ticket, bundle.folder);
  }
}
