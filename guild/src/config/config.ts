/**
 * The Home's settings for running Workers, from `guild.config.json` in the Home (committed: it holds
 * no private details). Changing this file is the only way to raise concurrency (spec story 21).
 * A missing file or key means the default; a malformed file or value is refused, never guessed.
 * `$GUILD_CONFIG` names another file (tests do).
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { HOME_ROOT } from "./home-root.ts";
import { asObject, readJson } from "./json.ts";
import { stateDir } from "./state.ts";

export type AdapterName = "agy" | "claude-code" | "opencode";

export const ADAPTER_NAMES: readonly AdapterName[] = ["agy", "claude-code", "opencode"];

export type WorkerMode = "local" | "cloud";

export const WORKER_MODES: readonly WorkerMode[] = ["local", "cloud"];

export type ReviewMode = "ci-first" | "local-first";

export const REVIEW_MODES: readonly ReviewMode[] = ["ci-first", "local-first"];

const REVIEWER_MODEL_DEFAULTS: Record<AdapterName, { model?: string; fastModel?: string }> = {
  agy: { model: "gemini-4-hydrogen-medium", fastModel: "gemini-4-hydrogen-low" },
  "claude-code": { model: "sonnet", fastModel: "haiku" },
  opencode: {},
};

/** Default Reviewer model and fastModel for `adapter` (both undefined for opencode). */
export function reviewerDefaultsFor(adapter: AdapterName): { model?: string; fastModel?: string } {
  return REVIEWER_MODEL_DEFAULTS[adapter];
}

export type Config = {
  /** Active harness adapter for Chief and Workers. */
  adapter: AdapterName;
  /** Workers running at once, machine-wide. */
  workers: number;
  /** Attempts per Ticket. */
  attempts: number;
  /** A Worker's turn budget: a warning at `warn`, a hard stop at `stop`: one number, or a list the Attempts move along (see stopFor). */
  turns: { warn: number; stop: number | number[] };
  /** The Reviewer Worker (day-4 ticket 09): the model for one-way Round 1 reviews, and fastModel for two-way or Round 2 reviews. */
  reviewer: { adapter: AdapterName; model?: string; fastModel?: string };
  /** Cloud Workers (Day 6 ticket C4.1, ADR 0010): whether enabled, how many at once apart from local `workers`, and each one's time limit in minutes. */
  cloud: { enabled: boolean; workers: number; minutes: number };
  /** Worker defaults: default model for fast-dispatch Tickets. */
  worker: { defaultModel: string };
  /** Coordinator settings: optional model override and session rotation age in hours. */
  coord: { model?: string; rotateHours: number };
  /** Review routing mode: CI-first (normal GitHub CI before local review) or local-first. */
  review: { mode: ReviewMode };
  /** Watch mode (`guild run --watch`, ADR 0014): poll interval in seconds and max CI-fix attempts per PR. */
  watch: { intervalSeconds: number; maxCiFixes: number };
  /** Slack bridge cadence (`guild bridge slack`, ADR 0017): poll interval in seconds and daily digest time ("HH:MM" or "off"). */
  slack: { pollSeconds: number; digestTime: string };
};

export const DEFAULT_CONFIG: Config = {
  adapter: "claude-code",
  workers: 2,
  attempts: 3,
  turns: { warn: 40, stop: 80 },
  reviewer: { adapter: "claude-code" },
  cloud: { enabled: false, workers: 2, minutes: 30 },
  worker: { defaultModel: "gemini-helium-low" },
  coord: { rotateHours: 24 },
  review: { mode: "ci-first" },
  watch: { intervalSeconds: 60, maxCiFixes: 2 },
  slack: { pollSeconds: 10, digestTime: "09:00" },
};

/** The hard stop of Attempt number `index` (0 is the first), counting along `stop` and staying at its last entry. */
export function stopFor(stop: number | number[], index: number): number {
  return typeof stop === "number" ? stop : stop[Math.min(index, stop.length - 1)];
}

/** How many entries the hard stop has: 1 for a single number. */
export function stopCount(stop: number | number[]): number {
  return typeof stop === "number" ? 1 : stop.length;
}

