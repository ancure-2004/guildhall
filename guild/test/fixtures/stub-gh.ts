#!/usr/bin/env node
/**
 * Stub `gh` for the delivery tests: it never touches GitHub. Every call is appended as one JSON line to $STUB_GH_LOG
 * ({argv, cwd, stdin, bodyFile: the text of a --body-file argument}). `pr create` prints a PR link; `api` prints "{}";
 * `pr merge` and any other `pr` or `repo` subcommand besides create fail, and `merge` is also recorded under "merge" so a test can
 * assert it never happened. STUB_GH_FAIL=<pr-create|api|all> makes that call (all: both) exit 1 with a message. Every runner test puts this stub on PATH failing (setup in runner-setup.ts), so no test can reach the real gh.
 */
import { appendFileSync, readFileSync } from "node:fs";

const argv = process.argv.slice(2);
const log = process.env.STUB_GH_LOG;
const stdin = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
const flag = argv.indexOf("--body-file");
const bodyFile = flag === -1 ? undefined : readFileSync(argv[flag + 1], "utf8");
if (log) appendFileSync(log, JSON.stringify({ argv, cwd: process.cwd(), stdin, bodyFile }) + "\n");

const [group, verb] = argv;
const fail = process.env.STUB_GH_FAIL;
if (group === "pr" && verb === "create") {
  if (fail === "pr-create" || fail === "all") {
    console.error("stub gh: pr create refused");
    process.exit(1);
  }
  console.log("https://github.com/stub-owner/stub-repo/pull/7");
} else if (group === "api") {
  if (fail === "api" || fail === "all") {
    console.error("stub gh: api refused");
    process.exit(1);
  }
  console.log("{}");
} else {
  console.error(`stub gh: ${argv.join(" ")} is not allowed`);
  process.exit(99);
}
