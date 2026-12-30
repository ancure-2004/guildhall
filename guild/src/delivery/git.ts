/**
 * The git side of delivery (day-4 ticket 10; ticket 16's rules). The Runner never runs git in a Ticket's copy once boxed code has
 * touched it, so the branch reaches the Master's copy as a bundle made INSIDE the Box:
 * - bundleTip: `git bundle create` runs boxed in the copy (copy and one fresh delivery folder writable, throwaway HOME, the Gate
 *   step timeout) and writes the branch's commits past the base into that folder; the file must be a regular file under BUNDLE_CAP;
 * - fetchBundle: in the Master's copy, through git-safe.ts, `git bundle verify` and a fetch of the bundle into a scratch ref (fsck on,
 *   refspec on the command line); the history must be a straight line from the base (no merge or root commit);
 * - entriesBetween, blobBytes, commitObjects: what the checks in delivery/scan.ts read, all from the Master's copy;
 * - pushTip: the Master's copy pushes the tip to the `origin` URL it holds, with the login from the Home (`gh auth git-credential`).
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { gitSync, gitUntrustedCopy, trustedGitDir } from "../sandbox/git-safe.ts";
import { MAX_GIT_OUTPUT } from "../project/neutral-repo.ts";
import { tailOrWithheld } from "../config/private-words.ts";
import { isSafeRefPart } from "../project/ref-names.ts";
import type { TicketHeader } from "../tickets/ticket.ts";
import { newHome, stepCaches, type StepHomes } from "../runner/home.ts";
import { makeDeliveryFolder, removeRunnerPath, removeDeliveryLeftovers } from "../runner/state.ts";
import { exec, gateStepTimeoutMs, gitIn, howItEnded, inheritedEnv, reasonTail, runSync } from "../runner/steps.ts";
import { boxBinary, boxMissingMessage, boxedCommand, projectBinds } from "../sandbox/sandbox.ts";

/** The last lines of a program's output for a Block reason, withheld when they name a private word. */
export const safeTail = (output: string): string => tailOrWithheld(output, reasonTail(output));

/** `owner/repo` of a GitHub https URL or a local path (a bare repo standing in for GitHub in tests), else undefined. */
export function repoOf(url: string): string | undefined {
  if (!/^(https:\/\/github\.com\/|file:\/\/\/|\/)/.test(url)) return undefined;
  const parts = url.replace(/\/+$/, "").replace(/\.git$/, "").split("/");
  const [owner, name] = parts.slice(-2);
  return owner !== undefined && name !== undefined && /^[\w.-]+$/.test(owner) && /^[\w.-]+$/.test(name) ? `${owner}/${name}` : undefined;
}

/** How long the fetch and the push may take: 5 minutes each. */
const GIT_TIMEOUT_MS = 5 * 60_000;

/** The biggest bundle taken from a Ticket's copy (200 MB); a bigger branch Blocks. */
export const BUNDLE_CAP = 200 * 1024 * 1024;

/** The most commits a branch may hold (the Runner makes git calls per commit); more Blocks: split the Ticket. */
export const MAX_COMMITS = 100;

/** The first line of the only bundle format taken. */
const BUNDLE_HEADER = "# v2 git bundle\n";

/** One path a commit changes from its parent: status letter (A, M, D, T ...), new mode and blob id. */
export type TipEntry = { status: string; mode: string; id: string; path: string };

/** The scratch ref a fetched tip is held under in the Master's copy. */
const scratch = (ticket: string): string => `refs/guild-delivery/${ticket}`;

/** Whether every slash-separated segment of a branch name is safe for a git ref. */
function isSafeBranchName(branch: string): boolean {
  const parts = branch.split("/");
  return parts.length >= 1 && parts.length <= 3 && parts.every((part) => isSafeRefPart(part));
}

/** Resolve a stored branch id (`feat/slug` or legacy bare ticket id) to its full git branch name. */
export function resolveBranchName(branchOrId: string): string {
  return branchOrId.includes("/") ? branchOrId : `guild/${branchOrId}`;
}

