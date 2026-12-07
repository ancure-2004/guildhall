/**
 * Cloud Worker tests (adapters/agy/cloud-worker.ts; Day 6 ticket C2-1c; ADR 0010).
 * Runs adapters/agy/cloud-worker.ts with a fake agy on PATH and bare origin repo.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { fixture, recordedPrompt, runCloudWorker } from "../agy-cloud-fixture.ts";

test("cloud worker answers colour query and trust question exactly once, and exits 0 after push", () => {
  const f = fixture();
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(f.record, "color.ok")), "colour query was answered");
  assert.equal(readFileSync(join(f.record, "trust.enters"), "utf8"), "1", "trust question got exactly one Enter");
});

test("cloud worker builds prompt holding Role, Playbook, Issue, repo, and ticket instructions", () => {
  const f = fixture();
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const prompt = recordedPrompt(f);
  assert.ok(prompt.includes("You are a Builder: a Worker that changes a Project's app code"), "holds Role text");
  assert.ok(prompt.includes("# Playbook: feature"), "holds Home Playbook text");
  assert.ok(prompt.includes("Read Issue #42 of remote/repo and do what it says."), "holds Issue and repo");
  assert.ok(prompt.includes("Work on branch guild/H-02 from main. Push after each working step. Push no other branch."), "holds branch instruction");
  assert.ok(prompt.includes("Start with the Seam test: once it fails for the right reason, commit and push it, within your first 10 minutes."), "asks for the failing Seam test as the first push (the checkpoint's progress signal, FACTS [PR])");
  assert.ok(prompt.includes("End with your FOUND section, then the line GUILD-DONE."), "holds GUILD-DONE instruction");
});

test("Attempt 2 prompt appends the Gate report text when GUILD_GATE_REPORT is set", () => {
  const reportDir = tempDir("cloud-report-");
  const reportFile = join(reportDir, "gate-report.md");
  writeFileSync(reportFile, "# Gate report\nFailing at Seam tests\n");
  const f = fixture({
    attempt: 2,
    extra: { GUILD_GATE_REPORT: reportFile },
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const prompt = recordedPrompt(f);
  assert.ok(prompt.includes("# Gate report\nFailing at Seam tests"), "prompt holds report text");
});

test("done declared before push is caught: exits 0 only after branch appears on origin", () => {
  const f = fixture({
    extra: {
      FAKE_DELAY_PUSH_MS: "120",
    },
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
});

test("done declared without pushing branch exits non-zero", () => {
  const f = fixture({
    extra: {
      FAKE_SKIP_PUSH: "1",
      FAKE_EXIT_CODE: "0",
    },
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 1, "exits 1 when branch never reached origin");
});

test("missing Guild login exits 75 with login command on stderr", () => {
  const f = fixture({
    extra: { GUILD_LOGIN_DIR: join(tempDir("empty-login-"), "nonexistent") },
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 75, r.stderr);
  assert.ok(r.stderr.includes("agy login is missing"), r.stderr);
});

test("missing badge exits 1 with one line on stderr", () => {
  const f = fixture();
  const env = { ...f.env };
  delete env.GUILD_ROLE;
  const r = runCloudWorker(f, env);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stderr.includes("GUILD_ROLE is not set"), r.stderr);
});

test("after GUILD-DONE the Worker's final message is written to worker.log in the records folder, so delivery reads its PR summary", () => {
  const f = fixture({
    customAgyBody: `
      node -e '
        const { execSync } = require("node:child_process");
        process.stdout.write("prompt: then the line GUILD-DONE.\\n");
        execSync("git -C " + process.env.GUILD_PROJECT_DIR + " push origin HEAD:refs/heads/guild/H-02", { stdio: "ignore" });
        process.stdout.write("## PR summary\\nAdds the cloud records.\\n\\n## FOUND (not fixed)\\n- none\\n\\nGUILD-DONE\\n");
        setTimeout(() => {}, 10000);
      '
    `,
  });
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const logPath = join(f.attemptDir, "worker.log");
  assert.ok(existsSync(logPath), "worker.log was written");
  const log = readFileSync(logPath, "utf8");
  assert.match(log, /## PR summary\nAdds the cloud records\./, "worker.log holds the PR summary section");
  assert.doesNotMatch(log, /GUILD-DONE/, "the GUILD-DONE line itself is not part of the message");
});

test("Attempt 2 resumes the saved conversation with --conversation and sends only the Gate report", () => {
  const reportDir = tempDir("cloud-resume-report-");
  const reportFile = join(reportDir, "gate-report.md");
  writeFileSync(reportFile, "# Gate report\nFailing at Seam tests\n");
  const f = fixture({
    attempt: 2,
    extra: { GUILD_GATE_REPORT: reportFile },
  });
  writeFileSync(join(dirname(f.attemptDir), "cloud-conversation.txt"), "conv-1234-5678\n");
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = readFileSync(join(f.record, "agy.args"), "utf8").split("\0").filter(Boolean);
  const convIdx = args.indexOf("--conversation");
  assert.notEqual(convIdx, -1, "passes --conversation on Attempt 2");
  assert.equal(args[convIdx + 1], "conv-1234-5678", "passes saved conversation ID");
  const prompt = recordedPrompt(f);
  assert.equal(prompt, "# Gate report\nFailing at Seam tests\n\nEnd with your FOUND section, then the line GUILD-DONE.", "sends only the Gate report, not a fresh Role/Playbook prompt");
});

test("saveConversationId extracts newest conversationId from history.jsonl when conversations/*.db is empty", () => {
  const f = fixture({
    extra: { GUILD_CLOUD_CHECK_MS: "5000", GUILD_CLOUD_LIMIT_MS: "8000" },
    customAgyBody: `
      git -C "$GUILD_PROJECT_DIR" push origin HEAD:refs/heads/guild/H-02 >/dev/null 2>&1
      echo "prompt GUILD-DONE"
      echo "GUILD-DONE"
      sleep 10
    `,
  });
  const historyDir = join(dirname(f.attemptDir), "cloud-gemini", "antigravity-cli");
  mkdirSync(historyDir, { recursive: true });
  writeFileSync(
    join(historyDir, "history.jsonl"),
    '{"display":"first","conversationId":"old-conv-111"}\n{"display":"second","conversationId":"remote-conv-999"}\n',
  );
  const r = runCloudWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const saved = readFileSync(join(dirname(f.attemptDir), "cloud-conversation.txt"), "utf8").trim();
  assert.equal(saved, "remote-conv-999");
});
