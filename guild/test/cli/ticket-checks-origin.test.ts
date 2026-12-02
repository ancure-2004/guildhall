/**
 * Seam tests for `guild ticket add` reading the Project's local `origin/main` ref (ST.2)
 * instead of the Master's working tree.
 */
import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createFixtureProject, runGuild, tempDir, test } from "../harness.ts";
import { commitOnOrigin, setup, withOrigin, type Run } from "../runner-setup.ts";

const WORKER_HEADER = [
  "project: herald",
  "role: builder",
  "playbook: bug-fix",
  "model: gemini-4-hydrogen-low",
  "door: two-way",
  "red-on-base: no",
];

/** Write a Ticket file under `state/tickets/herald/` and return its path. */
function writeTicket(state: string, name: string, header: string[], body = ""): string {
  const path = join(state, "tickets", "herald", name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `---\n${header.join("\n")}\n---\n# ${name.replace(/\.md$/, "")}: Title\n\n${body}`);
  return path;
}

/** Generate `count` lines of TypeScript code. */
function linesOf(count: number): string {
  return Array.from({ length: count }, (_, i) => `export const v${i} = ${i};\n`).join("");
}

/** Commit `files` to `main`, push to `origin`, and fetch so `origin/main` holds them. */
function pushToOriginMain(t: Run, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    t.fixture.write(path, content);
  }
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "commit for origin/main");
  t.fixture.git("push", "-q", "origin", "main");
  t.fixture.git("fetch", "-q", "origin");
}

test("accepts a touched file with 100 lines at origin/main even when working tree has 430 lines", async () => {
  const t = setup();
  withOrigin(t);
  pushToOriginMain(t, { "src/grow.ts": linesOf(100) });
  t.fixture.write("src/grow.ts", linesOf(430));

  const file = writeTicket(t.state, "H-01.md", [
    ...WORKER_HEADER,
    "touches:",
    "  - src/grow.ts",
  ]);
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket H-01 for herald \(queued\)/);
});

test("refuses a touched file with 430 lines at origin/main even when working tree has 100 lines", async () => {
  const t = setup();
  withOrigin(t);
  pushToOriginMain(t, { "src/shrink.ts": linesOf(430) });
  t.fixture.write("src/shrink.ts", linesOf(100));

  const file = writeTicket(t.state, "H-02.md", [
    ...WORKER_HEADER,
    "touches:",
    "  - src/shrink.ts",
  ]);
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: src\/shrink\.ts: /);
  assert.match(r.stderr, /430/);
});

test("refuses a Copy-from file present only in the working tree and not at origin/main", async () => {
  const t = setup();
  withOrigin(t);
  t.fixture.write("src/local-only.ts", "export const x = 1;\n");

  const file = writeTicket(
    t.state,
    "H-03.md",
    [...WORKER_HEADER, "touches:", "  - src/a.ts"],
    "## Follow the pattern in\n`src/local-only.ts`\n",
  );
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: src\/local-only\.ts: /);
  assert.match(r.stderr, /origin\/main/);
});

test("refuses a Seam test file present at origin/main even when deleted in the working tree", async () => {
  const t = setup();
  withOrigin(t);
  pushToOriginMain(t, { "tests/test_base.py": "def test_base(): pass\n" });
  rmSync(join(t.fixture.dir, "tests", "test_base.py"));

  const file = writeTicket(t.state, "H-04.md", [
    "project: herald",
    "role: builder",
    "playbook: bug-fix",
    "model: gemini-4-hydrogen-low",
    "door: two-way",
    "red-on-base: yes",
    "seam-tests:",
    "  - pytest tests/test_base.py",
    "touches:",
    "  - src/a.ts",
  ]);
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: tests\/test_base\.py: /);
  assert.match(r.stderr, /already exists/);
  assert.match(r.stderr, /origin\/main/);
});

test("refuses a Project with no origin/main ref with one clear line naming origin/main", async () => {
  const root = tempDir("guild-no-origin-");
  const state = join(root, "state");
  const projects = join(root, "projects");
  const backlog = join(root, "backlog.md");
  mkdirSync(projects, { recursive: true });
  const fixture = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  symlinkSync(fixture.dir, join(projects, "herald"));

  const file = writeTicket(state, "H-05.md", [
    ...WORKER_HEADER,
    "touches:",
    "  - src/a.ts",
  ]);
  const r = await runGuild(["ticket", "add", file], {
    env: { GUILD_STATE: state, GUILD_BACKLOG: backlog, GUILD_PROJECTS_DIR: projects },
  });
  assert.equal(r.code, 1, r.stderr);
  const lines = r.stderr.trimEnd().split("\n");
  assert.equal(lines.length, 1, r.stderr);
  assert.match(lines[0], /^guild ticket add: .*origin\/main/);
});

test("fetches origin before checking origin/main so a newly merged Copy-from pattern file passes", async () => {
  const t = setup();
  const bare = withOrigin(t);
  commitOnOrigin(t, bare, { "src/new-pattern.ts": "export const pattern = 1;\n" });

  const file = writeTicket(
    t.state,
    "H-06.md",
    [...WORKER_HEADER, "touches:", "  - src/a.ts"],
    "## Follow the pattern in\n`src/new-pattern.ts`\n",
  );
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket H-06 for herald \(queued\)/);
});

test("refuses guild ticket add with a clear fetch error when origin cannot be fetched", async () => {
  const t = setup();
  withOrigin(t);
  t.fixture.git("remote", "set-url", "origin", join(tempDir("guild-gone-"), "nothing-here"));

  const file = writeTicket(
    t.state,
    "H-07.md",
    [...WORKER_HEADER, "touches:", "  - src/a.ts"],
    "## Follow the pattern in\n`src/a.ts`\n",
  );
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /^guild ticket add: could not fetch origin in /);
});
