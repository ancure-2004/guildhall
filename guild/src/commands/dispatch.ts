/**
 * `guild dispatch <project> "<prompt>"`: dispatches a standalone single-slice task
 * without requiring a Parent Ticket or spec doc (Step 4.1, Spec 0011).
 * Writes `state/tickets/<project>/dispatch-<slug>-<hex>.md` and delegates to `guild ticket add`.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "../cli.ts";
import { ADAPTER_NAMES, readConfig, type AdapterName, type WorkerMode } from "../config/config.ts";
import { stateDir } from "../config/state.ts";
import type { Door } from "../review/review-output.ts";
import { projectsDir } from "../tickets/copies.ts";
import { PROJECT_NAME, TICKET_ROLES, type TicketRole } from "../tickets/ticket.ts";
import { ticketCommand } from "../tickets/tickets.ts";

const DISPATCH_USAGE =
  'dispatch <project> "<prompt>" [--mode cloud|local] [--adapter agy|opencode|claude-code] [--door one-way|two-way] [--role <role>] [--playbook <playbook>] [--model <model>] [--visual] [--dry-run]';

type ParsedDispatch =
  | { help: true }
  | { error: string }
  | {
      help: false;
      project: string;
      prompt: string;
      mode?: WorkerMode;
      adapter?: AdapterName;
      door: Door;
      role: TicketRole;
      playbook: string;
      model?: string;
      visual: boolean;
      dryRun: boolean;
    };

/** Parse CLI arguments for `guild dispatch`. */
function parseDispatchArgs(args: string[]): ParsedDispatch {
  if (args.includes("--help") || args.includes("-h")) return { help: true };
  let mode: WorkerMode | undefined;
  let adapter: AdapterName | undefined;
  let door: Door = "two-way";
  let role: TicketRole = "builder";
  let playbook = "feature";
  let model: string | undefined;
  let visual = false;
  let dryRun = false;
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--visual") {
      visual = true;
      continue;
    }
    if (arg === "--mode" || arg === "--adapter" || arg === "--door" || arg === "--role" || arg === "--playbook" || arg === "--model") {
      const value = args[i + 1];
      if (!value || value.startsWith("--")) return { error: `${arg} requires a value` };
      i++;
      if (arg === "--mode") {
        if (value !== "cloud" && value !== "local") return { error: `--mode must be cloud or local, not ${value}` };
        mode = value;
      } else if (arg === "--adapter") {
        if (!(ADAPTER_NAMES as readonly string[]).includes(value)) {
          return { error: `--adapter must be ${ADAPTER_NAMES.join(", ")}, not ${value}` };
        }
        adapter = value as AdapterName;
      } else if (arg === "--door") {
        if (value !== "one-way" && value !== "two-way") return { error: `--door must be one-way or two-way, not ${value}` };
        door = value;
      } else if (arg === "--role") {
        if (!(TICKET_ROLES as readonly string[]).includes(value)) {
          return { error: `--role must be ${TICKET_ROLES.join(", ")}, not ${value}` };
        }
        role = value as TicketRole;
      } else if (arg === "--playbook") {
        playbook = value;
      } else if (arg === "--model") {
        model = value;
      }
      continue;
    }
    if (arg.startsWith("--")) return { error: `unknown flag: ${arg}\nusage: guild ${DISPATCH_USAGE}` };
    positional.push(arg);
  }

  const [project, ...promptParts] = positional;
  const prompt = promptParts.join(" ").trim();
  if (!project || !prompt) return { error: `usage: guild ${DISPATCH_USAGE}` };
  if (!PROJECT_NAME.test(project)) return { error: `invalid project name: ${project}` };
  return { help: false, project, prompt, mode, adapter, door, role, playbook, model, visual, dryRun };
}

/** Build a short, readable, unique standalone Ticket ID from a prompt. */
function makeDispatchId(prompt: string): string {
  const slug = prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28)
    .replace(/-+$/, "");
  const suffix = randomBytes(3).toString("hex");
  return slug ? `dispatch-${slug}-${suffix}` : `dispatch-${suffix}`;
}

/** Render a standalone fast-dispatch Ticket markdown document with no Parent Ticket. */
function renderDispatchTicket(id: string, parsed: Extract<ParsedDispatch, { help: false }>, model: string): string {
  const summary = parsed.prompt.replace(/\s+/g, " ").trim().slice(0, 120);
  const frontmatter = [
    "---",
    `project: ${parsed.project}`,
    "who: worker",
    "kind: build",
    `role: ${parsed.role}`,
    `playbook: ${parsed.playbook}`,
    `model: ${model}`,
    `door: ${parsed.door}`,
    "red-on-base: no",
    `visual: ${parsed.visual ? "yes" : "no"}`,
    ...(parsed.mode === undefined ? [] : [`where: ${parsed.mode}`]),
    ...(parsed.adapter === undefined ? [] : [`adapter: ${parsed.adapter}`]),
    "---",
  ];
  return [
    ...frontmatter,
    `# ${id}: ${summary}`,
    "",
    "## What to build",
    parsed.prompt,
    "",
    "## Acceptance criteria",
    "- [ ] Complete the requested change cleanly and pass `./verify`.",
    "",
    "## Follow the pattern in",
    "none: standalone fast-dispatch task",
    "",
  ].join("\n");
}

const dispatchCommand: Command = {
  name: "dispatch",
  usage: DISPATCH_USAGE,
  summary: "Dispatch a standalone single-slice task without a Parent Ticket or spec doc",
  async run(args: string[]): Promise<number> {
    const parsed = parseDispatchArgs(args);
    if ("help" in parsed && parsed.help) {
      console.log(`usage: guild ${DISPATCH_USAGE}`);
      return 0;
    }
    if ("error" in parsed) {
      console.error(`guild dispatch: ${parsed.error}`);
      return 1;
    }
    if (!existsSync(join(projectsDir(), parsed.project))) {
      console.error(`guild dispatch: unknown project: ${parsed.project}`);
      return 1;
    }
    const cfg = readConfig();
    if (typeof cfg === "string") {
      console.error(`guild dispatch: ${cfg}`);
      return 1;
    }
    const id = makeDispatchId(parsed.prompt);
    const content = renderDispatchTicket(id, parsed, parsed.model ?? cfg.worker.defaultModel);
    if (parsed.dryRun) {
      console.log(`Dry run: ${id}\n\n${content}`);
      return 0;
    }
    const dir = join(stateDir(), "tickets", parsed.project);
    mkdirSync(dir, { recursive: true });
    const ticketPath = join(dir, `${id}.md`);
    writeFileSync(ticketPath, content, "utf8");
    const status = await ticketCommand.run(["add", ticketPath]);
    if (status !== 0) {
      rmSync(ticketPath, { force: true });
      return status;
    }
    console.log(`Dispatched ${id} (${ticketPath})`);
    return 0;
  },
};

export default dispatchCommand;
