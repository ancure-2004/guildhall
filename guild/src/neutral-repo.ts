/**
 * The one writer of the Gate's throwaway repo (ADR 0006; day-4 ticket 16): a temp folder, made by git itself with no templates (so no
 * hooks, no exclude file and no config but git's own), that copy-changes.ts fills with the base's `.gitignore` files, or with two
 * files to diff, so git can answer about them without ever reading a Ticket's copy's config or attributes. Nothing is kept: `done`
 * removes the folder.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { safeGitCommand } from "./git-safe.ts";

/** Git output a listing or a diff may fill: large, but bounded. */
export const MAX_GIT_OUTPUT = 64 * 1024 * 1024;

/** A throwaway repo: its folder, git run in it (the exit status and stdout), a file put into it, and its removal. */
export type NeutralRepo = {
  dir: string;
  run: (args: string[], input?: string) => { status: number | null; stdout: string };
  put: (rel: string, content: string | Buffer) => void;
  done: () => void;
};

/** Make a throwaway repo. The caller calls `done` when finished, in a `finally`. */
export function neutralRepo(): NeutralRepo {
  const dir = mkdtempSync(join(tmpdir(), "guild-neutral-"));
  const run: NeutralRepo["run"] = (args, input) => {
    const command = safeGitCommand(dir, undefined, args);
    if ("refused" in command) return { status: 1, stdout: "" };
    const r = spawnSync(command.file, command.args, { cwd: dir, env: command.env, input, encoding: "utf8", maxBuffer: MAX_GIT_OUTPUT, timeout: 60_000, killSignal: "SIGKILL" });
    return { status: r.status, stdout: r.stdout ?? "" };
  };
  run(["init", "-q", "--template="]);
  const put: NeutralRepo["put"] = (rel, content) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  };
  return { dir, run, put, done: () => rmSync(dir, { recursive: true, force: true }) };
}
