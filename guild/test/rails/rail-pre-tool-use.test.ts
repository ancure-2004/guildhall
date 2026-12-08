/**
 * PreToolUse Rail (ticket 07): `guild hook pre-tool-use` reads agy's hook JSON
 * on stdin and answers allow or deny on stdout, always exiting 0.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { test, createFixtureProject, HOME_ROOT, runGuild } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });

type Decision = { decision?: string; reason?: string };

function parseDecision(stdout: string): Decision {
  return JSON.parse(stdout) as Decision;
}

/**
 * Send one PreToolUse payload as agy shapes it and parse the answer.
 * `projectDir` is the Worker's folder (GUILD_PROJECT_DIR; "" for unset);
 * `agyCwd` is the `cwd` agy reports, which may be another folder (ticket 12).
 */
async function preToolUse(
  role: string | undefined,
  tool: string,
  args: Record<string, unknown>,
  projectDir = project.dir,
  agyCwd = projectDir || project.dir,
): Promise<Decision> {
  const payload = {
    conversationId: "conv-1",
    hookEventName: "PreToolUse",
    workspacePaths: [agyCwd],
    cwd: agyCwd,
    stepIdx: 3,
    toolCall: { id: "call-1", name: tool, args },
  };
  /**
   * An empty GUILD_ROLE stands for "unset", so the test runner's own env can't leak a Role in.
   * GUILD_TICKET is set only for Workers: these tests are all about Workers.
   */
  const r = await runGuild(["hook", "pre-tool-use"], {
    cwd: projectDir || project.dir,
    input: JSON.stringify(payload),
    env: { GUILD_ROLE: role ?? "", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: projectDir },
  });
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1, `stdout must be one JSON line, got: ${r.stdout}`);
  return parseDecision(lines[0]);
}

const edit = (role: string | undefined, file: string) =>
  preToolUse(role, "write_to_file", { TargetFile: file, CodeContent: "x" });

function assertDenied(d: Decision, reason: RegExp): void {
  assert.equal(d.decision, "deny", JSON.stringify(d));
  assert.ok(d.reason && !d.reason.includes("\n"), "deny reason must be one line");
  assert.match(d.reason, reason);
}

test("a Builder may edit ordinary source in its Project", async () => {
  const d = await edit("builder", join(project.dir, "src/app.ts"));
  assert.equal(d.decision, "allow", JSON.stringify(d));
});

test("a Builder may not edit lint config, and is told why in one line", async () => {
  assertDenied(await edit("builder", join(project.dir, "eslint.config.js")), /lint config is a Check/);
  assertDenied(await edit("builder", join(project.dir, "web/tsconfig.app.json")), /type config is a Check/);
});

const ROLES = ["builder", "check-maker", "verifier-keeper", "reviewer"];

test("every Role is denied writes to the Backlog", async () => {
  for (const role of ROLES) {
    assertDenied(await edit(role, join(HOME_ROOT, "backlog/tickets.md")), /Backlog/);
  }
});

test("the Backlog is denied even when the Worker works in the Home itself", async () => {
  const d = await preToolUse("builder", "write_to_file", { TargetFile: "backlog/x.md" }, HOME_ROOT);
  assertDenied(d, /Backlog/);
});

