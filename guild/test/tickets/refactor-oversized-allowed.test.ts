import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, runGuild } from "../harness.ts";
import { setup } from "../runner-setup.ts";

const WORKER_HEADER = [
  "project: herald",
  "role: builder",
  "playbook: bug-fix",
  "model: gemini-4-hydrogen-low",
  "door: two-way",
  "red-on-base: no",
];

function writeTicket(state: string, project: string, name: string, header: string[]): string {
  const path = join(state, "tickets", project, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `---\n${header.join("\n")}\n---\n# ${name.replace(/\.md$/, "")}: Title\n`);
  return path;
}

function addOversizedFile(dir: string, git: (...args: string[]) => void, relPath: string, lineCount: number): void {
  const full = join(dir, relPath);
  mkdirSync(dirname(full), { recursive: true });
  const content = Array.from({ length: lineCount }, (_, i) => `export const line${i} = ${i};`).join("\n") + "\n";
  writeFileSync(full, content);
  git("add", relPath);
  git("commit", "-m", `add ${relPath}`);
  git("update-ref", "refs/remotes/origin/main", "HEAD");
}

test("kind: refactor is allowed to touch an oversized (>420-line) file; kind: build is still refused", async () => {
  const t = setup();
  addOversizedFile(t.fixture.dir, (...args) => t.fixture.git(...args), "src/big.ts", 430);

  const refactorTicket = writeTicket(t.state, "herald", "H-01.md", [
    ...WORKER_HEADER,
    "kind: refactor",
    "touches:",
    "  - src/big.ts",
  ]);
  const rRefactor = await runGuild(["ticket", "add", refactorTicket], { env: t.env });
  assert.equal(rRefactor.code, 0, rRefactor.stderr);
  assert.match(rRefactor.stdout, /Added Ticket H-01 for herald \(queued\)/);

  const buildTicket = writeTicket(t.state, "herald", "H-02.md", [
    ...WORKER_HEADER,
    "kind: build",
    "touches:",
    "  - src/big.ts",
  ]);
  const rBuild = await runGuild(["ticket", "add", buildTicket], { env: t.env });
  assert.equal(rBuild.code, 1, rBuild.stderr);
  assert.match(rBuild.stderr, /430 lines/);
});
