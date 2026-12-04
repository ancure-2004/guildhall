/**
 * Per-Project `tickets: github | local` in `cards/<project>.md`, through `guild ticket add`:
 * - `tickets: local` queues the Ticket with 0 `gh` calls even when the Master's copy has an `origin`
 * - `tickets: local` refuses `where: cloud` with exit 1, naming `tickets: github`
 * - `tickets: github` (or omitted) creates the GitHub Issue as before
 * - invalid `tickets:` values are refused
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runGuild, test } from "../harness.ts";
import { privateWords, type GhCall } from "../delivery-setup.ts";
import { setup, withOrigin, type Run } from "../runner-setup.ts";

function writeCard(t: Run, project: string, content: string): string {
  const cardsDir = join(t.state, "..", "cards");
  mkdirSync(cardsDir, { recursive: true });
  t.env.GUILD_CARDS_DIR = cardsDir;
  const cardPath = join(cardsDir, `${project}.md`);
  writeFileSync(cardPath, content);
  return cardPath;
}

function ticketFile(t: Run, id: string, extraHeader: string[] = []): string {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  const header = [
    "---",
    "project: herald",
    "role: builder",
    "playbook: feature",
    "model: gemini-4-hydrogen-low",
    "door: two-way",
    "red-on-base: no",
    ...extraHeader,
    "---",
  ];
  writeFileSync(file, [...header, `# ${id}: Add a constant`, "", "## What to build", "A constant.", "", "## Out of scope", "Anything else.", ""].join("\n"));
  return file;
}

function withGh(t: Run): string {
  const log = join(t.state, "..", "gh-issue.jsonl");
  delete t.env.STUB_GH_FAIL;
  t.env.STUB_GH_LOG = log;
  return log;
}

function issueCreates(log: string): GhCall[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as GhCall)
    .filter((c) => c.argv[0] === "issue" && c.argv[1] === "create");
}

test("tickets: local queues a local Ticket with 0 gh calls even when origin is set", async () => {
  const t = setup();
  withOrigin(t);
  const log = withGh(t);
  privateWords(t, "zzz-no-such-word");
  writeCard(t, "herald", "# herald\n\ntickets: local\n");
  const file = ticketFile(t, "H-02");

  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  assert.doesNotMatch(add.stdout, /Issue #/);
  assert.equal(issueCreates(log).length, 0);
});

test("tickets: local refuses a where: cloud Ticket with exit 1 naming tickets: github", async () => {
  const t = setup();
  withOrigin(t);
  const log = withGh(t);
  privateWords(t, "zzz-no-such-word");
  writeCard(t, "herald", "# herald\n\ntickets: local\n");
  const file = ticketFile(t, "H-03", ["where: cloud"]);

  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 1);
  assert.match(add.stderr, /tickets: github/);
  assert.equal(issueCreates(log).length, 0);
});

test("tickets: github creates a GitHub Issue as before", async () => {
  const t = setup();
  withOrigin(t);
  const log = withGh(t);
  privateWords(t, "zzz-no-such-word");
  writeCard(t, "herald", "# herald\n\ntickets: github\n");
  const file = ticketFile(t, "H-04");

  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
  assert.match(add.stdout, /Issue #7/);
  assert.equal(issueCreates(log).length, 1);
});

test("invalid tickets: value in cards/<project>.md is refused", async () => {
  const t = setup();
  withOrigin(t);
  writeCard(t, "herald", "# herald\n\ntickets: gitlab\n");
  const file = ticketFile(t, "H-05");

  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 1);
  assert.match(add.stderr, /tickets:/);
});
