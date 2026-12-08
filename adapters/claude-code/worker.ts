#!/usr/bin/env node
/**
 * The `claude-code` Adapter Worker entrypoint (Spec 0007, ADR 0013).
 * Runs `claude -p --dangerously-skip-permissions --agents <json> --agent <role> [--model <model>]`
 * inside `boxedCommand` with `ANTHROPIC_API_KEY` via Worker-only `allowEnv`.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { makeThrowawayHome, removeThrowawayCopies, seedThrowawayHomeFile } from "../shared/throwaway-home.ts";
import { badge, HELD_SIGNALS, parseInstallBinds, promptFor, reviewPrompt } from "../shared/worker-prompt.ts";
import { HOME_ROOT } from "../../guild/src/config/home-root.ts";
import { spawnInherit } from "../../guild/src/runner/steps.ts";
import { boxBinary, boxMissingMessage, boxedCommand, onPath, projectBinds, readOnlyBinds, type Bind } from "../../guild/src/sandbox/sandbox.ts";

function readRolePrompt(role: string): string {
  const file = join(HOME_ROOT, "roles", role, `${role}.md`);
  return existsSync(file) ? readFileSync(file, "utf8") : `You are the ${role} Worker.`;
}

function seedClaudeOAuth(boxHome: string): void {
  const realHome = process.env.HOME || homedir();
  seedThrowawayHomeFile(boxHome, realHome, ".claude/.credentials.json");
  seedThrowawayHomeFile(boxHome, realHome, ".claude.json");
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
  const role = badge("GUILD_ROLE", "claude-code worker");
  const ticket = badge("GUILD_TICKET", "claude-code worker");
  const ticketFile = badge("GUILD_TICKET_FILE", "claude-code worker");
  const playbook = role === "reviewer" ? (process.env.GUILD_PLAYBOOK || "review") : badge("GUILD_PLAYBOOK", "claude-code worker");
  const copy = badge("GUILD_PROJECT_DIR", "claude-code worker");
  const state = badge("GUILD_STATE", "claude-code worker");
  const recordsDir = badge("GUILD_RECORDS", "claude-code worker");
  const attempt = badge("GUILD_ATTEMPT", "claude-code worker");
  if (!role || !ticket || !ticketFile || !playbook || !copy || !state || !recordsDir || !attempt) return 1;

  const reviewDir = role === "reviewer" ? badge("GUILD_REVIEW_DIR", "claude-code worker") : undefined;
  if (role === "reviewer" && !reviewDir) return 1;

  const installBinds = parseInstallBinds();
  if (typeof installBinds === "string") {
    console.error(`claude-code worker: ${installBinds}`);
    return 1;
  }

  const playbookFile = join(HOME_ROOT, "playbooks", `${playbook}.md`);
  if (!existsSync(playbookFile)) {
    console.error(`claude-code worker: missing playbook ${playbookFile}`);
    return 1;
  }
  const playbookText = readFileSync(playbookFile, "utf8");
  const prompt = reviewDir
    ? reviewPrompt(ticket, ticketFile, copy, reviewDir, playbookText)
    : promptFor(role, ticket, ticketFile, playbookText, copy, Number(attempt));

  const boxHome = makeThrowawayHome(recordsDir);
  seedClaudeOAuth(boxHome);
  const agentsJson = JSON.stringify({ [role]: { description: `Guildhall ${role} Worker`, prompt: readRolePrompt(role) } });
  const args = ["-p", "--dangerously-skip-permissions", "--agents", agentsJson, "--agent", role];
  if (process.env.GUILD_MODEL) args.push("--model", process.env.GUILD_MODEL);
  args.push(prompt);

  const binds: Bind[] = [
    ...(role === "reviewer" ? readOnlyBinds(copy) : projectBinds(copy)),
    { source: ticketFile, readOnly: true },
    ...(process.env.GUILD_GATE_REPORT ? [{ source: process.env.GUILD_GATE_REPORT, readOnly: true }] : []),
    ...(process.env.GUILD_MUST_FIX ? [{ source: process.env.GUILD_MUST_FIX, readOnly: true }] : []),
    ...(reviewDir ? [{ source: reviewDir, readOnly: true }] : []),
    { source: state },
    ...installBinds,
  ];
  const cmd = boxedCommand([claudeBin, ...args], binds, copy, { ...process.env, GUILD_IN_BOX: "1" }, {
    home: boxHome,
    allowEnv: ["ANTHROPIC_API_KEY"],
  });

  for (const signal of HELD_SIGNALS) process.on(signal, () => undefined);
  try {
    const res = await spawnInherit(cmd.file, cmd.args, cmd.env);
    return res.status ?? 1;
  } finally {
    removeThrowawayCopies(recordsDir);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main().then((code) => process.exit(code));
}
