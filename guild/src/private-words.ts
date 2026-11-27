/**
 * The Master's private list (`.private-words`, or $GUILD_PRIVATE_WORDS) and how a line is matched against it. Shared by
 * `guild privacy-check` (what a commit stages, ticket 08) and the delivery step (what a PR's diff, commit messages and body
 * hold, ticket 10). Callers name a location (file and line), never the word itself.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_ROOT } from "./home-root.ts";

/** The private list: GUILD_PRIVATE_WORDS, or the Home's gitignored `.private-words`. */
export function listFile(): string {
  return process.env.GUILD_PRIVATE_WORDS || join(HOME_ROOT, ".private-words");
}

/** One word or phrase per line; blank lines and `#` comments are skipped. */
function readWords(file: string): string[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));
}

/** A whole word or phrase, any case: `bluebird` matches "Bluebird," but not "bluebirds". */
function pattern(word: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
}

/** The matchers of the private list, or undefined when there is no list file. */
export function privateMatchers(): RegExp[] | undefined {
  const file = listFile();
  return existsSync(file) ? readWords(file).map(pattern) : undefined;
}

/** The warning printed when there is no private list, so nothing was checked. */
export function noListWarning(): string {
  return `guild privacy-check: no private list at ${listFile()}, so nothing checked. Start one: names, clients and prices that must never be committed, one per line.`;
}

/** The 1-based numbers of the lines of `text` that hold a listed word. */
export function hitLines(matchers: RegExp[], text: string): number[] {
  const hits: number[] = [];
  text.split("\n").forEach((line, i) => {
    if (matchers.some((m) => m.test(line))) hits.push(i + 1);
  });
  return hits;
}

/** Whether a single line (a path, a message subject) holds a listed word. */
export function holdsWord(matchers: RegExp[], text: string): boolean {
  return matchers.some((m) => m.test(text));
}

/** The note put in place of git's or gh's output when that output names a private word. */
export const OUTPUT_WITHHELD = "(git output withheld: it names a private word)";

/** `tail` (the part of a program's `output` a reason quotes), or OUTPUT_WITHHELD when any of `output` holds a word of the private list. */
export function tailOrWithheld(output: string, tail: string): string {
  const matchers = privateMatchers();
  return matchers !== undefined && holdsWord(matchers, output) ? OUTPUT_WITHHELD : tail;
}
