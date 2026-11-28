/** Progress record maintained during a Cloud Worker Attempt (ADR 0010, Ticket C3.2). */
export type CloudProgress = {
  startedAt: string;
  pushes: number;
  lastSha?: string;
  lastPushAt?: string;
};

/** The default Cloud Worker session time limit: 30 minutes. */
export const DEFAULT_CLOUD_LIMIT_MS = 30 * 60_000;

/** The default Cloud Worker poll interval: 60 seconds. */
export const DEFAULT_CLOUD_POLL_MS = 60_000;

/** The default Cloud Worker checkpoint interval: 10 minutes. */
export const DEFAULT_CLOUD_CHECK_MS = 10 * 60_000;

/** Determine Cloud Worker time limit in milliseconds (30 min default, GUILD_CLOUD_MINUTES or GUILD_CLOUD_LIMIT_MS). */
export function cloudLimitMs(): number {
  const msRaw = process.env.GUILD_CLOUD_LIMIT_MS;
  if (msRaw !== undefined && msRaw !== "") {
    const ms = Number(msRaw);
    if (Number.isFinite(ms) && ms >= 0) return ms;
  }
  const minRaw = process.env.GUILD_CLOUD_MINUTES;
  if (minRaw !== undefined && minRaw !== "") {
    const min = Number(minRaw);
    if (Number.isInteger(min) && min > 0) return min * 60_000;
  }
  return DEFAULT_CLOUD_LIMIT_MS;
}

/** Determine Cloud Worker poll interval in milliseconds (60 s default, test-only GUILD_CLOUD_POLL_MS). */
export function cloudPollMs(): number {
  const raw = process.env.GUILD_CLOUD_POLL_MS;
  if (raw !== undefined && raw !== "") {
    const ms = Number(raw);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return DEFAULT_CLOUD_POLL_MS;
}

/** Determine Cloud Worker checkpoint interval in milliseconds (10 min default, test-only GUILD_CLOUD_CHECK_MS). */
export function cloudCheckMs(): number {
  const raw = process.env.GUILD_CLOUD_CHECK_MS;
  if (raw !== undefined && raw !== "") {
    const ms = Number(raw);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return DEFAULT_CLOUD_CHECK_MS;
}

/** Initialize progress for a Cloud Worker Attempt. */
export function startProgress(now: string = new Date().toISOString()): CloudProgress {
  return {
    startedAt: now,
    pushes: 0,
  };
}

/** Update progress with origin's branch sha after a poll. */
export function afterPoll(
  progress: CloudProgress,
  sha: string | undefined,
  now: string = new Date().toISOString(),
): CloudProgress {
  if (sha !== undefined && sha !== progress.lastSha) {
    return {
      startedAt: progress.startedAt,
      pushes: progress.pushes + 1,
      lastSha: sha,
      lastPushAt: now,
    };
  }
  return { ...progress };
}

/** Checkpoint verdict: returns an error when the last 3 checkpoint shas are equal, else undefined. */
export function noProgress(shas: readonly (string | undefined)[]): string | undefined {
  if (shas.length < 3) return undefined;
  const a = shas[shas.length - 3];
  const b = shas[shas.length - 2];
  const c = shas[shas.length - 1];
  if (a === b && b === c) {
    return "no new commit for 2 checkpoints";
  }
  return undefined;
}

/** Checkpoint verdict: returns an error for the first sorted new branch not starting with guild/, else undefined. */
export function otherBranch(headsAtStart: ReadonlyMap<string, string>, headsNow: ReadonlyMap<string, string>): string | undefined {
  const added = [...headsNow.keys()].filter((name) => !headsAtStart.has(name) && !name.startsWith("guild/")).sort();
  return added.length === 0 ? undefined : `pushed another branch: ${added[0]}`;
}

/** Checkpoint verdict: returns an error for the first command named 5 or more times in the list, else undefined. */
export function looping(commands: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const cmd of commands) {
    counts.set(cmd, (counts.get(cmd) ?? 0) + 1);
  }
  for (const cmd of commands) {
    if ((counts.get(cmd) ?? 0) >= 5) {
      return `same command repeated: ${cmd}`;
    }
  }
  return undefined;
}

/** Checkpoint verdict: returns an error when there was no new output since the last checkpoint and waiting is true, else undefined. */
export function idle(newOutput: boolean, waiting: boolean, lastLines: string): string | undefined {
  if (!newOutput && waiting) {
    return `idle without GUILD-DONE: ${lastLines}`;
  }
  return undefined;
}
