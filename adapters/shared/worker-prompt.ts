/**
 * Shared Worker prompt and bind-parsing helpers used by all vendor Adapters (agy, claude-code, opencode).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HOME_ROOT } from "../../guild/src/config/home-root.ts";
import { REVIEW_TEMPLATE } from "../../guild/src/review/review-output.ts";
import type { Bind } from "../../guild/src/sandbox/sandbox.ts";

/** The signals the Adapter holds while the Worker ends, so it stays alive to remove the throwaway copy. */
export const HELD_SIGNALS: NodeJS.Signals[] = ["SIGTERM", "SIGINT", "SIGHUP"];

/** The install store binds from GUILD_INSTALL_BINDS, or a refusal reason when malformed. */
export function parseInstallBinds(): Bind[] | string {
  const raw = process.env.GUILD_INSTALL_BINDS;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return "GUILD_INSTALL_BINDS must be a list";
    for (const b of parsed) {
      if (typeof b !== "object" || b === null || typeof (b as Record<string, unknown>).source !== "string") {
        return "GUILD_INSTALL_BINDS entries must have a string source";
      }
    }
    return parsed as Bind[];
  } catch {
    return "GUILD_INSTALL_BINDS is not valid JSON";
  }
}

/** The value of a badge the Runner sets, or a one-line refusal when it is missing. */
export function badge(name: string, label = "worker"): string | undefined {
  const value = process.env[name];
  if (value === undefined || value === "") {
    console.error(`${label}: ${name} is not set (the Runner sets it for each Worker)`);
    return undefined;
  }
  return value;
}

/** The prompt: the Ticket, its inlined Playbook, the Ticket's copy, and on a later Attempt the Gate report to read first. */
export function promptFor(role: string, ticket: string, ticketFile: string, playbookText: string, copy: string, attempt: number): string {
  const lines = [
    `you are the ${role} Worker for Ticket ${ticket}; read the Ticket at ${ticketFile} and follow the Playbook below.`,
    `You work only in ${copy} and commit your work there. When done, end with your FOUND (not fixed) section.`,
  ];
  if (attempt > 1 && process.env.GUILD_GATE_REPORT) {
    lines.push(`This is Attempt ${attempt}. The Gate refused the last Attempt; read its Gate report first: ${process.env.GUILD_GATE_REPORT}`);
  }
  if (process.env.GUILD_MUST_FIX) {
    const open = process.env.GUILD_GATE_REPORT ? "The Reviewer's must-fix changes are still open too" : "The Gate passed the last Attempt, but the Reviewer asked for changes";
    lines.push(`${open}; read its must-fix list first and fix every item: ${process.env.GUILD_MUST_FIX}`);
  }
  return `${lines.join(" ")}\n\n${playbookText.trim()}`;
}

/** The Reviewer's prompt: the Ticket, the base and Project standards, the diff, the PR summary, Round 1's must-fix list on Round 2, the inlined review Playbook, and the read-only rule. */
export function reviewPrompt(ticket: string, ticketFile: string, copy: string, reviewDir: string, playbookText: string): string {
  const project = join(copy, "CODING_STANDARDS.md");
  const mustFixFile = join(reviewDir, "must-fix.md");
  const header = [
    `you are the reviewer Worker for Ticket ${ticket}; read the Ticket at ${ticketFile}, the Home's base standards at ${join(HOME_ROOT, "standards", "base.md")},`,
    existsSync(project) ? `the Project's coding standards at ${project}, ` : "",
    `the Project's AGENTS.md and GLOSSARY.md in ${copy}, the diff from the base at ${join(reviewDir, "diff.patch")} and the Builder's PR summary at ${join(reviewDir, "pr-summary.md")}.`,
    `You are read-only: change nothing, and run no commands (a Rail denies them); read files only. When you have read enough, end your final message with this template, filled in, as plain text outside any code block, with all four headings (MUST-FIX, SUGGESTIONS, MERGE DANGER, CHECK IDEAS) and no other layout (a copy is at ${join(reviewDir, "template.md")}):`,
    `\n${REVIEW_TEMPLATE}`,
  ].join(" ");
  const sections = [header, playbookText.trim()];
  if (existsSync(mustFixFile)) {
    sections.push(`This is Round 2 (incremental diff since Round 1). Check ONLY the numbered Round 1 findings (F1, F2, ...) below against diff.patch; do not introduce new nitpicks. List only findings that remain unfixed (also at ${mustFixFile}):\n\n${readFileSync(mustFixFile, "utf8").trim()}`);
  }
  return sections.join("\n\n");
}
