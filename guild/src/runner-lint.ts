/**
 * The Project's lint command as the Runner reads it at a Ticket's base commit (day-4 ticket 15), the way runner-servers.ts
 * reads the server list: from git, never from the Ticket's copy, so a Worker cannot change it. Absent at base: no lint. A config
 * that is not a regular file of at most LINT_MAX_BYTES, or not valid (hook/lint.ts), is an error that Blocks the Ticket
 * before its Worker starts, naming the file. A valid one comes back as one line of JSON, for the Worker's GUILD_LINT, and as
 * the command the Gate lints with.
 */
import { errorMessage } from "./errors.ts";
import { LINT_CONFIG, LINT_MAX_BYTES, parseLint } from "./hook/lint.ts";
import { readBaseFile } from "./runner-base-file.ts";

/** What the Runner passes on: `env` (GUILD_LINT, one line of JSON) and `command` are absent when the base has no lint, or `error` Blocks the Ticket. */
export type BaseLint = { env?: string; command?: string[]; error?: string };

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
