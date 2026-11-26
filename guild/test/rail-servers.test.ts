/**
 * PreToolUse Rail, server list (day-4 ticket 07): a shell command that starts a Project's servers is denied for
 * every Role, from the Project's own `checks/servers.json`. A Project without the file gets no such denials; a
 * malformed file denies every shell command, naming the file (fail closed).
 */
import assert from "node:assert/strict";
import { test, createFixtureProject, runGuild } from "./harness.ts";

const SERVERS_REASON = "the Verifier starts the app; run the tests instead";
const ROLES = ["builder", "check-maker", "verifier-keeper", "reviewer"];

type Decision = { decision?: string; reason?: string };

/** One shell command through the PreToolUse Rail, as agy shapes it, in a Worker of `projectDir`. */
async function shell(role: string, command: string, projectDir: string): Promise<Decision> {
  const payload = {
    conversationId: "conv-1",
    hookEventName: "PreToolUse",
    workspacePaths: [projectDir],
    cwd: projectDir,
    stepIdx: 3,
    toolCall: { id: "call-1", name: "run_command", args: { CommandLine: command } },
  };
  const r = await runGuild(["hook", "pre-tool-use"], {
    cwd: projectDir,
    input: JSON.stringify(payload),
    env: { GUILD_ROLE: role, GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: projectDir },
  });
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout.trim()) as Decision;
}

const SERVERS = JSON.stringify({ servers: ["uvicorn", "./start.sh", "npm run dev", "vite"] });
const withServers = createFixtureProject({ files: { "src/app.ts": "export {};\n", "checks/servers.json": SERVERS } });
const noServers = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

test("a command that starts a listed server is denied with the reason, for every Role", async () => {
  const commands = ["uvicorn app:main --reload", "./start.sh", "npm run dev", "cd web && npx vite --port 3000", "python -m uvicorn app:main", "bash ./start.sh"];
  for (const role of ROLES) {
    for (const command of commands) {
      const d = await shell(role, command, withServers.dir);
      assert.equal(d.decision, "deny", `${role}: ${command}`);
      assert.equal(d.reason, SERVERS_REASON, `${role}: ${command}`);
    }
  }
});

test("test, lint and typecheck commands stay allowed, and a listed word inside a longer word does not match", async () => {
  for (const command of ["npm test", "npx tsc --noEmit", "npx eslint src", "./verify", "npm run dev:api-tests", "npx vitest run"]) {
    const d = await shell("builder", command, withServers.dir);
    assert.equal(d.decision, "allow", `${command}: ${JSON.stringify(d)}`);
  }
});

test("a Project without checks/servers.json gets no server denials", async () => {
  const d = await shell("builder", "uvicorn app:main", noServers.dir);
  assert.equal(d.decision, "allow", JSON.stringify(d));
});

test("a malformed checks/servers.json denies every shell command, with a one-line reason naming the file", async () => {
  const bad = ["not json", JSON.stringify({ servers: "uvicorn" }), JSON.stringify({ servers: [""] }), JSON.stringify(["uvicorn"])];
  for (const content of bad) {
    const broken = createFixtureProject({ files: { "src/app.ts": "export {};\n", "checks/servers.json": content } });
    const d = await shell("builder", "npm test", broken.dir);
    assert.equal(d.decision, "deny", content);
    assert.ok(d.reason && !d.reason.includes("\n"), "one line");
    assert.match(d.reason, /checks\/servers\.json/, content);
  }
});
