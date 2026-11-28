/**
 * A Project Ticket's file: a markdown file whose top is a front-matter block
 * between two `---` lines, then a `# ` title (docs/tickets/day-3/README.md).
 * `readTicket` checks the header and returns it typed, or the one-line reason it is refused.
 * The Runner reuses it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { HOME_ROOT } from "./home-root.ts";
import { isSafeRefPart } from "./ref-names.ts";
import type { Door } from "./review-output.ts";

export const TICKET_ROLES = ["builder", "check-maker", "verifier-keeper", "home-builder"] as const;
export type TicketRole = (typeof TICKET_ROLES)[number];

export type TicketHeader = {
  project: string;
  role: TicketRole;
  playbook: string;
  model: string;
  redOnBase: boolean;
  /** How hard a merge is to take back: `one-way` (a migration, a deletion, a published change) or `two-way`; the Reviewer may only make it stricter. */
  door: Door;
  /** Whether the Ticket changes what a person sees, so the Verifier's screenshots belong in its PR (default no). */
  visual: boolean;
  /** The Ready Ticket this one carries on (a follow-up: same branch, same PR); undefined for an ordinary Ticket (day-4 ticket 11). */
  continues?: string;
  /** One command per Seam test; empty when red-on-base is no. */
  seamTests: string[];
  /** The repo-relative files the Ticket will change or create; empty when it does not say (it then never waits for another Ticket, and none waits for it). */
  touches: string[];
  /** The text of the first `# ` heading after the front matter. */
  title: string;
};

const SCALAR_FIELDS = ["project", "role", "playbook", "model", "door", "red-on-base"] as const;
/** Fields a Ticket may leave out. */
const OPTIONAL_FIELDS = ["visual", "continues"] as const;
/** A Project name, as the Backlog tags items. */
export const PROJECT_NAME = /^[a-z0-9][a-z0-9._-]*$/;
const PLAYBOOK_NAME = /^[a-z0-9][a-z0-9-]*$/;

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
  let current: string[] | undefined;
  for (const line of lines.slice(1, end)) {
    if (line.trim() === "") continue;
    const item = line.match(/^ {2}-(?: (.*))?$/);
    if (item) {
      if (!current) return `unexpected list item (only seam-tests and touches take a list): ${line.trim()}`;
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
    current = undefined;
    if (!(SCALAR_FIELDS as readonly string[]).includes(key) && !(OPTIONAL_FIELDS as readonly string[]).includes(key)) return `unknown field: ${key}`;
    if (scalars.has(key)) return `duplicate field: ${key}`;
    if (value === "") return `${key}: must not be empty`;
    scalars.set(key, value);
  }

  for (const key of SCALAR_FIELDS) {
    if (!scalars.has(key)) return `missing field: ${key}`;
  }
  const project = scalars.get("project") ?? "";
  if (!PROJECT_NAME.test(project)) return `project: not a Project name: ${project}`;
  const role = scalars.get("role") ?? "";
  if (!(TICKET_ROLES as readonly string[]).includes(role)) {
    return `role: must be ${TICKET_ROLES.join(", ")}, not ${role}`;
  }
  const playbook = scalars.get("playbook") ?? "";
  if (!PLAYBOOK_NAME.test(playbook) || !existsSync(join(HOME_ROOT, "playbooks", `${playbook}.md`))) {
    return `playbook: no playbooks/${playbook}.md in the Home`;
  }
  const redOnBase = scalars.get("red-on-base");
  if (redOnBase !== "yes" && redOnBase !== "no") return `red-on-base: must be yes or no, not ${redOnBase}`;
  const door = scalars.get("door");
  if (door !== "one-way" && door !== "two-way") return `door: must be one-way or two-way, not ${door}`;
  const visual = scalars.get("visual") ?? "no";
  if (visual !== "yes" && visual !== "no") return `visual: must be yes or no, not ${visual}`;
  const continues = scalars.get("continues");
  if (continues !== undefined && !isSafeRefPart(continues)) return `continues: not a Ticket id: ${continues}`;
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
    role: role as TicketRole,
    playbook,
    model: scalars.get("model") ?? "",
    redOnBase: redOnBase === "yes",
    door,
    visual: visual === "yes",
    ...(continues === undefined ? {} : { continues }),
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
