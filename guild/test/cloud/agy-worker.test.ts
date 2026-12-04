/**
 * The real agy Adapter (day-3 ticket 11, part A): adapters/agy/worker.ts runs agy inside bwrap with a throwaway
 * agy state folder. A fake `agy` and a fake `bwrap` record their argv and env, so the launch is checked without
 * the real agy (no quota) and without touching the real ~/.gemini: every HOME here is a temp folder.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, runGuild, tempDir } from "../harness.ts";
import { queue, setup } from "../runner-setup.ts";
import { agyArgs, bindAt, bwrapArgs, binds, envOf, fakeProgram, fixture, FAKE_AGY_BODY, FAKE_BWRAP_BODY, PROMPT_TAIL, runWorker } from "../agy-worker-fixture.ts";

test("the bwrap call binds the Ticket's copy, the state folder and a throwaway ~/.gemini, then runs agy with the proved arguments", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const b = binds(f);
  const copy = join(f.attemptDir, "gemini");
  assert.ok(b.some(([src, dst]) => src === copy && dst === join(f.home, ".gemini")), `the copy is bound at ~/.gemini: ${JSON.stringify(b)}`);
  assert.ok(b.some(([src, dst]) => src === f.copy && dst === f.copy), "the Ticket's copy is bound at its own path");
  assert.ok(b.some(([src, dst]) => src === f.state && dst === f.state), "GUILD_STATE is bound at its own path");
  assert.equal(b.some(([src]) => src === f.project.dir || src.startsWith(`${f.project.dir}/`)), false, "nothing of the Master's copy is bound");
  const args = bwrapArgs(f);
  assert.deepEqual(args.slice(0, 9), ["--unshare-pid", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs"], "the PID namespace and the read-only root come first");
  assert.equal(args[9], "/tmp");
  assert.deepEqual(args.slice(args.indexOf("--chdir"), args.indexOf("--chdir") + 2), ["--chdir", f.copy]);
  assert.ok(args.includes("--die-with-parent"));
  const prompt = agyArgs(f).at(-1) ?? "";
  assert.deepEqual(agyArgs(f).slice(0, -1), ["agy", "--new-project", "--agent", "builder", "--model", "gemini-4-hydrogen-low", "--dangerously-skip-permissions", "-p"]);
  assert.ok(prompt.includes(PROMPT_TAIL), prompt);
  assert.ok(prompt.includes("# Playbook: feature"), "inlines the Home Playbook in the prompt");
});

test("each GUILD_* badge reaches the fake agy, and so do the paths its hooks read", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const env = envOf(f, "agy");
  assert.equal(env.GUILD_ROLE, "builder");
  assert.equal(env.GUILD_TICKET, "H-02");
  assert.equal(env.GUILD_BASE, "abc123");
  assert.equal(env.GUILD_PROJECT_DIR, f.copy);
  assert.equal(env.GUILD_TICKET_FILE, f.ticketFile);
  assert.equal(env.GUILD_MODEL, "gemini-4-hydrogen-low");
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

test("the copy holds only config, bin, settings.json, installation_id and jetski_state.pbtxt (the welcome already done, FACTS [PR]) while agy runs, and strips non-guildhall skills and plugins", () => {
  const f = fixture();
  const configDir = join(f.home, ".gemini/config");
  writeFileSync(join(configDir, "skills.json"), JSON.stringify({ entries: [{ path: "/global/skills" }] }) + "\n");
  mkdirSync(join(configDir, "skills/extra-skill"), { recursive: true });
  writeFileSync(join(configDir, "skills/extra-skill/SKILL.md"), "# extra\n");
  mkdirSync(join(configDir, "plugins/guildhall"), { recursive: true });
  writeFileSync(join(configDir, "plugins/guildhall/plugin.json"), '{"name":"guildhall"}\n');
  mkdirSync(join(configDir, "plugins/other-plugin"), { recursive: true });
  writeFileSync(join(configDir, "plugins/other-plugin/plugin.json"), '{"name":"other"}\n');

  const seen = join(f.record, "copy-listing.txt");
  const skillsCopy = join(f.record, "copy-skills.json");
  fakeProgram(f.bin, "agy", `cd "$FAKE_GEMINI_SRC" && find . -type f | sort > "${seen}"\ncp "$FAKE_GEMINI_SRC/config/skills.json" "${skillsCopy}"\necho done`);
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const listing = readFileSync(seen, "utf8").trim().split("\n").sort();
  assert.deepEqual(listing, [
    "./antigravity-cli/bin/helper",
    "./antigravity-cli/installation_id",
    "./antigravity-cli/jetski_state.pbtxt",
    "./antigravity-cli/settings.json",
    "./config/plugins/guildhall/plugin.json",
    "./config/projects/keep.json",
    "./config/skills.json",
  ]);
  assert.deepEqual(JSON.parse(readFileSync(skillsCopy, "utf8")), { entries: [] });
  assert.equal(existsSync(join(configDir, "skills/extra-skill/SKILL.md")), true, "real ~/.gemini/config/skills is untouched");
  assert.equal(existsSync(join(configDir, "plugins/other-plugin/plugin.json")), true, "real ~/.gemini/config/plugins is untouched");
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
  t.env.GUILD_BOX_PLATFORM = "linux";
  t.env.PATH = `${bin}:${process.env.PATH ?? ""}`;
  t.env.FAKE_RECORD_DIR = record;
  t.env.HOME = tempDir("guild-login-home-");
  mkdirSync(join(t.state, "agy-login/.gemini/antigravity-cli"), { recursive: true });
  writeFileSync(join(t.state, "agy-login/.gemini/antigravity-cli/antigravity-oauth-token"), "login\n");
  await queue(t);
  const r = await runGuild(["run"], { env: t.env });
  assert.equal(r.code, 0, r.stderr);
  const log = readFileSync(join(t.state, "runs", "H-02", "attempt-1", "worker.log"), "utf8");
  assert.match(log, /fake agy output/);
  if (process.platform === "linux") assert.equal(existsSync(join(record, "agy.args")), true, "the fake agy was started");
});

test("the Worker's box binds the Ticket's copy writable and nothing else of the Project: no git folder is bound on its own, and the Master's copy never is", () => {
  const f = fixture();
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  assert.ok(bindAt(args, "--bind", f.copy, f.copy) >= 0, "the copy is writable");
  assert.equal(bindAt(args, "--ro-bind", join(f.copy, ".git"), join(f.copy, ".git")), -1, "the copy's own git folder is not made read-only");
  assert.equal(args.filter((a) => a.startsWith(f.project.dir)).length, 0, "no bind names the Master's copy");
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
  const copyBind = bindAt(args, "--bind", f.copy, f.copy);
  for (const [name, at] of Object.entries({ ssh, netrc, state, projects, about })) {
    assert.ok(at > base && at < copyBind, `${name} is masked after the base and before the copy bind`);
  }
});

test("the Worker's box hides package-manager credentials and agy's desktop login folder", () => {
  const f = fixture();
  mkdirSync(join(f.home, ".config", "antigravity"), { recursive: true });
  mkdirSync(join(f.home, ".config", "gcloud"), { recursive: true });
  writeFileSync(join(f.home, ".npmrc"), "//registry/:_authToken=x\n");
  const r = runWorker(f);
  assert.equal(r.status, 0, r.stderr);
  const args = bwrapArgs(f);
  const hidden = (path: string) => args.some((a, i) => a === "--tmpfs" && args[i + 1] === path);
  assert.ok(hidden(join(f.home, ".config", "antigravity")), "agy's desktop login folder is hidden: agy logs in from the Guild login file");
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
  const copyBind = bindAt(args, "--bind", f.copy, f.copy);
  assert.ok(bindAt(args, "--ro-bind", f.ticketFile, f.ticketFile) > copyBind, "the Ticket file is read-only");
  assert.ok(bindAt(args, "--ro-bind", report, report) > copyBind, "the Gate report is read-only");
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
