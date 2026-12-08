import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { boxCanStart, test } from "../harness.ts";
import { queue, runner, setup } from "../runner-setup.ts";

/** Writes an executable stub for `claude` or `opencode` that records its invocation and behaves as Builder or Reviewer. */
function writeStub(binDir: string, name: "claude" | "opencode"): void {
  const bin = join(binDir, name);
  const script = `#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$GUILD_STATE"
printf '%s\\n' "${name}:$GUILD_ROLE" >> "$GUILD_STATE/invocations.log"
printf '%s\\n' "$*" > "$GUILD_STATE/${name}-$GUILD_ROLE-args.txt"
test -r "$GUILD_TICKET_FILE"
if [ -e "$GUILD_RECORDS/worker.log" ]; then
  echo "ERROR: worker.log was visible" >&2
  exit 2
fi
if [ "$GUILD_ROLE" = "builder" ]; then
  git status --short > "$GUILD_STATE/git-status.txt"
  echo "built" > "$GUILD_PROJECT_DIR/feature.txt"
  git add feature.txt
  git -c user.email=test@example.com -c user.name=Test commit -q -m "feat: ${name}"
else
  cat <<'REVIEW'
MUST-FIX:
- none

SUGGESTIONS:
- none

MERGE DANGER:
two-way: clean

CHECK IDEAS:
- none
REVIEW
fi
`;
  writeFileSync(bin, script);
  chmodSync(bin, 0o755);
}

test("claude-code adapter runs end-to-end with hidden hooks, real prompt, tightened binds, and cleanup", async () => {
  if (!boxCanStart()) return;
  const t = setup();
  const relBin = join(t.fixture.dir, ".test-bin");
  mkdirSync(relBin, { recursive: true });
  writeStub(relBin, "claude");
  t.fixture.git("add", ".test-bin");
  t.fixture.git("commit", "-q", "-m", "test: add stub");

  mkdirSync(t.state, { recursive: true });
  t.env.GUILD_CONFIG = join(t.state, "guild.config.json");
  writeFileSync(t.env.GUILD_CONFIG, JSON.stringify({ adapter: "claude-code", workers: 1, attempts: 1, reviewer: { adapter: "claude-code" } }));
  await queue(t, "MH-01");

  delete t.env.GUILD_ADAPTER;
  t.env.PATH = `${join(dirname(t.state), "projects", "herald--MH-01", ".test-bin")}:${process.env.PATH ?? ""}`;
  const res = await runner(t, ["MH-01"]);
  assert.equal(res.code, 0, res.stderr + res.stdout);

  const attemptState = join(t.state, "runs", "MH-01", "attempt-1", "state");
  const wlog = join(t.state, "runs", "MH-01", "attempt-1", "worker.log");
  assert.ok(existsSync(join(attemptState, "claude-builder-args.txt")), `${res.stdout}\n${existsSync(wlog) ? readFileSync(wlog, "utf8") : "no worker.log"}`);
  const args = readFileSync(join(attemptState, "claude-builder-args.txt"), "utf8");
  assert.ok(!args.includes("Complete the assigned Ticket."), "stub should receive real prompt");
  assert.ok(args.includes("MH-01.md"), "prompt should include real Ticket file path");
  assert.ok(args.includes("Playbook"), "prompt should include inlined Playbook text");
  assert.equal(readFileSync(join(attemptState, "git-status.txt"), "utf8").trim(), "", ".claude/settings.local.json should be hidden from git status");

  const attemptDir = join(t.state, "runs", "MH-01", "attempt-1");
  assert.ok(!existsSync(join(attemptDir, "home")), "<records>/home should be cleaned up after exit");
});

test("opencode builder with claude-code reviewer invokes opencode for builder and claude for reviewer", async () => {
  if (!boxCanStart()) return;
  const t = setup();
  const relBin = join(t.fixture.dir, ".test-bin");
  mkdirSync(relBin, { recursive: true });
  writeStub(relBin, "claude");
  writeStub(relBin, "opencode");
  t.fixture.git("add", ".test-bin");
  t.fixture.git("commit", "-q", "-m", "test: add stubs");

  mkdirSync(t.state, { recursive: true });
  t.env.GUILD_CONFIG = join(t.state, "guild.config.json");
  writeFileSync(t.env.GUILD_CONFIG, JSON.stringify({ adapter: "opencode", workers: 1, attempts: 1, reviewer: { adapter: "claude-code" } }));
  await queue(t, "MH-02");

  delete t.env.GUILD_ADAPTER;
  t.env.PATH = `${join(dirname(t.state), "projects", "herald--MH-02", ".test-bin")}:${process.env.PATH ?? ""}`;
  const res = await runner(t, ["MH-02"]);
  assert.equal(res.code, 0, res.stderr + res.stdout);

  const attemptState = join(t.state, "runs", "MH-02", "attempt-1", "state");
  assert.ok(existsSync(join(attemptState, "git-status.txt")), res.stdout + res.stderr);
  assert.equal(readFileSync(join(attemptState, "git-status.txt"), "utf8").trim(), "", ".opencode files should be hidden from git status");
  assert.ok(existsSync(join(attemptState, "opencode-builder-args.txt")), "opencode should run as builder");
  const builderArgs = readFileSync(join(attemptState, "opencode-builder-args.txt"), "utf8");
  assert.ok(builderArgs.includes("MH-02.md") && builderArgs.includes("Playbook"), "opencode builder should receive Ticket file and inlined Playbook");

  const reviewState = join(t.state, "runs", "MH-02", "review-1", "state");
  const rlog = join(t.state, "runs", "MH-02", "review-1", "worker.log");
  assert.ok(existsSync(join(reviewState, "claude-reviewer-args.txt")), `claude should run as reviewer:\n${res.stdout}\n${existsSync(rlog) ? readFileSync(rlog, "utf8") : "no rlog"}`);
  const reviewerArgs = readFileSync(join(reviewState, "claude-reviewer-args.txt"), "utf8");
  assert.ok(reviewerArgs.includes("MH-02.md") && reviewerArgs.includes("review"), "claude reviewer should receive Ticket file and inlined review Playbook");
  assert.ok(!existsSync(join(t.state, "runs", "MH-02", "review-1", "home")), "reviewer <records>/home should be cleaned up");
});
