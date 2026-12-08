/**
 * Project files read at a Ticket's base commit (day-4 tickets 07 and 15): from git, never from the
 * Ticket's copy, so a Worker cannot change what the Runner passes on (the server list, the lint command).
 * Absent at base: no text. A file that is not a regular file of at most `maxBytes` or is invalid
 * is an error that Blocks the Ticket before its Worker starts.
 */
import { errorMessage } from "../config/errors.ts";
import { trustedGitDir } from "../sandbox/git-safe.ts";
import { LINT_CONFIG, LINT_MAX_BYTES, parseLint } from "../hook/lint.ts";
import { parseServers, SERVERS_CONFIG, SERVERS_MAX_BYTES } from "../hook/servers.ts";
import { gitIn } from "../runner/steps.ts";

/** What the base commit holds at a path: its `text`, nothing (absent), or an `error` that Blocks the Ticket. */
export type BaseFile = { text?: string; error?: string };

/** What the Runner passes on: `env` (GUILD_LINT, one line of JSON) and `command` are absent when the base has no lint, or `error` Blocks the Ticket. */
export type BaseLint = { env?: string; command?: string[]; error?: string };

/** What the Runner passes on: `env` is GUILD_SERVERS (absent when the base has no list), or `error` Blocks the Ticket. */
export type BaseServers = { env?: string; error?: string };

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

/** The Project's lint config at `base`, read by git in the Project (`projectDir`). */
export async function baseLint(projectDir: string, base: string): Promise<BaseLint> {
  const file = await readBaseFile(projectDir, base, LINT_CONFIG, LINT_MAX_BYTES);
  if (file.text === undefined) return file.error === undefined ? {} : { error: file.error };
  try {
    const command = parseLint(file.text);
    return { command, env: JSON.stringify({ command }) };
  } catch (err) {
    return { error: errorMessage(err).split("\n")[0] };
  }
}

/** The Project's server list at `base`, read by git in the Project (`projectDir`). */
export async function baseServers(projectDir: string, base: string): Promise<BaseServers> {
  const file = await readBaseFile(projectDir, base, SERVERS_CONFIG, SERVERS_MAX_BYTES);
  if (file.text === undefined) return file.error === undefined ? {} : { error: file.error };
  try {
    parseServers(file.text);
  } catch (err) {
    return { error: errorMessage(err).split("\n")[0] };
  }
  return { env: JSON.stringify(JSON.parse(file.text)) };
}
