/**
 * The end of a Ticket that passed the Gate and the Reviewer (day-4 ticket 10): the fingerprint alarm is read once more, the Ticket is
 * delivered (delivery.ts) and, when its PR is open, its copy is deleted (the branch is on the remote). `end` is how the Attempt's record ends.
 */
import { deliver, type DeliveryInput } from "./delivery.ts";
import { raiseAlarmIfChanged, type Alarm } from "./runner-alarm.ts";
import { removeBaseFolder } from "./runner-state.ts";

/** How a passed Ticket ended: Blocked (with the Attempt's end), held (no PR possible) or Ready (the PR's link). */
export type Handed = { kind: "blocked"; reason: string; end: string } | { kind: "held"; reason: string } | { kind: "ready"; pr: string };

/** Deliver one passed Ticket; its copy is deleted only once its PR is open. */
export async function handOver(input: DeliveryInput, alarm: Alarm): Promise<Handed> {
  const raised = raiseAlarmIfChanged(alarm, input.ticket, input.say, "before the PR was opened");
  if (raised !== undefined) return { kind: "blocked", reason: raised, end: "alarm" };
  const delivery = await deliver(input);
  if (delivery.kind === "blocked") return { kind: "blocked", reason: delivery.reason, end: "delivery blocked" };
  if (delivery.kind === "ready") removeBaseFolder(input.copy);
  return delivery;
}
