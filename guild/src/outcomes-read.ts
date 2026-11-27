/** Reading the outcome log (state/outcomes.jsonl), the counterpart of `appendOutcome` in runner-state.ts, which alone writes it. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { asObject } from "./json.ts";
import { stateDir } from "./state.ts";

/** Every line of the outcome log that parses as a JSON object, oldest first (none when there is no log); a line that does not parse is skipped. */
export function readOutcomes(): Array<Record<string, unknown>> {
  const file = join(stateDir(), "outcomes.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").flatMap((line) => {
    try {
      const o = asObject(JSON.parse(line) as unknown);
      return o === undefined ? [] : [o];
    } catch {
      return [];
    }
  });
}
