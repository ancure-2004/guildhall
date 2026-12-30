/**
 * A Ticket's copy and base, before setup (day-3 ticket 03, day-4 tickets 16 and 11). An ordinary local Ticket uses an industry-standard
 * branch (`feat/`, `fix/`, `docs/`, `refactor/`) derived from its header and title (cloud Tickets keep `guild/<id>`); it is refused when
 * its copy folder or branch already exists (in the Master's copy, or on `origin`, looked up live); its copy is cloned from the Master's
 * copy on that branch at `origin/main` (or `main`). Copies of one Project are prepared one at a time, so two Tickets starting together never
 * fetch the Master's copy's `origin` at once (git refuses the second ref update: "incorrect old value"). A follow-up Ticket (`continues:`) is refused unless its parent is Ready (follow-up.ts); its
 * copy is cloned on the PARENT's branch (supporting legacy `guild/<parent>`), at the tip the parent pushed (fetched from `origin`), which is its base.
 */
import { existsSync } from "node:fs";
import { branchNameForTicket, resolveBranchName } from "../delivery/git.ts";
import { dropParentTip, parentTip, pushedOf, readyParent, type FollowUp } from "../tickets/follow-up.ts";
import { addCopy, baseOf, branchExists, remoteBranchExists } from "./steps.ts";
import type { TicketHeader } from "../tickets/ticket.ts";

/** The Ticket's branch, its base commit, one line saying where the base came from, and (a follow-up) the parent and the PR to update; or why there is no copy. */
export type Prepared = { branch: string; base: string; note: string; followUp?: FollowUp } | { error: string };

/** The last copy started for each Project's folder, so the next one waits for it. */
const preparing = new Map<string, Promise<unknown>>();

/** Make the Ticket's copy at `copy`, after any copy of the same Project still being prepared. */
export function prepareCopy(projectDir: string, header: TicketHeader, id: string, copy: string, ciFix?: { pr: string }): Promise<Prepared> {
  const next = (preparing.get(projectDir) ?? Promise.resolve()).then(() => prepareNow(projectDir, header, id, copy, ciFix));
  preparing.set(projectDir, next.catch(() => undefined));
  return next;
}

async function prepareNow(projectDir: string, header: TicketHeader, id: string, copy: string, ciFix?: { pr: string }): Promise<Prepared> {
  if (existsSync(copy)) return { error: `copy ${copy} already exists` };
  if (ciFix !== undefined) return prepareCiFix(projectDir, id, ciFix.pr, copy);
  if (header.continues !== undefined) return prepareFollowUp(projectDir, header, id, header.continues, copy);
  const branch = header.where === "cloud" ? `guild/${id}` : branchNameForTicket(header, id);
  if (await branchExists(projectDir, branch)) return { error: `branch ${branch} already exists in ${projectDir}` };
  const origin = await baseOf(projectDir);
  if ("error" in origin) return { error: origin.error };
  const remote = await remoteBranchExists(projectDir, branch);
  if (remote !== false) return { error: remote === true ? `branch ${branch} already exists on origin` : remote.error };
  const added = await addCopy(projectDir, branch, origin.commit, copy);
  return added === undefined ? { branch, base: origin.commit, note: `base ${origin.commit.slice(0, 8)} from ${origin.ref.replace("refs/", "")}` } : { error: added };
}

async function prepareFollowUp(projectDir: string, header: TicketHeader, id: string, parent: string, copy: string): Promise<Prepared> {
  const ready = readyParent(header);
  if ("problem" in ready) return { error: ready.problem };
  const pushed = pushedOf(parent);
  if ("error" in pushed) return { error: pushed.error };
  const fetched = await parentTip(projectDir, pushed.branch, pushed.tip, id);
  if ("error" in fetched) return { error: fetched.error };
  const branch = resolveBranchName(pushed.branch);
  const added = await addCopy(projectDir, branch, fetched.tip, copy);
  dropParentTip(projectDir, id);
  return added === undefined ? { branch, base: fetched.tip, note: `base ${fetched.tip.slice(0, 8)} from ${branch} on origin, the tip ${parent} pushed`, followUp: { parent, pr: ready.pr, branch: pushed.branch } } : { error: added };
}

async function prepareCiFix(projectDir: string, id: string, pr: string, copy: string): Promise<Prepared> {
  const pushed = pushedOf(id);
  if ("error" in pushed) return { error: pushed.error };
  const fetched = await parentTip(projectDir, pushed.branch, pushed.tip, id);
  if ("error" in fetched) return { error: fetched.error };
  const branch = resolveBranchName(pushed.branch);
  const added = await addCopy(projectDir, branch, fetched.tip, copy);
  dropParentTip(projectDir, id);
  return added === undefined ? { branch, base: fetched.tip, note: `base ${fetched.tip.slice(0, 8)} from ${branch} on origin for CI-fix`, followUp: { parent: id, pr, branch: pushed.branch } } : { error: added };
}
