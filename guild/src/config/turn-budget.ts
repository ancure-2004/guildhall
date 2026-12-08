/**
 * The turn budget (day-3 ticket 08). A turn is one tool call a Worker makes: the PreToolUse Rail
 * counts it in the Worker's own GUILD_STATE (turns.log, one line per call, so overlapping calls
 * never clash). Past turns.stop every tool is denied and turn-stop is written for the Runner;
 * at turns.warn the next post-invocation tells the Worker once (turn-warned is the claim, made
 * exclusively, so the message is never delivered twice). This module is the one writer of those
 * files (ADR 0006). Settings come from readConfig(); a refused file falls back to the defaults. The Runner may set
 * GUILD_TURN_STOP per Attempt, which wins over turns.stop (runner/hard-stop.ts).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CONFIG, readConfig, stopFor, type Config } from "./config.ts";
import { stateDir } from "./state.ts";

const TURNS = "turns.log";
const STOP_MARKER = "turn-stop";
const WARNED_MARKER = "turn-warned";

/**
 * The Worker's own state folder, where its turns are counted: only when the Runner set GUILD_STATE.
 * Without it there is no Worker folder, so nothing is counted, and the Home's state/ never collects turns.
 */
export function budgetDir(): string | undefined {
  return process.env.GUILD_STATE ? stateDir() : undefined;
}

/** Whether the refused-config line was already printed in this process. */
let refusalSaid = false;

/** The turn budget from guild.config.json; a refused file is said on stderr (once per process) and the defaults are used. */
export function turnBudget(): Config {
  const config = readConfig();
  if (typeof config !== "string") return config;
  if (!refusalSaid) console.error(`guild: ${config}; the turn budget uses the defaults`);
  refusalSaid = true;
  return DEFAULT_CONFIG;
}

/**
 * The hard stop for this Worker: GUILD_TURN_STOP when the Runner set it for the Attempt (the list in turns.stop moves along it),
 * else the first entry of turns.stop.
 */
export function stopNow(config: Config): number {
  const badge = Number(process.env.GUILD_TURN_STOP);
  return Number.isInteger(badge) && badge >= 1 ? badge : stopFor(config.turns.stop, 0);
}

/** Lines in a turns.log text: one per counted turn. */
const countLines = (text: string): number => text.split("\n").length - 1;

/** Turns counted so far in one Worker's state folder (0 when none yet). */
function turnsSoFar(dir: string): number {
  try {
    return countLines(readFileSync(join(dir, TURNS), "utf8"));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw err;
  }
}

/**
 * The PreToolUse count: records this tool call as one turn, then answers the hard-stop reason once
 * the count is past turns.stop (and writes the marker), or undefined while the budget holds.
 */
export function spentReason(dir: string): string | undefined {
  const stop = stopNow(turnBudget());
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, TURNS), "1\n");
  if (turnsSoFar(dir) <= stop) return undefined;
  writeFileSync(join(dir, STOP_MARKER), "");
  return `turn budget spent (${stop} of ${stop}): stop now and say what is left; this Ticket is too big and will be split`;
}

/**
 * The PostInvocation warning: the text once the count has reached turns.warn and no warning was
 * given yet (the first caller claims it), else undefined.
 */
export function takeWarning(dir: string): string | undefined {
  const config = turnBudget();
  if (turnsSoFar(dir) < config.turns.warn) return undefined;
  try {
    writeFileSync(join(dir, WARNED_MARKER), "", { flag: "wx" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return undefined;
    throw err;
  }
  return `You have used ${config.turns.warn} of ${stopNow(config)} turns. Commit your work now (git add -A && git commit -m "<what it does>"), then finish, or end Blocked naming what is left. Work left uncommitted cannot be delivered.`;
}

/** Whether a Worker's state folder holds the turn-stop marker: the Worker was denied past the hard stop. */
export function hardStopped(dir: string): boolean {
  return existsSync(join(dir, STOP_MARKER));
}

/** What the Runner reads after a Worker exits: turns used, and whether it hit the hard stop. */
export function readTurns(dir: string): { used: number; hardStopped: boolean } {
  return { used: turnsSoFar(dir), hardStopped: hardStopped(dir) };
}
