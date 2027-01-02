/**
 * Headless 3-action CloudAdapter tests (adapters/agy/cloud-adapter.ts; step2-cloud-worker-adapter.2).
 * Runs adapters/agy/cloud-adapter.ts as a process with a fake agy on PATH returning the [HR] JSON shape.
 */
import assert from "node:assert/strict";
import { tempDir, test, runSync } from "../harness.ts";

type SessionOutput = {
  conversation_id?: string;
  status?: string;
  num_turns?: number;
  response?: string;
  error?: string;
};

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ADAPTER_PATH = resolve(import.meta.dirname, "../../../adapters/agy/cloud-adapter.ts");

function makeFakeAgy(scriptBody: string): { binDir: string; recordDir: string; stateDir: string } {
  const root = tempDir("agy-headless-");
  const binDir = join(root, "bin");
  const recordDir = join(root, "record");
  const stateDir = join(root, "state");
  mkdirSync(binDir, { recursive: true });
  mkdirSync(recordDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  const agyPath = join(binDir, "agy");
  writeFileSync(agyPath, `#!/usr/bin/env bash\nset -euo pipefail\nprintf '%s\\0' "$@" > "${recordDir}/agy.args"\n${scriptBody}\n`);
  chmodSync(agyPath, 0o755);
  return { binDir, recordDir, stateDir };
}

function runAdapter(args: string[], binDir: string, stateDir: string) {
  return runSync(process.execPath, [ADAPTER_PATH, ...args], {
    env: {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH ?? ""}`,
      GUILD_CLOUD_STATE_DIR: stateDir,
    },
    encoding: "utf8",
  });
}

function parseOutput(stdout: string): SessionOutput {
  return JSON.parse(stdout) as SessionOutput;
}

test("start returns conversation_id and records done status", () => {
  const f = makeFakeAgy(`
    printf '%s\\n' '{"conversation_id":"conv-uuid-1111","status":"SUCCESS","response":"PONG\\n","duration_seconds":2.3,"num_turns":1,"usage":{"input_tokens":100,"output_tokens":10,"total_tokens":110}}'
  `);
  const r = runAdapter(["start", "--state-dir", f.stateDir, "--timeout", "60s", "--prompt", "Reply PONG"], f.binDir, f.stateDir);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const out = parseOutput(r.stdout);
  assert.equal(out.conversation_id, "conv-uuid-1111");
  assert.equal(out.status, "done");
  assert.equal(out.num_turns, 1);
  assert.equal(out.response, "PONG\n");

  const args = readFileSync(join(f.recordDir, "agy.args"), "utf8").split("\0").filter(Boolean);
  assert.ok(args.includes("--output-format"), "passes --output-format");
  assert.equal(args[args.indexOf("--output-format") + 1], "json");
  assert.ok(args.includes("--print-timeout"), "passes --print-timeout");
  assert.equal(args[args.indexOf("--print-timeout") + 1], "60s");
  assert.ok(args.includes("-p"), "passes -p");
  assert.equal(args[args.indexOf("-p") + 1], "Reply PONG");
});

test("start defaults --print-timeout to 20m when omitted", () => {
  const f = makeFakeAgy(`
    printf '%s\\n' '{"conversation_id":"conv-uuid-default-to","status":"SUCCESS","response":"OK\\n","duration_seconds":1.0,"num_turns":1,"usage":{}}'
  `);
  const r = runAdapter(["start", "--state-dir", f.stateDir, "--prompt", "Work"], f.binDir, f.stateDir);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  const args = readFileSync(join(f.recordDir, "agy.args"), "utf8").split("\0").filter(Boolean);
  assert.equal(args[args.indexOf("--print-timeout") + 1], "20m");
});

test("status reads the saved session status", () => {
  const f = makeFakeAgy(`
    printf '%s\\n' '{"conversation_id":"conv-uuid-2222","status":"SUCCESS","response":"DONE\\n","duration_seconds":1.5,"num_turns":1,"usage":{}}'
  `);
  const startRes = runAdapter(["start", "--state-dir", f.stateDir, "--prompt", "Hello"], f.binDir, f.stateDir);
  assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);

  const statusRes = runAdapter(["status", "--state-dir", f.stateDir, "--id", "conv-uuid-2222"], f.binDir, f.stateDir);
  assert.equal(statusRes.status, 0, statusRes.stderr || statusRes.stdout);
  const out = parseOutput(statusRes.stdout);
  assert.equal(out.conversation_id, "conv-uuid-2222");
  assert.equal(out.status, "done");
  assert.equal(out.response, "DONE\n");
  assert.equal(out.num_turns, 1);
});

test("followup passes --resume <id> and returns updated num_turns and response", () => {
  const f = makeFakeAgy(`
    if printf '%s\\n' "$*" | grep -q -- '--resume'; then
      printf '%s\\n' '{"conversation_id":"conv-uuid-3333","status":"SUCCESS","response":"PONG again\\n","duration_seconds":1.8,"num_turns":2,"usage":{"cache_read_tokens":90}}'
    else
      printf '%s\\n' '{"conversation_id":"conv-uuid-3333","status":"SUCCESS","response":"PONG\\n","duration_seconds":2.3,"num_turns":1,"usage":{}}'
    fi
  `);
  const startRes = runAdapter(["start", "--state-dir", f.stateDir, "--prompt", "First"], f.binDir, f.stateDir);
  assert.equal(startRes.status, 0, startRes.stderr || startRes.stdout);

  const followRes = runAdapter(
    ["followup", "--state-dir", f.stateDir, "--id", "conv-uuid-3333", "--prompt", "What did you reply?"],
    f.binDir,
    f.stateDir,
  );
  assert.equal(followRes.status, 0, followRes.stderr || followRes.stdout);
  const out = parseOutput(followRes.stdout);
  assert.equal(out.conversation_id, "conv-uuid-3333");
  assert.equal(out.status, "done");
  assert.equal(out.num_turns, 2);
  assert.equal(out.response, "PONG again\n");

  const args = readFileSync(join(f.recordDir, "agy.args"), "utf8").split("\0").filter(Boolean);
  assert.ok(args.includes("--resume"), "passes --resume");
  assert.equal(args[args.indexOf("--resume") + 1], "conv-uuid-3333");
});

test("non-zero agy exit returns structured error without crashing", () => {
  const f = makeFakeAgy(`
    echo "error: --remote-agent does not support --print yet" >&2
    exit 2
  `);
  const r = runAdapter(
    ["start", "--state-dir", f.stateDir, "--remote-agent", "--project", "demo", "--prompt", "Hi"],
    f.binDir,
    f.stateDir,
  );
  assert.notEqual(r.status, 0, "exits non-zero on agy failure");
  const out = parseOutput(r.stdout);
  assert.equal(out.status, "failed");
  assert.match(out.error ?? "", /--remote-agent does not support --print yet/);

  const args = readFileSync(join(f.recordDir, "agy.args"), "utf8").split("\0").filter(Boolean);
  assert.ok(args.includes("--remote-agent"), "passes --remote-agent");
  assert.ok(args.includes("--project"), "passes --project");
  assert.equal(args[args.indexOf("--project") + 1], "demo");
});

test("malformed JSON from agy returns structured error without crashing", () => {
  const f = makeFakeAgy(`
    echo "not valid json {{"
  `);
  const r = runAdapter(["start", "--state-dir", f.stateDir, "--prompt", "Hi"], f.binDir, f.stateDir);
  assert.notEqual(r.status, 0, "exits non-zero on malformed JSON");
  const out = parseOutput(r.stdout);
  assert.equal(out.status, "failed");
  assert.match(out.error ?? "", /malformed json/i);
});
