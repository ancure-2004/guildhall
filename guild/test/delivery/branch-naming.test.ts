/**
 * Seam test for step0-runner-baseline.7 (#191):
 * Verifies industry-standard branch names (`feat/`, `fix/`, `docs/`, `refactor/`)
 * derived from Ticket `kind`, `playbook`, and sanitized title, while keeping
 * backward compatibility with legacy `guild/<ticket-id>` branches.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { prCreates, remoteBranches, withDelivery } from "../delivery-setup.ts";
import { passingChange, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

async function addStyledTicket(t: Run, id: string, kind: string, playbook: string, title: string, extra: string[] = []): Promise<void> {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    [
      "---",
      "project: herald",
      "role: builder",
      `playbook: ${playbook}`,
      `kind: ${kind}`,
      "model: gemini-4-hydrogen-low",
      "door: two-way",
      "red-on-base: no",
      ...extra,
      "---",
      `# ${id}: ${title}`,
      "free text",
      "",
    ].join("\n"),
  );
  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
}

test("maps Ticket kind/playbook and title to clean feat/, fix/, docs/, refactor/ branches", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);

  await addStyledTicket(t, "H-11", "build", "feature", "Add User Billing Page!");
  await addStyledTicket(t, "H-12", "build", "bug-fix", "Fix ../crash @ login & retry");
  await addStyledTicket(t, "H-13", "docs", "feature", "Update API Docs");
  await addStyledTicket(t, "H-14", "refactor", "feature", "Split Big Module");

  for (const id of ["H-11", "H-12", "H-13", "H-14"]) {
    workerChanges(t, { ...passingChange, [`src/${id.toLowerCase()}.ts`]: `export const v = "${id}";\n` }, id);
  }

  const run = await runner(t);
  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(remoteBranches(t, bare), [
    "docs/update-api-docs",
    "feat/add-user-billing-page",
    "fix/fix-crash-login-retry",
    "main",
    "refactor/split-big-module",
  ]);
  const heads = prCreates(log).map((c) => {
    const i = c.argv.indexOf("--head");
    return i >= 0 ? c.argv[i + 1] : "";
  });
  assert.deepEqual(heads.sort(), [
    "docs/update-api-docs",
    "feat/add-user-billing-page",
    "fix/fix-crash-login-retry",
    "refactor/split-big-module",
  ]);
});
