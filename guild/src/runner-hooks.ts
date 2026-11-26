/**
 * The Rails in a Ticket's copy (day-3 ticket 04, day-4 ticket 16): written into the copy before every Attempt without running git
 * there (boxed code may have rewritten the copy's git folder), and hidden from git once, when the copy is made, before any
 * boxed code has touched it.
 */
import { hideWorkerHooks, writeAgyWorkerHooks } from "../../adapters/agy/install.ts";
import { InstallLog } from "../../adapters/install-log.ts";
import { errorMessage } from "./errors.ts";
import { trustedGitDir } from "./git-safe.ts";
import { HOME_ROOT } from "./home-root.ts";

/** Put the Rails into the Ticket's copy (no git runs there); the reason it could not, or undefined. */
export function writeHooks(copy: string): string | undefined {
  const log = new InstallLog();
  try {
    writeAgyWorkerHooks({ homeRoot: HOME_ROOT, copy: true }, copy, log);
  } catch (err) {
    return errorMessage(err);
  }
  return log.conflicts[0];
}

/** Hide the Rails file from git in a copy just made, before any boxed code has touched it; the reason it could not, or undefined. */
export function hideHooks(copy: string): string | undefined {
  const gitDir = trustedGitDir(copy);
  if (gitDir === undefined) return `${copy}/.git is not a folder`;
  try {
    hideWorkerHooks(copy, gitDir, new InstallLog());
  } catch (err) {
    return errorMessage(err);
  }
  return undefined;
}
