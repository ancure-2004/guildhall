/**
 * Follow-up Tickets (day-4 ticket 11): a Ticket whose header says `continues: <ticket>` carries on the work of a Ready Ticket, on that
 * Ticket's branch, so its push updates the same PR. The parent must be Ready (`guild ticket add` and the Runner both check, in the
 * same words) and in the same Project. The Runner fetches the parent's pushed branch from `origin` into the Master's copy, through
 * git-safe.ts, with the URL and the refspec on the command line, into a scratch ref that is dropped once the follow-up's copy is cloned;
 * the follow-up's base is that pushed tip, so the Worker's scope check, red-on-base, the diff and the Reviewer see only the new work.
 */
import { listItems } from "./backlog.ts";
import { gitSync, trustedGitDir } from "./git-safe.ts";
import { prOf } from "./landed.ts";
import { gitIn, howItEnded, reasonTail } from "./runner-steps.ts";
import type { TicketHeader } from "./ticket.ts";

/** How long fetching the parent's branch may take: 5 minutes. */
const FETCH_TIMEOUT_MS = 5 * 60_000;

/** The line a follow-up is refused with when its parent is not a Ready Ticket of its Project (`guild ticket add` and the Runner), or undefined when it is; and the parent's PR link. */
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

/** The scratch ref the parent's pushed tip is held under in the Master's copy while the follow-up's copy is made. */
const scratch = (ticket: string): string => `refs/guild-follow-up/${ticket}`;

/** Fetch `guild/<parent>` from the Master's copy's `origin` and return its tip; the reason it could not be, instead. The login is the Home's (`gh auth git-credential`), nothing from any copy. */
export async function parentTip(master: string, parent: string, ticket: string): Promise<{ tip: string } | { error: string }> {
  const trusted = trustedGitDir(master);
  const url = gitSync(master, trusted, ["config", "--get", "remote.origin.url"]).stdout.trim();
  if (url === "") return { error: "the Project has no origin remote, so the Ready Ticket's pushed branch cannot be fetched" };
  const fetched = await gitIn(master, trusted, ["-c", "credential.helper=!gh auth git-credential", "-c", "fetch.fsckObjects=true", "-c", "transfer.fsckObjects=true", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", url, `+refs/heads/guild/${parent}:${scratch(ticket)}`], { timeoutMs: FETCH_TIMEOUT_MS });
  if (fetched.status !== 0 || fetched.error !== undefined) return { error: `could not fetch guild/${parent} from origin: ${reasonTail(fetched.output || howItEnded(fetched))}` };
  const tip = gitSync(master, trusted, ["rev-parse", "--verify", "--quiet", `${scratch(ticket)}^{commit}`]).stdout.trim();
  return tip === "" ? { error: `guild/${parent} on origin has no commit` } : { tip };
}

/** Drop the scratch ref (the fetched objects stay in the Master's copy until git collects them). */
export function dropParentTip(master: string, ticket: string): void {
  gitSync(master, trustedGitDir(master), ["update-ref", "-d", scratch(ticket)]);
}

