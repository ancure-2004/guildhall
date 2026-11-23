// The Gate entry point (ADR 0002): where a Worker's "I'm done" goes.
// **Day 1 stub:** it only records "gate requested" for the Ticket in the Home's
// gitignored state/ folder and returns. The real Gate (Day 3) runs the Verifier
// and Seam tests itself and decides pass or fail by script.
// Nothing the Worker says is passed in here, so a Worker's own claim of
// verification can never become a recorded pass.
import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const HOME_ROOT = join(import.meta.dirname, "../..");

/** The Home's state folder: $GUILD_STATE, else the gitignored state/. */
function stateDir(): string {
  return resolve(process.env.GUILD_STATE || join(HOME_ROOT, "state"));
}

export type GateRequest = {
  ticket: string;
  role: string | undefined;
  /** The Worker's working folder (its worktree). */
  cwd: string;
  conversationId?: string;
};

/** What the Gate decided. The Day 1 stub only ever answers "gate requested"; "refused" is the real Gate's (Day 3). */
export type GateVerdict = { status: "gate requested" } | { status: "refused"; reason: string };

export function requestGate(req: GateRequest): GateVerdict {
  const verdict: GateVerdict = { status: "gate requested" };
  const dir = stateDir();
  mkdirSync(dir, { recursive: true });
  const record = { at: new Date().toISOString(), ...req, ...verdict };
  appendFileSync(join(dir, "gate-requests.jsonl"), JSON.stringify(record) + "\n");
  return verdict;
}
