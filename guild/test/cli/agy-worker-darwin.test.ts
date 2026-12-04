/**
 * Seam tests for `adapters/agy/worker.ts` on macOS (`GUILD_BOX_PLATFORM=darwin`).
 * Verifies throwaway `HOME` setup (`<records>/home/.gemini`), `-D` params, and `boxMissingMessage()`.
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runSync, tempDir, test } from "../harness.ts";

/** Creates a minimal fixture environment for `adapters/agy/worker.ts`. */
function makeWorkerFixture(root: string) {
  const home = join(root, "real-home");
  const login = join(root, "login");
  const state = join(root, "state");
  const records = join(root, "records");
  const copy = join(root, "copy");
  const bin = join(root, "bin");
  const ticketFile = join(root, "ticket.md");
  for (const dir of [join(home, ".gemini"), join(login, ".gemini", "antigravity-cli"), state, records, copy, bin]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(home, ".gemini", "settings.json"), "{}\n");
  writeFileSync(join(login, ".gemini", "antigravity-cli", "antigravity-oauth-token"), '{"token":"x"}\n');
  writeFileSync(ticketFile, "# t1\n");
  const agy = join(bin, "agy");
  writeFileSync(agy, "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(agy, 0o755);
  return { home, login, state, records, copy, bin, ticketFile };
}

test("GUILD_BOX_PLATFORM=darwin populates throwaway home/.gemini and passes -D params to sandbox-exec", () => {
  const root = tempDir("agy-darwin-");
  const fx = makeWorkerFixture(root);
  const logFile = join(root, "seatbelt.log");
  const stubExec = join(fx.bin, "sandbox-exec");
  writeFileSync(
    stubExec,
    `#!/usr/bin/env bash
printf 'HOME=%s\\n' "$HOME" >> "${logFile}"
printf 'HAS_GEMINI=%s\\n' "$(test -d "$HOME/.gemini" && echo yes || echo no)" >> "${logFile}"
for a in "$@"; do printf '%s\\n' "$a" >> "${logFile}"; done
exit 0
`,
  );
  chmodSync(stubExec, 0o755);

  const r = runSync("node", ["adapters/agy/worker.ts"], {
    env: {
      HOME: fx.home,
      PATH: `${fx.bin}:${process.env.PATH ?? ""}`,
      GUILD_ROLE: "builder",
      GUILD_TICKET: "t1",
      GUILD_TICKET_FILE: fx.ticketFile,
      GUILD_PLAYBOOK: "feature",
      GUILD_MODEL: "gemini-4-hydrogen-low",
      GUILD_COPY: fx.copy,
      GUILD_PROJECT_DIR: fx.copy,
      GUILD_STATE: fx.state,
      GUILD_RECORDS: fx.records,
      GUILD_LOGIN: fx.login,
      GUILD_LOGIN_DIR: fx.login,
      GUILD_ATTEMPT: "1",
      GUILD_BOX_PLATFORM: "darwin",
      GUILD_SANDBOX_EXEC: stubExec,
    },
  });

  assert.equal(r.status, 0, `stderr: ${r.stderr}\nstdout: ${r.stdout}`);
  const logged = readFileSync(logFile, "utf8");
  const throwawayHome = join(fx.records, "home");
  assert.match(logged, new RegExp(`^HOME=${throwawayHome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  assert.match(logged, /^HAS_GEMINI=yes$/m);
  const realThrowawayHome = join(realpathSync(fx.records), "home");
  assert.match(logged, new RegExp(`WRITE_\\d+=${realThrowawayHome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m"));
});

test("GUILD_BOX_PLATFORM=darwin with missing GUILD_SANDBOX_EXEC exits 1 with sandbox-exec is not available", () => {
  const root = tempDir("agy-darwin-missing-");
  const fx = makeWorkerFixture(root);

  const r = runSync("node", ["adapters/agy/worker.ts"], {
    env: {
      HOME: fx.home,
      PATH: `${fx.bin}:${process.env.PATH ?? ""}`,
      GUILD_ROLE: "builder",
      GUILD_TICKET: "t1",
      GUILD_TICKET_FILE: fx.ticketFile,
      GUILD_PLAYBOOK: "feature",
      GUILD_MODEL: "gemini-4-hydrogen-low",
      GUILD_COPY: fx.copy,
      GUILD_PROJECT_DIR: fx.copy,
      GUILD_STATE: fx.state,
      GUILD_RECORDS: fx.records,
      GUILD_LOGIN: fx.login,
      GUILD_LOGIN_DIR: fx.login,
      GUILD_ATTEMPT: "1",
      GUILD_BOX_PLATFORM: "darwin",
      GUILD_SANDBOX_EXEC: "/nonexistent/sandbox-exec",
    },
  });

  assert.equal(r.status, 1);
  assert.match(String(r.stderr), /sandbox-exec is not available/);
});
