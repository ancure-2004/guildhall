/**
 * The real agy Adapter (day-3 ticket 11, part A): adapters/agy/worker.ts runs agy inside bwrap with a throwaway
 * agy state folder. A fake `agy` and a fake `bwrap` record their argv and env, so the launch is checked without
 * the real agy (no quota) and without touching the real ~/.gemini: every HOME here is a temp folder.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "./harness.ts";
import { queue, setup } from "./runner-setup.ts";
import { agyArgs, bindAt, bwrapArgs, binds, envOf, fakeProgram, fixture, FAKE_AGY_BODY, FAKE_BWRAP_BODY, PROMPT_TAIL, runWorker } from "./agy-worker-fixture.ts";

test("the bwrap call binds the worktree, the git common dir, the state folder and a throwaway ~/.gemini, then runs agy with the proved arguments", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const b = binds(f);
  const copy = join(f.attemptDir, "gemini");
  assert.ok(b.some(([src, dst]) => src === copy && dst === join(f.home, ".gemini")), `the copy is bound at ~/.gemini: ${JSON.stringify(b)}`);
  assert.ok(b.some(([src, dst]) => src === f.worktree && dst === f.worktree), "the worktree is bound at its own path");
  assert.ok(b.some(([src, dst]) => src === f.state && dst === f.state), "GUILD_STATE is bound at its own path");
  assert.ok(bindAt(bwrapArgs(f), "--ro-bind", f.common, f.common) >= 0, "the common dir is bound read-only, with only what a commit needs writable again");
  const args = bwrapArgs(f);
  assert.deepEqual(args.slice(0, 9), ["--unshare-pid", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs"], "the PID namespace and the read-only root come first");
  assert.equal(args[9], "/tmp");
  assert.deepEqual(args.slice(args.indexOf("--chdir"), args.indexOf("--chdir") + 2), ["--chdir", f.worktree]);
  assert.ok(args.includes("--die-with-parent"));
  const prompt = agyArgs(f).at(-1) ?? "";
  assert.deepEqual(agyArgs(f).slice(0, -1), ["agy", "--new-project", "--agent", "builder", "--model", "gemini-3.8-flash-low", "--dangerously-skip-permissions", "-p"]);
  assert.ok(prompt.includes(PROMPT_TAIL), prompt);
});

test("each GUILD_* badge reaches the fake agy, and so do the paths its hooks read", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const env = envOf(f, "agy");
  assert.equal(env.GUILD_ROLE, "builder");
  assert.equal(env.GUILD_TICKET, "H-02");
  assert.equal(env.GUILD_BASE, "abc123");
  assert.equal(env.GUILD_PROJECT_DIR, f.worktree);
  assert.equal(env.GUILD_TICKET_FILE, f.ticketFile);
  assert.equal(env.GUILD_MODEL, "gemini-3.8-flash-low");
  assert.equal(env.GUILD_PLAYBOOK, "feature");
  assert.equal(env.GUILD_STATE, f.state);
  assert.equal(env.GUILD_ATTEMPT, "1");
  assert.equal(env.GUILD_CONFIG, f.env.GUILD_CONFIG);
  assert.equal(env.GUILD_GATE_REPORT, undefined, "Attempt 1 has no Gate report");
});

test("Attempt 2's prompt names the Gate report, and Attempt 1's does not", () => {
  const first = fixture(1);
  assert.equal(runWorker(first).status, 0);
  assert.doesNotMatch(agyArgs(first).at(-1) ?? "", /This is Attempt/);

  const report = join(tempDir("gate-report-"), "gate-report.md");
  writeFileSync(report, "# Gate report\n");
  const second = fixture(2, { GUILD_ATTEMPT: "2", GUILD_GATE_REPORT: report });
  const r = runWorker(second);
  assert.equal(r.status, 0, r.stderr);
  const prompt = agyArgs(second).at(-1) ?? "";
  assert.match(prompt, /This is Attempt 2\. The Gate refused the last Attempt; read its Gate report first: /);
  assert.ok(prompt.includes(report), prompt);
  assert.equal(envOf(second, "agy").GUILD_GATE_REPORT, report);
});

test("the throwaway copy is deleted afterwards, and the real ~/.gemini is untouched", () => {
  const f = fixture();
  const before = readFileSync(join(f.home, ".gemini/config/projects/keep.json"), "utf8");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(f.attemptDir, "gemini")), false, "the copy is removed");
  assert.equal(readFileSync(join(f.home, ".gemini/config/projects/keep.json"), "utf8"), before);
  assert.deepEqual(readFileSync(join(f.home, ".gemini/antigravity-cli/conversations.db"), "utf8"), "old conversations stay out\n");
});

test("the copy holds only config, bin, settings.json and installation_id while agy runs", () => {
  const f = fixture();
  const seen = join(f.record, "copy-listing.txt");
  fakeProgram(f.bin, "agy", `cd "$FAKE_GEMINI_SRC" && find . -type f | sort > "${seen}"\necho done`);
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const listing = readFileSync(seen, "utf8").trim().split("\n").sort();
  assert.deepEqual(listing, [
    "./antigravity-cli/bin/helper",
    "./antigravity-cli/installation_id",
    "./antigravity-cli/settings.json",
    "./config/projects/keep.json",
  ]);
});

test("worker.ts exits with agy's exit code and streams agy's output", () => {
  const f = fixture(1, { FAKE_AGY_EXIT: "7" });
  const r = runWorker(f);
  assert.equal(r.status, 7, r.stderr);
  assert.match(r.stdout, /fake agy output/);
});

test("without agy on PATH, worker.ts says so in one line and exits non-zero", () => {
  const f = fixture();
  const empty = join(f.root, "empty-bin");
  mkdirSync(empty);
  const r = runWorker(f, { ...f.env, PATH: empty });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /agy is not installed/);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "nothing runs without agy");
});

test("without bwrap, worker.ts says so in one line and exits non-zero", () => {
  const f = fixture();
  const r = runWorker(f, { ...f.env, GUILD_BWRAP: "", PATH: join(f.root, "no-such-dir") });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /bwrap is not installed/);
  assert.equal(existsSync(join(f.record, "agy.args")), false, "agy does not run without bwrap");
});

test("guild run with GUILD_ADAPTER unset starts the real Adapter, so the Ticket's worker.log holds the fake agy's output", async () => {
  const bin = tempDir("fake-path-");
  fakeProgram(bin, "agy", FAKE_AGY_BODY);
  fakeProgram(bin, "bwrap", FAKE_BWRAP_BODY);
  const record = tempDir("record-");
  const t = setup();
  delete t.env.GUILD_ADAPTER;
  t.env.PATH = `${bin}:${process.env.PATH ?? ""}`;
  t.env.FAKE_RECORD_DIR = record;
  await queue(t);
  const r = await runGuild(["run"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  const log = readFileSync(join(t.state, "runs", "H-02", "attempt-1", "worker.log"), "utf8");
  assert.match(log, /fake agy output/);
  assert.equal(existsSync(join(record, "agy.args")), true, "the fake agy was started");
});

test("the box binds the git common dir read-only, then only objects, refs, logs and the checkout's own worktree entry writable, and the entry's config.worktree, gitdir and commondir read-only", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  const common = bindAt(args, "--ro-bind", f.common, f.common);
  assert.ok(common >= 0, "the common dir is read-only");
  const entry = join(f.common, "worktrees", "herald--H-02");
  for (const path of [join(f.common, "objects"), join(f.common, "refs"), join(f.common, "logs"), entry]) {
    assert.ok(bindAt(args, "--bind", path, path) > common, `${path} is writable again after the read-only common dir`);
  }
  for (const name of ["config.worktree", "gitdir", "commondir"]) {
    const path = join(entry, name);
    assert.ok(bindAt(args, "--ro-bind", path, path) > bindAt(args, "--bind", entry, entry), `${name} is read-only after the entry`);
  }
  assert.equal(bindAt(args, "--bind", f.common, f.common), -1, "the common dir itself is never writable");
  assert.ok(existsSync(join(entry, "config.worktree")), "an empty config.worktree was made, so a Worker cannot create one");
});

test("a Worker whose .git does not lead back to the Project's git folder is refused in one line, and nothing starts", () => {
  const f = fixture();
  mkdirSync(join(f.worktree, "x"));
  writeFileSync(join(f.worktree, ".git"), `gitdir: ${join(f.worktree, "x")}\n`);
  const r = runWorker(f);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /\.git points at .*outside the Project's worktrees folder/);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "bwrap never started");
});

test("a Worker without GUILD_GIT_DIR is refused in one line", () => {
  const f = fixture();
  const env = { ...f.env };
  delete env.GUILD_GIT_DIR;
  const r = runWorker(f, env);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /GUILD_GIT_DIR is not set/);
});

test("the Worker's box hides other agents' state, browser profiles, keyrings and shell histories, and not the harness login folder", () => {
  const f = fixture();
  const dirs = [".claude", ".copilot", ".pi", ".codex", ".cursor", ".mozilla", ".config/google-chrome", ".config/chromium", ".config/BraveSoftware", ".local/share/keyrings", ".gnupg"];
  const files = [".claude.json", ".bash_history", ".zsh_history", ".python_history", ".node_repl_history", ".lesshst", ".wget-hsts"];
  for (const dir of dirs) mkdirSync(join(f.home, dir), { recursive: true });
  for (const file of files) writeFileSync(join(f.home, file), "private\n");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  for (const dir of dirs) assert.ok(args.some((a, i) => a === "--tmpfs" && args[i + 1] === join(f.home, dir)), `${dir} is hidden`);
  for (const file of files) assert.ok(bindAt(args, "--ro-bind", "/dev/null", join(f.home, file)) >= 0, `${file} is hidden`);
});

test("the agy Worker's environment drops tokens and the ssh agent socket, and keeps PATH and HOME", () => {
  const f = fixture(1, { GITHUB_TOKEN: "ghp_secret", SSH_AUTH_SOCK: "/tmp/agent.sock" });
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  for (const name of ["agy", "bwrap"]) {
    const env = envOf(f, name);
    assert.equal(env.GITHUB_TOKEN, undefined, `${name} gets no GITHUB_TOKEN`);
    assert.equal(env.SSH_AUTH_SOCK, undefined, `${name} gets no SSH_AUTH_SOCK`);
    assert.equal(env.HOME, f.home, `${name} keeps HOME`);
    assert.ok(env.PATH?.includes(f.bin), `${name} keeps PATH`);
  }
});

test("the box hides the private paths: ~/.ssh and ~/.netrc, and the Home's state, projects and ABOUT_ME.md, before its writable binds", () => {
  const f = fixture();
  mkdirSync(join(f.home, ".ssh"), { recursive: true });
  writeFileSync(join(f.home, ".netrc"), "machine x password y\n");
  writeFileSync(join(f.root, "ABOUT_ME.md"), "private\n");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  const ssh = args.findIndex((a, i) => a === "--tmpfs" && args[i + 1] === join(f.home, ".ssh"));
  const netrc = bindAt(args, "--ro-bind", "/dev/null", join(f.home, ".netrc"));
  const state = args.findIndex((a, i) => a === "--tmpfs" && args[i + 1] === join(f.root, "state"));
  const projects = args.findIndex((a, i) => a === "--tmpfs" && args[i + 1] === join(f.root, "projects"));
  const about = bindAt(args, "--ro-bind", "/dev/null", join(f.root, "ABOUT_ME.md"));
  const base = args.indexOf("/tmp");
  const worktree = bindAt(args, "--bind", f.worktree, f.worktree);
  for (const [name, at] of Object.entries({ ssh, netrc, state, projects, about })) {
    assert.ok(at > base && at < worktree, `${name} is masked after the base and before the worktree bind`);
  }
});

test("the Worker's box hides package-manager credentials but keeps agy's login folder, which the Gate's boxes hide", () => {
  const f = fixture();
  mkdirSync(join(f.home, ".config", "antigravity"), { recursive: true });
  mkdirSync(join(f.home, ".config", "gcloud"), { recursive: true });
  writeFileSync(join(f.home, ".npmrc"), "//registry/:_authToken=x\n");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  const hidden = (path: string) => args.some((a, i) => a === "--tmpfs" && args[i + 1] === path);
  assert.equal(hidden(join(f.home, ".config", "antigravity")), false, "agy's login folder stays visible to the Worker");
  assert.ok(hidden(join(f.home, ".config", "gcloud")), "cloud SDK config is hidden");
  assert.ok(bindAt(args, "--ro-bind", "/dev/null", join(f.home, ".npmrc")) >= 0, "~/.npmrc is hidden");
});

test("the Ticket file and the Gate report are read-only in the box, after the writable binds", () => {
  const f = fixture();
  const report = join(f.attemptDir, "gate-report.md");
  writeFileSync(report, "# Gate report\n");
  const r = runWorker(f, { ...f.env, GUILD_GATE_REPORT: report });
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  const worktree = bindAt(args, "--bind", f.worktree, f.worktree);
  assert.ok(bindAt(args, "--ro-bind", f.ticketFile, f.ticketFile) > worktree, "the Ticket file is read-only");
  assert.ok(bindAt(args, "--ro-bind", report, report) > worktree, "the Gate report is read-only");
});

test("the copy of ~/.gemini goes under GUILD_RECORDS, not beside GUILD_STATE", () => {
  const f = fixture();
  const records = join(f.root, "elsewhere");
  mkdirSync(records, { recursive: true });
  const r = runWorker(f, { ...f.env, GUILD_RECORDS: records });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(binds(f).some(([src, dst]) => src === join(records, "gemini") && dst === join(f.home, ".gemini")));
});

test("without GUILD_RECORDS the Worker refuses in one line and starts nothing", () => {
  const f = fixture();
  const env = { ...f.env };
  delete env.GUILD_RECORDS;
  const r = runWorker(f, env);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /GUILD_RECORDS is not set/);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "nothing runs");
});

test("with an empty HOME the Worker refuses in one line and starts nothing", () => {
  const f = fixture();
  const r = runWorker(f, { ...f.env, HOME: "" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /HOME is not set/);
  assert.equal(existsSync(join(f.record, "bwrap.args")), false, "nothing runs");
});
