/** `guild peek <ticket>` (spec stories 58, 60): one Ticket's Worker log, followed like `tail -f` while it runs, at zero tokens. It only reads: nothing is written under the Home. */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "./cli.ts";
import { BacklogError, findItem } from "./backlog.ts";
import { lastAttempt } from "./board-data.ts";
import { attemptDir, liveRunner } from "./runner-state.ts";

const USAGE = "peek <ticket>";
const POLL_MS = 300;
const NEWLINE = 0x0a;

/** Where peek is in one Attempt's worker.log: the bytes read so far, and the bytes after the last newline (printed once their line is complete). */
type Follow = { ticket: string; attempt: number; offset: number; pending: Buffer };

/** Whether the Ticket is in flight in a live Runner now. */
function isRunning(ticket: string): boolean {
  return liveRunner()?.inFlight.includes(ticket) ?? false;
}

/** The bytes of an Attempt's worker.log from `from` on (none while the file does not exist yet, or has not grown). */
function readFrom(file: string, from: number): Buffer {
  try {
    if (statSync(file).size <= from) return Buffer.alloc(0);
    return readFileSync(file).subarray(from);
  } catch {
    return Buffer.alloc(0);
  }
}

/** Follow an Attempt from its start: its header line, then its log as it stands. */
function start(ticket: string, attempt: number): Follow {
  process.stdout.write(`--- attempt ${attempt} of ${ticket} ---\n`);
  return { ticket, attempt, offset: 0, pending: Buffer.alloc(0) };
}

/** Print what the Attempt's log gained since the last read: its complete lines, or with `flush` everything left. */
function drain(f: Follow, flush: boolean): void {
  const chunk = readFrom(join(attemptDir(f.ticket, f.attempt), "worker.log"), f.offset);
  f.offset += chunk.length;
  f.pending = Buffer.concat([f.pending, chunk]);
  const cut = flush ? f.pending.length : f.pending.lastIndexOf(NEWLINE) + 1;
  if (cut > 0) process.stdout.write(f.pending.subarray(0, cut));
  f.pending = f.pending.subarray(cut);
}

/** Wait for the next poll (a timer, not a busy loop). */
const pause = () => new Promise((done) => setTimeout(done, POLL_MS));

/**
 * Follow the Ticket until it leaves running. Each pass reads the Ticket's state first, so a line written
 * before the Ticket leaves running is printed by the pass that sees it leave; a new Attempt (a higher number)
 * is switched to only after the old one's log is printed in full.
 */
async function follow(ticket: string, first: number): Promise<void> {
  let f = start(ticket, first);
  for (;;) {
    const running = isRunning(ticket);
    drain(f, false);
    const latest = lastAttempt(ticket);
    if (latest > f.attempt) {
      drain(f, true);
      f = start(ticket, latest);
      drain(f, false);
    }
    if (!running) {
      drain(f, true);
      return;
    }
    await pause();
  }
}

/** The one line peek prints for a Ticket with no Attempt (its run records do not exist). */
async function peek(args: string[]): Promise<number> {
  const ticket = args[0];
  if (ticket === undefined || args.length > 1) {
    console.error(`guild peek: usage: guild ${USAGE}`);
    return 1;
  }
  const found = findItem(ticket, "ticket");
  if ("problem" in found) {
    console.error(`guild: ${found.problem}`);
    return 1;
  }
  const attempt = lastAttempt(ticket);
  if (attempt === 0 && !isRunning(ticket)) {
    console.log(`${ticket} has no Attempt yet`);
    return 0;
  }
  await follow(ticket, Math.max(1, attempt));
  return 0;
}

/** Peek, with a Backlog that cannot be read reported in one line. */
async function guardedPeek(args: string[]): Promise<number> {
  try {
    return await peek(args);
  } catch (e) {
    if (e instanceof BacklogError) {
      console.error(`guild: ${e.message}`);
      return 1;
    }
    throw e;
  }
}

export const peekCommand: Command = {
  name: "peek",
  usage: USAGE,
  summary: "Follow one Ticket's Worker log while it runs (zero tokens)",
  run: guardedPeek,
};
