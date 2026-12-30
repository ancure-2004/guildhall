/**
 * Follow-up Tickets (day-4 ticket 11): a Ticket whose header says `continues: <ticket>` carries on the work of a Ready Ticket, on that
 * Ticket's branch, so its push updates the same PR. The parent must be Ready (`guild ticket add` and the Runner both check, in the
 * same words) and in the same Project. Delivery records the tip it pushed (`state/runs/<ticket>/pushed.json`: the branch and the tip);
 * the Runner fetches that branch from `origin` into the Master's copy, through git-safe.ts, with the URL and the refspec on the command
 * line, into a scratch ref dropped once the follow-up's copy is cloned, and refuses unless the fetched tip is the recorded one. The
 * follow-up's base is that tip, so the Worker's scope check, red-on-base, the diff and the Reviewer see only the new work.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { listItems, prOf } from "./backlog.ts";
import { resolveBranchName } from "../delivery/git.ts";
import { gitSync, trustedGitDir } from "../sandbox/git-safe.ts";
import { asObject, readJson } from "../config/json.ts";
import { isSafeRefPart } from "../project/ref-names.ts";
import { gitIn, howItEnded, reasonTail } from "../runner/steps.ts";
import { stateDir } from "../config/state.ts";
import type { TicketHeader } from "./ticket.ts";

/** A follow-up's parent: its id, the parent's PR (the link to update) and the branch id the work goes on (`guild/<branch>`: the first Ticket's id, also for a follow-up of a follow-up). */
export type FollowUp = { parent: string; pr: string; branch: string };

/** How long fetching the parent's branch may take: 5 minutes. */
const FETCH_TIMEOUT_MS = 5 * 60_000;

/** The line a follow-up is refused with when its parent is not a Ready Ticket of its Project, or the parent's PR link. */
export function readyParent(header: Pick<TicketHeader, "project" | "continues">): { pr: string } | { problem: string } {
  const parent = header.continues;
  if (parent === undefined) return { problem: "this Ticket continues no other Ticket" };
  const item = listItems().find((it) => it.id === parent && it.kind === "ticket");
  if (item === undefined) return { problem: `continues: ${parent} is not a Ticket in the Backlog` };
  if (item.state !== "ready") return { problem: `continues: ${parent} is not Ready (it is ${item.state.replace("_", " ")}), so there is no open PR to update` };
  if (item.project !== header.project) return { problem: `continues: ${parent} belongs to ${item.project}, not ${header.project}` };
  const pr = prOf(item);
  return pr === undefined ? { problem: `continues: ${parent} has no PR link in the Backlog` } : { pr };
}

/** The branch and tip delivery pushed for a Ticket (`pushed.json`), or why there is no record. */
export function pushedOf(ticket: string): { branch: string; tip: string } | { error: string } {
  const file = join(stateDir(), "runs", ticket, "pushed.json");
  const none = { error: `there is no record of the tip ${ticket} pushed, so its branch cannot be trusted; check it by hand` };
  try {
    if (!existsSync(file)) return none;
    const { branch, tip } = asObject(readJson(file)) ?? {};
    const safeBranch = typeof branch === "string" && branch.split("/").every((part) => isSafeRefPart(part));
    return safeBranch && typeof tip === "string" && /^[0-9a-f]{40}$/.test(tip) ? { branch, tip } : none;
  } catch {
    return none;
  }
}

/** The scratch ref the parent's pushed tip is held under in the Master's copy while the follow-up's copy is made. */
const scratch = (ticket: string): string => `refs/guild-follow-up/${ticket}`;

/** Fetch `<branch>` (or legacy `guild/<branch>`) from the Master's copy's `origin` and return its tip, which must be `expected`, the tip delivery pushed; the reason it is not, instead. The login is the Home's (`gh auth git-credential`), nothing from any copy. */
export async function parentTip(master: string, branch: string, expected: string, ticket: string): Promise<{ tip: string } | { error: string }> {
  const branchRef = resolveBranchName(branch);
  const trusted = trustedGitDir(master);
  const url = gitSync(master, trusted, ["config", "--get", "remote.origin.url"]).stdout.trim();
  if (url === "") return { error: "the Project has no origin remote, so the Ready Ticket's pushed branch cannot be fetched" };
  const fetched = await gitIn(master, trusted, ["-c", "credential.helper=!gh auth git-credential", "-c", "fetch.fsckObjects=true", "-c", "transfer.fsckObjects=true", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", url, `+refs/heads/${branchRef}:${scratch(ticket)}`], { timeoutMs: FETCH_TIMEOUT_MS });
  if (fetched.status !== 0 || fetched.error !== undefined) return { error: `could not fetch ${branchRef} from origin: ${reasonTail(fetched.output || howItEnded(fetched))}` };
  const tip = gitSync(master, trusted, ["rev-parse", "--verify", "--quiet", `${scratch(ticket)}^{commit}`]).stdout.trim();
  if (tip === "") return { error: `${branchRef} on origin has no commit` };
  if (tip !== expected) {
    dropParentTip(master, ticket);
    return { error: `the parent's branch ${branchRef} moved on GitHub since it was delivered; check it by hand` };
  }
  return { tip };
}

/** Drop the scratch ref (the fetched objects stay in the Master's copy until git collects them). */
export function dropParentTip(master: string, ticket: string): void {
  gitSync(master, trustedGitDir(master), ["update-ref", "-d", scratch(ticket)]);
}
