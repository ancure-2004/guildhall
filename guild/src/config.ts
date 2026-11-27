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
  /** A Worker's turn budget: a warning at `warn`, a hard stop at `stop`. */
  turns: { warn: number; stop: number };
  /** The Reviewer Worker (day-4 ticket 09): the model it runs on. */
  reviewer: { model: string };
};

export const DEFAULT_CONFIG: Config = { workers: 2, attempts: 3, turns: { warn: 40, stop: 80 }, reviewer: { model: "gemini-4-hydrogen-medium" } };

/** The settings file: $GUILD_CONFIG, else the Home's guild.config.json. */
export function configFile(): string {
  return resolve(process.env.GUILD_CONFIG || join(HOME_ROOT, "guild.config.json"));
}

/** A whole number of at least 1, or the reason `name` is refused. */
function count(value: unknown, name: string): number | string {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : `${name} must be a whole number of at least 1`;
}

/** Only `allowed` keys: the first other key, or undefined. */
function unknownKey(obj: Record<string, unknown>, allowed: string[]): string | undefined {
  return Object.keys(obj).find((k) => !allowed.includes(k));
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
  const extra = unknownKey(obj, ["workers", "attempts", "turns", "reviewer"]);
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
  const stop = turnsObj.stop === undefined ? DEFAULT_CONFIG.turns.stop : count(turnsObj.stop, "turns.stop");
  if (typeof stop === "string") return `${file}: ${stop}`;
  if (warn >= stop) return `${file}: turns.warn (${warn}) must be below turns.stop (${stop})`;

  const reviewerObj = obj.reviewer === undefined ? {} : asObject(obj.reviewer);
  if (!reviewerObj) return `${file}: reviewer must be an object with model`;
  const extraReviewer = unknownKey(reviewerObj, ["model"]);
  if (extraReviewer !== undefined) return `${file}: unknown setting reviewer.${extraReviewer}`;
  const model = reviewerObj.model === undefined ? DEFAULT_CONFIG.reviewer.model : reviewerObj.model;
  if (typeof model !== "string" || model.trim() === "") return `${file}: reviewer.model must be a model name`;

  return { workers, attempts, turns: { warn, stop }, reviewer: { model: model.trim() } };
}
