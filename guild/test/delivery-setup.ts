import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { tempDir } from "./harness.ts";
import { withOrigin, type Run } from "./runner-setup.ts";

/** One call the stub `gh` recorded. */
export type GhCall = { argv: string[]; cwd: string; stdin: string; bodyFile?: string };

/** The stub `gh` in a folder on the Runner's PATH, a bare `origin` for the fixture Project, and the log the stub writes; returns the bare repo and the log. */
export function withDelivery(t: Run): { bare: string; log: string } {
  const bin = tempDir("guild-gh-bin-");
  const stub = join(import.meta.dirname, "fixtures/stub-gh.ts");
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nexec '${process.execPath}' '${stub}' "$@"\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const log = join(tempDir("guild-gh-log-"), "gh.jsonl");
  t.env.PATH = `${bin}${delimiter}${process.env.PATH ?? ""}`;
  t.env.STUB_GH_LOG = log;
  privateWords(t, "zzz-no-such-word");
  return { bare: withOrigin(t), log };
}

/** Every call the stub `gh` recorded, in order. */
export function ghCalls(log: string): GhCall[] {
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as GhCall);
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

/** A Verifier that leaves a screenshot in the Evidence folder (committed to main, so each copy has it). */
export function screenshotVerifier(t: Run, names: string[]): void {
  const lines = names.map((n) => `mkdir -p "$VERIFY_EVIDENCE_DIR/$(dirname '${n}')"; printf 'PNGDATA' > "$VERIFY_EVIDENCE_DIR/${n}"`).join("\n");
  t.fixture.write("verify", `#!/bin/sh\n${lines}\nexit 0\n`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "verifier with screenshots");
  t.fixture.git("push", "-q", "origin", "main");
}
