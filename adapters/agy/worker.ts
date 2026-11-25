#!/usr/bin/env node
/**
 * The agy Adapter the Runner runs for each Worker (day-3 ticket 11; ADR 0008). Same contract as the stub: no
 * arguments, cwd the worktree, the GUILD_* badges in the environment. It makes a throwaway agy state folder
 * (agy-state.ts), then starts agy inside bwrap (sandbox.ts) with the worktree, the Project's git common dir and
 * GUILD_STATE writable, and exits with agy's exit code. The launch is the one adapters/agy/FACTS.md proves; the
 * Role's own instructions come from --agent. Nothing here runs agy's shell outside the box.
 */
import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { HOME_ROOT } from "../../guild/src/home-root.ts";
import { bwrapBinary, BWRAP_MISSING, boxOptions, gitCommonBind, gitCommonDir, onPath, type Bind } from "../../guild/src/sandbox.ts";
import { makeAgyState, removeAgyState } from "./agy-state.ts";

/** The signals the Adapter holds while agy ends, so it stays alive to remove the throwaway copy. */
const HELD_SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT", "SIGHUP"];

/** The value of a badge the Runner sets, or a one-line refusal when it is missing. */
function badge(name: string): string | undefined {
  const value = process.env[name];
  if (value === undefined || value === "") {
    console.error(`agy worker: ${name} is not set (the Runner sets it for each Worker)`);
    return undefined;
  }
  return value;
}

/** The prompt: the Ticket, its Playbook, the worktree, and on a later Attempt the Gate report to read first. */
function promptFor(role: string, ticket: string, ticketFile: string, playbook: string, worktree: string, attempt: number): string {
  const lines = [
    `you are the ${role} Worker for Ticket ${ticket}; read the Ticket at ${ticketFile} and follow the Playbook at ${join(HOME_ROOT, "playbooks", `${playbook}.md`)}.`,
    `You work only in ${worktree} and commit your work there. When done, end with your FOUND (not fixed) section.`,
  ];
  if (attempt > 1) {
    lines.push(`This is Attempt ${attempt}. The Gate refused the last Attempt; read its Gate report first: ${process.env.GUILD_GATE_REPORT ?? ""}`);
  }
  return lines.join(" ");
}

/** Run a program and resolve with its exit code (1 when it was ended by a signal or could not start). */
function run(file: string, args: string[]): Promise<number> {
  return new Promise((done) => {
    for (const signal of HELD_SIGNALS) process.on(signal, () => undefined);
    const child = spawn(file, args, { stdio: "inherit", env: process.env });
    child.on("error", (err) => {
      console.error(`agy worker: ${err.message}`);
      done(1);
    });
    child.on("exit", (code) => done(code ?? 1));
  });
}

/** The Adapter: check the tools, make the throwaway agy state, run agy in bwrap, remove the state, exit with agy's code. */
async function main(): Promise<number> {
  const role = badge("GUILD_ROLE");
  const ticket = badge("GUILD_TICKET");
  const ticketFile = badge("GUILD_TICKET_FILE");
  const playbook = badge("GUILD_PLAYBOOK");
  const model = badge("GUILD_MODEL");
  const worktree = badge("GUILD_PROJECT_DIR");
  const state = badge("GUILD_STATE");
  const attempt = Number(badge("GUILD_ATTEMPT") ?? "1");
  if ([role, ticket, ticketFile, playbook, model, worktree, state].includes(undefined)) return 1;
  const bwrap = bwrapBinary();
  if (bwrap === undefined) {
    console.error(`agy worker: ${BWRAP_MISSING}: install bubblewrap (or set GUILD_BWRAP)`);
    return 1;
  }
  if (onPath("agy") === undefined) {
    console.error("agy worker: agy is not installed (it must be on PATH)");
    return 1;
  }
  const common = gitCommonDir(worktree ?? "");
  if (common === undefined) {
    console.error(`agy worker: ${worktree} is not a git worktree`);
    return 1;
  }
  const records = resolve(state ?? "", "..");
  const copy = join(records, "gemini");
  const home = process.env.HOME ?? "";
  try {
    makeAgyState(join(home, ".gemini"), copy);
    const binds: Bind[] = [
      { source: copy, target: join(home, ".gemini") },
      { source: worktree ?? "" },
      gitCommonBind(common),
      { source: state ?? "" },
    ];
    const prompt = promptFor(role ?? "", ticket ?? "", ticketFile ?? "", playbook ?? "", worktree ?? "", attempt);
    const agy = ["agy", "--new-project", "--agent", role ?? "", "--model", model ?? "", "--dangerously-skip-permissions", "-p", prompt];
    return await run(bwrap, [...boxOptions(binds, worktree ?? ""), ...agy]);
  } finally {
    removeAgyState(copy);
  }
}

process.exitCode = await main();
