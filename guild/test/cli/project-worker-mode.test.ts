import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";

function setupHome(options: { projectConfig?: string; projectCard?: string; ticketBody: string }): { env: Record<string, string>; ticketFile: string } {
  const state = tempDir("guild-state-");
  const project = "demo-proj";
  const ticketsDir = join(state, "tickets", project);
  mkdirSync(ticketsDir, { recursive: true });
  const ticketFile = join(ticketsDir, "t1.md");
  writeFileSync(ticketFile, options.ticketBody);
  if (options.projectConfig !== undefined) {
    const projectsDir = join(state, "projects");
    mkdirSync(projectsDir, { recursive: true });
    writeFileSync(join(projectsDir, `${project}.json`), options.projectConfig);
  }
  const env: Record<string, string> = { GUILD_STATE: state };
  if (options.projectCard !== undefined) {
    const cardsDir = tempDir("guild-cards-");
    writeFileSync(join(cardsDir, `${project}.md`), options.projectCard);
    env.GUILD_CARDS_DIR = cardsDir;
  }
  return { env, ticketFile };
}

const baseHeader = `---
project: demo-proj
who: worker
role: home-builder
playbook: home-ticket
model: gemini-4-hydrogen-low
red-on-base: no
door: two-way`;

test("project config defaults mode to cloud when ticket omits where", async () => {
  const { env, ticketFile } = setupHome({
    projectConfig: JSON.stringify({ mode: "cloud" }),
    projectCard: "tickets: local\n",
    ticketBody: `${baseHeader}\n---\n# Test ticket\n`,
  });
  const r = await runGuild(["ticket", "issue", ticketFile], { env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Cloud Workers require tickets: github/);
});

test("ticket header where overrides project default cloud mode to local", async () => {
  const { env, ticketFile } = setupHome({
    projectConfig: JSON.stringify({ mode: "cloud" }),
    projectCard: "tickets: local\n",
    ticketBody: `${baseHeader}\nwhere: local\n---\n# Test ticket\n`,
  });
  const r = await runGuild(["ticket", "issue", ticketFile], { env });
  assert.equal(r.code, 0, r.stderr);
});

test("ticket header accepts valid adapter override (agy, opencode, claude-code)", async () => {
  for (const adapter of ["agy", "opencode", "claude-code"]) {
    const { env, ticketFile } = setupHome({
      ticketBody: `${baseHeader}\nadapter: ${adapter}\n---\n# Test ticket\n`,
    });
    const r = await runGuild(["ticket", "issue", ticketFile], { env });
    assert.equal(r.code, 0, `adapter=${adapter}: ${r.stderr}`);
  }
});

test("ticket header rejects invalid adapter value", async () => {
  const { env, ticketFile } = setupHome({
    ticketBody: `${baseHeader}\nadapter: invalid-harness\n---\n# Test ticket\n`,
  });
  const r = await runGuild(["ticket", "issue", ticketFile], { env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /adapter: must be agy, claude-code, opencode/);
});

test("invalid mode in state/projects/<project>.json is rejected", async () => {
  const { env, ticketFile } = setupHome({
    projectConfig: JSON.stringify({ mode: "mars" }),
    ticketBody: `${baseHeader}\n---\n# Test ticket\n`,
  });
  const r = await runGuild(["ticket", "issue", ticketFile], { env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /mode must be local or cloud/);
});
