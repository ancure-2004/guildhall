/**
 * Claude Code skill links: `~/.claude/skills/<name>` -> `<home>/skills/<skill>`.
 * Skills copied from pstack (skills/SOURCES.md) are linked as `pstack-<skill>`,
 * matching the links the Master already uses, so they don't shadow a
 * same-named skill from another source (e.g. another `tdd`).
 */
import { join } from "node:path";
import type { InstallLog } from "../install-log.ts";
import { homeSkills } from "../skills.ts";

export function linkClaudeCodeSkills(homeRoot: string, userHome: string, log: InstallLog): void {
  for (const skill of homeSkills(homeRoot)) {
    const name = /\bpstack\b/.test(skill.upstream) ? `pstack-${skill.name}` : skill.name;
    log.link(join(userHome, ".claude/skills", name), skill.dir);
  }
}