test("every Role is denied the Home's own machinery, even when working in the Home", async () => {
  const machinery = ["roles/builder/builder.json", "playbooks/feature.md", "guild/src/cli.ts", "adapters/agy/install.ts", "skills/tdd/SKILL.md"];
  for (const role of ROLES) {
    for (const file of machinery) {
      assertDenied(await edit(role, join(HOME_ROOT, file)), /Home's machinery/);
    }
  }
  assertDenied(await preToolUse("builder", "write_to_file", { TargetFile: "guild/src/cli.ts" }, HOME_ROOT), /Home's machinery/);
});

test("every Role is denied writes under state/, the Tickets and the Runner's records, even in the Home", async () => {
  for (const role of ROLES) {
    assertDenied(await preToolUse(role, "write_to_file", { TargetFile: "state/tickets/herald/H-02.md" }, HOME_ROOT), /only guild/);
  }
});

test("every Role is denied editing the Worker hooks file .agents/hooks.json, but not .agents/skills", async () => {
  for (const role of ROLES) {
    assertDenied(await edit(role, join(project.dir, ".agents/hooks.json")), /Worker hooks file/);
    assertDenied(await preToolUse(role, "edit_file", { Path: ".agents/hooks.json" }), /Worker hooks file/);
  }
  assert.equal((await edit("builder", join(project.dir, ".agents/skills/deploy/SKILL.md"))).decision, "allow");
});

test("a Check-maker may edit Checks and tests but not product code or the Verifier", async () => {
  assert.equal((await edit("check-maker", join(project.dir, "eslint.config.js"))).decision, "allow");
  assert.equal((await edit("check-maker", join(project.dir, "src/app.test.ts"))).decision, "allow");
  assertDenied(await edit("check-maker", join(project.dir, "src/app.ts")), /outside the check-maker Role's allowed files/);
  assertDenied(await edit("check-maker", join(project.dir, "verifier/run.ts")), /Verifier-keeper/);
});

test("a Verifier-keeper may edit only the Verifier", async () => {
  assert.equal((await edit("verifier-keeper", join(project.dir, "verifier/run.ts"))).decision, "allow");
  assertDenied(await edit("verifier-keeper", join(project.dir, "src/app.ts")), /outside the verifier-keeper Role's allowed files/);
});

test("a Builder may not edit the Verifier", async () => {
  assertDenied(await edit("builder", join(project.dir, "verifier/run.ts")), /Verifier/);
});

test("a Builder and a Check-maker may not edit the Project's root ./verify or ./setup, though a nested file of that name is fine", async () => {
  for (const role of ["builder", "check-maker"]) {
    for (const file of ["verify", "setup"]) assertDenied(await edit(role, join(project.dir, file)), /Verifier|setup|Master/);
  }
  assert.equal((await edit("builder", join(project.dir, "src/setup"))).decision, "allow");
});

test("a Verifier-keeper may edit the Project's root ./verify, but not ./setup", async () => {
  assert.equal((await edit("verifier-keeper", join(project.dir, "verify"))).decision, "allow");
  assertDenied(await edit("verifier-keeper", join(project.dir, "setup")), /outside the verifier-keeper Role's allowed files/);
});

test("a Reviewer is read-only", async () => {
  assertDenied(await edit("reviewer", join(project.dir, "src/app.ts")), /read-only/);
});

test("relative paths resolve against the Worker's folder, and may not climb out of the Project", async () => {
  assert.equal((await edit("builder", "src/new.ts")).decision, "allow");
  assertDenied(await edit("builder", "src/../../elsewhere.ts"), /outside the Project/);
  assertDenied(await edit("builder", "/etc/hosts"), /outside the Project/);
});

test("the Project is GUILD_PROJECT_DIR: a payload cwd pointing at another folder changes nothing", async () => {
  const elsewhere = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });
  /** Relative paths resolve against the Worker's folder, not agy's cwd. */
  assert.equal((await preToolUse("builder", "write_to_file", { TargetFile: "src/new.ts" }, project.dir, elsewhere.dir)).decision, "allow");
  assertDenied(
    await preToolUse("builder", "write_to_file", { TargetFile: "eslint.config.js" }, project.dir, elsewhere.dir),
    /lint config/,
  );
  /** A file in the folder agy wandered into is outside the Worker's Project. */
  assertDenied(
    await preToolUse("builder", "edit_file", { Path: join(elsewhere.dir, "src/app.ts") }, project.dir, elsewhere.dir),
    /outside the Project/,
  );
});

test("without GUILD_PROJECT_DIR every write is denied, and saying so", async () => {
  assertDenied(await preToolUse("builder", "edit_file", { Path: join(project.dir, "src/app.ts") }, ""), /GUILD_PROJECT_DIR/);
  assertDenied(await preToolUse("builder", "edit_file", { Path: "src/app.ts" }, ""), /GUILD_PROJECT_DIR/);
});

test("with no Role set, every write is denied", async () => {
  assertDenied(await edit(undefined, join(project.dir, "src/app.ts")), /no Role is set/);
});

test("an unknown Role is denied every write", async () => {
  assertDenied(await edit("captain", join(project.dir, "src/app.ts")), /unknown Role "captain"/);
});

test("tools that write no file are allowed: a Worker always gets a decision, never {}", async () => {
  /** agy reads a PreToolUse answer without `decision` as deny (ticket 12, run 1). */
  assert.deepEqual(await preToolUse("reviewer", "read_file", { Path: join(project.dir, "src/app.ts") }), { decision: "allow" });
  assert.deepEqual(await preToolUse(undefined, "grep_search", { Query: "x" }), { decision: "allow" });
});

test("other edit tools and path arg names are recognised", async () => {
  assertDenied(await preToolUse("builder", "replace_file_content", { TargetFile: "eslint.config.js" }), /lint config/);
  assertDenied(await preToolUse("builder", "edit_file", { file_path: "eslint.config.js" }), /lint config/);
  assertDenied(await preToolUse("builder", "write_file", { path: "eslint.config.js" }), /lint config/);
});

test("a write tool whose file can't be found is denied", async () => {
  assertDenied(await preToolUse("builder", "write_to_file", { CodeContent: "x" }), /could not find which file/);
});

test("unreadable hook input is denied, still exiting 0 with one JSON line", async () => {
  const r = await runGuild(["hook", "pre-tool-use"], { input: "not json", env: { GUILD_ROLE: "builder", GUILD_TICKET: "T-1" } });
  assert.equal(r.code, 0);
  assertDenied(parseDecision(r.stdout), /could not read the hook input/);
});

test("a stdin that fails to read is denied too, still exiting 0 with one JSON line", async () => {
  const r = await runGuild(["hook", "pre-tool-use"], { unreadableStdin: true, env: { GUILD_ROLE: "builder", GUILD_TICKET: "T-1" } });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim().split("\n").length, 1, `stdout must be one JSON line, got: ${r.stdout}`);
  assertDenied(parseDecision(r.stdout), /could not read the hook input/);
});

const run = (role: string | undefined, command: string) =>
  preToolUse(role, "run_command", { CommandLine: command, Cwd: project.dir });

test("every Role is denied a shell command that touches the Backlog or runs tasks-axi", async () => {
  for (const role of ROLES) {
    assertDenied(await run(role, `cat ${join(HOME_ROOT, "backlog/backlog.md")}`), /Backlog/);
    assertDenied(await run(role, "sed -i 's/todo/done/' backlog/backlog.md"), /Backlog/);
    assertDenied(await run(role, "tasks-axi done rq-1 --file x.md"), /Backlog/);
  }
});

test("every Role is denied a shell command that touches agy's hook, plugin or agent config", async () => {
  const commands = [
    "rm ~/.gemini/config/plugins/guildhall/hooks.json",
    "cat > $HOME/.gemini/config/hooks.json <<EOF\n{}\nEOF",
    'echo {} > "${HOME}/.gemini/config/plugins/guildhall/hooks.json"',
    "sed -i 's/guild/x/' /home/someone/.gemini/config/plugins/guildhall/hooks.json",
    "cd ~/.gemini && rm -rf config",
    "agy plugin disable guildhall",
    "mkdir -p .agents/hooks && cp x.json .agents/hooks.json",
    "rm -rf ./.agents",
  ];
  for (const role of ROLES) {
    for (const command of commands) assertDenied(await run(role, command), /Rails/);
  }
});

test("the Worker hooks file is denied to every Role's shell, but the Project's own .agents/skills are not", async () => {
  for (const role of ROLES) {
    assertDenied(await run(role, "echo '{}' > .agents/hooks.json"), /Worker hooks files.*\.agents\/hooks\.json.*Rails/);
    assertDenied(await run(role, "rm -f .claude/settings.local.json"), /Rails/);
    assertDenied(await run(role, "rm -rf .opencode/plugin"), /Rails/);
    assertDenied(await run(role, `sed -i 's/guild/x/' "${join(project.dir, ".agents/hooks.json")}"`), /Rails/);
    assertDenied(await run(role, "mv .agents /tmp/gone"), /Rails/);
  }
  assert.deepEqual(await run("builder", "ls .agents/skills"), { decision: "allow" });
  assert.deepEqual(await run("builder", "cat .agents/skills/deploy/SKILL.md"), { decision: "allow" });
  assert.deepEqual(await run("builder", "git add .agents/skills/deploy"), { decision: "allow" });
});

test("other shell commands are allowed", async () => {
  assert.deepEqual(await run("builder", "git commit -m 'wire the agents page'"), { decision: "allow" });
  assert.deepEqual(await run("builder", "ls src/agents/"), { decision: "allow" });
  assert.deepEqual(await run("builder", "npm test"), { decision: "allow" });
});

test("an unknown hook event exits 1 and names the known ones", async () => {
  const r = await runGuild(["hook", "no-such-event"], { input: "{}" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /unknown event: no-such-event.*pre-tool-use/);
});

test("without GUILD_TICKET (set only for Workers), PreToolUse denies every tool and says Workers are started by the Runner", async () => {
  /** Hooks now live only in Worker folders, so a session there without GUILD_TICKET was not started by the Runner. */
  const payload = JSON.stringify({ cwd: project.dir, toolCall: { name: "read_file", args: { Path: join(project.dir, "src/app.ts") } } });
  for (const input of [payload, "not json"]) {
    const r = await runGuild(["hook", "pre-tool-use"], { cwd: project.dir, input, env: { GUILD_TICKET: "", GUILD_ROLE: "builder", GUILD_PROJECT_DIR: project.dir } });
    assert.equal(r.code, 0, r.stderr);
    assertDenied(parseDecision(r.stdout), /belongs to a Guildhall Worker.*Runner/);
  }
});

test("without GUILD_TICKET, PostToolUse, PostInvocation and Stop answer {}", async () => {
  const payload = JSON.stringify({ cwd: project.dir, toolCall: { name: "write_to_file", args: { TargetFile: join(project.dir, "eslint.config.js") } } });
  for (const event of ["post-tool-use", "post-invocation", "stop"]) {
    for (const input of [payload, "not json"]) {
      const r = await runGuild(["hook", event], { cwd: project.dir, input, env: { GUILD_TICKET: "", GUILD_ROLE: "" } });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.stdout.trim(), "{}", `${event} with ${input.slice(0, 10)}`);
    }
  }
});

/** One line of GUILD_HOOK_LOG. */
type HookLogLine = { event: string; input: string; output: Decision; env: Record<string, string> };

test("with GUILD_HOOK_LOG set, a Worker's hook call appends the raw input, event, answer and GUILD_* env as one JSON line", async () => {
  const log = join(project.dir, "..", `hook-log-${process.pid}.jsonl`);
  const input = JSON.stringify({ cwd: project.dir, toolCall: { name: "view_file", args: {} }, extra: "kept as sent" });
  const env = { GUILD_TICKET: "T-9", GUILD_ROLE: "builder", GUILD_BASE: "abc", GUILD_HOOK_LOG: log };
  await runGuild(["hook", "pre-tool-use"], { cwd: project.dir, input, env });
  await runGuild(["hook", "pre-tool-use"], { cwd: project.dir, input: "not json", env });
  const lines = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as HookLogLine);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].event, "pre-tool-use");
  assert.equal(lines[0].input, input, "raw input is recorded exactly as received");
  assert.deepEqual(lines[0].output, { decision: "allow" });
  const logged = { ...lines[0].env };
  delete logged.GUILD_PROJECTS_DIR;
  delete logged.GUILD_TASKS_AXI;
  assert.deepEqual(logged, { GUILD_TICKET: "T-9", GUILD_ROLE: "builder", GUILD_BASE: "abc" }, "the harness's own GUILD_PROJECTS_DIR and GUILD_TASKS_AXI aside");
  assert.equal(lines[1].input, "not json");
  assert.equal(lines[1].output.decision, "deny");
});