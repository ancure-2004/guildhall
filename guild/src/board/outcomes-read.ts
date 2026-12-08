/** Reading the outcome log (state/outcomes.jsonl), the counterpart of `appendOutcome` in runner/state.ts, which alone writes it. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { asObject } from "../config/json.ts";
import { stateDir } from "../config/state.ts";

/** The log's lines as objects (oldest first) and how many non-blank lines were skipped: they do not parse as a JSON object. */
export function readOutcomeLog(): { outcomes: Array<Record<string, unknown>>; malformed: number } {
  const file = join(stateDir(), "outcomes.jsonl");
  const outcomes: Array<Record<string, unknown>> = [];
  let malformed = 0;
  if (!existsSync(file)) return { outcomes, malformed };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    try {
      const o = asObject(JSON.parse(line) as unknown);
      if (o === undefined) malformed++;
      else outcomes.push(o);
    } catch {
      malformed++;
    }
  }
  return { outcomes, malformed };
}

/** Every line of the outcome log that parses as a JSON object, oldest first (none when there is no log); a line that does not parse is skipped. */
export function readOutcomes(): Array<Record<string, unknown>> {
  return readOutcomeLog().outcomes;
}
