/**
 * The quiet limit and the network settings of a boxed setup (spec 0003 story 14, the first real day: `npm ci` hung for 15-18 minutes on a
 * half-open connection and printed nothing). A setup that prints no new output for the quiet limit has its group stopped by exec
 * (runner-steps.ts) and counts as a network failure. This module starts no program: it holds the timer and the settings.
 *
 * How long a boxed setup may print nothing before it is stopped: 5 minutes.
 */
export const SETUP_QUIET_MS = 5 * 60_000;

/** The setup quiet limit: SETUP_QUIET_MS, or GUILD_SETUP_QUIET_MS (tests only) when it is a number of milliseconds above 0. */
export function setupQuietMs(): number {
  const raw = process.env.GUILD_SETUP_QUIET_MS;
  const ms = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : SETUP_QUIET_MS;
}

/** The settings a boxed setup gets so that a stalled download fails fast instead of hanging (npm fetch timeout, retries and their waits; pip's timeout). */
export const SETUP_NETWORK_ENV: NodeJS.ProcessEnv = {
  npm_config_fetch_timeout: "60000",
  npm_config_fetch_retries: "3",
  npm_config_fetch_retry_mintimeout: "5000",
  npm_config_fetch_retry_maxtimeout: "30000",
  PIP_DEFAULT_TIMEOUT: "60",
};

/** A running quiet timer: `poke` on every piece of output, `clear` at the end, `result` for what the finished program reports. */
export type QuietWatch = { poke: () => void; clear: () => void; result: () => { quiet?: number } };

/** A quiet timer of `ms` (none when `ms` is undefined) that calls `onQuiet` once when `poke` has not been called for that long. */
export function quietWatch(ms: number | undefined, onQuiet: () => void): QuietWatch {
  let timer: NodeJS.Timeout | undefined;
  let fired = false;
  const arm = () => {
    clearTimeout(timer);
    timer = ms === undefined ? undefined : setTimeout(() => {
      fired = true;
      onQuiet();
    }, ms);
  };
  arm();
  return { poke: () => { if (!fired) arm(); }, clear: () => clearTimeout(timer), result: () => (fired && ms !== undefined ? { quiet: ms } : {}) };
}
