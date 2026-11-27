/** Shared setup for the board tests: a temp Home with Tickets in every state and a live Runner's state files. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSync, startProcess } from "./harness.ts";
import { queue, setup, type Run } from "./runner-setup.ts";

/** Run the Backlog tool itself on the temp Backlog, so a state the Runner would set can be set by hand. */
function tool(t: Run, ...args: string[]): void {
  const r = runSync("tasks-axi", [...args, "--file", t.env.GUILD_BACKLOG], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`tasks-axi ${args.join(" ")}: ${r.stderr}${r.stdout}`);
}

/** Add a Ticket entry straight to the Backlog (no Ticket file), optionally held. */
export function addTicket(t: Run, id: string, hold?: { kind: "external" | "captain"; reason: string }): void {
  tool(t, "add", id, `${id}: a Ticket`, "--kind", "ticket", "--repo", "herald", "--body", "x");
  if (hold) tool(t, "hold", id, "--kind", hold.kind, "--reason", hold.reason);
}

export type BoardFixture = { t: Run; stop: () => void };

/**
 * A Home with H-02 running (attempt 2, 23 turns, builder), H-03 holding the Verifier and H-04 waiting for it,
 * `ready` Ready Tickets (H-10 on), `blocked` Blocked Tickets (H-20 on), and three Requests: two plain and one
 * found by H-10, which ended today with an urgent FOUND item. The Runner is a live process whose command line names guild
 * (/proc/<pid>/cmdline is what the Home checks).
 */
export async function boardHome(opts: { ready?: number; blocked?: number } = {}): Promise<BoardFixture> {
  const t = setup();
  await queue(t, "H-02");
  mkdirSync(join(t.state, "runs/H-02/attempt-1/state"), { recursive: true });
  mkdirSync(join(t.state, "runs/H-02/attempt-2/state"), { recursive: true });
  writeFileSync(join(t.state, "runs/H-02/attempt-2/state/turns.log"), "1\n".repeat(23));
  addTicket(t, "H-03");
  addTicket(t, "H-04");
  for (let i = 0; i < (opts.ready ?? 1); i++) addTicket(t, `H-1${i}`, { kind: "external", reason: `Ready: https://github.com/o/r/pull/${18 + i}` });
  for (let i = 0; i < (opts.blocked ?? 1); i++) addTicket(t, `H-2${i}`, { kind: "captain", reason: i === 0 ? "Seam tests: exit 2" : `Blocked for reason ${i} that goes on and on and on and on and on` });
  tool(t, "add", "rq-1", "first plain Request", "--kind", "request", "--repo", "herald", "--body", "first plain Request");
  tool(t, "add", "rq-2", "second plain Request", "--kind", "request", "--repo", "home", "--body", "second plain Request");
  const found = "the cache never expires (found by Ticket H-10)";
  tool(t, "add", "rq-3", found, "--kind", "request", "--repo", "herald", "--body", found);
  mkdirSync(join(t.state, "runs/H-10/attempt-1"), { recursive: true });
  writeFileSync(join(t.state, "runs/H-10/attempt-1/worker.log"), "FOUND (not fixed)\n- [urgent] the cache never expires\n");
  writeFileSync(join(t.state, "outcomes.jsonl"), JSON.stringify({ at: new Date().toISOString(), ticket: "H-10", project: "herald", state: "ready" }) + "\n");
  const runner = startProcess("sh", ["-c", "sleep 60", "guild"], { stdio: "ignore" });
  const now = new Date().toISOString();
  writeFileSync(join(t.state, "runner.json"), JSON.stringify({ pid: runner.pid, startedAt: now, inFlight: ["H-02", "H-03"], waiting: ["H-04"] }));
  writeFileSync(join(t.state, "verifier-queue.json"), JSON.stringify({ pid: runner.pid, ticket: "H-03", since: now }));
  return { t, stop: () => runner.kill() };
}