/** The settings file: $GUILD_CONFIG, else the Home's guild.config.json. */
export function configFile(): string {
  return resolve(process.env.GUILD_CONFIG || join(HOME_ROOT, "guild.config.json"));
}

/** A whole number of at least 1, or the reason `name` is refused. */
function count(value: unknown, name: string): number | string {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : `${name} must be a whole number of at least 1`;
}

/** turns.stop: a whole number of at least 1, or a non-empty list of them; else the reason it is refused. */
function stops(value: unknown): number | number[] | string {
  const list = Array.isArray(value) ? value : [value];
  const ok = list.length > 0 && list.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 1);
  return ok ? (value as number | number[]) : "turns.stop must be a whole number or a list of whole numbers, each at least 1";
}

/** Only `allowed` keys: the first other key, or undefined. */
function unknownKey(obj: Record<string, unknown>, allowed: string[]): string | undefined {
  return Object.keys(obj).find((k) => !allowed.includes(k));
}

/** Validate an adapter name, or return `{ error }` when invalid. */
function parseAdapter(value: unknown, name: string): { value: AdapterName } | { error: string } {
  if (value === "claude") return { error: `${name} must be one of ${ADAPTER_NAMES.join(", ")} (use 'claude-code' instead of 'claude')` };
  if (typeof value === "string" && (ADAPTER_NAMES as readonly string[]).includes(value)) return { value: value as AdapterName };
  return { error: `${name} must be one of ${ADAPTER_NAMES.join(", ")}` };
}

/** The `cloud` settings, defaults filled in; or the reason they are refused. */
function cloudSettings(value: unknown): Config["cloud"] | string {
  const obj = value === undefined ? {} : asObject(value);
  if (!obj) return "cloud must be an object with enabled, workers, and minutes";
  const extra = unknownKey(obj, ["enabled", "workers", "minutes"]);
  if (extra !== undefined) return `unknown setting cloud.${extra}`;
  const enabled = obj.enabled === undefined ? DEFAULT_CONFIG.cloud.enabled : obj.enabled;
  if (typeof enabled !== "boolean") return "cloud.enabled must be true or false";
  const workers = obj.workers === undefined ? DEFAULT_CONFIG.cloud.workers : count(obj.workers, "cloud.workers");
  if (typeof workers === "string") return workers;
  const minutes = obj.minutes === undefined ? DEFAULT_CONFIG.cloud.minutes : count(obj.minutes, "cloud.minutes");
  if (typeof minutes === "string") return minutes;
  return { enabled, workers, minutes };
}

/** The `worker` settings, defaults filled in; or the reason they are refused. */
function workerSettings(value: unknown): Config["worker"] | string {
  const obj = value === undefined ? {} : asObject(value);
  if (!obj) return "worker must be an object with defaultModel";
  const extra = unknownKey(obj, ["defaultModel"]);
  if (extra !== undefined) return `unknown setting worker.${extra}`;
  const defaultModel = obj.defaultModel === undefined ? DEFAULT_CONFIG.worker.defaultModel : obj.defaultModel;
  if (typeof defaultModel !== "string" || defaultModel.trim() === "") return "worker.defaultModel must be a model name";
  return { defaultModel: defaultModel.trim() };
}

/** The `coord` settings, defaults filled in; or the reason they are refused. */
function coordSettings(value: unknown): Config["coord"] | string {
  const obj = value === undefined ? {} : asObject(value);
  if (!obj) return "coord must be an object with model and rotateHours";
  const extra = unknownKey(obj, ["model", "rotateHours"]);
  if (extra !== undefined) return `unknown setting coord.${extra}`;
  const rotateHours = obj.rotateHours === undefined ? DEFAULT_CONFIG.coord.rotateHours : count(obj.rotateHours, "coord.rotateHours");
  if (typeof rotateHours === "string") return rotateHours;
  const model = obj.model;
  if (model !== undefined && (typeof model !== "string" || model.trim() === "")) return "coord.model must be a model name";
  return model === undefined ? { rotateHours } : { model: model.trim(), rotateHours };
}

