import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { alive, runSync, startProcess, tempDir, test, until } from "../harness.ts";

const FIXTURES = join(import.meta.dirname, "../fixtures");

test("runSync stops a child that outlives the caller's timeout with SIGKILL, and returns", () => {
  const started = Date.now();
  const r = runSync("sleep", ["1000"], { timeout: 300 });
  assert.ok(Date.now() - started < 10_000, "runSync returned soon after its timeout");
  assert.equal(r.signal, "SIGKILL");
  assert.match(String(r.error), /ETIMEDOUT/);
});

test("a stale tag with this pid, from an earlier run or with another nonce, is not swept when the process exits", async () => {
  const dir = tempDir("stale-tag-");
  const r = runSync(process.execPath, [join(FIXTURES, "stale-tag-fixture.ts")], {
    env: { ...process.env, STALE_FIXTURE_DIR: dir },
    encoding: "utf8",
    timeout: 20_000,
  });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  for (const name of ["old", "other-nonce"]) {
    assert.ok(await until(() => existsSync(join(dir, `${name}.done`)), 5_000), `${name} was stopped before it finished`);
  }
});

test("SIGTERM and SIGINT stop a process with its tagged children, and the process dies by that signal", async () => {
  if (process.platform !== "linux") return;
  for (const sig of ["SIGTERM", "SIGINT"] as const) {
    const dir = tempDir("signal-");
    const fixture = startProcess(process.execPath, [join(FIXTURES, "signal-fixture.ts")], {
      env: { ...process.env, SIGNAL_FIXTURE_DIR: dir },
      stdio: "ignore",
    });
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) =>
      fixture.on("exit", (code, signal) => done({ code, signal })),
    );
    assert.ok(await until(() => existsSync(join(dir, "ready")), 10_000), "the fixture started");
    const sleep = Number(readFileSync(join(dir, "sleep.pid"), "utf8"));
    fixture.kill(sig);
    const end = await exited;
    assert.equal(end.signal, sig, `${sig}: the process died by that signal`);
    assert.equal(end.code, null, `${sig}: no exit code`);
    assert.ok(await until(() => !alive(sleep), 5_000), `${sig}: its tagged child was stopped`);
  }
});
