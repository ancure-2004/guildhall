#!/usr/bin/env node
/**
 * The `claude-code` Adapter Worker entrypoint (Spec 0007, ADR 0013).
 * Runs `claude -p --dangerously-skip-permissions --agents <json> --agent <role> [--model <model>]`
 * inside `boxedCommand` with `ANTHROPIC_API_KEY` via Worker-only `allowEnv`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { makeThrowawayHome, removeThrowawayCopies } from "../shared/throwaway-home.ts";
import { HOME_ROOT } from "../../guild/src/config/home-root.ts";
import { spawnInherit } from "../../guild/src/runner/steps.ts";
import { boxBinary, boxMissingMessage, boxedCommand, onPath, projectBinds, readOnlyBinds, type Bind } from "../../guild/src/sandbox/sandbox.ts";

function readRolePrompt(role: string): string {
  const file = join(HOME_ROOT, "roles", role, `${role}.md`);
  return existsSync(file) ? readFileSync(file, "utf8") : `You are the ${role} Worker.`;
}

async function main(): Promise<number> {
  if (!boxBinary()) {
    console.error(boxMissingMessage());
    return 1;
  }
  const claudeBin = onPath("claude");
  if (!claudeBin) {
    console.error("claude-code worker: 'claude' binary not found on PATH");
    return 1;
  }
  const cwd = process.cwd();
  const role = process.env.GUILD_ROLE || "builder";
  const recordsDir = process.env.GUILD_RECORDS || cwd;
  const boxHome = makeThrowawayHome(recordsDir);

  const agentsJson = JSON.stringify({ [role]: { description: `Guildhall ${role} Worker`, prompt: readRolePrompt(role) } });
  const args = ["-p", "--dangerously-skip-permissions", "--agents", agentsJson, "--agent", role];
  if (process.env.GUILD_MODEL) args.push("--model", process.env.GUILD_MODEL);
  args.push(process.env.GUILD_PROMPT || "Complete the assigned Ticket.");

  const binds: Bind[] = [
    ...(role === "reviewer" ? readOnlyBinds(cwd) : projectBinds(cwd)),
    { source: recordsDir },
  ];
  const cmd = boxedCommand([claudeBin, ...args], binds, cwd, process.env, {
    home: boxHome,
    allowEnv: ["ANTHROPIC_API_KEY"],
  });

  try {
    const res = await spawnInherit(cmd.file, cmd.args, cmd.env);
    return res.status ?? 1;
  } finally {
    removeThrowawayCopies(boxHome);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main().then((code) => process.exit(code));
}
