import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, runGuild } from "../harness.ts";
import { setup, type Run } from "../runner-setup.ts";

const WORKER_HEADER = [
  "project: herald",
  "role: builder",
  "playbook: bug-fix",
  "model: gemini-4-hydrogen-low",
  "door: two-way",
  "red-on-base: no",
];

/** Commit fixture working-tree changes and point `origin/main` at the new commit. */
function commitToOriginMain(t: Run): void {
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "fixture update");
  t.fixture.git("update-ref", "refs/remotes/origin/main", "HEAD");
}

function writeTicket(state: string, project: string, name: string, header: string[], body = ""): string {
  const path = join(state, "tickets", project, name);
  mkdirSync(dirname(path), { recursive: true });
  const content = `---\n${header.join("\n")}\n---\n# ${name.replace(/\.md$/, "")}: Title\n\n${body}`;
  writeFileSync(path, content);
  return path;
}

test("catches a denied file in touches", async () => {
  const t = setup();
  const file = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "touches:",
    "  - eslint.config.js",
  ]);
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: eslint\.config\.js: /);
  assert.match(r.stderr, /lint config is a Check/);
});

test("catches a file at the 420-line limit", async () => {
  const t = setup();
  const bigFile = join(t.projects, "herald", "src", "big.ts");
  mkdirSync(dirname(bigFile), { recursive: true });
  writeFileSync(bigFile, Array.from({ length: 420 }, (_, i) => `export const x${i} = ${i};\n`).join(""));
  commitToOriginMain(t);
  const file = writeTicket(t.state, "herald", "H-02.md", [
    ...WORKER_HEADER,
    "touches:",
    "  - src/big.ts",
  ]);
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: src\/big\.ts: /);
  assert.match(r.stderr, /420/);
});

test("catches a missing pattern file", async () => {
  const t = setup();
  const file = writeTicket(
    t.state,
    "herald",
    "H-03.md",
    [...WORKER_HEADER, "touches:", "  - src/a.ts"],
    "## Follow the pattern in\n`src/missing.ts` for how it works.\n",
  );
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: src\/missing\.ts: /);
  assert.match(r.stderr, /does not exist/);
});

test("skips pattern check when section says none", async () => {
  const t = setup();
  const file = writeTicket(
    t.state,
    "herald",
    "H-04.md",
    [...WORKER_HEADER, "touches:", "  - src/a.ts"],
    "## Follow the pattern in\nnone: brand new concept\n",
  );
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket H-04 for herald \(queued\)/);
});

test("catches an existing Seam file with red-on-base: yes", async () => {
  const t = setup();
  const existingTest = join(t.projects, "herald", "tests", "test_existing.py");
  mkdirSync(dirname(existingTest), { recursive: true });
  writeFileSync(existingTest, "def test_foo(): pass\n");
  commitToOriginMain(t);
  const file = writeTicket(t.state, "herald", "H-05.md", [
    "project: herald",
    "role: builder",
    "playbook: bug-fix",
    "model: gemini-4-hydrogen-low",
    "door: two-way",
    "red-on-base: yes",
    "seam-tests:",
    "  - pytest tests/test_existing.py",
    "touches:",
    "  - src/a.ts",
  ]);
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  assert.match(r.stderr, /^guild ticket add: tests\/test_existing\.py: /);
  assert.match(r.stderr, /already exists/);
});

test("existing Seam file is allowed when red-on-base is no", async () => {
  const t = setup();
  const existingTest = join(t.projects, "herald", "tests", "test_existing.py");
  mkdirSync(dirname(existingTest), { recursive: true });
  writeFileSync(existingTest, "def test_foo(): pass\n");
  commitToOriginMain(t);
  const file = writeTicket(t.state, "herald", "H-05b.md", [
    ...WORKER_HEADER,
    "seam-tests:",
    "  - pytest tests/test_existing.py",
    "touches:",
    "  - src/a.ts",
  ]);
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket H-05b for herald \(queued\)/);
});

test("a warning does not wrongly refuse", async () => {
  const t = setup();
  const fileNoTouches = writeTicket(t.state, "herald", "H-06.md", WORKER_HEADER);
  const r = await runGuild(["ticket", "add", fileNoTouches], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Added Ticket H-06 for herald \(queued\)/);
  assert.match(r.stderr, /no touches: listed, so its files were not checked/);

  const fileWarnSize = writeTicket(
    t.state,
    "herald",
    "H-07.md",
    [
      ...WORKER_HEADER,
      "touches:",
      "  - src/new1.ts",
      "  - src/new2.ts",
      "  - src/a.ts",
      "  - src/another.ts",
      "  - README.md",
      "  - tests/test_foo.py",
    ],
    "## Acceptance criteria\n- [ ] one\n- [ ] two\n- [ ] three\n- [ ] four\n- [ ] five\n- [ ] six\n",
  );
  const rWarn = await runGuild(["ticket", "add", fileWarnSize], { env: t.env });
  assert.equal(rWarn.code, 0, rWarn.stderr);
  assert.match(rWarn.stdout, /Added Ticket H-07 for herald \(queued\)/);
  assert.match(rWarn.stderr, /outside test folders/);
  assert.match(rWarn.stderr, /besides README\.md and test files/);
  assert.match(rWarn.stderr, /acceptance criteria/);
});

test("multiple refusals print one stderr line per refusal", async () => {
  const t = setup();
  const file = writeTicket(
    t.state,
    "herald",
    "H-08.md",
    [
      ...WORKER_HEADER,
      "touches:",
      "  - eslint.config.js",
    ],
    "## Follow the pattern in\n`src/missing.ts`\n",
  );
  const r = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(r.code, 1, r.stderr);
  const refusalLines = r.stderr.split("\n").filter((l) => l.startsWith("guild ticket add: "));
  assert.equal(refusalLines.length, 2, r.stderr);
  assert.match(refusalLines[0], /eslint\.config\.js/);
  assert.match(refusalLines[1], /src\/missing\.ts/);
});

test("a Chief's or Parent Ticket is not checked as a Worker's", async () => {
  const t = setup();
  const parentFile = writeTicket(t.state, "herald", "P1.md", [
    "project: herald",
    "door: two-way",
    "kind: parent",
    "children:",
    "  - H-01",
  ], "## Follow the pattern in\n`src/missing.ts`\n");
  const rParent = await runGuild(["ticket", "add", parentFile], { env: t.env });
  assert.equal(rParent.code, 0, rParent.stderr);
  assert.match(rParent.stdout, /Added Ticket P1 for herald \(held\)/);

  const chiefFile = writeTicket(t.state, "herald", "C1.md", [
    "project: herald",
    "door: two-way",
    "who: chief",
    "touches:",
    "  - eslint.config.js",
  ]);
  const rChief = await runGuild(["ticket", "add", chiefFile], { env: t.env });
  assert.equal(rChief.code, 0, rChief.stderr);
  assert.match(rChief.stdout, /Added Ticket C1 for herald \(held\)/);
});
