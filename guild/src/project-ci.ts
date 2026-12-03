/**
 * `guild project ci <name> [--force]`: scaffolds `.github/workflows/ci.yml` inside `projects/<name>`
 * delegating to the Project's `./setup` and `./verify`.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { projectsDir } from "./copies.ts";

/** Result of scaffolding CI for a Project: the written file line, or why it was refused. */
export type CiResult = { line: string } | { refused: string };

/** A Project name that is one plain folder name, so it cannot point outside the projects folder. */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const CI_WORKFLOW = `name: CI

on:
  push:
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  verify:
    if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name != github.repository
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Setup
        run: ./setup
      - name: Verify
        run: ./verify
`;

/** Scaffold `.github/workflows/ci.yml` in `projects/<name>`, refusing if missing `./setup`/`./verify` or existing without `--force`. */
export function ciProject(name: string, force = false): CiResult {
  const master = join(projectsDir(), name);
  if (!PLAIN_NAME.test(name) || !existsSync(master)) {
    return { refused: `no Project named ${name} in ${projectsDir()}` };
  }
  if (!existsSync(join(master, "setup")) || !existsSync(join(master, "verify"))) {
    return { refused: `${name} must have both ./setup and ./verify` };
  }
  const workflowPath = join(master, ".github", "workflows", "ci.yml");
  if (existsSync(workflowPath) && !force) {
    return { refused: `.github/workflows/ci.yml already exists in ${name} (pass --force to overwrite)` };
  }
  mkdirSync(dirname(workflowPath), { recursive: true });
  writeFileSync(workflowPath, CI_WORKFLOW, "utf8");
  return { line: `wrote ${join(name, ".github", "workflows", "ci.yml")}` };
}
