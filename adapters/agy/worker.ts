#!/usr/bin/env node
/**
 * The agy Adapter the Runner runs for each Worker (day-3 ticket 11; ADR 0008). The Runner starts it with no
 * arguments, cwd the Ticket's copy of the Project, and the GUILD_* badges in the environment (the stub Adapter, which tests use in its
 * place, takes the same). It makes a throwaway agy state folder under GUILD_RECORDS (agy-state.ts), then starts agy
 * inside bwrap through sandbox.ts with the Ticket's copy (a clone of its own, nothing else of the Project), GUILD_STATE and the state copy
 * writable, the Ticket file and the Gate report read-only, and exits with agy's exit code. The launch is the one
 * adapters/agy/FACTS.md proves; the Role's own instructions come from --agent. Before any of that it checks the Guild login (login.ts):
 * a missing token (or one that is not a plain file) exits LOGIN_MISSING_EXIT, and the Worker gets a read-only copy of the login files (day-4 ticket 17). Nothing here runs agy's shell outside the box.
 * A Reviewer (GUILD_ROLE=reviewer, day-4 ticket 09) gets the Ticket's copy read-only (readOnlyBinds) and the Runner's review folder (GUILD_REVIEW_DIR:
 * the diff and the Builder's PR summary) read-only, and a prompt naming the Ticket, the standards, the diff and the PR summary.
 */
import { spawnInherit } from "../../guild/src/runner/steps.ts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "../../guild/src/config/errors.ts";
import { HOME_ROOT } from "../../guild/src/config/home-root.ts";
import { boxBinary, boxMissingMessage, boxPlatform, boxedCommand, onPath, projectBinds, readOnlyBinds, type Bind } from "../../guild/src/sandbox/sandbox.ts";
import { LOGIN_MISSING_EXIT, LOGIN_SCOPE, LOGIN_TOKEN, loginLine, tokenProblem } from "./login.ts";
import { makeThrowawayHome, removeThrowawayCopies } from "../shared/throwaway-home.ts";
import { badge, HELD_SIGNALS, parseInstallBinds, promptFor, reviewPrompt } from "../shared/worker-prompt.ts";
import { makeAgyState, makeLoginState } from "./agy-state.ts";

/** The read-only bind of the scope file, when the Guild login has it and the real ~/.config/antigravity exists (the box hides that folder, so the bind needs it to exist). */
function loginScopeBinds(loginCopy: string, home: string): Bind[] {
  const source = join(loginCopy, LOGIN_SCOPE);
  if (!existsSync(source) || !existsSync(join(home, ".config", "antigravity"))) return [];
  return [{ source, target: join(home, LOGIN_SCOPE), readOnly: true }];
}

/** Run a program with `env` and resolve with its exit code (1 when it was ended by a signal or could not start). */
async function run(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<number> {
  for (const signal of HELD_SIGNALS) process.on(signal, () => undefined);
  const r = await spawnInherit(file, args, env);
  if (r.error !== undefined) {
    console.error(`agy worker: ${r.error.message}`);
    return 1;
  }
  return r.status ?? 1;
}

/** The Adapter: check the tools and the badges, make the throwaway agy state, run agy in bwrap, remove the state, exit with agy's code. */
async function main(): Promise<number> {
  const role = badge("GUILD_ROLE");
  const ticket = badge("GUILD_TICKET");
  const ticketFile = badge("GUILD_TICKET_FILE");
  const reviewing = process.env.GUILD_ROLE === "reviewer";
  const playbook = reviewing ? "" : badge("GUILD_PLAYBOOK");
  const reviewDir = reviewing ? badge("GUILD_REVIEW_DIR") : "";
  const model = badge("GUILD_MODEL");
  const ticketCopy = badge("GUILD_PROJECT_DIR");
  const state = badge("GUILD_STATE");
  const records = badge("GUILD_RECORDS");
  const login = badge("GUILD_LOGIN_DIR");
  const attempt = Number(badge("GUILD_ATTEMPT") ?? "1");
  if ([role, ticket, ticketFile, playbook, reviewDir, model, ticketCopy, state, records, login].includes(undefined)) return 1;
  const home = process.env.HOME ?? "";
  if (home === "") {
    console.error("agy worker: HOME is not set, so there is no ~/.gemini to copy");
    return 1;
  }
  if (boxBinary() === undefined) {
    console.error(`agy worker: ${boxMissingMessage()}`);
    return 1;
  }
  if (onPath("agy") === undefined) {
    console.error("agy worker: agy is not installed (it must be on PATH)");
    return 1;
  }
  const problem = tokenProblem(login ?? "");
  if (problem !== undefined) {
    console.error(loginLine(login ?? "", problem));
    return LOGIN_MISSING_EXIT;
  }
  const installBinds = parseInstallBinds();
  if (typeof installBinds === "string") {
    console.error(`agy worker: ${installBinds}`);
    return 1;
  }
  let playbookText: string;
  const pbName = reviewing ? "review" : playbook ?? "";
  try {
    playbookText = readFileSync(join(HOME_ROOT, "playbooks", `${pbName}.md`), "utf8");
  } catch (err) {
    console.error(`agy worker: could not read playbook file: ${errorMessage(err)}`);
    return 1;
  }
  const darwin = boxPlatform() === "darwin";
  const copy = join(records ?? "", "gemini");
  const loginCopy = join(records ?? "", "agy-login");
  const throwawayHome = join(records ?? "", "home");
  try {
    if (darwin) {
      makeThrowawayHome(records ?? "");
      makeAgyState(join(home, ".gemini"), join(throwawayHome, ".gemini"));
      makeLoginState(login ?? "", throwawayHome);
    } else {
      makeAgyState(join(home, ".gemini"), copy);
      makeLoginState(login ?? "", loginCopy);
    }
    const binds: Bind[] = [
      ...(darwin ? [] : [
        { source: copy, target: join(home, ".gemini") },
        { source: join(loginCopy, LOGIN_TOKEN), target: join(home, LOGIN_TOKEN), readOnly: true },
        ...loginScopeBinds(loginCopy, home),
      ]),
      ...(reviewing ? [...readOnlyBinds(ticketCopy ?? ""), { source: reviewDir ?? "", readOnly: true }] : projectBinds(ticketCopy ?? "")),
      ...installBinds,
      { source: state ?? "" },
      { source: ticketFile ?? "", readOnly: true },
    ];
    if (process.env.GUILD_GATE_REPORT) binds.push({ source: process.env.GUILD_GATE_REPORT, readOnly: true });
    if (process.env.GUILD_MUST_FIX) binds.push({ source: process.env.GUILD_MUST_FIX, readOnly: true });
    const prompt = reviewing ? reviewPrompt(ticket ?? "", ticketFile ?? "", ticketCopy ?? "", reviewDir ?? "", playbookText) : promptFor(role ?? "", ticket ?? "", ticketFile ?? "", playbookText, ticketCopy ?? "", attempt);
    const agy = ["agy", "--new-project", "--agent", role ?? "", "--model", model ?? "", "--dangerously-skip-permissions", "-p", prompt];
    const boxed = boxedCommand(
      agy,
      binds,
      ticketCopy ?? "",
      { ...process.env, GUILD_IN_BOX: "1", AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1" },
      darwin ? { home: throwawayHome } : {},
    );
    return await run(boxed.file, boxed.args, boxed.env);
  } finally {
    removeThrowawayCopies(records ?? "");
  }
}

process.exitCode = await main();
