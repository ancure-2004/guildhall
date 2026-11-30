/**
 * The Reviewer's Stop Rail (day-4 ticket 18): a Reviewer's stop is judged only on what the Reviewer itself changed since the Runner's
 * baseline (`baseline.json` in its review folder: each file the copy had changed, with the sha256 of its content), never on the Builder's
 * diff the copy already holds.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, createFixtureProject, makeDiff, runGuild, stubAdapterWork, tempDir } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

let n = 0;
/** A Ticket's copy holding the Builder's committed change, and the Runner's baseline of it in a review folder. */
function reviewed(files: Record<string, string>): { copy: string; reviewDir: string } {
  const copy = join(tempDir("guild-copy-"), "wt");
  project.git("worktree", "add", "-q", "-b", `review-${++n}`, copy, project.baseSha);
  assert.equal(stubAdapterWork(copy, makeDiff(project, files)).code, 0);
  const reviewDir = tempDir("guild-review-");
  const baseline = Object.fromEntries(Object.entries(files).map(([f, text]) => [f, createHash("sha256").update(text).digest("hex")]));
  writeFileSync(join(reviewDir, "baseline.json"), JSON.stringify(baseline));
  return { copy, reviewDir };
}

/** The Reviewer's Stop hook in `copy`; the answer. */
async function stop(copy: string, reviewDir: string | undefined): Promise<Record<string, unknown>> {
  const payload = { conversationId: "conv-1", hookEventName: "Stop", workspacePaths: [copy], cwd: copy, terminationReason: "NO_TOOL_CALL", fullyIdle: true, continuationActive: false };
  const r = await runGuild(["hook", "stop"], {
    cwd: copy,
    input: JSON.stringify(payload),
    env: { GUILD_STATE: tempDir("guild-state-"), GUILD_TICKET: "T-18", GUILD_ROLE: "reviewer", GUILD_BASE: project.baseSha, GUILD_PROJECT_DIR: copy, GUILD_REVIEW_DIR: reviewDir ?? "", GUILD_LINT: "" },
  });
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout.trim()) as Record<string, unknown>;
}

function write(copy: string, file: string, text: string): void {
  mkdirSync(dirname(join(copy, file)), { recursive: true });
  writeFileSync(join(copy, file), text);
}

test("a Reviewer that changed nothing may stop, though the copy holds the Builder's diff", async () => {
  const { copy, reviewDir } = reviewed({ "src/greet.sh": "echo hi\n", "tests/t.sh": "true\n" });
  assert.deepEqual(await stop(copy, reviewDir), {});
});

test("a Reviewer that edited, deleted or added a file is refused, naming it", async () => {
  const edit = reviewed({ "src/greet.sh": "echo hi\n" });
  write(edit.copy, "src/greet.sh", "echo changed\n");
  const a = await stop(edit.copy, edit.reviewDir);
  assert.equal(a.decision, "continue");
  assert.match(String(a.reason), /src\/greet\.sh/);
  const added = reviewed({ "src/greet.sh": "echo hi\n" });
  write(added.copy, "notes.txt", "x\n");
  assert.equal((await stop(added.copy, added.reviewDir)).decision, "continue");
  const removed = reviewed({ "src/greet.sh": "echo hi\n" });
  rmSync(join(removed.copy, "src/greet.sh"));
  assert.equal((await stop(removed.copy, removed.reviewDir)).decision, "continue");
});

test("a Reviewer's own change to a file the Builder had already changed is still refused", async () => {
  const { copy, reviewDir } = reviewed({ "src/greet.sh": "echo hi\n" });
  write(copy, "src/greet.sh", "echo hi\n\n");
  assert.equal((await stop(copy, reviewDir)).decision, "continue");
});

test("a file the copy's git lists but the Runner's baseline left out, there before the Reviewer started, is not the Reviewer's change", async () => {
  const { copy, reviewDir } = reviewed({ "src/greet.sh": "echo hi\n" });
  write(copy, "build/out.txt", "made by the Builder, ignored by the base\n");
  const before = new Date(Date.now() - 60_000);
  utimesSync(join(copy, "build/out.txt"), before, before);
  assert.deepEqual(await stop(copy, reviewDir), {});
});
