/**
 * A Project file as the Runner reads it at a Ticket's base commit (day-4 tickets 07 and 15): from git, never from the
 * Ticket's copy, so a Worker cannot change what the Runner passes on (the server list, the lint command). Absent at base: no
 * text. A file that is not a regular file of at most `maxBytes` is an error that Blocks the Ticket before its Worker starts.
 */
import { trustedGitDir } from "./git-safe.ts";
import { gitIn } from "./runner-steps.ts";

/** What the base commit holds at a path: its `text`, nothing (absent), or an `error` that Blocks the Ticket. */
export type BaseFile = { text?: string; error?: string };

/** Git's stdout in `cwd`, exactly (not trimmed); undefined when git fails. */
async function gitOutput(cwd: string, args: string[]): Promise<string | undefined> {
  const r = await gitIn(cwd, trustedGitDir(cwd), args);
  return r.status === 0 && r.error === undefined ? r.output : undefined;
}

/** The file `path` at `base` in the Project (`projectDir`), read by git. */
export async function readBaseFile(projectDir: string, base: string, path: string, maxBytes: number): Promise<BaseFile> {
  const listed = await gitOutput(projectDir, ["ls-tree", "-z", base, "--", path]);
  if (listed === undefined) return { error: `${path} at the base commit could not be read` };
  if (listed.trim() === "") return {};
  const [mode = "", type = ""] = listed.split(" ");
  if (type !== "blob" || (mode !== "100644" && mode !== "100755")) return { error: `${path} at the base commit is not a regular file` };
  const object = `${base}:${path}`;
  const size = Number((await gitOutput(projectDir, ["cat-file", "-s", object])) ?? "");
  if (!Number.isFinite(size) || size > maxBytes) return { error: `${path} at the base commit is over ${maxBytes / 1024} KB or unreadable` };
  const text = await gitOutput(projectDir, ["cat-file", "blob", object]);
  return text === undefined ? { error: `${path} at the base commit could not be read` } : { text };
}
