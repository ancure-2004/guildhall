/**
 * A Project Ticket's file: a markdown file whose top is a front-matter block
 * between two `---` lines, then a `# ` title (docs/tickets/day-3/README.md).
 * `readTicket` checks the header and returns it typed, or the one-line reason it is refused.
 * The Runner reuses it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ADAPTER_NAMES, readConfig, readProjectWorkerMode, type AdapterName, type WorkerMode } from "../config/config.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { isKnownModel } from "../config/models.ts";
import { isSafeRefPart } from "../project/ref-names.ts";
import type { Door } from "../review/review-output.ts";

export const TICKET_ROLES = ["builder", "check-maker", "verifier-keeper", "home-builder"] as const;
export type TicketRole = (typeof TICKET_ROLES)[number];

export const TICKET_WHOS = ["worker", "chief"] as const;
export type TicketWho = (typeof TICKET_WHOS)[number];

export const TICKET_KINDS = ["build", "tests", "docs", "refactor", "parent"] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

export type TicketHeader = {
  project: string;
  who: TicketWho;
  kind: TicketKind;
  parent?: string;
  children?: string[];
  role?: TicketRole;
  playbook?: string;
  model?: string;
  redOnBase: boolean;
  /** How hard a merge is to take back: `one-way` (a migration, a deletion, a published change) or `two-way`; the Reviewer may only make it stricter. */
  door: Door;
  /** Whether the Ticket changes what a person sees, so the Verifier's screenshots belong in its PR (default no). */
  visual: boolean;
  /** Optional per-Ticket adapter override (`agy` | `claude-code` | `opencode`). */
  adapter?: AdapterName;
  /** Where its Worker runs (Day 6 ticket C4.1, ADR 0010): `local` on this machine (the default) or `cloud` on a vendor's machine. */
  where: WorkerMode;
  /** The Ready Ticket this one carries on (a follow-up: same branch, same PR); undefined for an ordinary Ticket (day-4 ticket 11). */
  continues?: string;
  /** Same-Project Ticket IDs that must land before this Ticket can start. */
  blockedBy: string[];
  /** One command per Seam test; empty when red-on-base is no. */
  seamTests: string[];
  /** The repo-relative files the Ticket will change or create; empty when it does not say (it then never waits for another Ticket, and none waits for it). */
  touches: string[];
  /** The text of the first `# ` heading after the front matter. */
  title: string;
};

const ALL_SCALAR_FIELDS = [
  "project",
  "role",
  "playbook",
  "model",
  "door",
  "red-on-base",
  "who",
  "kind",
  "parent",
  "visual",
  "where",
  "adapter",
  "continues",
] as const;

/** A Project name, as the Backlog tags items. */
export const PROJECT_NAME = /^[a-z0-9][a-z0-9._-]*$/;
const PLAYBOOK_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Whether an id is a valid Ticket id: letters, digits, `.`, `-`, no `..`. */
export function isValidTicketId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(id) && !id.includes("..");
}

