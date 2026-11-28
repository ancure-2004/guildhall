import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./harness.ts";
import { withOrigin, type Run } from "./runner-setup.ts";

/** One call the stub `gh` recorded. */
export type GhCall = { argv: string[]; cwd: string; stdin: string; bodyFile?: string; at?: number };

/** The stub `gh` (already on the Runner's PATH by setup, now no longer failing), a bare `origin` for the fixture Project, and the log the stub writes; returns the bare repo and the log. */
export function withDelivery(t: Run): { bare: string; log: string } {
  const log = join(tempDir("guild-gh-log-"), "gh.jsonl");
  delete t.env.STUB_GH_FAIL;
  t.env.STUB_GH_LOG = log;
  privateWords(t, "zzz-no-such-word");
  return { bare: withOrigin(t), log };
}

/** Every delivery call the stub `gh` recorded, in order: the Ticket's Issue, written by `guild ticket add` before any run, is left out. */
export function ghCalls(log: string): GhCall[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as GhCall).filter((c) => !(c.argv[0] === "issue" && c.argv[1] === "create"));
}

/** The recorded `pr create` calls. */
export const prCreates = (log: string): GhCall[] => ghCalls(log).filter((c) => c.argv[0] === "pr" && c.argv[1] === "create");

/** The value after a flag in a recorded call. */
export function flagValue(call: GhCall, flag: string): string | undefined {
  const i = call.argv.indexOf(flag);
  return i === -1 ? undefined : call.argv[i + 1];
}

/** Write the Home's private delivery settings (state/delivery.json). */
export function deliverySettings(t: Run, settings: object): void {
  mkdirSync(t.state, { recursive: true });
  writeFileSync(join(t.state, "delivery.json"), JSON.stringify(settings));
}

/** A private list (GUILD_PRIVATE_WORDS) with these words. */
export function privateWords(t: Run, ...words: string[]): void {
  const file = join(tempDir("guild-private-"), "private-words");
  writeFileSync(file, words.join("\n") + "\n");
  t.env.GUILD_PRIVATE_WORDS = file;
}

/** The branches of the bare repo. */
export function remoteBranches(t: Run, bare: string): string[] {
  return t.fixture.git("-C", bare, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n").filter(Boolean).sort();
}

/** A Verifier that leaves a screenshot in the Evidence folder (committed to main, so each copy has it): a real PNG header unless `content` (a printf format) says otherwise. */
export function screenshotVerifier(t: Run, names: string[], content = "\\211PNG\\r\\n\\032\\nDATA"): void {
  const lines = names.map((n) => `mkdir -p "$VERIFY_EVIDENCE_DIR/$(dirname '${n}')"; printf '${content}' > "$VERIFY_EVIDENCE_DIR/${n}"`).join("\n");
  t.fixture.write("verify", `#!/bin/sh\n${lines}\nexit 0\n`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "verifier with screenshots");
  t.fixture.git("push", "-q", "origin", "main");
}

/** A Verifier that writes the `after` screenshots on the branch's run (no VERIFY_JOURNEYS) and the `before` ones on the base run (VERIFY_JOURNEYS set), each file's bytes saying which run wrote it; `before: "fail"` makes the base run exit 1 with no screenshot. Committed to main, like screenshotVerifier. */
export function pairVerifier(t: Run, after: string[], before: string[] | "fail"): void {
  const shots = (names: string[], tag: string) => names.map((n) => `mkdir -p "$VERIFY_EVIDENCE_DIR/$(dirname '${n}')"; printf '\\211PNG\\r\\n\\032\\n${tag}' > "$VERIFY_EVIDENCE_DIR/${n}"`).join("\n");
  const baseRun = before === "fail" ? "exit 1" : `${shots(before, "BEFORE")}\nexit 0`;
  t.fixture.write("verify", `#!/bin/sh\nif [ -z "$VERIFY_JOURNEYS" ]; then\n${shots(after, "AFTER")}\nexit 0\nfi\n${baseRun}\n`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "pair verifier");
  t.fixture.git("push", "-q", "origin", "main");
}
