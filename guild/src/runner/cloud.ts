/**
 * What the Runner does differently for a `where: cloud` Ticket (Day 6 tickets C4.4, C4.5; ADR 0008, ADR 0010):
 * which Adapter it starts, the badges a Cloud Worker gets on top of a local Worker's, the reason it stopped,
 * and pulling its pushed `guild/<ticket>` branch from `origin` into a fresh clone of the Master's copy for the Gate.
 */
import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { issueNumber } from "../delivery/issue.ts";
import { gitSync, trustedGitDir } from "../git-safe.ts";
import { PACKAGE_ROOT } from "../home-root.ts";
import { asObject, readJson } from "../json.ts";
import { stateDir } from "../state.ts";
import { removeRunnerPath } from "./state.ts";
import { addCopy, gitIn, howItEnded, reasonTail } from "./steps.ts";

/** How long the fetch of the pushed branch may take: 5 minutes, as for a follow-up's parent. */
const FETCH_TIMEOUT_MS = 5 * 60_000;

/** The scratch ref the pushed tip is held under in the Master's copy while the copy is made. */
const scratch = (ticket: string): string => `refs/guild-cloud/${ticket}`;

/** The Cloud Adapter: $GUILD_CLOUD_ADAPTER (tests), else the agy Cloud Adapter. */
export function cloudAdapter(): string {
  const ext = extname(import.meta.filename);
  return process.env.GUILD_CLOUD_ADAPTER || join(PACKAGE_ROOT, `adapters/agy/cloud-worker${ext}`);
}

/** The Cloud Adapter's exits that mean it stopped the Cloud Worker itself: 3 at the time limit, 4 at a checkpoint (cloud-worker.ts). */
export const CLOUD_STOP_EXITS: ReadonlySet<number | null> = new Set([3, 4]);

/**
 * A Cloud Worker's badges on top of a local Worker's: its Issue (the Worker reads it on GitHub), its time limit, and GUILD_PROJECT_DIR set to
 * the Master's copy instead of the Ticket's copy, whose `origin` is removed: the Cloud Adapter reads origin's URL and branches there, and
 * writes nothing in it. Or why it cannot start.
 */
export function cloudBadges(ticket: string, minutes: number, projectDir: string, project: string): NodeJS.ProcessEnv | { error: string } {
  const issue = issueNumber(ticket);
  if (issue === undefined) return { error: "a cloud Ticket needs its Issue, and runs/<ticket>/issue.json names none (its Project needs a GitHub origin)" };
  const remote = cloudProjectOf(project);
  if (remote === undefined) {
    return { error: `a cloud Ticket needs its Project's Antigravity remote project: set "cloudProject" in ${join(stateDir(), "projects", `${project}.json`)} to the remote project that has the repo as a resource` };
  }
  return { GUILD_ISSUE: String(issue), GUILD_CLOUD_MINUTES: String(minutes), GUILD_PROJECT_DIR: projectDir, GUILD_CLOUD_PROJECT: remote };
}

/**
 * The Antigravity remote project a Project's Cloud Workers open (`cloudProject` in the private state/projects/<project>.json; FACTS [PR]):
 * without one, agy makes a new remote project each run, which has no repo resource, so the Worker cannot push. Undefined when unset or not a name.
 */
function cloudProjectOf(project: string): string | undefined {
  try {
    const name = asObject(readJson(join(stateDir(), "projects", `${project}.json`)))?.cloudProject;
    return typeof name === "string" && /^[\w .()-]{1,100}$/.test(name) ? name : undefined;
  } catch {
    return undefined;
  }
}

/** Why the Cloud Adapter stopped its Worker: the first line of `<attempt>/cloud-stop.txt`, or a fallback naming the exit. */
export function cloudStopReason(attemptDir: string, status: number | null): string {
  const fallback = `the Cloud Adapter stopped its Worker (exit ${status}) and left no reason`;
  try {
    return readFileSync(join(attemptDir, "cloud-stop.txt"), "utf8").split("\n")[0].trim() || fallback;
  } catch {
    return fallback;
  }
}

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
