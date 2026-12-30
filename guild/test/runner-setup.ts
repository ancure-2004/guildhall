import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { BACKLOG_TOOL_BIN, createFixtureProject, makeDiff, runGuild, runSync, stubAdapterCommand, tempDir, type FixtureProject, type GuildResult } from "./harness.ts";

/** Shared setup for the runner tests: a fixture Project, the Ticket and Worker helpers, and guild today and outcome readers. */
export type Run = {
  state: string;
  projects: string;
  evidence: string;
  diffs: string;
  /** A small copy of the Home's machinery folders: the fingerprint's root (GUILD_MACHINERY_ROOT). */
  machinery: string;
  /** The file the notification recorder appends its "<title>|<body>" lines to. */
  notes: string;
  fixture: FixtureProject;
  env: Record<string, string>;
};

/** A few files in each machinery folder: the fingerprint's test Home (their content does not matter). */
const MACHINERY_FILES = [
  "guild/src/a.ts",
  "roles/builder/builder.md",
  "roles/builder/builder.json",
  "adapters/agy/install.ts",
  "playbooks/feature.md",
  "skills/tdd/SKILL.md",
];

/** A folder holding a `gh` that is the stub (fixtures/stub-gh.ts): it records its calls in $STUB_GH_LOG and fails as $STUB_GH_FAIL says. */
export function stubGhBin(): string {
  const bin = tempDir("guild-gh-bin-");
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec '${process.execPath}' '${join(import.meta.dirname, "fixtures/stub-gh.ts")}' "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  return bin;
}

/** Temp state, Backlog, Projects, Evidence and machinery folders, a notification recorder, a `gh` that fails (no test reaches the real one), and a fixture Project named herald. */
export function setup(): Run {
  const root = tempDir("guild-run-");
  const state = join(root, "state");
  const projects = join(root, "projects");
  const evidence = join(root, "evidence");
  const diffs = join(root, "diffs");
  mkdirSync(projects, { recursive: true });
  mkdirSync(diffs, { recursive: true });
  const fixture = createFixtureProject({ files: { "src/a.ts": "export const a = 1;\n" } });
  fixture.git("update-ref", "refs/remotes/origin/main", "HEAD");
  symlinkSync(fixture.dir, join(projects, "herald"));
  fixture.watchCopies(projects);
  const machinery = join(root, "machinery");
  for (const file of MACHINERY_FILES) {
    mkdirSync(dirname(join(machinery, file)), { recursive: true });
    writeFileSync(join(machinery, file), `${file}\n`);
  }
  const notes = join(root, "notes.txt");
  const notifier = join(root, "notify.sh");
  writeFileSync(notifier, `#!/bin/sh\nprintf '%s|%s\\n' "$1" "$2" >> "$GUILD_NOTES"\n`);
  chmodSync(notifier, 0o755);
  const env = {
    GUILD_STATE: state,
    GUILD_BACKLOG: join(root, "backlog.md"),
    GUILD_PROJECTS_DIR: projects,
    GUILD_EVIDENCE: evidence,
    GUILD_ADAPTER: stubAdapterCommand(),
    GUILD_MACHINERY_ROOT: machinery,
    GUILD_NOTIFY: notifier,
    GUILD_NOTES: notes,
    STUB_DIFF_DIR: diffs,
    PATH: `${stubGhBin()}${delimiter}${process.env.PATH ?? ""}`,
    STUB_GH_FAIL: "all",
  };
  return { state, projects, evidence, diffs, machinery, notes, fixture, env };
}

/** Give the fixture Project a local bare repo as its `origin` (main pushed and fetched), the stand-in for GitHub; returns that repo's folder. */
export function withOrigin(t: Run): string {
  const bare = tempDir("guild-origin-");
  const init = runSync("git", ["init", "-q", "--bare", "-b", "main", bare], { encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  t.fixture.git("remote", "add", "origin", bare);
  t.fixture.git("push", "-q", "origin", "main");
  t.fixture.git("fetch", "-q", "origin");
  return bare;
}

/** A commit made on the remote only (as a merge on GitHub would be): `files` added on top of its main, which the Master's copy has not fetched. Returns the new commit. */
export function commitOnOrigin(t: Run, bare: string, files: Record<string, string>): string {
  const work = join(tempDir("guild-origin-work-"), "w");
  t.fixture.git("clone", "-q", bare, work);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), content);
  }
  t.fixture.git("-C", work, "add", "-A");
  t.fixture.git("-C", work, "commit", "-q", "-m", "merged on the remote");
  t.fixture.git("-C", work, "push", "-q", "origin", "main");
  return t.fixture.git("-C", work, "rev-parse", "HEAD");
}

