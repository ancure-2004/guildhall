/**
 * Stop Rail (ticket 09): a Worker stopping is a claim of being done, so it is
 * handed to the Gate instead of being accepted (ADR 0002).
 * The Ticket, the branch's base commit and the Worker's folder come from
 * GUILD_TICKET, GUILD_BASE and GUILD_PROJECT_DIR, set at launch like GUILD_ROLE
 * (adapters/README.md); agy's payload has none of them, and its `cwd` can be
 * another folder (ticket 12).
 */
import { requestGate } from "../gate/gate.ts";
import type { HookOutput } from "./index.ts";
import type { HookInput } from "./input.ts";
import { clearLintNotes } from "./lint-notes.ts";

/** agy's terminationReason when the agent ended its turn itself; anything else is not a done claim. */
const FINISHED = "NO_TOOL_CALL";

export function stop(input: HookInput): HookOutput {
  /**
   * A pause, not a done claim: agy fires Stop with `fullyIdle: false` when a
   * turn ends while a background task (such as a long `./verify`) still runs,
   * and the Worker carries on afterwards (adapters/agy/FACTS.md). Nothing goes
   * to the Gate, and saved lint notes stay for the next model call.
   */
  if (input.raw.fullyIdle === false) return {};
  const answer = gate(input);
  /**
   * A Worker that stops won't make another model call, so its lint notes can
   * never be delivered: drop them. On `continue` it carries on and keeps them.
   */
  if (answer.decision !== "continue" && input.conversationId) clearLintNotes(input.conversationId);
  return answer;
}

function gate(input: HookInput): HookOutput {
  const reason = input.raw.terminationReason;
  if (reason !== undefined && reason !== FINISHED) return {};

  const ticket = process.env.GUILD_TICKET || undefined;
  if (!ticket) {
    console.error("guild hook stop: GUILD_TICKET is not set, so nothing was handed to the Gate; no Ticket is Ready");
    return {};
  }

  const base = process.env.GUILD_BASE || undefined;
  const verdict = requestGate({ ticket, role: input.role, projectDir: input.projectDir, base, conversationId: input.conversationId, reviewDir: process.env.GUILD_REVIEW_DIR || undefined });
  if (verdict.status === "not checked") console.error(`guild hook stop: ${verdict.reason}`);
  /**
   * Loop guard: agy re-enters the loop on "continue". Inside a continuation guild
   * never refuses again, so a Worker can't be bounced forever; the Gate's record stands.
   */
  if (verdict.status === "refused" && input.raw.continuationActive !== true) {
    return { decision: "continue", reason: verdict.reason };
  }
  return {};
}
