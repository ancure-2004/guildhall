/** The Builder's PR summary, read from its final message (day-4 ticket 09), through `guild run`: what is kept in the Ticket's records. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boxCanStart, test } from "../harness.ts";
import { finalMessage, passingChange, queue, runner, setup, workerChanges } from "../runner-setup.ts";

test("the PR summary is the section under its heading, up to FOUND or the next heading, with fences kept whole; the last section wins", async (t) => {
  if (!boxCanStart()) {
    t.skip("the Box cannot start inside another Box (a Gate step); this runs in the full suite before every push");
    return;
  }
  const cases: Array<[string, string]> = [
    ["Done.\n## PR summary\n\n```\n# not a heading\na -> b\n```\n\nFOUND (not fixed)\n- none\n", "```\n# not a heading\na -> b\n```"],
    ["**PR summary:**\nfiles: a.ts\n\n## Next\nmore\n", "files: a.ts"],
    ["older\n## PR summary\nold one\nlater\n## PR summary\nnew one\n", "new one"],
    ["no summary here\n", ""],
  ];
  for (const [final, expected] of cases) {
    const t = setup();
    await queue(t);
    workerChanges(t, passingChange);
    finalMessage(t, final);
    const r = await runner(t);
    assert.equal(r.code, 0, r.stderr);
    const records = JSON.parse(readFileSync(join(t.state, "runs", "H-02", "review.json"), "utf8")) as { prSummary: string };
    assert.equal(records.prSummary, expected, final);
  }
});
