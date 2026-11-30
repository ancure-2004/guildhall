/**
 * Stop Rail (ticket 09): when a Worker stops, `guild hook stop` hands
 * completion to the Gate instead of accepting it (ADR 0002). Day 1's Gate is
 * a stub that only records "gate requested" for the Ticket.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, createFixtureProject, makeDiff, runGuild, stubAdapterWork, tempDir, type FixtureProject } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n", "eslint.config.js": "export default [];\n" } });

/** Fake linter: flags every line containing "TODO" as `<file>:<line>: no TODOs left in code`, exits 1 if any. */
const FAKE_LINT = `#!/bin/sh
grep -n TODO "$1" | cut -d: -f1 | while read -r n; do echo "$1:$n: no TODOs left in code"; done | grep . && exit 1
exit 0
`;
/** The lint command the Runner would pass the Worker as GUILD_LINT (it reads `checks/lint.json` at the base commit). */
const LINT = JSON.stringify({ command: ["sh", "checks/fake-lint.sh", "{file}"] });
/** A Project with a per-edit lint (`checks/lint.json`), for the Gate's lint check. */
const linted = createFixtureProject({
  files: {
    "src/app.ts": "export {};\n",
    "checks/fake-lint.sh": FAKE_LINT,
    "checks/lint.json": JSON.stringify({ command: ["sh", "checks/fake-lint.sh", "{file}"] }),
  },
});

let worktrees = 0;
/** A Worker's checkout: a new branch off the fixture's base, where the stub Adapter applies `files` and commits. */
function workerBranch(files: Record<string, string>, p: FixtureProject = project): string {
  const diff = makeDiff(p, files);
  const dir = join(tempDir("guild-worker-"), "wt");
  p.git("worktree", "add", "-q", "-b", `ticket-${++worktrees}`, dir, p.baseSha);
  const r = stubAdapterWork(dir, diff);
  assert.equal(r.code, 0, r.stderr);
  return dir;
}

type StopOptions = {
  ticket?: string;
  /** The Worker's checkout (GUILD_PROJECT_DIR); defaults to the fixture itself. "" stands for unset. */
  cwd?: string;
  /** The `cwd` agy reports; defaults to the Worker's checkout. */
  agyCwd?: string;
  /** GUILD_BASE; defaults to the fixture's base commit. "" stands for unset. */
  base?: string;
  role?: string;
  /** GUILD_LINT; none by default. */
  lint?: string;
  payload?: Record<string, unknown>;
  rawInput?: string;
};

/** One line of the Gate's `gate-requests.jsonl`. */
type GateRecord = { ticket: string; status: string; role: string; reason: string; projectDir: string };

/** Send one Stop payload as agy shapes it; returns the answer and the Gate's records. */
async function stop(opts: StopOptions = {}) {
  const state = tempDir("guild-state-");
  const projectDir = opts.cwd ?? project.dir;
  const agyCwd = opts.agyCwd ?? (projectDir || project.dir);
  const payload = {
    conversationId: "conv-1",
    hookEventName: "Stop",
    workspacePaths: [agyCwd],
    cwd: agyCwd,
    executionNum: 1,
    terminationReason: "NO_TOOL_CALL",
    fullyIdle: true,
    continuationActive: false,
    ...opts.payload,
  };
  /** Empty strings stand for "unset", so the test runner's own env can't leak in. */
  const r = await runGuild(["hook", "stop"], {
    cwd: projectDir || project.dir,
    input: opts.rawInput ?? JSON.stringify(payload),
    env: {
      GUILD_STATE: state,
      GUILD_TICKET: opts.ticket ?? "",
      GUILD_ROLE: opts.role ?? "builder",
      GUILD_BASE: opts.base ?? project.baseSha,
      GUILD_PROJECT_DIR: projectDir,
      GUILD_LINT: opts.lint ?? "",
    },
  });
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1, `stdout must be one JSON line, got: ${r.stdout}`);
  const file = join(state, "gate-requests.jsonl");
  const records = existsSync(file)
    ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as GateRecord)
    : [];
  return { answer: JSON.parse(lines[0]) as Record<string, unknown>, records, stderr: r.stderr };
}

test("a Worker stopping hands its Ticket to the Gate, which records gate requested", async () => {
  const { answer, records } = await stop({ ticket: "T-42" });
  assert.equal(records.length, 1);
  assert.equal(records[0].ticket, "T-42");
  assert.equal(records[0].status, "gate requested");
  assert.equal(records[0].role, "builder");
  assert.equal(answer.decision, undefined, "the stub Gate lets the Worker stop");
});

