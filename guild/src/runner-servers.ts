/**
 * The Project's server list as the Runner reads it at a Ticket's base commit (day-4 ticket 07, reviewed): from git,
 * never from the Ticket's copy, so a Worker cannot change it. Absent at base: no list. A list that is not a regular
 * file of at most SERVERS_MAX_BYTES, or not valid (hook/servers.ts), is an error that Blocks the Ticket before its
 * Worker starts. A valid list comes back as one line of JSON, for the Worker's GUILD_SERVERS.
 */
import { errorMessage } from "./errors.ts";
import { parseServers, SERVERS_CONFIG, SERVERS_MAX_BYTES } from "./hook/servers.ts";
import { readBaseFile } from "./runner-base-file.ts";

/** What the Runner passes on: `env` is GUILD_SERVERS (absent when the base has no list), or `error` Blocks the Ticket. */
export type BaseServers = { env?: string; error?: string };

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
