/**
 * The git side of delivery (day-4 ticket 10; ticket 16's rules). The Runner never runs git in a Ticket's copy once boxed code has
 * touched it, so the branch reaches the Master's copy as a bundle made INSIDE the Box:
 * - bundleTip: `git bundle create` runs boxed in the copy (copy and one fresh delivery folder writable, throwaway HOME, the Gate
 *   step timeout) and writes the branch's commits past the base into that folder; the file must be a regular file under BUNDLE_CAP;
 * - fetchBundle: in the Master's copy, through git-safe.ts, `git bundle verify` and a fetch of the bundle into a scratch ref (fsck on,
 *   refspec on the command line); the history must be a straight line from the base (no merge or root commit);
 * - entriesBetween, blobBytes, commitTexts: what the checks in delivery-scan.ts read, all from the Master's copy;
 * - pushTip: the Master's copy pushes the tip to the `origin` URL it holds, with the login from the Home (`gh auth git-credential`).
 */
import { spawnSync } from "node:child_process";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { safeGitCommand, gitSync, trustedGitDir } from "./git-safe.ts";
import { MAX_GIT_OUTPUT } from "./neutral-repo.ts";
import { newHome, type StepHomes } from "./runner-home.ts";
import { makeDeliveryFolder, removeBaseFolder } from "./runner-state.ts";
import { BWRAP_MISSING, boxedCommand, bwrapBinary, projectBinds } from "./sandbox.ts";
import { exec, gateStepTimeoutMs, gitIn, howItEnded, inheritedEnv, reasonTail } from "./runner-steps.ts";

/** How long the fetch and the push may take: 5 minutes each. */
const GIT_TIMEOUT_MS = 5 * 60_000;

/** The biggest bundle taken from a Ticket's copy (200 MB); a bigger branch Blocks. */
export const BUNDLE_CAP = 200 * 1024 * 1024;

/** What a Ticket id must look like to be used in a ref name and a refspec. */
export const SAFE_REF_PART = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** One path a commit changes from its parent: status letter (A, M, D, T ...), new mode and blob id. */
export type TipEntry = { status: string; mode: string; id: string; path: string };

/** The scratch ref a fetched tip is held under in the Master's copy. */
const scratch = (ticket: string): string => `refs/guild-delivery/${ticket}`;

/** The branch's bundle, made inside the Box: its file and the folder to remove after, or why not. */
export async function bundleTip(copy: string, ticket: string, base: string, records: string, homes: StepHomes): Promise<{ file: string; folder: string } | { error: string }> {
  if (!SAFE_REF_PART.test(ticket) || ticket.includes("..") || ticket.endsWith(".lock")) return { error: `the Ticket id ${ticket} cannot be used in a branch name` };
  if (bwrapBinary() === undefined) return { error: BWRAP_MISSING };
  const folder = makeDeliveryFolder(records);
  const file = join(folder, "delivery.bundle");
  const boxed = boxedCommand(["git", "bundle", "create", "--quiet", file, `refs/heads/guild/${ticket}`, `^${base}`], [...projectBinds(copy), { source: folder }], copy, inheritedEnv(), { home: newHome(homes), cache: homes.cache });
  const e = await exec(boxed.file, boxed.args, copy, boxed.env, { detached: true, timeoutMs: gateStepTimeoutMs(), stopGroupOnExit: true });
  const failed = (why: string): { error: string } => {
    removeBaseFolder(folder);
    return { error: why };
  };
  if (e.status !== 0 || e.error !== undefined) return failed(`the branch could not be bundled in the Box (${howItEnded(e)}): ${reasonTail(e.output)}`);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat === undefined || !stat.isFile()) return failed("the Box left no bundle file");
  if (stat.size > BUNDLE_CAP) return failed(`the branch is ${Math.round(stat.size / 1024 / 1024)} MB, over the ${BUNDLE_CAP / 1024 / 1024} MB limit for a PR`);
  return { file, folder };
}

/** The commits `base..tip`, oldest first, as `[id, parent]`; undefined when git fails. A merge or root commit comes back with `parent: undefined`. */
function commitChain(master: string, base: string, tip: string): Array<[string, string | undefined]> | undefined {
  const r = gitSync(master, trustedGitDir(master), ["rev-list", "--parents", "--reverse", `${base}..${tip}`]);
  if (r.status !== 0) return undefined;
  return r.stdout.split("\n").filter(Boolean).map((line) => {
    const [id, ...parents] = line.split(" ");
    return [id, parents.length === 1 ? parents[0] : undefined];
  });
}