/** The `review` settings, defaults filled in; or the reason they are refused. */
function reviewSettings(value: unknown): Config["review"] | string {
  const obj = value === undefined ? {} : asObject(value);
  if (!obj) return "review must be an object with mode";
  const extra = unknownKey(obj, ["mode"]);
  if (extra !== undefined) return `unknown setting review.${extra}`;
  const mode = obj.mode === undefined ? DEFAULT_CONFIG.review.mode : obj.mode;
  if (typeof mode !== "string" || !(REVIEW_MODES as readonly string[]).includes(mode)) {
    return `review.mode must be one of ${REVIEW_MODES.join(", ")}`;
  }
  return { mode: mode as ReviewMode };
}

/** The `watch` settings, defaults filled in; or the reason they are refused. */
function watchSettings(value: unknown): Config["watch"] | string {
  const obj = value === undefined ? {} : asObject(value);
  if (!obj) return "watch must be an object with intervalSeconds and maxCiFixes";
  const extra = unknownKey(obj, ["intervalSeconds", "maxCiFixes"]);
  if (extra !== undefined) return `unknown setting watch.${extra}`;
  const intervalSeconds = obj.intervalSeconds === undefined ? DEFAULT_CONFIG.watch.intervalSeconds : count(obj.intervalSeconds, "watch.intervalSeconds");
  if (typeof intervalSeconds === "string") return intervalSeconds;
  const maxCiFixes = obj.maxCiFixes === undefined ? DEFAULT_CONFIG.watch.maxCiFixes : count(obj.maxCiFixes, "watch.maxCiFixes");
  if (typeof maxCiFixes === "string") return maxCiFixes;
  return { intervalSeconds, maxCiFixes };
}

/** The `slack` settings, defaults filled in; or the reason they are refused. */
function slackSettings(value: unknown): Config["slack"] | string {
  const obj = value === undefined ? {} : asObject(value);
  if (!obj) return "slack must be an object with pollSeconds and digestTime";
  const extra = unknownKey(obj, ["pollSeconds", "digestTime"]);
  if (extra !== undefined) return `unknown setting slack.${extra}`;
  const pollSeconds = obj.pollSeconds === undefined ? DEFAULT_CONFIG.slack.pollSeconds : count(obj.pollSeconds, "slack.pollSeconds");
  if (typeof pollSeconds === "string") return pollSeconds;
  const digestTime = obj.digestTime === undefined ? DEFAULT_CONFIG.slack.digestTime : obj.digestTime;
  if (typeof digestTime !== "string" || (digestTime !== "off" && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(digestTime))) {
    return 'slack.digestTime must be "HH:MM" (00:00-23:59) or "off"';
  }
  return { pollSeconds, digestTime };
}