/** Generate an industry-standard branch name (`feat/`, `fix/`, `docs/`, `refactor/`) from a Ticket's header and id. */
export function branchNameForTicket(header: Pick<TicketHeader, "kind" | "playbook" | "title">, id: string): string {
  const prefix = header.kind === "docs"
    ? "docs"
    : header.kind === "refactor"
      ? "refactor"
      : header.playbook === "bug-fix"
        ? "fix"
        : "feat";
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rawTitle = header.title.replace(new RegExp(`^${escapedId}\\s*:\\s*`, "i"), "");
  const slugify = (text: string): string =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50)
      .replace(/-+$/g, "");
  const slug = slugify(rawTitle) || slugify(id) || "ticket";
  return `${prefix}/${slug}`;
}

/** The branch's bundle, made inside the Box: its file and the folder to remove after, or why not. */
export async function bundleTip(copy: string, ticket: string, base: string, records: string, homes: StepHomes, branchId = ticket): Promise<{ file: string; folder: string } | { error: string }> {
  const branch = resolveBranchName(branchId);
  if (!isSafeRefPart(ticket)) return { error: `the Ticket id ${ticket} cannot be used in a branch name` };
  if (!isSafeBranchName(branch)) return { error: `the branch name ${branch} cannot be used in a git ref` };
  if (boxBinary() === undefined) return { error: boxMissingMessage() };
  removeDeliveryLeftovers(records);
  const folder = makeDeliveryFolder(records);
  const file = join(folder, "delivery.bundle");
  const trusted = trustedGitDir(copy);
  if (trusted === undefined) return { error: `${copy}/.git is not a git folder` };
  const safe = gitUntrustedCopy(copy, trusted, ["bundle", "create", "--quiet", file, `refs/heads/${branch}`, `^${base}`], inheritedEnv());
  const failed = (why: string): { error: string } => {
    removeRunnerPath(folder);
    return { error: why };
  };
  if ("refused" in safe) return failed(safe.refused);
  const boxed = boxedCommand([safe.file, ...safe.args], [...projectBinds(copy), { source: folder }], copy, safe.env, { home: newHome(homes), ...stepCaches(homes) });
  const e = await exec(boxed.file, boxed.args, copy, boxed.env, { detached: true, timeoutMs: gateStepTimeoutMs(), stopGroupOnExit: true });
  if (e.status !== 0 || e.error !== undefined) return failed(`the branch could not be bundled in the Box (${howItEnded(e)}): ${safeTail(e.output)}`);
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
export async function fetchBundle(master: string, file: string, ticket: string, base: string, branchId = ticket): Promise<{ tip: string; commits: Array<[string, string]> } | { error: string }> {
  const trusted = trustedGitDir(master);
  const head = await exec("head", ["-c", String(BUNDLE_HEADER.length), file], master, inheritedEnv(), { timeoutMs: 30_000 });
  if (head.output !== BUNDLE_HEADER) return { error: "the branch's bundle is not a v2 git bundle, so it is not read" };
  const verified = await gitIn(master, trusted, ["bundle", "verify", "--quiet", "--", file], { timeoutMs: GIT_TIMEOUT_MS });
  if (verified.status !== 0 || verified.error !== undefined) return { error: `the branch's bundle did not verify: ${safeTail(verified.output || howItEnded(verified))}` };
  const branch = resolveBranchName(branchId);
  const fetched = await gitIn(master, trusted, ["-c", "fetch.fsckObjects=true", "-c", "transfer.fsckObjects=true", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", file, `+refs/heads/${branch}:${scratch(ticket)}`], { timeoutMs: GIT_TIMEOUT_MS });
  if (fetched.status !== 0 || fetched.error !== undefined) return { error: `could not fetch the Ticket's branch from its bundle: ${safeTail(fetched.output || howItEnded(fetched))}` };
  const tip = gitSync(master, trusted, ["rev-parse", "--verify", "--quiet", `${scratch(ticket)}^{commit}`]).stdout.trim();
  if (tip === "") return { error: "the Ticket's branch has no commit" };
  if (tip === base) return { error: "the Ticket's branch has no commit past the base, so there is nothing to deliver" };
  const chain = commitChain(master, base, tip);
  if (chain === undefined) return { error: "the branch's commits could not be listed" };
  if (chain.length > MAX_COMMITS) return { error: `the branch has ${chain.length} commits, over the ${MAX_COMMITS} a PR may hold: split the Ticket` };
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
  removeRunnerPath(folder);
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
  return blobBytesOf(master, ["cat-file", "blob", id], cap);
}

/** The raw stdout of one read-only git call in the Master's copy, at most `cap` bytes; undefined when git fails. */
function blobBytesOf(master: string, args: string[], cap = MAX_GIT_OUTPUT): Buffer | undefined {
  const trusted = trustedGitDir(master);
  if (trusted === undefined) throw new Error(`${master}/.git is not a git folder`);
  const command = gitUntrustedCopy(master, trusted, args);
  if ("refused" in command) return undefined;
  const r = runSync(command.file, command.args, { cwd: master, env: command.env, maxBuffer: cap, timeout: 120_000, killSignal: "SIGKILL" });
  return r.status === 0 ? r.stdout : undefined;
}

/** The whole raw commit object of each commit past the base (every header, signature and encoding line, and the message), as `[short id, bytes]` pairs, or undefined when git fails. */
export function commitObjects(master: string, commits: Array<[string, string]>): Array<[string, Buffer]> | undefined {
  const objects: Array<[string, Buffer]> = [];
  for (const [id] of commits) {
    const raw = blobBytesOf(master, ["cat-file", "commit", id]);
    if (raw === undefined) return undefined;
    objects.push([id.slice(0, 8), raw]);
  }
  return objects;
}

/** The Master's copy's `origin` URL, or undefined when it has none. */
export function originUrl(master: string): string | undefined {
  const r = gitSync(master, trustedGitDir(master), ["config", "--get", "remote.origin.url"]);
  const url = r.stdout.trim();
  return r.status === 0 && url !== "" ? url : undefined;
}

/** Push the tip to `url` as `refs/heads/<branch>` (derived from the Ticket header, or the parent's branch for a follow-up; never forced), from the Master's copy, with the login from the Home; the reason it failed, or undefined. */
export async function pushTip(master: string, url: string, tip: string, branchId: string, followUp = false): Promise<string | undefined> {
  const branch = resolveBranchName(branchId);
  const r = await gitIn(master, trustedGitDir(master), ["-c", "credential.helper=!gh auth git-credential", "push", "--quiet", "--no-verify", "--no-recurse-submodules", "--", url, `${tip}:refs/heads/${branch}`], { timeoutMs: GIT_TIMEOUT_MS });
  if (r.status === 0 && r.error === undefined) return undefined;
  if (followUp && /rejected|non-fast-forward|fetch first/.test(r.output)) return `the push was rejected: another follow-up or a person pushed to ${branch} first, so nothing was changed; check the branch by hand`;
  return `the push failed: ${safeTail(r.output || howItEnded(r))}`;
}

/**
 * A cloud Ticket's branch before its PR (C5.1): the copy's tip must be the commit its Cloud Worker pushed and the Gate checked, and
 * `<branch>` on origin must still point at it (`ls-remote`, the URL on the command line, the Home's login). The reason not, or undefined.
 */
export async function cloudTipCheck(master: string, url: string, branchId: string, tip: string, checked: string): Promise<string | undefined> {
  const branch = resolveBranchName(branchId);
  if (tip !== checked) return `the copy's tip ${tip.slice(0, 8)} is not the ${checked.slice(0, 8)} the Gate checked, so no PR is opened`;
  const r = await gitIn(master, trustedGitDir(master), ["-c", "credential.helper=!gh auth git-credential", "ls-remote", "--heads", "--", url, `refs/heads/${branch}`], { timeoutMs: GIT_TIMEOUT_MS });
  if (r.status !== 0 || r.error !== undefined) return `could not read ${branch} on origin: ${safeTail(r.output || howItEnded(r))}`;
  const onOrigin = r.output.trim().split(/\s+/)[0] ?? "";
  return onOrigin === checked ? undefined : `the branch moved after the Gate: ${checked.slice(0, 8)} != ${onOrigin.slice(0, 8) || "gone"}`;
}
