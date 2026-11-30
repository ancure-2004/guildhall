/**
 * The base fetch logs in with the Home's GitHub login (day 6, found on the first real Home Ticket run): when the Project's
 * `origin` asks for a login, as a private GitHub repo does, git asks `gh auth git-credential`, named on the command line as
 * delivery's push and the follow-up fetch already name it, never a helper from a config file. A local HTTP server answers
 * 401 for everything; the stub `gh` (fixtures/stub-gh.ts) records that git asked it, then refuses, so the Ticket still Blocks.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { queue, setup, withOrigin } from "../runner-setup.ts";
import { oneAttempt, passingWorker, runBounded } from "../runner-box-helpers.ts";
import { tempDir, test } from "../harness.ts";

test("the base fetch asks the Home's gh login when origin wants one", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="private"' });
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const address = server.address();
    assert.ok(address !== null && typeof address === "object");
    const t = setup();
    oneAttempt(t);
    withOrigin(t);
    t.fixture.git("remote", "set-url", "origin", `http://127.0.0.1:${address.port}/private.git`);
    const log = join(tempDir("guild-gh-log-"), "gh.jsonl");
    t.env.STUB_GH_LOG = log;
    await queue(t);
    passingWorker(t);
    const r = await runBounded(t);
    assert.ok(r !== undefined, "guild run ended");
    assert.match(r.stdout, /H-02: blocked - could not fetch origin/);
    assert.ok(existsSync(log), "gh was called");
    const calls = readFileSync(log, "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { argv: string[] }).argv.join(" "));
    assert.ok(calls.includes("auth git-credential get"), `git asked gh for the login (calls: ${calls.join(" | ")})`);
  } finally {
    server.close();
  }
});
