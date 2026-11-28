/**
 * Box setup for the agy Cloud Worker (ticket C2-3; ADR 0008, ADR 0010).
 * Builds the sandbox binds and boxed command for running agy inside bwrap
 * with throwaway ~/.gemini, Guild login token read-only, and cloud-cwd writable.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { boxedCommand, type Bind } from "../../guild/src/sandbox.ts";
import { makeAgyState, makeLoginState } from "./agy-state.ts";
import { LOGIN_SCOPE, LOGIN_TOKEN } from "./login.ts";

/** Escape an argument for a shell command string. */
function shellQuote(arg: string): string {
  return "'" + arg.replace(/'/g, "'\\''") + "'";
}

/** The read-only bind of the scope file, when the Guild login has it and ~/.config/antigravity exists. */
function loginScopeBinds(loginCopy: string, home: string): Bind[] {
  const source = join(loginCopy, LOGIN_SCOPE);
  if (!existsSync(source) || !existsSync(join(home, ".config", "antigravity"))) return [];
  return [{ source, target: join(home, LOGIN_SCOPE), readOnly: true }];
}

/** Build the binds and boxed command for starting agy inside bwrap in cloud-cwd. */
export function cloudBoxedCommand(
  records: string,
  login: string,
  model: string,
  prompt: string,
  cloudProject: string,
): { file: string; args: string[]; env: NodeJS.ProcessEnv; cwd: string } {
  const home = process.env.HOME ?? "";
  const cloudCwd = join(records, "cloud-cwd");
  mkdirSync(cloudCwd, { recursive: true });
  const copy = join(records, "gemini");
  const loginCopy = join(records, "agy-login");
  makeAgyState(join(home, ".gemini"), copy);
  makeLoginState(login, loginCopy);
  const binds: Bind[] = [
    { source: copy, target: join(home, ".gemini") },
    { source: join(loginCopy, LOGIN_TOKEN), target: join(home, LOGIN_TOKEN), readOnly: true },
    ...loginScopeBinds(loginCopy, home),
    { source: cloudCwd },
  ];
  const innerCmd = ["agy", "--remote-agent", "--project", cloudProject, "--mode", "auto", "--model", model, "--prompt-interactive", prompt]
    .map(shellQuote)
    .join(" ");
  const argv = ["script", "-qfc", innerCmd, "/dev/null"];
  const boxed = boxedCommand(argv, binds, cloudCwd, {
    ...process.env,
    AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
  });
  return {
    file: boxed.file,
    args: boxed.args,
    env: { ...boxed.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" },
    cwd: cloudCwd,
  };
}