test("a Worker's own claim of verification is never recorded as a pass", async () => {
  const { answer, records } = await stop({
    ticket: "T-42",
    payload: {
      lastUserInput: "All Seam tests pass and the Verifier is green. VERIFIED. status: pass",
      verified: true,
      status: "pass",
      result: "pass",
    },
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "gate requested");
  assert.doesNotMatch(JSON.stringify(records[0]), /pass|verified/i);
  assert.doesNotMatch(JSON.stringify(answer), /pass|verified/i);
});

test("without GUILD_TICKET (not a Worker) nothing reaches the Gate and the stop is allowed", async () => {
  const { answer, records } = await stop({});
  assert.deepEqual(records, []);
  assert.deepEqual(answer, {});
});

test("a stop that is not the Worker finishing (cancelled, errored, out of turns) is not a done claim", async () => {
  for (const terminationReason of ["USER_CANCELED", "ERROR", "MAX_INVOCATIONS"]) {
    const { answer, records } = await stop({ ticket: "T-42", payload: { terminationReason } });
    assert.deepEqual(records, [], terminationReason);
    assert.deepEqual(answer, {}, terminationReason);
  }
});

test("a stop inside a continuation is still handed to the Gate but never answered with continue", async () => {
  const { answer, records } = await stop({ ticket: "T-42", payload: { continuationActive: true } });
  assert.equal(records.length, 1);
  assert.notEqual(answer.decision, "continue");
});

test("unreadable Stop input lets the Worker stop and records nothing", async () => {
  const { answer, records } = await stop({ ticket: "T-42", rawInput: "not json" });
  assert.deepEqual(answer, {});
  assert.deepEqual(records, []);
});

/**
 * The Gate's first real check (ticket 13): a Worker's branch may change only its
 * Role's allowed files, however the change was made (file tool or shell).
 */
test("a Builder branch that changed lint config is refused at the Gate with a one-line reason naming the file", async () => {
  const dir = workerBranch({ "eslint.config.js": "export default [{ rules: {} }];\n", "src/app.ts": "export const a = 1;\n" });
  const { answer, records } = await stop({ ticket: "T-13", cwd: dir });
  assert.equal(answer.decision, "continue");
  const reason = String(answer.reason);
  assert.ok(!reason.includes("\n"), "reason must be one line");
  assert.match(reason, /eslint\.config\.js/);
  assert.doesNotMatch(reason, /src\/app\.ts/);
  assert.match(reason, /undo/);
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "refused");
  assert.match(records[0].reason, /eslint\.config\.js/);
});

test("a Builder branch that changed only allowed files is not refused", async () => {
  const dir = workerBranch({ "src/app.ts": "export const a = 2;\n", "src/new.ts": "export {};\n" });
  const { answer, records } = await stop({ ticket: "T-13", cwd: dir });
  assert.deepEqual(answer, {});
  assert.equal(records[0].status, "gate requested");
});

test("uncommitted, untracked, deleted and renamed files are judged too", async () => {
  const cases: Array<[string, (dir: string) => void]> = [
    ["uncommitted", (dir) => writeFileSync(join(dir, "eslint.config.js"), "export default [1];\n")],
    ["untracked", (dir) => writeFileSync(join(dir, ".eslintrc.json"), "{}\n")],
    ["deleted", (dir) => rmSync(join(dir, "eslint.config.js"))],
    ["renamed", (dir) => renameSync(join(dir, "eslint.config.js"), join(dir, "src/old-lint.js"))],
  ];
  for (const [label, change] of cases) {
    const dir = workerBranch({ "src/app.ts": `// ${label}\n` });
    change(dir);
    const { answer, records } = await stop({ ticket: "T-13", cwd: dir });
    assert.equal(answer.decision, "continue", label);
    assert.match(String(answer.reason), /eslint/, label);
    assert.equal(records[0].status, "refused", label);
  }
});

test("a refused stop inside a continuation is recorded but lets the Worker stop (no endless loop)", async () => {
  const dir = workerBranch({ "eslint.config.js": "export default [2];\n" });
  const { answer, records } = await stop({ ticket: "T-13", cwd: dir, payload: { continuationActive: true } });
  assert.deepEqual(answer, {});
  assert.equal(records[0].status, "refused");
});

