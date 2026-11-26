/**
 * The Project's server list as the Runner reads it at a Ticket's base commit (day-4 ticket 07, reviewed): from git,
 * never from the worktree, so a Worker cannot change it. Absent at base: no list. A list that is not a regular
 * file of at most SERVERS_MAX_BYTES, or not valid (hook/servers.ts), is an error that Blocks the Ticket before its
 * Worker starts. A valid list comes back as one line of JSON, for the Worker's GUILD_SERVERS.
 */
import { errorMessage } from "./errors.ts";
import { parseServers, SERVERS_CONFIG, SERVERS_MAX_BYTES } from "./hook/servers.ts";
import { trustedGitDir } from "./git-safe.ts";
import { gitIn } from "./runner-steps.ts";

/** What the Runner passes on: `env` is GUILD_SERVERS (absent when the base has no list), or `error` Blocks the Ticket. */
export type BaseServers = { env?: string; error?: string };

/** Git's stdout in `cwd`, exactly (not trimmed); undefined when git fails. */
async function gitOutput(cwd: string, args: string[]): Promise<string | undefined> {
  const r = await gitIn(cwd, trustedGitDir(cwd), args);
  return r.status === 0 && r.error === undefined ? r.output : undefined;
}

/** The Project's server list at `base`, read by git in the Project (`projectDir`). */
export async function baseServers(projectDir: string, base: string): Promise<BaseServers> {
  const listed = await gitOutput(projectDir, ["ls-tree", "-z", base, "--", SERVERS_CONFIG]);
  if (listed === undefined) return { error: `${SERVERS_CONFIG} at the base commit could not be read` };
  if (listed.trim() === "") return {};
  const [mode = "", type = ""] = listed.split(" ");
  if (type !== "blob" || (mode !== "100644" && mode !== "100755")) {
    return { error: `${SERVERS_CONFIG} at the base commit is not a regular file` };
  }
  const object = `${base}:${SERVERS_CONFIG}`;
  const size = Number((await gitOutput(projectDir, ["cat-file", "-s", object])) ?? "");
  if (!Number.isFinite(size) || size > SERVERS_MAX_BYTES) {
    return { error: `${SERVERS_CONFIG} at the base commit is over ${SERVERS_MAX_BYTES / 1024} KB or unreadable` };
  }
  const text = await gitOutput(projectDir, ["cat-file", "blob", object]);
  if (text === undefined) return { error: `${SERVERS_CONFIG} at the base commit could not be read` };
  try {
    parseServers(text);
  } catch (err) {
    return { error: errorMessage(err).split("\n")[0] };
  }
  return { env: JSON.stringify(JSON.parse(text)) };
}
