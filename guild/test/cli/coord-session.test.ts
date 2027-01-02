/**
 * Seam tests for `guild coord <project> [--new] (<message> | --open)` (step1-coordinator-brain.3, #233):
 * verifies persistent `agy` session reuse, `--open` interactive resume, `coord.model` / `coord.rotateHours`,
 * and Checkpoint & Rotate on `--new` or session age > `rotateHours`.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, tempDir, test } from "../harness.ts";

interface SessionFile {
  conversation_id: string;
  created_at: string;
  updated_at: string;
  last_message?: string;
}

/** Create a POSIX sh fake `agy` binary that logs invocations and returns JSON replies. */
function makeFakeAgy(): { binDir: string; logFile: string } {
  const binDir = tempDir("fake-agy-");
  const logFile = join(binDir, "calls.log");
  const counterFile = join(binDir, "counter.txt");
  const agyPath = join(binDir, "agy");
  writeFileSync(
    agyPath,
    `#!/bin/sh
printf '%s\\n' "$*" >> "${logFile}"
resume=""
prompt=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --resume)
      resume="$2"
      shift 2
      ;;
    -p)
      prompt="$2"
      shift 2
      ;;
    --output-format)
      shift 2
      ;;
    *)
      shift
      ;;
  esac
done
if [ -n "$resume" ]; then
  conv="$resume"
else
  if [ -f "${counterFile}" ]; then
    n=$(cat "${counterFile}")
  else
    n=0
  fi
  n=$((n + 1))
  printf '%s' "$n" > "${counterFile}"
  conv="conv-$n"
fi
printf '{"conversation_id":"%s","result":"reply:%s:%s"}\\n' "$conv" "$conv" "$prompt"
`,
    "utf8",
  );
  chmodSync(agyPath, 0o755);
  return { binDir, logFile };
}

test("guild coord starts a session, reuses it within 24h, and rotates with checkpoint on --new and age > 24h", async () => {
  const home = tempDir("guild-coord-home-");
  const project = "demo-app";
  const stateDir = join(home, "state", "projects", project);
  const sessionPath = join(stateDir, "coord-session.json");
  mkdirSync(join(home, "projects", project), { recursive: true });
  const { binDir, logFile } = makeFakeAgy();
  const env = { GUILD_HOME: home, PATH: `${binDir}:${process.env.PATH ?? ""}` };

  const first = await runGuild(["coord", project, "first hello"], { env });
  assert.equal(first.code, 0, first.stderr);
  assert.equal(first.stdout.trim(), "reply:conv-1:first hello");
  const session1 = JSON.parse(readFileSync(sessionPath, "utf8")) as SessionFile;
  assert.equal(session1.conversation_id, "conv-1");
  assert.equal(session1.last_message, "first hello");
  assert.equal(existsSync(join(stateDir, "notes.md")), false);

  const second = await runGuild(["coord", project, "follow up"], { env });
  assert.equal(second.code, 0, second.stderr);
  assert.equal(second.stdout.trim(), "reply:conv-1:follow up");
  const session2 = JSON.parse(readFileSync(sessionPath, "utf8")) as SessionFile;
  assert.equal(session2.conversation_id, "conv-1");
  assert.equal(session2.created_at, session1.created_at);
  assert.equal(existsSync(join(stateDir, "notes.md")), false);

  const third = await runGuild(["coord", project, "--new", "fresh start"], { env });
  assert.equal(third.code, 0, third.stderr);
  assert.equal(third.stdout.trim(), "reply:conv-2:fresh start");
  const session3 = JSON.parse(readFileSync(sessionPath, "utf8")) as SessionFile;
  assert.equal(session3.conversation_id, "conv-2");
  const notesAfterNew = readFileSync(join(stateDir, "notes.md"), "utf8");
  const memoryAfterNew = readFileSync(join(stateDir, "MEMORY.md"), "utf8");
  assert.match(notesAfterNew, /rotated --new.*conv-1/);
  assert.match(memoryAfterNew, /rotated --new.*conv-1/);

  const expiredAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  writeFileSync(
    sessionPath,
    `${JSON.stringify({ ...session3, created_at: expiredAt, updated_at: expiredAt }, null, 2)}\n`,
    "utf8",
  );

  const fourth = await runGuild(["coord", project, "next day"], { env });
  assert.equal(fourth.code, 0, fourth.stderr);
  assert.equal(fourth.stdout.trim(), "reply:conv-3:next day");
  const session4 = JSON.parse(readFileSync(sessionPath, "utf8")) as SessionFile;
  assert.equal(session4.conversation_id, "conv-3");
  const notesAfterAge = readFileSync(join(stateDir, "notes.md"), "utf8");
  const memoryAfterAge = readFileSync(join(stateDir, "MEMORY.md"), "utf8");
  assert.match(notesAfterAge, /rotated age > 24h.*conv-2/);
  assert.match(memoryAfterAge, /rotated age > 24h.*conv-2/);

  const calls = readFileSync(logFile, "utf8").trim().split("\n");
  assert.equal(calls.length, 4);
  assert.doesNotMatch(calls[0], /--resume/);
  assert.match(calls[1], /--resume conv-1/);
  assert.doesNotMatch(calls[2], /--resume/);
  assert.doesNotMatch(calls[3], /--resume/);
});

test("guild coord --open launches interactive agy with --resume and respects coord.model and coord.rotateHours", async () => {
  const home = tempDir("guild-coord-open-");
  const project = "demo-app";
  const stateDir = join(home, "state", "projects", project);
  const sessionPath = join(stateDir, "coord-session.json");
  const configFile = join(home, "guild.config.json");
  mkdirSync(join(home, "projects", project), { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(configFile, JSON.stringify({ coord: { model: "gemini-4-hydrogen-medium", rotateHours: 6 } }));
  const { binDir, logFile } = makeFakeAgy();
  const env = { GUILD_HOME: home, GUILD_CONFIG: configFile, PATH: `${binDir}:${process.env.PATH ?? ""}` };

  const recentAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  writeFileSync(
    sessionPath,
    `${JSON.stringify({ conversation_id: "conv-open-1", created_at: recentAt, updated_at: recentAt, last_message: "hi" }, null, 2)}\n`,
    "utf8",
  );

  const resumed = await runGuild(["coord", project, "--open"], { env });
  assert.equal(resumed.code, 0, resumed.stderr);

  const expiredAt = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
  writeFileSync(
    sessionPath,
    `${JSON.stringify({ conversation_id: "conv-open-1", created_at: expiredAt, updated_at: expiredAt, last_message: "hi" }, null, 2)}\n`,
    "utf8",
  );

  const rotated = await runGuild(["coord", project, "--open"], { env });
  assert.equal(rotated.code, 0, rotated.stderr);
  assert.match(readFileSync(join(stateDir, "notes.md"), "utf8"), /rotated age > 6h.*conv-open-1/);

  const calls = readFileSync(logFile, "utf8").trim().split("\n");
  assert.equal(calls.length, 2);
  assert.match(calls[0], /--resume conv-open-1 --model gemini-4-hydrogen-medium/);
  assert.doesNotMatch(calls[0], /-p |--output-format/);
  assert.doesNotMatch(calls[1], /--resume/);
  assert.match(calls[1], /--model gemini-4-hydrogen-medium/);
});
