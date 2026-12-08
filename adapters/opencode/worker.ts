#!/usr/bin/env node
/**
 * The `opencode` Adapter Worker entrypoint (Spec 0007, ADR 0013).
 * Runs `opencode run --standalone --auto --archived --agent <role> [--model <model>]`
 * inside `boxedCommand`. Works both with provider API keys (via Worker-only `allowEnv`)
 * and with zero auth files/API keys for free/local models.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { makeThrowawayHome, removeThrowawayCopies } from "../shared/throwaway-home.ts";
import { badge, HELD_SIGNALS, parseInstallBinds, promptFor, reviewPrompt } from "../shared/worker-prompt.ts";
import { HOME_ROOT } from "../../guild/src/config/home-root.ts";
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
  const role = badge("GUILD_ROLE", "opencode worker");
  const ticket = badge("GUILD_TICKET", "opencode worker");
  const ticketFile = badge("GUILD_TICKET_FILE", "opencode worker");
  const playbook = role === "reviewer" ? (process.env.GUILD_PLAYBOOK || "review") : badge("GUILD_PLAYBOOK", "opencode worker");
  const copy = badge("GUILD_PROJECT_DIR", "opencode worker");
  const state = badge("GUILD_STATE", "opencode worker");
  const recordsDir = badge("GUILD_RECORDS", "opencode worker");
  const attempt = badge("GUILD_ATTEMPT", "opencode worker");
  if (!role || !ticket || !ticketFile || !playbook || !copy || !state || !recordsDir || !attempt) return 1;

  const reviewDir = role === "reviewer" ? badge("GUILD_REVIEW_DIR", "opencode worker") : undefined;
  if (role === "reviewer" && !reviewDir) return 1;

  const installBinds = parseInstallBinds();
  if (typeof installBinds === "string") {
    console.error(`opencode worker: ${installBinds}`);
    return 1;
  }

  const playbookFile = join(HOME_ROOT, "playbooks", `${playbook}.md`);
  if (!existsSync(playbookFile)) {
    console.error(`opencode worker: missing playbook ${playbookFile}`);
    return 1;
  }
  const playbookText = readFileSync(playbookFile, "utf8");
  const prompt = reviewDir
    ? reviewPrompt(ticket, ticketFile, copy, reviewDir, playbookText)
    : promptFor(role, ticket, ticketFile, playbookText, copy, Number(attempt));

  const boxHome = makeThrowawayHome(recordsDir);
  const args = ["run", "--standalone", "--auto", "--archived", "--agent", role];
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
  const cmd = boxedCommand([opencodeBin, ...args], binds, copy, { ...process.env, GUILD_IN_BOX: "1" }, {
    home: boxHome,
    allowEnv: OPENCODE_ALLOW_ENV,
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
