/**
 * A Project's setup that fails with a network error is run once more after a wait before the Ticket is Blocked (spec 0003 story 14).
 * Any other failure ends at once. This module starts no program: it wraps the step the caller runs (runner-steps.ts runBoxedSetup).
 */
import { interrupted } from "./process-group.ts";

/** What npm and pip print when the network fails, matched against the failure's reason (its last output lines). */
const NETWORK_ERROR = /npm error network|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|Could not find a version that satisfies the requirement|Connection reset by peer|connection broken|printed nothing for/i;

/** How long to wait before the retry: 30 s, or GUILD_SETUP_RETRY_MS (tests only) when it is a number of milliseconds. */
export function setupRetryMs(): number {
  const raw = process.env.GUILD_SETUP_RETRY_MS;
  const ms = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(ms) && ms >= 0 ? ms : 30_000;
}

/** Run `step` (a setup run: why it failed, or undefined when it passed); a failure that is a network error is run once more after the wait, and its reason then says so. */
export async function retryOnNetworkError(step: () => Promise<string | undefined>): Promise<string | undefined> {
  const first = await step();
  if (first === undefined || !NETWORK_ERROR.test(first) || interrupted()) return first;
  await new Promise<void>((done) => setTimeout(done, setupRetryMs()));
  const second = await step();
  return second === undefined ? undefined : `${second} [retried once after a network error]`;
}
