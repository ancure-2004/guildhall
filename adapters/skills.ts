/**
 * The Home's skills: one copy in `<home>/skills/<skill>/SKILL.md` (spec story
 * 73), linked into each harness's skill folder by its Adapter.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type HomeSkill = {
  name: string;
  dir: string;
  /** Upstream, from skills/SOURCES.md; "" when not listed there. */
  upstream: string;
};

/** Upstream per skill, read from the table in skills/SOURCES.md. */
function upstreams(skillsDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const file = join(skillsDir, "SOURCES.md");
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length >= 4 && cells[1] && cells[1] !== "Skill" && !/^-+$/.test(cells[1])) map.set(cells[1], cells[2]);
  }
  return map;
}

export function homeSkills(homeRoot: string): HomeSkill[] {
  const skillsDir = join(homeRoot, "skills");
  const sources = upstreams(skillsDir);
  return readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(skillsDir, d.name, "SKILL.md")))
    .map((d) => ({ name: d.name, dir: join(skillsDir, d.name), upstream: sources.get(d.name) ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
