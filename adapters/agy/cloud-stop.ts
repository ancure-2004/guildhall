/**
 * The Esc key, pressed to stop a Cloud Worker before it finished (Day 6 proof; FACTS [PR]). Closing the local agy client does not stop the
 * agent on the vendor's machine: H-22's agent kept working and pushed after its checkpoint stop. agy's footer names Esc as the way to
 * cancel ("esc to cancel"), so the Adapter presses it, waits a moment for the cancel to reach the remote agent, then closes the client.
 */
const ESC = String.fromCharCode(0x1b);

/** How long to wait after Esc before closing the client: 3 s, or GUILD_CLOUD_ESC_MS (tests only). */
function escWaitMs(): number {
  const ms = Number(process.env.GUILD_CLOUD_ESC_MS);
  return Number.isFinite(ms) && ms >= 0 && process.env.GUILD_CLOUD_ESC_MS !== undefined ? ms : 3000;
}

/** Press Esc in the agy client, wait, then stop it (its process group). */
export async function cancelThenStop(proc: { write: (text: string) => void; stop: () => Promise<void> }): Promise<void> {
  proc.write(ESC);
  await new Promise((done) => setTimeout(done, escWaitMs()));
  await proc.stop();
}
