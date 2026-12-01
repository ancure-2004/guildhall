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

export type Config = {
  /** Workers running at once, machine-wide. */
  workers: number;
  /** Attempts per Ticket. */
  attempts: number;
  /** A Worker's turn budget: a warning at `warn`, a hard stop at `stop`: one number, or a list the Attempts move along (see stopFor). */
  turns: { warn: number; stop: number | number[] };
  /** The Reviewer Worker (day-4 ticket 09): the model for one-way Round 1 reviews, and fastModel for two-way or Round 2 reviews. */
  reviewer: { model: string; fastModel: string };
  /** Cloud Workers (Day 6 ticket C4.1, ADR 0010): how many at once, apart from the local `workers`, and each one's time limit in minutes. */
  cloud: { workers: number; minutes: number };
};

export const DEFAULT_CONFIG: Config = {
  workers: 2,
  attempts: 3,
  turns: { warn: 40, stop: 80 },
  reviewer: { model: "gemini-4-hydrogen-medium", fastModel: "gemini-4-hydrogen-low" },
  cloud: { workers: 2, minutes: 30 },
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

/** The `cloud` settings, defaults filled in; or the reason they are refused. */
function cloudSettings(value: unknown): Config["cloud"] | string {
  const obj = value === undefined ? {} : asObject(value);
  if (!obj) return "cloud must be an object with workers and minutes";
  const extra = unknownKey(obj, ["workers", "minutes"]);
  if (extra !== undefined) return `unknown setting cloud.${extra}`;
  const workers = obj.workers === undefined ? DEFAULT_CONFIG.cloud.workers : count(obj.workers, "cloud.workers");
  if (typeof workers === "string") return workers;
  const minutes = obj.minutes === undefined ? DEFAULT_CONFIG.cloud.minutes : count(obj.minutes, "cloud.minutes");
  if (typeof minutes === "string") return minutes;
  return { workers, minutes };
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
  const extra = unknownKey(obj, ["workers", "attempts", "turns", "reviewer", "cloud"]);
  if (extra !== undefined) return `${file}: unknown setting ${extra}`;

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
  if (!reviewerObj) return `${file}: reviewer must be an object with model`;
  const extraReviewer = unknownKey(reviewerObj, ["model", "fastModel"]);
  if (extraReviewer !== undefined) return `${file}: unknown setting reviewer.${extraReviewer}`;
  const model = reviewerObj.model === undefined ? DEFAULT_CONFIG.reviewer.model : reviewerObj.model;
  if (typeof model !== "string" || model.trim() === "") return `${file}: reviewer.model must be a model name`;
  const fastModel =
    reviewerObj.fastModel === undefined
      ? (reviewerObj.model === undefined ? DEFAULT_CONFIG.reviewer.fastModel : model.trim())
      : reviewerObj.fastModel;
  if (typeof fastModel !== "string" || fastModel.trim() === "") return `${file}: reviewer.fastModel must be a model name`;

  const cloud = cloudSettings(obj.cloud);
  if (typeof cloud === "string") return `${file}: ${cloud}`;

  return { workers, attempts, turns: { warn, stop }, reviewer: { model: model.trim(), fastModel: fastModel.trim() }, cloud };
}
