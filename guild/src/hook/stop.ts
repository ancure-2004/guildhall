// Stop Rail (ticket 09): a Worker stopping is a claim of being done, so it is
// handed to the Gate instead of being accepted (ADR 0002).
// The Ticket and the branch's base commit come from GUILD_TICKET and GUILD_BASE,
// set at launch like GUILD_ROLE
// (`GUILD_ROLE=builder GUILD_TICKET=<id> GUILD_BASE=$(git rev-parse HEAD) agy --agent builder`);
// agy's payload has neither.
import { requestGate } from "../gate.ts";
import type { HookOutput } from "./index.ts";
import type { HookInput } from "./input.ts";

/** agy's terminationReason when the agent ended its turn itself; anything else is not a done claim. */
const FINISHED = "NO_TOOL_CALL";

export function stop(input: HookInput): HookOutput {
  const reason = input.raw.terminationReason;
  if (reason !== undefined && reason !== FINISHED) return {};

  const ticket = process.env.GUILD_TICKET || undefined;
  if (!ticket) {
    console.error("guild hook stop: GUILD_TICKET is not set, so nothing was handed to the Gate; no Ticket is Ready");
    return {};
  }

  const base = process.env.GUILD_BASE || undefined;
  const verdict = requestGate({ ticket, role: input.role, cwd: input.cwd, base, conversationId: input.conversationId });
  if (verdict.status === "not checked") console.error(`guild hook stop: ${verdict.reason}`);
  // Loop guard: agy re-enters the loop on "continue". Inside a continuation guild
  // never refuses again, so a Worker can't be bounced forever; the Gate's record stands.
  if (verdict.status === "refused" && input.raw.continuationActive !== true) {
    return { decision: "continue", reason: verdict.reason };
  }
  return {};
}
