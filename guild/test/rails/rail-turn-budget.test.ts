/**
 * Turn budget (day-3 ticket 08): a turn is one tool call a Worker makes, counted by the PreToolUse
 * Rail in the Worker's own GUILD_STATE. At turns.warn the next post-invocation tells the Worker once;
 * past turns.stop every tool is denied and the Ticket is marked too big. Settings come from a temp
 * guild.config.json with warn 3 and stop 5.
 */
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, createFixtureProject, runGuild, tempDir } from "../harness.ts";

const project = createFixtureProject({ files: { "src/app.ts": "export {};\n" } });
const CONFIG = join(tempDir("guild-turn-config-"), "guild.config.json");
writeFileSync(CONFIG, JSON.stringify({ turns: { warn: 3, stop: 5 } }));

type Answer = { decision?: string; reason?: string; injectSteps?: { systemMessage?: { systemMessage?: string } }[] };

/** One Worker's environment: a fresh GUILD_STATE per test, so its turns.log starts empty. */
function workerEnv(state: string, ticket = "T-1"): Record<string, string> {
  return { GUILD_ROLE: "builder", GUILD_TICKET: ticket, GUILD_STATE: state, GUILD_PROJECT_DIR: project.dir, GUILD_CONFIG: CONFIG };
}

/** One hook call: its event, the stdin payload, and the env; the answer parsed from its one stdout line. */
async function hook(event: string, env: Record<string, string>, payload: Record<string, unknown>): Promise<Answer> {
  const r = await runGuild(["hook", event], { cwd: project.dir, input: JSON.stringify(payload), env });
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1, `stdout must be one JSON line, got: ${r.stdout}`);
  return JSON.parse(lines[0]) as Answer;
}

/** One PreToolUse for a harmless read, the way a Worker's tool call arrives. */
const toolCall = (env: Record<string, string>, n: number) =>
  hook("pre-tool-use", env, { conversationId: "conv-1", hookEventName: "PreToolUse", toolCall: { id: `call-${n}`, name: "view_file", args: { AbsolutePath: "src/app.ts" } } });

/** The PostInvocation after a turn's tool calls. */
const afterTurn = (env: Record<string, string>) => hook("post-invocation", env, { conversationId: "conv-1", hookEventName: "PostInvocation" });

/** The warning text the Worker is given, or undefined when post-invocation said nothing. */
function warningOf(answer: Answer): string | undefined {
  if (!answer.injectSteps) return undefined;
  assert.equal(answer.injectSteps.length, 1, JSON.stringify(answer));
  return answer.injectSteps[0].systemMessage?.systemMessage;
}

const WARNING = 'You have used 3 of 5 turns. Commit your work now (git add -A && git commit -m "<what it does>"), then finish, or end Blocked naming what is left. Work left uncommitted cannot be delivered.';
const SPENT = "turn budget spent (5 of 5): stop now and say what is left; this Ticket is too big and will be split";

test("the warning arrives once, at turns.warn, through post-invocation", async () => {
  const state = tempDir("guild-turn-state-");
  const env = workerEnv(state);
  await toolCall(env, 1);
  assert.equal(warningOf(await afterTurn(env)), undefined, "after 1 turn: nothing yet");
  await toolCall(env, 2);
  assert.equal(warningOf(await afterTurn(env)), undefined, "after 2 turns: nothing yet");
  await toolCall(env, 3);
  assert.equal(warningOf(await afterTurn(env)), WARNING, "at turn 3 (turns.warn): the warning");
  await toolCall(env, 4);
  assert.equal(warningOf(await afterTurn(env)), undefined, "delivered once: not again");
});

test("past turns.stop every tool is denied with the reason, and the Ticket is marked too big", async () => {
  const state = tempDir("guild-turn-state-");
  const env = workerEnv(state);
  for (let n = 1; n <= 5; n++) {
    const a = await toolCall(env, n);
    assert.equal(a.decision, "allow", `turn ${n} is within the budget`);
  }
  assert.equal(existsSync(join(state, "turn-stop")), false, "no marker within the budget");
  for (let n = 6; n <= 7; n++) {
    const a = await toolCall(env, n);
    assert.equal(a.decision, "deny", JSON.stringify(a));
    assert.equal(a.reason, SPENT);
  }
  assert.equal(existsSync(join(state, "turn-stop")), true, "the hard stop is written for the Runner");
});

test("without GUILD_TICKET nothing is counted", async () => {
  const state = tempDir("guild-turn-state-");
  const env = { ...workerEnv(state), GUILD_TICKET: "" };
  for (let n = 1; n <= 6; n++) await toolCall(env, n);
  assert.equal(existsSync(join(state, "turns.log")), false);
  assert.equal(warningOf(await afterTurn(env)), undefined);
});

test("without GUILD_STATE there is no Worker folder to count in, so no turn is counted (never the Home's state/)", async () => {
  const env = { ...workerEnv(tempDir("guild-turn-state-")), GUILD_STATE: "" };
  for (let n = 1; n <= 6; n++) assert.equal((await toolCall(env, n)).decision, "allow", `turn ${n}`);
  assert.equal(warningOf(await afterTurn(env)), undefined);
});

test("a malformed settings file falls back to the defaults (warn 40, stop 80) instead of denying everything", async () => {
  const bad = join(tempDir("guild-turn-bad-"), "guild.config.json");
  writeFileSync(bad, "not json");
  const state = tempDir("guild-turn-state-");
  const env = { ...workerEnv(state), GUILD_CONFIG: bad };
  const a = await toolCall(env, 1);
  assert.equal(a.decision, "allow", JSON.stringify(a));
});
