/**
 * PreToolUse Rail, server list (day-4 ticket 07, reviewed): a shell command that starts one of the Project's
 * servers is denied for every Role. The list is the one the Runner read at the Ticket's base commit and passed
 * in GUILD_SERVERS; the Rail never opens the worktree's checks/servers.json, so a Worker cannot change its answer.
 * No GUILD_SERVERS means no server denials; a malformed GUILD_SERVERS denies every shell command (fail closed).
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync, symlinkSync, writeFileSync, rmSync } from "node:fs";
import { test, createFixtureProject, runGuild, runSync } from "../harness.ts";

const SERVERS_REASON = "the Verifier starts the app; run the tests instead";
const ROLES = ["builder", "check-maker", "verifier-keeper", "reviewer"];

type Decision = { decision?: string; reason?: string };

/** One shell command through the PreToolUse Rail, as agy shapes it, in a Worker of `projectDir` with `servers` as GUILD_SERVERS. */
async function shell(role: string, command: string, projectDir: string, servers?: string): Promise<Decision> {
  const payload = {
    conversationId: "conv-1",
    hookEventName: "PreToolUse",
    workspacePaths: [projectDir],
    cwd: projectDir,
    stepIdx: 3,
    toolCall: { id: "call-1", name: "run_command", args: { CommandLine: command } },
  };
  const env: Record<string, string> = { GUILD_ROLE: role, GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: projectDir };
  if (servers !== undefined) env.GUILD_SERVERS = servers;
  const r = await runGuild(["hook", "pre-tool-use"], { cwd: projectDir, input: JSON.stringify(payload), env });
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout.trim()) as Decision;
}

const SERVERS = JSON.stringify({ servers: ["uvicorn", "./start.sh", "npm run dev", "vite"] });
const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

const DENIED = [
  "cd backend && uvicorn app.main:app",
  "python -m uvicorn x",
  "nohup ./start.sh &",
  "bash start.sh",
  ".venv/bin/uvicorn x",
  "npx vite",
  "/abs/path/uvicorn app",
  "npm run dev -- --port 3000",
  "PORT=3000 uvicorn app",
  "echo ok; uvicorn app",
  "$(uvicorn app)",
];
const ALLOWED = [
  'git commit -m "fix vite config"',
  "grep uvicorn README.md",
  "pip install uvicorn",
  "pytest -k uvicorn",
  "cat ./start.sh",
  "npm test",
  "npx tsc --noEmit",
  "npx eslint src",
  "./verify",
  "npm run dev:api-tests",
  "npx vitest run",
];

test("a command that starts a listed server is denied with the reason, for every Role", async () => {
  for (const role of ROLES) {
    for (const command of DENIED) {
      const d = await shell(role, command, project.dir, SERVERS);
      assert.equal(d.decision, "deny", `${role}: ${command}`);
      assert.equal(d.reason, SERVERS_REASON, `${role}: ${command}`);
    }
  }
});

test("a command that only mentions a server, or runs a test, lint or typecheck command, stays allowed", async () => {
  for (const command of ALLOWED) {
    const d = await shell("builder", command, project.dir, SERVERS);
    assert.equal(d.decision, "allow", `${command}: ${JSON.stringify(d)}`);
  }
});

test("no GUILD_SERVERS (the base commit has no list) gets no server denials", async () => {
  const d = await shell("builder", "uvicorn app:main", project.dir);
  assert.equal(d.decision, "allow", JSON.stringify(d));
});

test("the Rail never reads the worktree's checks/servers.json: tampering with it does not change the answer", async () => {
  const worktree = createFixtureProject({ files: { "src/app.ts": "export {};\n" } }).dir;
  const file = join(worktree, "checks/servers.json");
  mkdirSync(join(worktree, "checks"));
  const tampers: Array<() => void> = [
    () => rmSync(file, { force: true }),
    () => writeFileSync(file, JSON.stringify({ servers: [] })),
    () => {
      rmSync(file, { force: true });
      symlinkSync("/nonexistent/target", file);
    },
    () => {
      rmSync(file, { force: true });
      runSync("mkfifo", [file]);
    },
    () => {
      rmSync(file, { force: true });
      symlinkSync("/dev/zero", file);
    },
  ];
  for (const tamper of tampers) {
    tamper();
    const d = await shell("builder", "uvicorn app:main", worktree, SERVERS);
    assert.equal(d.decision, "deny", JSON.stringify(d));
    assert.equal(d.reason, SERVERS_REASON);
    const quiet = await shell("builder", "npm test", worktree, SERVERS);
    assert.equal(quiet.decision, "allow", JSON.stringify(quiet));
  }
});

test("a GUILD_SERVERS that is not a valid list denies every shell command, with a one-line reason naming checks/servers.json", async () => {
  const bad = ["not json", JSON.stringify({ servers: "uvicorn" }), JSON.stringify({ servers: [""] }), JSON.stringify(["uvicorn"])];
  for (const value of bad) {
    const d = await shell("builder", "npm test", project.dir, value);
    assert.equal(d.decision, "deny", value);
    assert.ok(d.reason && !d.reason.includes("\n"), "one line");
    assert.match(d.reason, /checks\/servers\.json/, value);
  }
});