/** The notifications the Runner sent, each "<title>|<body>", in order. */
export function notified(t: Run): string[] {
  if (!existsSync(t.notes)) return [];
  return readFileSync(t.notes, "utf8").split("\n").filter((l) => l !== "");
}

/** A guild.config.json with one Worker at a time, so Tickets run in Backlog order (GUILD_CONFIG reaches the Runner). */
export function oneAtATime(t: Run): void {
  const file = join(tempDir("guild-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 1 }));
  t.env.GUILD_CONFIG = file;
}

/** A Ticket header's settings: continues (a follow-up of a Ready Ticket), red-on-base (default no), the Seam test commands (default none), door (default two-way) visual (left out by default) and touches (left out by default). */
export type SeamHeader = { redOnBase?: boolean; seamTests?: string[]; door?: "one-way" | "two-way"; visual?: boolean; continues?: string; touches?: string[]; where?: "local" | "cloud" };

/** Default branch name created by `queue()` for a local fixture Ticket. */
export const fixtureBranch = (id: string): string => `feat/add-a-constant-${id.toLowerCase()}`;

/** Queue a Ticket through `guild ticket add`, from a Ticket file in the state folder. */
export async function queue(t: Run, id = "H-02", role = "builder", seams: SeamHeader = {}): Promise<void> {
  const file = join(t.state, "tickets", "herald", `${id}.md`);
  mkdirSync(dirname(file), { recursive: true });
  const header = [
    "---",
    "project: herald",
    `role: ${role}`,
    "playbook: feature",
    "model: gemini-4-hydrogen-low",
    `door: ${seams.door ?? "two-way"}`,
    `red-on-base: ${seams.redOnBase ? "yes" : "no"}`,
  ];
  if (seams.visual !== undefined) header.push(`visual: ${seams.visual ? "yes" : "no"}`);
  if (seams.continues !== undefined) header.push(`continues: ${seams.continues}`);
  if (seams.where !== undefined) header.push(`where: ${seams.where}`);
  if (seams.touches?.length) header.push("touches:", ...seams.touches.map((c) => `  - ${c}`));
  if (seams.seamTests?.length) header.push("seam-tests:", ...seams.seamTests.map((c) => `  - ${c}`));
  writeFileSync(file, [...header, "---", `# ${id}: Add a constant ${id}`, "free text", ""].join("\n"));
  const add = await runGuild(["ticket", "add", file], { env: t.env });
  assert.equal(add.code, 0, add.stderr);
}

/** Give the stub Adapter a diff for one Ticket: what the Worker "changes". */
export function workerChanges(t: Run, files: Record<string, string>, id = "H-02"): void {
  writeFileSync(join(t.diffs, `${id}.diff`), makeDiff(t.fixture, files));
}

export const passingChange = { "src/new.ts": "export const n = 2;\n" };

export function runner(t: Run, args: string[] = []) {
  return runGuild(["run", ...args], { env: t.env });
}

/** A guild.config.json with turns warn 3 and stop 5 (and `attempts` Attempts when given), for the Runner and the Worker's hooks (GUILD_CONFIG reaches both). */
export function smallBudget(env: Record<string, string>, attempts?: number): void {
  const file = join(tempDir("guild-turn-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ ...(attempts === undefined ? {} : { attempts }), turns: { warn: 3, stop: 5 } }));
  env.GUILD_CONFIG = file;
}

/** A guild run's result, or undefined when it has not ended within `ms`, so a hung run fails its test instead of the suite. */
export function endedWithin(result: Promise<GuildResult>, ms: number): Promise<GuildResult | undefined> {
  return Promise.race([
    result,
    new Promise<undefined>((done) => setTimeout(() => done(undefined), ms).unref()),
  ]);
}

/** guild today's output, and the section of one Project. */
export async function today(env: Record<string, string>, project: string): Promise<{ all: string; section: string }> {
  const r = await runGuild(["today"], { env });
  assert.equal(r.code, 0, r.stderr);
  const section = r.stdout.split(/^(?=\S)/m).find((s) => s.startsWith(`${project}\n`)) ?? "";
  return { all: r.stdout, section };
}

export function outcomes(t: Run): Array<Record<string, unknown>> {
  const file = join(t.state, "outcomes.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}


/** Run tasks-axi on a Backlog file directly, to plant a state guild itself would not leave (start). */
export function tasksAxi(file: string, ...args: string[]): void {
  const r = runSync(BACKLOG_TOOL_BIN, [...args, "--file", file], {
    encoding: "utf8",
    env: { ...process.env, HOME: tempDir("ta-home-") },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
}

/** Give the stub Adapter a final message for one Ticket (its FOUND section), for one Attempt or every Attempt. */
export function finalMessage(t: Run, text: string, id = "H-02", attempt?: number): void {
  const name = attempt === undefined ? `${id}.final.md` : `${id}.attempt-${attempt}.final.md`;
  writeFileSync(join(t.diffs, name), text);
}

/** A `sleep` duration no other process uses, so a test can find that one sleeper from outside the Box (its pids are the Box's own, not the host's). */
export function uniqueSleep(seconds: number): string {
  return `${seconds}.${Math.floor(100000 + Math.random() * 899999)}`;
}

/** Whether a `sleep <duration>` process is running on the host. */
export function sleeperAlive(duration: string): boolean {
  return runSync("pgrep", ["-f", `sleep ${duration}`]).status === 0;
}

/** Kill any `sleep <duration>` process on the host, so a failing test leaves nothing behind. */
export function killSleeper(duration: string): void {
  runSync("pkill", ["-f", `sleep ${duration}`]);
}

/** The Project's ./verify first writes verify.started to the Attempt's Evidence folder, then sleeps for the returned unique duration (sleeperAlive); committed to main, so the worktrees have it. */
export function sleepyVerifier(t: Run, seconds: number): string {
  const duration = uniqueSleep(seconds);
  t.fixture.write("verify", `#!/bin/sh\ntouch "$VERIFY_EVIDENCE_DIR/verify.started"\nsleep ${duration}\n`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "sleepy verifier");
  return duration;
}

/** The Verifier queue's lock file in a test's state folder. */
export const lockFile = (t: Run): string => join(t.state, "verifier-queue.json");

/** Plant a Verifier queue lock, as a Runner (or a crashed one) would have left it. */
export function plantLock(t: Run, lock: { pid: number; ticket: string; since: string }): void {
  mkdirSync(t.state, { recursive: true });
  writeFileSync(lockFile(t), JSON.stringify(lock) + "\n");
}

/** Kill the process group (else the process) whose pid a test recorded in a file, so a failing test leaves nothing behind. */
export function killRecorded(pidFile: string): void {
  if (!existsSync(pidFile)) return;
  const pid = Number(readFileSync(pidFile, "utf8"));
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, "SIGKILL");
    } catch {
      continue;
    }
  }
}

/** A stub Cloud Adapter (C4.5): pushes one new file on guild/<ticket> of `$STUB_ORIGIN` (on top of what is there), writes cloud-done.json with the commit, and logs "<attempt> <gate report or none> <sha>" to `$STUB_CLOUD_LOG`. */
export const PUSHING_CLOUD_ADAPTER = `#!/bin/sh
set -e
w=$(mktemp -d)
trap 'cd / 2>/dev/null || true; rm -rf "$w" 2>/dev/null || true' EXIT
git clone -q "$STUB_ORIGIN" "$w/r"
cd "$w/r"
git checkout -q -B "guild/$GUILD_TICKET" "origin/guild/$GUILD_TICKET" 2>/dev/null || git checkout -q -B "guild/$GUILD_TICKET"
mkdir -p src
printf 'export const cloud%s = 1;\\n' "$GUILD_ATTEMPT" > "src/cloud$GUILD_ATTEMPT.ts"
git add .
git -c gc.auto=0 -c user.name=cloud -c user.email=cloud@example.com commit -qm "cloud attempt $GUILD_ATTEMPT"
git push -q origin "HEAD:refs/heads/guild/$GUILD_TICKET"
sha=$(git rev-parse HEAD)
printf '{"branch":"guild/%s","commit":"%s"}\\n' "$GUILD_TICKET" "$sha" > "$GUILD_RECORDS/cloud-done.json"
echo "$GUILD_ATTEMPT \${GUILD_GATE_REPORT:-none} $sha" >> "$STUB_CLOUD_LOG"
`;

/** Make `script` the Run's Cloud Adapter, pushing to the bare repo `bare`; returns the path of the log PUSHING_CLOUD_ADAPTER writes. */
export function withCloudAdapter(t: Run, bare: string, script = PUSHING_CLOUD_ADAPTER): string {
  const dir = tempDir("guild-cloud-adapter-");
  writeFileSync(join(dir, "adapter.sh"), script);
  chmodSync(join(dir, "adapter.sh"), 0o755);
  t.env.GUILD_CLOUD_ADAPTER = join(dir, "adapter.sh");
  t.env.STUB_ORIGIN = bare;
  t.env.STUB_CLOUD_LOG = join(dir, "cloud.log");
  withCloudProject(t);
  return t.env.STUB_CLOUD_LOG;
}

/** Name the Antigravity remote project the fixture Project's Cloud Workers open (state/projects/herald.json `cloudProject`, C4 follow-up). */
export function withCloudProject(t: Run, name = "herald-remote"): void {
  mkdirSync(join(t.state, "projects"), { recursive: true });
  writeFileSync(join(t.state, "projects", "herald.json"), JSON.stringify({ cloudProject: name }) + "\n");
}
