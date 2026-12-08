#!/usr/bin/env node
/**
 * The `opencode` Adapter Worker entrypoint (Spec 0007, ADR 0013).
 * Runs `opencode run --standalone --auto --archived --agent <role> [--model <model>]`
 * inside `boxedCommand`. Works both with provider API keys (via Worker-only `allowEnv`)
 * and with zero auth files/API keys for free/local models.
 */
import { join } from "node:path";
import { makeThrowawayHome, removeThrowawayCopies } from "../shared/throwaway-home.ts";
import { spawnInherit } from "../../guild/src/runner/steps.ts";
import { boxBinary, boxMissingMessage, boxedCommand, onPath, projectBinds, readOnlyBinds, type Bind } from "../../guild/src/sandbox/sandbox.ts";

const OPENCODE_ALLOW_ENV = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "GROQ_API_KEY",
];

async function main(): Promise<number> {
  if (!boxBinary()) {
    console.error(boxMissingMessage());
    return 1;
  }
  const opencodeBin = onPath("opencode");
  if (!opencodeBin) {
    console.error("opencode worker: 'opencode' binary not found on PATH");
    return 1;
  }
  const cwd = process.cwd();
  const role = process.env.GUILD_ROLE || "builder";
  const recordsDir = process.env.GUILD_RECORDS || cwd;
  const boxHome = makeThrowawayHome(recordsDir);

  const args = ["run", "--standalone", "--auto", "--archived", "--agent", role];
  if (process.env.GUILD_MODEL) args.push("--model", process.env.GUILD_MODEL);
  args.push(process.env.GUILD_PROMPT || "Complete the assigned Ticket.");

  const binds: Bind[] = [
    ...(role === "reviewer" ? readOnlyBinds(cwd) : projectBinds(cwd)),
    { source: recordsDir },
  ];
  const cmd = boxedCommand([opencodeBin, ...args], binds, cwd, process.env, {
    home: boxHome,
    allowEnv: OPENCODE_ALLOW_ENV,
  });

  try {
    const res = await spawnInherit(cmd.file, cmd.args, cmd.env);
    return res.status ?? 1;
  } finally {
    removeThrowawayCopies(join(boxHome));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main().then((code) => process.exit(code));
}
