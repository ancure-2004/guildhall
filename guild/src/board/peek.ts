/** `guild peek <ticket>` (spec stories 58, 60): one Ticket's Worker log, followed like `tail -f` while it runs, at zero tokens. It only reads: nothing is written under the Home. */
import { createReadStream, statSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "../cli.ts";
import { BacklogError, findItem } from "../tickets/backlog.ts";
import { lastAttempt } from "../tickets/run-attempts.ts";
import { isCloudTicket, peekCloud } from "./peek-cloud.ts";
import { attemptDir, liveRunner } from "../runner/state.ts";

const USAGE = "peek <ticket>";
const POLL_MS = 300;
const NEWLINE = 0x0a;

/** Where peek is in one Attempt's worker.log: the bytes read so far, and the bytes after the last newline (printed once their line is complete). */
type Follow = { ticket: string; attempt: number; offset: number; pending: Buffer };

/** Whether the Ticket is in flight in a live Runner now. */
function isRunning(ticket: string): boolean {
  return liveRunner()?.inFlight.includes(ticket) ?? false;
}

/** The file's size now, and the bytes from `from` to that size (only that range is read; none while the file is missing). */
async function readNew(file: string, from: number): Promise<{ size: number; bytes: Buffer }> {
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return { size: 0, bytes: Buffer.alloc(0) };
  }
  if (size <= from) return { size, bytes: Buffer.alloc(0) };
  const parts: Buffer[] = [];
  for await (const part of createReadStream(file, { start: from, end: size - 1 })) parts.push(part as Buffer);
  return { size, bytes: Buffer.concat(parts) };
}

/** Follow an Attempt from its start: its header line, then its log as it stands. */
function start(ticket: string, attempt: number): Follow {
  process.stdout.write(`--- attempt ${attempt} of ${ticket} ---\n`);
  return { ticket, attempt, offset: 0, pending: Buffer.alloc(0) };
}

/**
 * Print what the Attempt's log gained since the last read: its complete lines, or with `flush` everything left.
 * A log that is now shorter than what was read (truncated or replaced) is read again from its start, with a note line.
 */
async function drain(f: Follow, flush: boolean): Promise<void> {
  const file = join(attemptDir(f.ticket, f.attempt), "worker.log");
  const { size, bytes: first } = await readNew(file, f.offset);
  let bytes = first;
  if (size < f.offset) {
    process.stdout.write(`--- attempt ${f.attempt}'s log got shorter; reading it again from the start ---\n`);
    f.offset = 0;
    f.pending = Buffer.alloc(0);
    ({ bytes } = await readNew(file, 0));
  }
  f.offset += bytes.length;
  f.pending = Buffer.concat([f.pending, bytes]);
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
    await drain(f, false);
    const latest = lastAttempt(ticket);
    if (latest > f.attempt) {
      await drain(f, true);
      f = start(ticket, latest);
      await drain(f, false);
    }
    if (!running) {
      await drain(f, true);
      return;
    }
    await pause();
  }
}

/**
 * `guild peek <ticket>`: checks the Ticket is in the Backlog, then prints its latest Attempt's worker.log (a cloud Ticket's screen.txt) and
 * follows it while the Ticket runs. A Ticket not running prints its last log and exits 0; one with no Attempt is said so.
 */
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
  if (isCloudTicket(ticket)) {
    await peekCloud(ticket, () => isRunning(ticket));
    return 0;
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
