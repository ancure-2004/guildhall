import assert from "node:assert/strict";
import { resolve } from "node:path";
import { runSync, test } from "../harness.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function runModule(code: string): { status: number | null; stdout: string; stderr: string } {
  const r = runSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  return { status: r.status, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? "") };
}

test("stopGroup exits promptly (<2s) on a short-lived child without 7s zombie stall", () => {
  const r = runModule(`
    import { spawn } from "node:child_process";
    import { trackGroup, stopGroup } from "./guild/src/sandbox/process-group.ts";

    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 50)"], { detached: true, stdio: "ignore" });
    trackGroup(child);
    const start = Date.now();
    await stopGroup(child.pid);
    const elapsed = Date.now() - start;
    if (elapsed >= 2000) throw new Error("stopGroup stalled: " + elapsed + "ms");
    console.log("OK:" + elapsed);
  `);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^OK:\d+/);
});

test("trackGroup immediately kills a child added after stopping is true", () => {
  const r = runModule(`
    import { spawn } from "node:child_process";
    import { trackGroup, stopAllGroups, resetProcessGroups } from "./guild/src/sandbox/process-group.ts";

    if (typeof resetProcessGroups !== "function") throw new Error("missing resetProcessGroups");
    await stopAllGroups();
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { detached: true, stdio: "ignore" });
    trackGroup(child);
    await new Promise((res) => child.once("exit", res));
    resetProcessGroups();
    console.log("OK");
  `);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /OK/);
});

test("spawnInherit honors optional timeoutMs", () => {
  const r = runModule(`
    import { spawnInherit } from "./guild/src/runner/steps.ts";

    const start = Date.now();
    const res = await spawnInherit(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], process.env, 150);
    const elapsed = Date.now() - start;
    if (elapsed >= 2000) throw new Error("spawnInherit did not time out promptly: " + elapsed + "ms");
    if (res.status === 0) throw new Error("expected non-zero status on timeout");
    console.log("OK:" + elapsed);
  `);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^OK:\d+/);
});

test("gitSync surfaces spawn error (e.g. ENOENT) instead of collapsing to null", () => {
  const r = runModule(`
    import { gitSync } from "./guild/src/sandbox/git-safe.ts";

    const res = gitSync("/nonexistent-dir-xyz-12345", undefined, ["status"]);
    if (!res.error) throw new Error("expected res.error to be surfaced, got: " + JSON.stringify(res));
    console.log("OK:" + res.error.code);
  `);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^OK:ENOENT/);
});

test("steps.ts keepTail trims broken leading UTF-16 low surrogate", () => {
  const r = runModule(`
    import { KEEP_OUTPUT, keepTail } from "./guild/src/runner/steps.ts";

    const emoji = "😀"; // surrogate pair: \\uD83D\\uDE00
    // Fill KEEP_OUTPUT - 1 chars, then append emoji so slice(-KEEP_OUTPUT) lands on the low surrogate \\uDE00
    const prefix = "a".repeat(KEEP_OUTPUT - 1);
    const tail = keepTail(prefix, emoji);
    const firstCode = tail.charCodeAt(0);
    if (firstCode >= 0xDC00 && firstCode <= 0xDFFF) {
      throw new Error("leading lone low surrogate: 0x" + firstCode.toString(16));
    }
    console.log("OK");
  `);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /OK/);
});

test("spawnInherit honors optional timeoutMs", () => {
  const r = runModule(`
    import { spawnInherit } from "./guild/src/runner/steps.ts";

    const start = Date.now();
    const res = await spawnInherit(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], process.env, 150);
    const elapsed = Date.now() - start;
    if (elapsed >= 2000) throw new Error("spawnInherit did not time out promptly: " + elapsed + "ms");
    if (res.status === 0) throw new Error("expected non-zero status on timeout");
    console.log("OK:" + elapsed);
  `);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^OK:\d+/);
});