/** Read a Ticket file's header: the parsed header, or the reason it is refused (one line, naming the field). */
export function readTicket(file: string): TicketHeader | string {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return `cannot read ${file}`;
  }
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  if (lines[0]?.trimEnd() !== "---") return "missing front matter: the file must start with a --- line";
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  if (end === -1) return "missing front matter: no closing --- line";

  const scalars = new Map<string, string>();
  let seamTests: string[] | undefined;
  let touches: string[] | undefined;
  let children: string[] | undefined;
  let blockedBy: string[] | undefined;
  let current: string[] | undefined;
  for (const line of lines.slice(1, end)) {
    if (line.trim() === "") continue;
    const item = line.match(/^ {2}-(?: (.*))?$/);
    if (item) {
      if (!current) return `unexpected list item (only seam-tests, touches, children and blocked-by take a list): ${line.trim()}`;
      current.push((item[1] ?? "").trim());
      continue;
    }
    const kv = line.match(/^([a-z][a-z-]*):(.*)$/);
    if (!kv) return `unreadable front matter line: ${line.trim()}`;
    const [, key, rest] = kv;
    const value = rest.trim();
    if (key === "seam-tests") {
      if (value !== "") return "seam-tests: must be a list, one `  - <command>` line per Seam test";
      if (seamTests) return "duplicate field: seam-tests";
      seamTests = [];
      current = seamTests;
      continue;
    }
    if (key === "touches") {
      if (value !== "") return "touches: must be a list, one `  - <path>` line per file";
      if (touches) return "touches: given twice";
      touches = [];
      current = touches;
      continue;
    }
    if (key === "children") {
      if (value !== "") return "children: must be a list, one `  - <id>` line per child Ticket";
      if (children) return "children: given twice";
      children = [];
      current = children;
      continue;
    }
    if (key === "blocked-by") {
      if (blockedBy) return "blocked-by: given twice";
      if (value === "") {
        blockedBy = [];
        current = blockedBy;
      } else if (value.toLowerCase() === "none") {
        blockedBy = [];
        current = undefined;
      } else {
        const raw = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
        blockedBy = raw.split(",").map((s) => s.trim()).filter((s) => s !== "");
        if (blockedBy.length === 0) return "blocked-by: must not be empty";
        current = undefined;
      }
      continue;
    }
    current = undefined;
    if (!(ALL_SCALAR_FIELDS as readonly string[]).includes(key)) return `unknown field: ${key}`;
    if (scalars.has(key)) return `duplicate field: ${key}`;
    if (value === "") return `${key}: must not be empty`;
    scalars.set(key, value);
  }

  if (!scalars.has("project")) return "missing field: project";
  if (!scalars.has("door")) return "missing field: door";

  const project = scalars.get("project") ?? "";
  if (!PROJECT_NAME.test(project)) return `project: not a Project name: ${project}`;
  const door = scalars.get("door");
  if (door !== "one-way" && door !== "two-way") return `door: must be one-way or two-way, not ${door}`;

  const who = scalars.get("who") ?? "worker";
  if (!(TICKET_WHOS as readonly string[]).includes(who)) {
    return `who: must be ${TICKET_WHOS.join(", ")}, not ${who}`;
  }

  const kind = scalars.get("kind") ?? "build";
  if (!(TICKET_KINDS as readonly string[]).includes(kind)) {
    return `kind: must be ${TICKET_KINDS.join(", ")}, not ${kind}`;
  }

  const parent = scalars.get("parent");
  if (parent !== undefined && !isValidTicketId(parent)) return `parent: not a Ticket id: ${parent}`;

  if (children !== undefined) {
    const badChild = children.find((c) => !isValidTicketId(c));
    if (badChild !== undefined) return `children: not a Ticket id: ${badChild === "" ? "(empty entry)" : badChild}`;
  }

  if (parent !== undefined && blockedBy === undefined) {
    return "blocked-by: required on a child Ticket (use 'blocked-by: none' if unblocked)";
  }
  if (blockedBy !== undefined) {
    const badBlocker = blockedBy.find((b) => !isValidTicketId(b));
    if (badBlocker !== undefined) return `blocked-by: not a Ticket id: ${badBlocker === "" ? "(empty entry)" : badBlocker}`;
  }

  if (kind === "parent") {
    if (children === undefined || children.length === 0) return "children: required on a Parent Ticket";
    if (parent !== undefined) return "parent: not allowed on a Parent Ticket";
    if (seamTests !== undefined) return "seam-tests: not allowed on a Parent Ticket";
    if (touches !== undefined) return "touches: not allowed on a Parent Ticket";
    if (blockedBy !== undefined) return "blocked-by: not allowed on a Parent Ticket";
    if (scalars.has("where")) return "where: not allowed on a Parent Ticket";
  } else {
    if (children !== undefined) return `children: not allowed on a ${kind} Ticket`;
  }

  const rawAdapter = scalars.get("adapter");
  if (rawAdapter !== undefined && !(ADAPTER_NAMES as readonly string[]).includes(rawAdapter)) {
    return `adapter: must be ${ADAPTER_NAMES.join(", ")}, not ${rawAdapter}`;
  }
  const ticketAdapter = rawAdapter as AdapterName | undefined;

  const envAdapter = process.env.GUILD_ADAPTER;
  const cfg = readConfig();
  const adapter: AdapterName = ticketAdapter
    ?? (envAdapter && (ADAPTER_NAMES as readonly string[]).includes(envAdapter)
      ? (envAdapter as AdapterName)
      : (typeof cfg === "string" ? "agy" : cfg.adapter));
  const isWorker = who === "worker" && kind !== "parent";
  if (isWorker) {
    const required = adapter === "agy" ? ["role", "playbook", "model", "red-on-base"] : ["role", "playbook", "red-on-base"];
    for (const key of required) {
      if (!scalars.has(key)) return `missing field: ${key}`;
    }
  }

  const role = scalars.get("role");
  if (role !== undefined && !(TICKET_ROLES as readonly string[]).includes(role)) {
    return `role: must be ${TICKET_ROLES.join(", ")}, not ${role}`;
  }
  const playbook = scalars.get("playbook");
  if (playbook === "review") {
    return "playbook: review is reserved for the Reviewer step, not Worker Tickets";
  }
  if (playbook !== undefined && (!PLAYBOOK_NAME.test(playbook) || !existsSync(join(HOME_ROOT, "playbooks", `${playbook}.md`)))) {
    return `playbook: no playbooks/${playbook}.md in the Home`;
  }
  const model = scalars.get("model");
  if (adapter === "agy" && model !== undefined && !isKnownModel(model)) {
    return `model: unknown model '${model}' (run 'agy models' for valid slugs)`;
  }
  const redOnBase = scalars.get("red-on-base");
  if (redOnBase !== undefined && redOnBase !== "yes" && redOnBase !== "no") {
    return `red-on-base: must be yes or no, not ${redOnBase}`;
  }

  const visual = scalars.get("visual") ?? "no";
  if (visual !== "yes" && visual !== "no") return `visual: must be yes or no, not ${visual}`;
  const projectMode = readProjectWorkerMode(project);
  if (typeof projectMode === "object" && "error" in projectMode) return projectMode.error;
  const where = scalars.get("where") ?? projectMode ?? "local";
  if (where !== "local" && where !== "cloud") return `where: must be local or cloud, not ${where}`;
  const continues = scalars.get("continues");
  if (continues !== undefined && !isSafeRefPart(continues)) return `continues: not a Ticket id: ${continues}`;
  if (continues !== undefined && (blockedBy?.length ?? 0) > 0) {
    return "blocked-by: cannot be combined with continues";
  }
  const badTouch = (touches ?? []).find((t) => t === "" || t.startsWith("/") || t.split("/").includes(".."));
  if (badTouch !== undefined) return `touches: not a relative path inside the repo: ${badTouch === "" ? "(empty entry)" : badTouch}`;
  const tests = seamTests ?? [];
  if (tests.some((t) => t === "")) return "seam-tests: an entry is empty";
  if (redOnBase === "yes" && tests.length === 0) return "seam-tests: required when red-on-base is yes";

  const heading = lines.slice(end + 1).find((l) => l.startsWith("# "));
  const title = heading?.slice(2).trim() ?? "";
  if (title === "") return "title: no `# ` heading after the front matter";

  return {
    project,
    who: who as TicketWho,
    kind: kind as TicketKind,
    ...(parent === undefined ? {} : { parent }),
    ...(children === undefined ? {} : { children }),
    ...(role === undefined ? {} : { role: role as TicketRole }),
    ...(playbook === undefined ? {} : { playbook }),
    ...(model === undefined ? {} : { model }),
    redOnBase: redOnBase === "yes",
    door,
    visual: visual === "yes",
    ...(ticketAdapter === undefined ? {} : { adapter: ticketAdapter }),
    where,
    ...(continues === undefined ? {} : { continues }),
    blockedBy: blockedBy ?? [],
    seamTests: tests,
    touches: touches ?? [],
    title,
  };
}

/**
 * Check a Ticket file where `guild ticket add` takes it from: a `.md` file directly in
 * `<ticketsDir>/<project>/`, whose header names that same Project.
 */
export function checkTicketFile(path: string, ticketsDir: string): TicketHeader | string {
  if (!path.endsWith(".md")) return `the Ticket file must end in .md: ${path}`;
  const segments = relative(ticketsDir, path).split(sep);
  if (segments.length !== 2 || !PROJECT_NAME.test(segments[0])) {
    return `the Ticket file must sit in ${ticketsDir}/<project>/: ${path}`;
  }
  const header = readTicket(path);
  if (typeof header === "string") return header;
  if (header.project !== segments[0]) {
    return `project: ${header.project} does not match the folder ${segments[0]} the file sits in`;
  }
  return header;
}
