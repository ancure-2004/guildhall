/**
 * A Cloud Worker's pushed branch into the Ticket's copy (Day 6 ticket C4.5; ADR 0008, ADR 0010). The Cloud Adapter reported the commit it
 * saw on origin (cloud-done.json); `guild/<ticket>` is fetched from origin into a scratch ref of the Master's copy (git-safe, the Home's
 * login), its tip must be that commit, and the Ticket's copy is made again as a fresh clone of the Master's copy at it: the old copy's
 * git is never used, since boxed code (./setup) ran in it. The Gate then judges the copy as for a local Worker, against the same base.
 */
import { join } from "node:path";
import { gitSync, trustedGitDir } from "./git-safe.ts";
import { asObject, readJson } from "./json.ts";
import { removeRunnerPath } from "./runner-state.ts";
import { addCopy, gitIn, howItEnded, reasonTail } from "./runner-steps.ts";

/** How long the fetch of the pushed branch may take: 5 minutes, as for a follow-up's parent. */
const FETCH_TIMEOUT_MS = 5 * 60_000;

/** The scratch ref the pushed tip is held under in the Master's copy while the copy is made. */
const scratch = (ticket: string): string => `refs/guild-cloud/${ticket}`;

/** The commit the Cloud Adapter saw on origin, from `<attempt>/cloud-done.json`; undefined when it is missing or not a full sha. */
function doneCommit(records: string): string | undefined {
  try {
    const commit = asObject(readJson(join(records, "cloud-done.json")))?.commit;
    return typeof commit === "string" && /^[0-9a-f]{40}$/.test(commit) ? commit : undefined;
  } catch {
    return undefined;
  }
}

/** Fetch `guild/<ticket>`, check its tip is the reported commit, and remake `copy` at it on branch `guild/<ticket>`; the commit, or why not. */
export async function pullCloudBranch(projectDir: string, ticket: string, copy: string, records: string): Promise<{ commit: string } | { error: string }> {
  const reported = doneCommit(records);
  if (reported === undefined) return { error: "the Cloud Adapter exited 0 but cloud-done.json names no commit" };
  const trusted = trustedGitDir(projectDir);
  const url = gitSync(projectDir, trusted, ["config", "--get", "remote.origin.url"]).stdout.trim();
  if (url === "") return { error: "the Project has no origin remote, so the Cloud Worker's branch cannot be fetched" };
  const fetched = await gitIn(projectDir, trusted, ["-c", "credential.helper=!gh auth git-credential", "-c", "fetch.fsckObjects=true", "-c", "transfer.fsckObjects=true", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", url, `+refs/heads/guild/${ticket}:${scratch(ticket)}`], { timeoutMs: FETCH_TIMEOUT_MS });
  if (fetched.status !== 0 || fetched.error !== undefined) return { error: `could not fetch guild/${ticket} from origin: ${reasonTail(fetched.output || howItEnded(fetched))}` };
  try {
    const tip = gitSync(projectDir, trusted, ["rev-parse", "--verify", "--quiet", `${scratch(ticket)}^{commit}`]).stdout.trim();
    if (tip !== reported) return { error: `guild/${ticket} on origin is at ${tip.slice(0, 8) || "nothing"}, not the ${reported.slice(0, 8)} the Cloud Worker finished on` };
    removeRunnerPath(copy);
    const added = await addCopy(projectDir, `guild/${ticket}`, tip, copy);
    return added === undefined ? { commit: tip } : { error: `could not remake the Ticket's copy at ${tip.slice(0, 8)}: ${added}` };
  } finally {
    gitSync(projectDir, trusted, ["update-ref", "-d", scratch(ticket)]);
  }
}
