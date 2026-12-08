/**
 * The Ticket's GitHub Issue text (spec 0002 stories 4, 6, 7, 16; ADR 0010):
 * formatted from the Issue template in docs/tickets/day-6/README.md.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { hitLines, holdsWord, noListWarning, privateMatchers } from "../config/private-words.ts";
import { loadRole } from "../config/roles.ts";
import { readTicket } from "./ticket.ts";

/** The template sections from a Ticket file, in their fixed template order. */
const TEMPLATE_SECTIONS = [
  "What to build",
  "Why",
  "Acceptance criteria",
  "Seams",
  "How to verify",
  "Follow the pattern in",
  "Files",
  "Out of scope",
] as const;

/** Find a section by prefix or exact match, case-insensitively. */
function findSection(map: Map<string, string>, name: string): string | undefined {
  for (const [heading, content] of map) {
    const h = heading.toLowerCase();
    const n = name.toLowerCase();
    if (h === n || h.startsWith(n)) return content;
  }
  return undefined;
}

/** The Issue and PR title: the heading with its leading `<id>: ` dropped when the id is the Ticket's own, first letter capitalised. */
export function plainTitle(heading: string, id: string): string {
  const one = heading.replace(/\s+/g, " ").trim();
  const m = one.match(/^([A-Za-z0-9][\w.-]*):\s+(.*)$/);
  const rest = m !== null && m[1] === id ? m[2] : one;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** Format the Files section from the Role's allowed and denied files in roles/<role>/<role>.json. */
function filesContent(roleName: string): string {
  const role = loadRole(roleName);
  const allow = role?.allow.join(", ") ?? "";
  const deny = role?.deny.map((d) => d.glob).join(", ") ?? "";
  return `May touch: ${allow}. Never: ${deny}.`;
}

/**
 * Build the GitHub Issue title and body for a Ticket file.
 * Formatted following the Issue template in docs/tickets/day-6/README.md.
 */
export function issueFor(ticketFile: string): { title: string; body: string } {
  const header = readTicket(ticketFile);
  if (typeof header === "string") throw new Error(header);
  const id = basename(ticketFile, ".md");
  const withId = (body: string): string => [`Ticket: ${id}`, body].filter((p) => p !== "").join("\n\n");

  const text = readFileSync(ticketFile, "utf8");
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  const afterFrontMatter = end !== -1 ? lines.slice(end + 1) : lines;

  const titleIndex = afterFrontMatter.findIndex((l) => l.startsWith("# "));
  const bodyLines = titleIndex !== -1 ? afterFrontMatter.slice(titleIndex + 1) : afterFrontMatter;

  const sections = new Map<string, string>();
  let currentHeading: string | undefined;
  let currentLines: string[] = [];

  for (const line of bodyLines) {
    const m = line.match(/^##\s+(.*)$/);
    if (m) {
      if (currentHeading !== undefined) {
        sections.set(currentHeading, currentLines.join("\n").trim());
      }
      currentHeading = m[1].trim();
      currentLines = [];
    } else if (currentHeading !== undefined) {
      currentLines.push(line);
    }
  }
  if (currentHeading !== undefined) {
    sections.set(currentHeading, currentLines.join("\n").trim());
  }

  const hasAnySection = TEMPLATE_SECTIONS.some((s) => findSection(sections, s) !== undefined);
  if (!hasAnySection) {
    return {
      title: plainTitle(header.title, id),
      body: withId(bodyLines.join("\n").trim()),
    };
  }

  const out: string[] = [];

  const whatToBuild = findSection(sections, "What to build");
  if (whatToBuild) out.push(`## What to build\n${whatToBuild}`);

  const why = findSection(sections, "Why");
  if (why) out.push(`## Why\n${why}`);

  const criteria = findSection(sections, "Acceptance criteria");
  if (criteria) out.push(`## Acceptance criteria\n${criteria}`);

  const seams = findSection(sections, "Seams");
  if (seams) out.push(`## Seams (tests to write: each fails on main and passes on your branch)\n${seams}`);

  out.push("## How to verify\n`./setup`, then `./verify` (one journey: `VERIFY_JOURNEYS=<feature> ./verify`); lint one file: `checks/lint <file>`");

  const pattern = findSection(sections, "Follow the pattern in");
  if (pattern) out.push(`## Follow the pattern in\n${pattern}`);

  out.push(`## Files\n${filesContent(header.role ?? "")}`);

  const outOfScope = findSection(sections, "Out of scope");
  if (outOfScope) out.push(`## Out of scope\n${outOfScope}`);

  out.push(`---\nDoor: ${header.door} · Ticket ${id} · push only \`guild/${id}\` · end with \`GUILD-DONE\``);

  return {
    title: plainTitle(header.title, id),
    body: withId(out.join("\n\n")),
  };
}

/** Why the Issue cannot be shown or written (a private word in it, named by place, never by the word), or undefined. Warns when there is no list. */
export function privateProblem(issue: { title: string; body: string }): string | undefined {
  const matchers = privateMatchers();
  if (matchers === undefined) {
    console.error(noListWarning());
    return undefined;
  }
  if (holdsWord(matchers, issue.title)) return "a private word is in the Issue (title)";
  const hits = hitLines(matchers, issue.body);
  return hits.length > 0 ? `a private word is in the Issue (body line ${hits[0]})` : undefined;
}
