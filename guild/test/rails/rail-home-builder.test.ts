/**
 * The home-builder Role (day-4 ticket 19): a Worker that builds the Home in a copy of
 * Guildhall under projects/. The guarded parts stay out of its reach, even in the copy,
 * and the Home-wide denies bite only the real Home folder, never a copy.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import { test, HOME_ROOT, runGuild } from "../harness.ts";

type Decision = { decision?: string; reason?: string };

const projectsDir = join(HOME_ROOT, "projects");
mkdirSync(projectsDir, { recursive: true });
/** A Guildhall-shaped copy, as the Runner makes one: a folder under the Home's projects/. */
const copy = mkdtempSync(join(projectsDir, "guildhall--rail-test-"));
after(() => rmSync(copy, { recursive: true, force: true }));

async function edit(file: string, projectDir: string): Promise<Decision> {
  const payload = { conversationId: "c", hookEventName: "PreToolUse", cwd: projectDir, toolCall: { id: "1", name: "write_to_file", args: { TargetFile: file, CodeContent: "x" } } };
  const r = await runGuild(["hook", "pre-tool-use"], {
    cwd: projectDir,
    input: JSON.stringify(payload),
    env: { GUILD_ROLE: "home-builder", GUILD_TICKET: "T-1", GUILD_PROJECT_DIR: projectDir },
  });
  assert.equal(r.code, 0, r.stderr);
  return JSON.parse(r.stdout.trim()) as Decision;
}

const GUARDED: Array<[string, RegExp]> = [
  ["roles/builder/builder.json", /Roles are/],
  ["playbooks/feature.md", /Playbooks are/],
  ["eslint.config.js", /lint/],
  [".githooks/pre-commit", /commit hooks/],
  ["checks/size-caps.test.ts", /Check/],
  ["docs/adr/0009-x.md", /ADRs/],
  ["guild.config.json", /settings|config/],
  ["AGENTS.md", /Chief/],
  ["CLAUDE.md", /Chief/],
  ["verify", /Verifier/],
  ["setup", /setup/],
  ["scripts/test-shards.sh", /test runner/],
  ["package.json", /hooks|dependenc/],
  ["package-lock.json", /hooks|dependenc/],
  ["tsconfig.json", /type config/],
  ["guild/tsconfig.test.json", /type config/],
  ["guild/eslint.config.mjs", /lint config/],
  [".eslintrc.json", /lint config/],
  [".gitignore", /ignore rules/],
  ["guild/test/.gitignore", /ignore rules/],
  ["node_modules/typescript7/bin/tsc", /installed tools/],
  ["standards/base.md", /Reviewer's standards/],
  ["CODING_STANDARDS.md", /Reviewer's standards/],
  ["guild/src/hook/allowed-files.ts", /safety code/],
  ["guild/src/roles.ts", /safety code/],
  ["guild/src/sandbox.ts", /safety code/],
  ["guild/src/git-safe.ts", /safety code/],
  ["guild/src/gate/gate.ts", /safety code/],
  ["guild/src/gate/seams.ts", /safety code/],
  ["guild/src/gate/run.ts", /safety code/],
  ["guild/src/fingerprint.ts", /safety code/],
  ["guild/src/private-words.ts", /safety code/],
  ["guild/src/copy-changes.ts", /safety code/],
  ["guild/src/regular-file.ts", /safety code/],
  ["guild/src/delivery/scan.ts", /safety code/],
  ["guild/test/harness.ts", /test harness/],
  ["guild/test/processes.ts", /test harness/],
  ["guild/test/fixtures/stub-gh.ts", /test harness/],
  ["adapters/agy/worker.ts", /safety code/],
  ["adapters/agy/FACTS.md", /agy facts/],
];

test("the home-builder Role is denied every guarded path in a copy, each with its one-line reason", async () => {
  for (const [file, reason] of GUARDED) {
    const d = await edit(join(copy, file), copy);
    assert.equal(d.decision, "deny", `${file}: ${JSON.stringify(d)}`);
    assert.match(d.reason ?? "", reason, file);
    assert.ok(!(d.reason ?? "").includes("\n"), "one line");
  }
});

test("the home-builder Role may edit ordinary Home files in a copy", async () => {
  for (const file of ["guild/src/x.ts", "guild/test/x.test.ts", "docs/tickets/day-4/issues/x.md", "adapters/agy/x.ts", "guild/README.md"]) {
    assert.equal((await edit(join(copy, file), copy)).decision, "allow", file);
  }
});

test("the Home-wide denies bite the real Home but not a copy under projects/", async () => {
  assert.equal((await edit(join(copy, "guild/src/x.ts"), copy)).decision, "allow");
  const real = await edit(join(HOME_ROOT, "guild/src/x.ts"), HOME_ROOT);
  assert.equal(real.decision, "deny");
  assert.match(real.reason ?? "", /Home's machinery/);
});
