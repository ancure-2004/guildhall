/** One Attempt in an outcome line of state/outcomes.jsonl (written by runner-state.ts): its number, the tool calls its Worker made, how it ended (the Gate step that failed, "Verifier exit n", "held", "ready" (its PR is open), "delivery blocked", "must-fix" (the Reviewer asked for changes), "hard stop", "alarm", "interrupted", "adapter could not start", "gate blocked") and the seconds from its start to its end. */
export type AttemptRecord = { attempt: number; turns: number; end: string; seconds: number };

export type Outcome = {
  at: string;
  ticket: string;
  project: string;
  role: string;
  model: string;
  /** Attempts started (0 when none was). */
  attempts: number;
  /** One per Verifier run, re-runs included, in order; -1: ended by a signal. */
  verifierExits: number[];
  /** Tool calls the Workers made, summed over every Attempt (the turn budget). */
  turns: number;
  /** One entry per Attempt started, in order; the turns add up to `turns`. */
  perAttempt: AttemptRecord[];
  /** The model the Reviewer ran on ("" when no Reviewer was started), and its must-fix count in each review round it read, in order (day-4 ticket 09). */
  reviewer: string;
  reviewMustFix: number[];
  state: "held" | "ready" | "blocked";
  /** The PR link of a Ready Ticket (day-4 ticket 10). */
  pr?: string;
  reason: string;
  /** Set when writing the end's Backlog hold failed: the hold that was meant (kind and reason), so the next Runner puts it back instead of marking the Ticket stranded. */
  holdFailed?: { kind: string; reason: string };
};

/** The line `guild today` appends when a Ready Ticket's PR was merged (day-4 ticket 11, landed.ts): the Ticket landed, `mergedAt` is GitHub's time. */
export type LandedOutcome = { at: string; ticket: string; project: string; state: "landed"; pr: string; mergedAt: string };
