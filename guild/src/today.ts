/** `guild today`: the day's Requests and Tickets by Project, with the Runner's live state first. */
import { join } from "node:path";
import type { Command } from "./cli.ts";
import { guarded, listItems } from "./backlog.ts";
import { copiesLine } from "./copies.ts";
import { asObject, readJson } from "./json.ts";
import { landedPass } from "./landed.ts";
import { cleanEvidence } from "./landed-evidence.ts";
import { runnerLine, verifierLines } from "./runner-status.ts";
import { stateDir } from "./state.ts";

/** The Issue number from `<state>/runs/<ticket>/issue.json`, or undefined when missing or unreadable. */
function ticketIssueNumber(ticketId: string): number | undefined {
  try {
    const data = asObject(readJson(join(stateDir(), "runs", ticketId, "issue.json")));
    return typeof data?.number === "number" ? data.number : undefined;
  } catch {
    return undefined;
  }
}

function today(): number {
  /** Active = everything not done: in flight, queued, blocked and held. */
  const all = listItems();
  const landed = landedPass(all);
  const items = (landed.changed ? listItems() : all).filter((it) => it.state !== "done");
  const order = ["in_flight", "queued", "blocked", "ready", "held"];
  const lines = [runnerLine(), ...verifierLines(), copiesLine(), ...landed.lines, ...cleanEvidence(), ""];
  if (items.length === 0) {
    lines.push("Nothing active in the Backlog.");
  } else {
    const byProject = [...Map.groupBy(items, (it) => it.project)];
    byProject.sort(([a], [b]) => (a === "home" ? -1 : b === "home" ? 1 : a.localeCompare(b)));
    for (const [p, group] of byProject) {
      lines.push(p);
      group.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
      for (const it of group) {
        const issue = it.kind === "ticket" ? ticketIssueNumber(it.id) : undefined;
        const tag = issue !== undefined ? ` #${issue}` : "";
        lines.push(`  ${it.state.replace("_", " ").padEnd(9)} ${it.kind.padEnd(7)} ${it.id}${tag}  ${it.title}`);
        if ((it.state === "held" || it.state === "blocked" || it.state === "ready") && it.reason !== "") {
          lines.push(`      ${it.reason.length > 100 ? it.reason.slice(0, 99) + "…" : it.reason}`);
        }
        const note = landed.notes.get(it.id);
        if (note !== undefined) lines.push(`      ${note}`);
      }
    }
  }
  console.log(lines.join("\n"));
  return 0;
}

export const todayCommand: Command = {
  name: "today",
  usage: "today",
  summary: "List active Requests and Tickets by Project",
  run: guarded(() => today()),
};