/** Verify the bundle and fetch its branch into a scratch ref of the Master's copy; the tip, or why not. The history must be a straight line from the base. */
export async function fetchBundle(master: string, file: string, ticket: string, base: string): Promise<{ tip: string; commits: Array<[string, string]> } | { error: string }> {
  const trusted = trustedGitDir(master);
  const verified = await gitIn(master, trusted, ["bundle", "verify", "--quiet", "--", file], { timeoutMs: GIT_TIMEOUT_MS });
  if (verified.status !== 0 || verified.error !== undefined) return { error: `the branch's bundle did not verify: ${reasonTail(verified.output || howItEnded(verified))}` };
  const fetched = await gitIn(master, trusted, ["-c", "fetch.fsckObjects=true", "-c", "transfer.fsckObjects=true", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", file, `+refs/heads/guild/${ticket}:${scratch(ticket)}`], { timeoutMs: GIT_TIMEOUT_MS });
  if (fetched.status !== 0 || fetched.error !== undefined) return { error: `could not fetch the Ticket's branch from its bundle: ${reasonTail(fetched.output || howItEnded(fetched))}` };
  const tip = gitSync(master, trusted, ["rev-parse", "--verify", "--quiet", `${scratch(ticket)}^{commit}`]).stdout.trim();
  if (tip === "") return { error: "the Ticket's branch has no commit" };
  if (tip === base) return { error: "the Ticket's branch has no commit past the base, so there is nothing to deliver" };
  const chain = commitChain(master, base, tip);
  if (chain === undefined) return { error: "the branch's commits could not be listed" };
  const parents = new Map(chain);
  const straight = chain.every(([, parent]) => parent !== undefined);
  let at = tip;
  let steps = 0;
  while (straight && at !== base && parents.get(at) !== undefined && steps <= chain.length) {
    at = parents.get(at) ?? base;
    steps += 1;
  }
  if (!straight || at !== base || steps !== chain.length) return { error: "the branch is not a straight line of commits from the base (a merge or an unrelated commit is in it), so nothing is pushed" };
  return { tip, commits: chain as Array<[string, string]> };
}

/** Drop the scratch ref and the delivery folder (the fetched objects stay in the Master's copy until git collects them). */
export function dropTip(master: string, ticket: string, folder: string): void {
  gitSync(master, trustedGitDir(master), ["update-ref", "-d", scratch(ticket)]);
  removeBaseFolder(folder);
}

/** Every path `commit` changes from `parent` (`diff-tree -r --raw -z`, no renames), or undefined when git fails. */
export function entriesBetween(master: string, parent: string, commit: string): TipEntry[] | undefined {
  const r = gitSync(master, trustedGitDir(master), ["diff-tree", "-r", "--raw", "-z", "--no-renames", "--no-ext-diff", parent, commit], MAX_GIT_OUTPUT);
  if (r.status !== 0) return undefined;
  const parts = r.stdout.split("\0");
  const entries: TipEntry[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const meta = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) (\S+)$/.exec(parts[i]);
    if (meta === null) return undefined;
    entries.push({ status: meta[5][0], mode: meta[2], id: meta[4], path: parts[i + 1] });
  }
  return entries;
}

/** The raw bytes of one blob; undefined when git cannot read it or it is over `cap`. */
export function blobBytes(master: string, id: string, cap: number): Buffer | undefined {
  const command = safeGitCommand(master, trustedGitDir(master), ["cat-file", "blob", id]);
  if ("refused" in command) return undefined;
  const r = spawnSync(command.file, command.args, { cwd: master, env: command.env, maxBuffer: cap, timeout: 120_000, killSignal: "SIGKILL" });
  return r.status === 0 ? r.stdout : undefined;
}

/** The identity and message of each commit past the base, as `[short id, text]` pairs, or undefined when git fails. */
export function commitTexts(master: string, commits: Array<[string, string]>): Array<[string, string]> | undefined {
  const texts: Array<[string, string]> = [];
  for (const [id] of commits) {
    const shown = gitSync(master, trustedGitDir(master), ["show", "-s", "--no-notes", "--format=%an%n%ae%n%cn%n%ce%n%B", id], MAX_GIT_OUTPUT);
    if (shown.status !== 0) return undefined;
    texts.push([id.slice(0, 8), shown.stdout]);
  }
  return texts;
}

/** The Master's copy's `origin` URL, or undefined when it has none. */
export function originUrl(master: string): string | undefined {
  const r = gitSync(master, trustedGitDir(master), ["config", "--get", "remote.origin.url"]);
  const url = r.stdout.trim();
  return r.status === 0 && url !== "" ? url : undefined;
}

/** Push the tip to `url` as `refs/heads/guild/<ticket>` (never forced), from the Master's copy, with the login from the Home; the reason it failed, or undefined. */
export async function pushTip(master: string, url: string, tip: string, ticket: string): Promise<string | undefined> {
  const r = await gitIn(master, trustedGitDir(master), ["-c", "credential.helper=!gh auth git-credential", "push", "--quiet", "--no-verify", "--no-recurse-submodules", "--", url, `${tip}:refs/heads/guild/${ticket}`], { timeoutMs: GIT_TIMEOUT_MS });
  return r.status === 0 && r.error === undefined ? undefined : `the push failed: ${reasonTail(r.output || howItEnded(r))}`;
}
