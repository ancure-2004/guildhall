/**
 * The git side of delivery (day-4 ticket 10; ticket 16's rules). Git runs only in the Master's copy, through git-safe.ts, never in a
 * Ticket's copy a boxed program has touched:
 * - fetchTip: the Ticket's branch is fetched FROM its copy into the Master's copy as objects only (the path and refspec are on the
 *   command line, every object is checked by fsck, no ref of the Project is touched, only a scratch ref that is deleted after);
 * - tipProblem: what the branch changes from the base must be exactly what the Gate checked, path by path and blob by blob (its
 *   fingerprint of the copy's changed files); a file force-added past the base's .gitignore, a committed link, submodule or
 *   `.git` path, a checked file left uncommitted: all refused;
 * - tipTexts: the text the privacy check reads (every changed file's new content, its path, each commit's identity and message);
 * - pushTip: the Master's copy pushes the tip to the `origin` URL it holds, refspec on the command line, with the login from the
 *   Home (`gh auth git-credential`), never from the Ticket's copy.
 */
import { gitSync, trustedGitDir } from "./git-safe.ts";
import { MAX_GIT_OUTPUT } from "./neutral-repo.ts";
import type { CopyChanges } from "./copy-changes.ts";
import { gitIn, howItEnded, reasonTail } from "./runner-steps.ts";

/** How long the fetch and the push may take: 5 minutes each. */
const GIT_TIMEOUT_MS = 5 * 60_000;

/** What a Ticket id must look like to be used in a ref name and a refspec. */
export const SAFE_REF_PART = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** One path the branch changes from the base: its status letter (A, M, D, T ...), new mode and new blob id. */
export type TipEntry = { status: string; mode: string; id: string; path: string };

/** The scratch ref a fetched tip is held under in the Master's copy. */
const scratch = (ticket: string): string => `refs/guild-delivery/${ticket}`;

/** Fetch the Ticket's branch from its copy into the Master's copy; the tip commit, or why not. The branch must descend from `base`. */
export async function fetchTip(master: string, copy: string, ticket: string, base: string): Promise<{ tip: string } | { error: string }> {
  if (!SAFE_REF_PART.test(ticket) || ticket.includes("..") || ticket.endsWith(".lock")) return { error: `the Ticket id ${ticket} cannot be used in a branch name` };
  const trusted = trustedGitDir(master);
  const fetched = await gitIn(master, trusted, ["-c", "fetch.fsckObjects=true", "-c", "transfer.fsckObjects=true", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", copy, `+refs/heads/guild/${ticket}:${scratch(ticket)}`], { timeoutMs: GIT_TIMEOUT_MS });
  if (fetched.status !== 0 || fetched.error !== undefined) return { error: `could not fetch the Ticket's branch from its copy: ${reasonTail(fetched.output || howItEnded(fetched))}` };
  const tip = gitSync(master, trusted, ["rev-parse", "--verify", "--quiet", `${scratch(ticket)}^{commit}`]);
  if (tip.status !== 0) return { error: "the Ticket's branch has no commit" };
  const id = tip.stdout.trim();
  if (id === base) return { error: "the Ticket's branch has no commit past the base, so there is nothing to deliver" };
  if (gitSync(master, trusted, ["merge-base", "--is-ancestor", base, id]).status !== 0) return { error: "the Ticket's branch does not descend from the base" };
  return { tip: id };
}

/** Drop the scratch ref (the fetched objects stay in the Master's copy until git collects them). */
export function dropTip(master: string, ticket: string): void {
  gitSync(master, trustedGitDir(master), ["update-ref", "-d", scratch(ticket)]);
}

/** Every path the tip changes from the base (`diff-tree -r --raw -z`, no renames), or undefined when git fails. */
export function tipEntries(master: string, base: string, tip: string): TipEntry[] | undefined {
  const r = gitSync(master, trustedGitDir(master), ["diff-tree", "-r", "--raw", "-z", "--no-renames", "--no-ext-diff", base, tip], MAX_GIT_OUTPUT);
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

/**
 * Why the tip is not what the Gate checked, or undefined when it is: every path it changes is a regular file whose mode and blob
 * match the Gate's fingerprint of the copy (or a deletion of a path the copy lost), none has a `.git` part, and every path the Gate
 * saw changed is in the tip.
 */
export function tipProblem(entries: TipEntry[], changes: CopyChanges): string | undefined {
  for (const e of entries) {
    if (e.path.split("/").some((part) => part.toLowerCase() === ".git")) return `${e.path} is a git folder path, which is never pushed`;
    const seen = changes.signature.get(e.path);
    const same = e.status === "D" ? seen === "gone" : (e.mode === "100644" || e.mode === "100755") && seen === `${e.mode} ${e.id}`;
    if (!same) return `${e.path} is in the branch but is not what the Gate checked (a file past the base's .gitignore, a link or another version): nothing pushed`;
  }
  const inTip = new Set(entries.map((e) => e.path));
  const left = changes.files.find((f) => !inTip.has(f));
  return left === undefined ? undefined : `${left} was changed in the copy but is not committed on the branch: nothing pushed`;
}

/** The text of one blob, or undefined when it is binary or git cannot read it. */
export function blobText(master: string, id: string): string | undefined {
  const r = gitSync(master, trustedGitDir(master), ["cat-file", "blob", id], MAX_GIT_OUTPUT);
  return r.status !== 0 || r.stdout.includes("\0") ? undefined : r.stdout;
}

/** The identity and message of each commit past the base, as `[short id, text]` pairs, or undefined when git fails. */
export function commitTexts(master: string, base: string, tip: string): Array<[string, string]> | undefined {
  const trusted = trustedGitDir(master);
  const ids = gitSync(master, trusted, ["rev-list", `${base}..${tip}`]);
  if (ids.status !== 0) return undefined;
  const texts: Array<[string, string]> = [];
  for (const id of ids.stdout.split("\n").filter(Boolean)) {
    const shown = gitSync(master, trusted, ["show", "-s", "--no-notes", "--format=%an%n%ae%n%cn%n%ce%n%B", id], MAX_GIT_OUTPUT);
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
