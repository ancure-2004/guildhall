#!/usr/bin/env node
/**
 * Stub `gh` for the delivery tests: it never touches GitHub. Every call is appended as one JSON line to $STUB_GH_LOG
 * ({argv, cwd, stdin, bodyFile: the text of a --body-file argument, at: Date.now()}). `pr create` prints a PR link; `api` prints "{}";
 * `pr merge` and any other `pr` or `repo` subcommand besides create fail, and `merge` is also recorded under "merge" so a test can
 * assert it never happened. `pr view <url> --json state,mergedAt` reports the PR as $STUB_GH_PR_STATE says (open, merged, closed, or unreachable:
 * exit 1; default open; a merged one's time is $STUB_GH_MERGED_AT, default now), `pr comment` succeeds, and `api` with `--jq` (the file's sha
 * lookup) prints "stub-sha". `issue create` prints an Issue link (#7); `issue edit <n>` prints that Issue's link, and fails when STUB_GH_FAIL=issue-edit; `issue close <n>` prints that Issue's link, and fails when STUB_GH_FAIL=issue-close (or `issue-close-already` for an already-closed message). `api repos/<o>/<r>/issues/<n> --jq .id` prints 1000+n; a POST to `.../issues/<n>/sub_issues` prints "{}", and fails when STUB_GH_FAIL=sub-issue. STUB_GH_FAIL=<pr-create|api|all|issue-create> makes that call (all: pr create and api, not the Issue) exit 1 with a message. Every runner test puts this stub on PATH failing (setup in runner-setup.ts), so no test can reach the real gh.
 */
import { appendFileSync, readFileSync, readSync } from "node:fs";

const argv = process.argv.slice(2);
const log = process.env.STUB_GH_LOG;
/** All of stdin, waiting out EAGAIN: the Runner may write it a moment after the stub starts, on a pipe that does not block. */
function readStdin(): string {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  const buf = Buffer.alloc(65536);
  for (;;) {
    let n: number;
    try {
      n = readSync(0, buf);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EAGAIN") throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      continue;
    }
    if (n === 0) return Buffer.concat(chunks).toString("utf8");
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
}

const stdin = readStdin();
const flag = argv.indexOf("--body-file");
const bodyFile = flag === -1 ? undefined : argv[flag + 1] === "-" ? stdin : readFileSync(argv[flag + 1], "utf8");
if (log) appendFileSync(log, JSON.stringify({ argv, cwd: process.cwd(), stdin, bodyFile, at: Date.now() }) + "\n");

const [group, verb] = argv;
const fail = process.env.STUB_GH_FAIL;
if (group === "pr" && verb === "view") {
  const state = process.env.STUB_GH_PR_STATE ?? "open";
  if (state === "unreachable") {
    console.error("stub gh: error connecting to api.github.com");
    process.exit(1);
  }
  const mergedAt = state === "merged" ? (process.env.STUB_GH_MERGED_AT ?? new Date().toISOString()) : null;
  console.log(JSON.stringify({ state: state.toUpperCase(), mergedAt }));
} else if (group === "pr" && verb === "comment") {
  console.log("https://github.com/stub-owner/stub-repo/pull/7#issuecomment-1");
} else if (group === "issue" && verb === "create") {
  if (fail === "issue-create") {
    console.error("stub gh: issue create refused");
    process.exit(1);
  }
  console.log("https://github.com/stub-owner/stub-repo/issues/7");
} else if (group === "issue" && verb === "edit") {
  if (fail === "issue-edit") {
    console.error("stub gh: issue edit refused");
    process.exit(1);
  }
  console.log(`https://github.com/stub-owner/stub-repo/issues/${argv[2]}`);
} else if (group === "issue" && verb === "close") {
  if (fail === "issue-close") {
    console.error("stub gh: issue close refused");
    process.exit(1);
  }
  if (fail === "issue-close-already") {
    console.error(`Issue #${argv[2]} is already closed`);
    process.exit(1);
  }
  console.log(`https://github.com/stub-owner/stub-repo/issues/${argv[2]}`);
} else if (group === "issue" && verb === "comment") {
  if (fail === "issue-comment") {
    console.error("stub gh: issue comment refused");
    process.exit(1);
  }
  console.log(`https://github.com/stub-owner/stub-repo/issues/${argv[2]}#issuecomment-1`);
} else if (group === "pr" && verb === "create") {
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
  const path = argv.find((a) => a.startsWith("repos/")) ?? "";
  const jq = argv.includes("--jq") ? argv[argv.indexOf("--jq") + 1] : undefined;
  const issue = path.match(/\/issues\/(\d+)$/);
  if (jq === ".id" && issue) console.log(1000 + Number(issue[1]));
  else if (/\/issues\/\d+\/sub_issues$/.test(path)) {
    if (fail === "sub-issue") {
      console.error("stub gh: sub-issue refused");
      process.exit(1);
    }
    console.log("{}");
  } else console.log(jq !== undefined ? "stub-sha" : "{}");
} else {
  console.error(`stub gh: ${argv.join(" ")} is not allowed`);
  process.exit(99);
}
