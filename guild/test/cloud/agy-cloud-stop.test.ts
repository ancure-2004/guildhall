/**
 * Cloud Worker time limit, stop and records tests (adapters/agy/cloud-worker.ts; Day 6 ticket C2-2; ADR 0010).
 * Tests time limit enforcement, process cleanup, screen.txt, cloud-stop.txt and cloud-done.json.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runSync, test } from "../harness.ts";
import { fixture, runCloudWorker } from "../agy-cloud-fixture.ts";

test("cloud worker that never says GUILD-DONE is stopped past time limit, exits 3, and leaves no fake process alive", () => {
  const f = fixture({
    extra: {
      GUILD_CLOUD_LIMIT_MS: "150",
    },
    customAgyBody: `
      node -e '
        const fs = require("node:fs");
        const path = require("node:path");
        const recordDir = process.env.FAKE_RECORD_DIR || "";
        if (recordDir) fs.writeFileSync(path.join(recordDir, "pid.txt"), String(process.pid));
        process.stdout.write("worker still active\\n");
        setInterval(() => {}, 1000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 3, r.stderr);

  const screenPath = join(f.attemptDir, "screen.txt");
  assert.ok(existsSync(screenPath), "screen.txt was written on stop");
  assert.ok(readFileSync(screenPath, "utf8").includes("worker still active"), "screen.txt contains stripped screen output");

  const stopPath = join(f.attemptDir, "cloud-stop.txt");
  assert.ok(existsSync(stopPath), "cloud-stop.txt was written on stop");
  assert.equal(readFileSync(stopPath, "utf8").trim(), "time limit 150 ms reached");

  assert.ok(!existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json was not written on stop");

  const pidFile = join(f.record, "pid.txt");
  assert.ok(existsSync(pidFile), "fake agy recorded its pid");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  let alive = true;
  try {
    process.kill(pid, 0);
  } catch {
    alive = false;
  }
  assert.equal(alive, false, "no fake process alive after stop");
});

test("GUILD-DONE with no branch on origin waits until time limit and exits 3", () => {
  const f = fixture({
    extra: {
      FAKE_SKIP_PUSH: "1",
      GUILD_CLOUD_LIMIT_MS: "200",
    },
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 3, r.stderr);
  assert.ok(!existsSync(join(f.attemptDir, "cloud-done.json")), "cloud-done.json was not written when branch was never pushed");
  assert.ok(existsSync(join(f.attemptDir, "cloud-stop.txt")), "cloud-stop.txt was written");
  assert.ok(existsSync(join(f.attemptDir, "screen.txt")), "screen.txt was written");
});

test("successful cloud worker writes screen.txt and cloud-done.json with branch and matching commit sha on origin", () => {
  const f = fixture();
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);

  assert.ok(existsSync(join(f.attemptDir, "screen.txt")), "screen.txt was written on done");
  assert.ok(!existsSync(join(f.attemptDir, "cloud-stop.txt")), "cloud-stop.txt was not written on done");

  const donePath = join(f.attemptDir, "cloud-done.json");
  assert.ok(existsSync(donePath), "cloud-done.json was written on done");

  type DoneRecord = { branch?: string; commit?: string };
  const done = JSON.parse(readFileSync(donePath, "utf8")) as DoneRecord;
  assert.equal(done.branch, "guild/H-02");

  const originSha = runSync("git", ["--git-dir", f.origin, "rev-parse", "refs/heads/guild/H-02"], { encoding: "utf8" }).stdout.trim();
  assert.equal(done.commit, originSha);
  assert.ok(originSha.length >= 40, "sha is full 40-character commit hash");
});

test("screen.txt contains at most the last 200 lines of stripped screen output", () => {
  const f = fixture({
    customAgyBody: `
      node -e 'for (let i = 1; i <= 250; i++) process.stdout.write("output-line-" + i + "\\n");'
      exec node "$(dirname "$0")/fake-cloud-agy.cjs" "$@"
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);

  const screenPath = join(f.attemptDir, "screen.txt");
  assert.ok(existsSync(screenPath), "screen.txt exists");
  const content = readFileSync(screenPath, "utf8");
  const lines = content.split("\n");
  assert.ok(lines.length <= 201, `expected at most 200 lines, got ${lines.length}`);
  assert.ok(!content.includes("output-line-1\n"), "earliest line was trimmed");
  assert.ok(content.includes("output-line-250"), "latest line is kept");
});

test("screen.txt keeps the real lines, drops spinner-only redraws, and collapses repeated lines", () => {
  const f = fixture({
    extra: { GUILD_CLOUD_LIMIT_MS: "400" },
    customAgyBody: `
      node -e '
        const spin = ["⣯", "⣷", "◐", "⠋"];
        for (let i = 0; i < 20; i++) {
          process.stdout.write(spin[i % spin.length] + "  Running command... " + i + "s\\n");
        }
        process.stdout.write("|\\n");
        process.stdout.write("● Running (git status --short) (ctrl+o to expand)\\n");
        process.stdout.write("⣾ Thinking\\n");
        process.stdout.write("same line\\nsame line\\nsame line\\n");
        process.stdout.write("- a real bullet\\n");
        process.stdout.write("esc to cancel  remote · herald\\n");
        setInterval(() => {}, 1000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 3, r.stderr);
  const lines = readFileSync(join(f.attemptDir, "screen.txt"), "utf8").split("\n");
  assert.ok(lines.includes("● Running (git status --short) (ctrl+o to expand)"), "a Running line is kept");
  assert.ok(lines.includes("- a real bullet"), "a bullet with words is kept");
  assert.ok(lines.includes("esc to cancel  remote · herald"), "footer text is kept");
  assert.equal(lines.filter((l) => l === "same line").length, 1, "a run of identical lines is collapsed to one");
  const spinnerOnly = lines.filter((l) => /^[\u2800-\u28FF◐◓◑◒]/.test(l.trim()) || /^[|/\\-]$/.test(l.trim()));
  console.error("DBG", JSON.stringify(lines), JSON.stringify(spinnerOnly));
  assert.deepEqual(spinnerOnly, [], "no spinner-only lines are left");
});