/** The settings, defaults filled in; or the one-line reason the file is refused. */
export function readConfig(): Config | string {
  const file = configFile();
  if (!existsSync(file)) return DEFAULT_CONFIG;
  let raw: unknown;
  try {
    raw = readJson(file);
  } catch {
    return `${file} is not valid JSON`;
  }
  const obj = asObject(raw);
  if (!obj) return `${file} must hold a JSON object`;
  const extra = unknownKey(obj, ["adapter", "workers", "attempts", "turns", "reviewer", "cloud", "worker", "coord", "review", "watch", "slack"]);
  if (extra !== undefined) return `${file}: unknown setting ${extra}`;

  const parsedAdapter = obj.adapter === undefined ? { value: DEFAULT_CONFIG.adapter } : parseAdapter(obj.adapter, "adapter");
  if ("error" in parsedAdapter) return `${file}: ${parsedAdapter.error}`;
  const adapter = parsedAdapter.value;

  const workers = obj.workers === undefined ? DEFAULT_CONFIG.workers : count(obj.workers, "workers");
  if (typeof workers === "string") return `${file}: ${workers}`;
  const attempts = obj.attempts === undefined ? DEFAULT_CONFIG.attempts : count(obj.attempts, "attempts");
  if (typeof attempts === "string") return `${file}: ${attempts}`;

  const turnsObj = obj.turns === undefined ? {} : asObject(obj.turns);
  if (!turnsObj) return `${file}: turns must be an object with warn and stop`;
  const extraTurn = unknownKey(turnsObj, ["warn", "stop"]);
  if (extraTurn !== undefined) return `${file}: unknown setting turns.${extraTurn}`;
  const warn = turnsObj.warn === undefined ? DEFAULT_CONFIG.turns.warn : count(turnsObj.warn, "turns.warn");
  if (typeof warn === "string") return `${file}: ${warn}`;
  const stop = turnsObj.stop === undefined ? DEFAULT_CONFIG.turns.stop : stops(turnsObj.stop);
  if (typeof stop === "string") return `${file}: ${stop}`;
  const lowest = Math.min(...[stop].flat());
  if (warn >= lowest) return `${file}: turns.warn (${warn}) must be below turns.stop (${lowest})`;

  const reviewerObj = obj.reviewer === undefined ? {} : asObject(obj.reviewer);
  if (!reviewerObj) return `${file}: reviewer must be an object`;
  const extraReviewer = unknownKey(reviewerObj, ["adapter", "model", "fastModel"]);
  if (extraReviewer !== undefined) return `${file}: unknown setting reviewer.${extraReviewer}`;
  const parsedReviewerAdapter = reviewerObj.adapter === undefined ? { value: adapter } : parseAdapter(reviewerObj.adapter, "reviewer.adapter");
  if ("error" in parsedReviewerAdapter) return `${file}: ${parsedReviewerAdapter.error}`;
  const reviewerAdapter = parsedReviewerAdapter.value;
  const defaults = reviewerDefaultsFor(reviewerAdapter);
  const model = reviewerObj.model === undefined ? defaults.model : reviewerObj.model;
  if (model !== undefined && (typeof model !== "string" || model.trim() === "")) return `${file}: reviewer.model must be a model name`;
  const fastModel =
    reviewerObj.fastModel === undefined
      ? (reviewerObj.model === undefined ? defaults.fastModel : (model as string).trim())
      : reviewerObj.fastModel;
  if (fastModel !== undefined && (typeof fastModel !== "string" || fastModel.trim() === "")) return `${file}: reviewer.fastModel must be a model name`;

  const cloud = cloudSettings(obj.cloud);
  if (typeof cloud === "string") return `${file}: ${cloud}`;

  const worker = workerSettings(obj.worker);
  if (typeof worker === "string") return `${file}: ${worker}`;

  const coord = coordSettings(obj.coord);
  if (typeof coord === "string") return `${file}: ${coord}`;

  const review = reviewSettings(obj.review);
  if (typeof review === "string") return `${file}: ${review}`;

  const watch = watchSettings(obj.watch);
  if (typeof watch === "string") return `${file}: ${watch}`;

  const slack = slackSettings(obj.slack);
  if (typeof slack === "string") return `${file}: ${slack}`;

  const reviewer: Config["reviewer"] = { adapter: reviewerAdapter };
  if (typeof model === "string") reviewer.model = model.trim();
  if (typeof fastModel === "string") reviewer.fastModel = fastModel.trim();

  return { adapter, workers, attempts, turns: { warn, stop }, reviewer, cloud, worker, coord, review, watch, slack };
}

/** Read the default worker mode (`local` | `cloud`) for `project` from `state/projects/<project>.json`. */
export function readProjectWorkerMode(project: string): WorkerMode | undefined | { error: string } {
  const file = join(stateDir(), "projects", `${project}.json`);
  if (!existsSync(file)) return undefined;
  let raw: unknown;
  try {
    raw = readJson(file);
  } catch {
    return { error: `${file} is not valid JSON` };
  }
  const obj = asObject(raw);
  if (!obj) return { error: `${file} must hold a JSON object` };
  if (obj.mode === undefined) return undefined;
  if (obj.mode === "local" || obj.mode === "cloud") return obj.mode;
  return { error: `${file}: mode must be local or cloud, not ${JSON.stringify(obj.mode)}` };
}
