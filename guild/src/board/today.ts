/** `guild today`: the day's Requests and Tickets by Project, with the Runner's live state first. */
import { resolve } from "node:path";
import type { Command } from "../cli.ts";
import { guarded, listItems, type Item } from "../tickets/backlog.ts";
import { readTomorrowNotes } from "../tickets/tomorrow.ts";
import { copiesLine } from "../tickets/copies.ts";
import { issueNumber } from "../delivery/issue.ts";
import { HOME_ROOT } from "../config/home-root.ts";
import { landedPass } from "../tickets/landed.ts";
import { cleanEvidence } from "../tickets/landed-evidence.ts";
import { runnerLine, verifierLines } from "../runner/status.ts";
import { liveRunner } from "../runner/state.ts";
import { readTicket, type TicketHeader } from "../tickets/ticket.ts";
import { doneTicketIds, formatWaiting, waitingOn } from "./waiting.ts";

/** Format one item's line and any reason or landed note lines. */
function formatItem(it: Item, indent: string, extraTag: string, landedNotes: Map<string, string>): string[] {
  const issue = it.kind === "ticket" ? issueNumber(it.id) : undefined;
  const tag = issue !== undefined ? ` #${issue}` : "";
  const lines = [`${indent}${it.state.replace("_", " ").padEnd(9)} ${it.kind.padEnd(7)} ${it.id}${extraTag}${tag}  ${it.title}`];
  if ((it.state === "held" || it.state === "blocked" || it.state === "ready") && it.reason !== "") {
    lines.push(`${indent}    ${it.reason.length > 100 ? it.reason.slice(0, 99) + "…" : it.reason}`);
  }
  const note = landedNotes.get(it.id);
  if (note !== undefined) lines.push(`${indent}    ${note}`);
  return lines;
}

function watchingLine(): string[] {
  const w = liveRunner()?.watching;
  if (!w) return [];
  const secs = Math.max(0, Math.ceil((Date.parse(w.nextPollAt) - Date.now()) / 1000));
  const next = Number.isNaN(secs) ? "" : `, next check in ${secs}s`;
  return [`Runner: watching (every ${w.intervalSeconds}s${next})`];
}

/** Render `guild today` output as a plain-text string. */
export async function renderToday(): Promise<string> {
  /** Active = everything not done: in flight, queued, blocked and held. */
  const all = listItems();
  const landed = await landedPass(all);
  const latest = landed.changed ? listItems() : all;
  const doneIds = doneTicketIds(latest);
  const items = latest.filter((it) => it.state !== "done");
  const order = ["in_flight", "queued", "blocked", "ready", "held"];
  const lines = [runnerLine(), ...watchingLine(), ...verifierLines(), copiesLine(), ...landed.lines, ...cleanEvidence(), ""];
  const tomorrowNotes = readTomorrowNotes();
  if (tomorrowNotes.length > 0) {
    lines.push("Notes for today:", ...tomorrowNotes.map((n) => `  ${n}`), "");
  }
  if (items.length === 0) {
    lines.push("Nothing active in the Backlog.");
  } else {
    const byProject = [...Map.groupBy(items, (it) => it.project)];
    byProject.sort(([a], [b]) => (a === "home" ? -1 : b === "home" ? 1 : a.localeCompare(b)));
    for (const [p, group] of byProject) {
      lines.push(p);

      const headers = new Map<string, TicketHeader>();
      for (const it of group) {
        if (it.kind === "ticket") {
          const header = readTicket(resolve(HOME_ROOT, it.body));
          if (typeof header === "object") headers.set(it.id, header);
        }
      }

      const activeParents = new Set(group.filter((it) => it.kind === "ticket").map((it) => it.id));
      const childrenByParent = new Map<string, Item[]>();
      const activeChildIds = new Set<string>();

      for (const it of group) {
        const parentId = headers.get(it.id)?.parent;
        if (parentId !== undefined && activeParents.has(parentId) && parentId !== it.id) {
          activeChildIds.add(it.id);
          const list = childrenByParent.get(parentId) ?? [];
          list.push(it);
          childrenByParent.set(parentId, list);
        }
      }

      const topLevel = group.filter((it) => !activeChildIds.has(it.id));
      topLevel.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));

      const waitingTag = (it: Item) => {
        if (it.state !== "queued") return "";
        const text = formatWaiting(waitingOn(it, doneIds), latest);
        return text === "" ? "" : ` (${text})`;
      };

      for (const it of topLevel) {
        const parentId = headers.get(it.id)?.parent;
        const extraTag = `${parentId !== undefined ? ` (parent ${parentId})` : ""}${waitingTag(it)}`;
        lines.push(...formatItem(it, "  ", extraTag, landed.notes));

        const children = childrenByParent.get(it.id);
        if (children !== undefined && children.length > 0) {
          const childrenOrder = headers.get(it.id)?.children ?? [];
          const remaining = new Map(children.map((c) => [c.id, c]));
          const inList: Item[] = [];
          for (const cid of childrenOrder) {
            const child = remaining.get(cid);
            if (child !== undefined) {
              inList.push(child);
              remaining.delete(cid);
            }
          }
          const notInList = children.filter((c) => remaining.has(c.id));
          for (const child of [...inList, ...notInList]) {
            lines.push(...formatItem(child, "    ", waitingTag(child), landed.notes));
          }
        }
      }
    }
  }
  return lines.join("\n");
}

async function today(): Promise<number> {
  console.log(await renderToday());
  return 0;
}

export const todayCommand: Command = {
  name: "today",
  usage: "today",
  summary: "List active Requests and Tickets by Project",
  run: guarded(() => today()),
};
