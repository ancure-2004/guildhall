/**
 * What a Cloud Worker's Project has on origin (Day 6 tickets C2-2, C3.1; ADR 0010): its owner/repo and its
 * branches with their commits. Git runs only in the Master's copy, through gitIn and the trusted git folder.
 */
import { trustedGitDir } from "../../guild/src/git-safe.ts";
import { gitIn } from "../../guild/src/runner/steps.ts";

/** Parse owner/repo from an origin URL or file path. */
export function repoOfOrigin(url: string): string | undefined {
  const cleaned = url.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const parts = cleaned.split(/[/:]/).filter(Boolean);
  if (parts.length < 2) return undefined;
  const [owner, name] = parts.slice(-2);
  return `${owner}/${name}`;
}

/** The Master's copy's origin URL, or undefined when it cannot be read. */
export async function originUrl(projectDir: string): Promise<string | undefined> {
  const r = await gitIn(projectDir, trustedGitDir(projectDir), ["config", "--get", "remote.origin.url"]);
  if (r.status !== 0 || r.error !== undefined || !r.output.trim()) return undefined;
  return r.output.trim();
}

/** Every branch on origin (name without refs/heads/) with its commit sha, from one ls-remote; undefined on failure. */
export async function remoteHeads(projectDir: string): Promise<Map<string, string> | undefined> {
  const url = await originUrl(projectDir);
  if (url === undefined) return undefined;
  const r = await gitIn(projectDir, trustedGitDir(projectDir), ["-c", "credential.helper=!gh auth git-credential", "ls-remote", "--heads", "--", url]);
  if (r.status !== 0 || r.error !== undefined) return undefined;
  const heads = new Map<string, string>();
  for (const line of r.output.split("\n")) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (sha && ref?.startsWith("refs/heads/")) heads.set(ref.slice("refs/heads/".length), sha);
  }
  return heads;
}

/** The commit sha of one branch on origin, or undefined when it is absent or origin cannot be read. */
export async function remoteBranchCommit(projectDir: string, branch: string): Promise<string | undefined> {
  return (await remoteHeads(projectDir))?.get(branch);
}