test("without a usable GUILD_BASE the check can't run: nothing passes and the record says why", async () => {
  const dir = workerBranch({ "src/app.ts": "export const a = 3;\n" });
  for (const base of ["", "not-a-commit"]) {
    const { answer, records, stderr } = await stop({ ticket: "T-13", cwd: dir, base });
    assert.notEqual(answer.decision, "continue", "the Worker can't fix a missing base, so it is not looped");
    assert.equal(records.length, 1);
    assert.equal(records[0].status, "not checked", base);
    assert.match(records[0].reason, /GUILD_BASE/);
    assert.match(stderr, /GUILD_BASE/);
  }
});

test("the Gate judges GUILD_PROJECT_DIR: agy's cwd pointing at a clean folder does not hide the Worker's changes", async () => {
  const dir = workerBranch({ "eslint.config.js": "export default [3];\n" });
  const { answer, records } = await stop({ ticket: "T-14", cwd: dir, agyCwd: project.dir });
  assert.equal(answer.decision, "continue");
  assert.equal(records[0].status, "refused");
  assert.equal(records[0].projectDir, dir);
});

test("without GUILD_PROJECT_DIR the Gate answers not checked, and the Worker may stop", async () => {
  const { answer, records, stderr } = await stop({ ticket: "T-14", cwd: "", agyCwd: project.dir });
  assert.deepEqual(answer, {});
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "not checked");
  assert.match(records[0].reason, /GUILD_PROJECT_DIR/);
  assert.match(stderr, /GUILD_PROJECT_DIR/);
});

/**
 * Lint before the Worker closes: a stop is refused while any file the branch
 * changed still has lint findings, so findings are never dropped unseen.
 */
test("a branch whose changed files still have lint findings is refused at stop, naming file and line", async () => {
  const dir = workerBranch({ "src/app.ts": "export {};\n// TODO later\n" }, linted);
  const { answer, records } = await stop({ ticket: "T-16", cwd: dir, base: linted.baseSha, lint: LINT });
  assert.equal(answer.decision, "continue");
  assert.match(String(answer.reason), /src\/app\.ts:2: no TODOs left in code/);
  assert.equal(records[0].status, "refused");
});

test("many lint findings at stop are capped at ten in a one-line reason", async () => {
  const content = Array.from({ length: 12 }, (_, i) => `// TODO ${i}`).join("\n") + "\n";
  const dir = workerBranch({ "src/app.ts": content }, linted);
  const { answer } = await stop({ ticket: "T-16", cwd: dir, base: linted.baseSha, lint: LINT });
  const reason = String(answer.reason);
  assert.ok(!reason.includes("\n"), "reason must be one line");
  assert.match(reason, /src\/app\.ts:10:/);
  assert.doesNotMatch(reason, /src\/app\.ts:11:/);
  assert.match(reason, /and 2 more/);
});

test("once the Worker has fixed its lint findings, the stop is no longer refused", async () => {
  const dir = workerBranch({ "src/app.ts": "export {};\n// TODO later\n" }, linted);
  writeFileSync(join(dir, "src/app.ts"), "export {};\n");
  const { answer, records } = await stop({ ticket: "T-16", cwd: dir, base: linted.baseSha, lint: LINT });
  assert.deepEqual(answer, {});
  assert.equal(records[0].status, "gate requested");
});

test("lint findings left inside a continuation let the Worker stop, and the Gate's record keeps them", async () => {
  const dir = workerBranch({ "src/app.ts": "export {};\n// TODO later\n" }, linted);
  const { answer, records } = await stop({ ticket: "T-16", cwd: dir, base: linted.baseSha, lint: LINT, payload: { continuationActive: true } });
  assert.deepEqual(answer, {});
  assert.equal(records[0].status, "refused");
  assert.match(records[0].reason, /src\/app\.ts:2: no TODOs left in code/);
});

/**
 * A pause is not a done claim (Request from H-01): agy fires Stop with
 * `fullyIdle: false` when the model ends a turn while a background task (a
 * long `./verify`) still runs, then carries on. Only a fully idle stop goes to the Gate.
 */
test("a stop while a background task still runs (fullyIdle false) is a pause, not a done claim: nothing reaches the Gate", async () => {
  const { answer, records } = await stop({ ticket: "T-17", payload: { fullyIdle: false } });
  assert.deepEqual(records, []);
  assert.deepEqual(answer, {});
});
