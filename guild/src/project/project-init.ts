/**
 * `guild project init <name>`: scaffolds a Project in `projects/<name>` and its private `cards/<name>.md`.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { HOME_ROOT } from "../config/home-root.ts";
import { projectsDir } from "../tickets/copies.ts";
import { gitClone, gitInit, gitSync, trustedGitDir } from "../sandbox/git-safe.ts";
import { checkProject } from "./project-check.ts";
import { ciProject } from "./project-ci.ts";

export type TicketsMode = "github" | "local";

export interface ProjectInitOptions {
  from?: string;
  ci?: boolean;
  verify?: boolean;
  docs?: boolean;
  tickets?: TicketsMode;
  force?: boolean;
  check?: boolean;
  yes?: boolean;
}

export type InitResult = { lines: string[]; passed: boolean } | { refused: string };

const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REMOTE_URL = /^(https?:\/\/|ssh:\/\/|git:\/\/|file:\/\/|git@)/;

const SETUP_SCRIPT = `#!/usr/bin/env bash
set -euo pipefail
`;

const VERIFY_SCRIPT = `#!/usr/bin/env bash
set -euo pipefail
`;

const VERIFY_NOOP_SCRIPT = `#!/usr/bin/env bash
exit 0
`;

/** Inspect `target` for package.json, pyproject.toml/requirements.txt, or go.mod and pre-fill setup/verify scripts. */
function detectStackScripts(target: string): { setup: string; verify: string } {
  const pkgPath = join(target, "package.json");
  if (existsSync(pkgPath)) {
    const install = existsSync(join(target, "pnpm-lock.yaml"))
      ? "pnpm install --frozen-lockfile"
      : existsSync(join(target, "yarn.lock"))
        ? "yarn install --frozen-lockfile"
        : existsSync(join(target, "package-lock.json"))
          ? "npm ci"
          : "npm install";
    const verifyLines = ["npm test"];
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, unknown> };
      if (pkg.scripts && typeof pkg.scripts.typecheck === "string") verifyLines.push("npm run typecheck");
      if (pkg.scripts && typeof pkg.scripts.lint === "string") verifyLines.push("npm run lint");
    } catch {
      return { setup: `${SETUP_SCRIPT}${install}\n`, verify: `${VERIFY_SCRIPT}${verifyLines.join("\n")}\n` };
    }
    return { setup: `${SETUP_SCRIPT}${install}\n`, verify: `${VERIFY_SCRIPT}${verifyLines.join("\n")}\n` };
  }
  if (existsSync(join(target, "pyproject.toml")) || existsSync(join(target, "requirements.txt"))) {
    return { setup: SETUP_SCRIPT, verify: `${VERIFY_SCRIPT}pytest\n` };
  }
  if (existsSync(join(target, "go.mod"))) {
    return { setup: SETUP_SCRIPT, verify: `${VERIFY_SCRIPT}go test ./...\n` };
  }
  return { setup: SETUP_SCRIPT, verify: VERIFY_SCRIPT };
}

function glossaryTemplate(name: string): string {
  return `# ${name} Glossary\n\nDomain terms used in ${name}.\n`;
}

function agentsTemplate(name: string): string {
  return `# ${name}\n\n## Setup and verify\n\n- \`./setup\`\n- \`./verify\`\n`;
}

function cardTemplate(name: string, tickets: TicketsMode): string {
  return `---\nname: ${name}\ntickets: ${tickets}\n---\n\n# ${name}\n`;
}

function principlesTemplate(name: string): string {
  return `# ${name} Principles\n\nGuiding principles for ${name}.\n`;
}

function goalsTemplate(name: string): string {
  return `# ${name} Goals\n\nCurrent goals for ${name}.\n`;
}

function preferencesTemplate(name: string): string {
  return `# ${name} Preferences\n\nPublic preferences and conventions for ${name}.\n`;
}

function notesTemplate(name: string): string {
  return `# ${name} Notes\n\nPrivate working notes for ${name}.\n`;
}

function memoryTemplate(name: string): string {
  return `# ${name} Memory\n\nPrivate coordinator memory for ${name}.\n`;
}

function tryGitOrigin(repoPath: string): string | undefined {
  const result = gitSync(repoPath, trustedGitDir(repoPath), ["remote", "get-url", "origin"]);
  if (result.status !== 0) return undefined;
  return result.stdout.trim() || undefined;
}

function writeScaffoldFile(
  filePath: string,
  content: string,
  force: boolean,
  lines: string[],
  label: string,
  executable = false,
): void {
  if (existsSync(filePath) && !force) {
    lines.push(`skipped ${label} (already exists)`);
    return;
  }
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
  if (executable) {
    chmodSync(filePath, 0o755);
  }
  lines.push(`wrote ${label}`);
}

function isGitHubOrigin(url: string | undefined): boolean {
  return Boolean(url && /github\.com[:/]/i.test(url));
}

function prepareRepo(
  name: string,
  target: string,
  from: string | undefined,
  lines: string[],
): { ok: true; inferredOrigin?: string } | { ok: false; refused: string } {
  if (from) {
    if (existsSync(target)) {
      return { ok: false, refused: `${target} already exists; omit --from to scaffold in place` };
    }
    mkdirSync(dirname(target), { recursive: true });
    if (REMOTE_URL.test(from)) {
      const cloned = gitClone(from, target);
      if (cloned.status !== 0) {
        return { ok: false, refused: cloned.stderr.trim() || `git clone ${from} failed` };
      }
      lines.push(`cloned ${from} into ${join("projects", name)}`);
      return { ok: true, inferredOrigin: from };
    }
    const localSource = resolve(from);
    if (!existsSync(localSource)) {
      return { ok: false, refused: `source path does not exist: ${localSource}` };
    }
    const sourceOrigin = tryGitOrigin(localSource);
    const cloned = gitClone(localSource, target);
    if (cloned.status !== 0) {
      return { ok: false, refused: cloned.stderr.trim() || `git clone ${localSource} failed` };
    }
    if (sourceOrigin) {
      const setOrigin = gitSync(target, trustedGitDir(target), ["remote", "set-url", "origin", sourceOrigin]);
      if (setOrigin.status !== 0) {
        return { ok: false, refused: setOrigin.stderr.trim() || "git remote set-url origin failed" };
      }
    } else {
      const rmOrigin = gitSync(target, trustedGitDir(target), ["remote", "remove", "origin"]);
      if (rmOrigin.status !== 0) {
        return { ok: false, refused: rmOrigin.stderr.trim() || "git remote remove origin failed" };
      }
    }
    lines.push(`cloned ${localSource} into ${join("projects", name)}`);
    return { ok: true, inferredOrigin: sourceOrigin };
  }

  if (existsSync(target)) {
    lines.push(`using existing ${join("projects", name)}`);
    return { ok: true, inferredOrigin: tryGitOrigin(target) };
  }

  mkdirSync(target, { recursive: true });
  const inited = gitInit(target);
  if (inited.status !== 0) {
    return { ok: false, refused: inited.stderr.trim() || "git init failed" };
  }
  lines.push(`initialized git repo in ${join("projects", name)}`);
  return { ok: true };
}

/**
 * Initialize or scaffold a Project in `projects/<name>` and its private `cards/<name>.md`.
 */
export async function initProject(name: string, options: ProjectInitOptions = {}): Promise<InitResult> {
  if (!PLAIN_NAME.test(name)) {
    return { refused: `invalid Project name: ${name}` };
  }

  const target = join(projectsDir(), name);
  const lines: string[] = [];
  const force = Boolean(options.force);

  const repo = prepareRepo(name, target, options.from, lines);
  if (!repo.ok) {
    return { refused: repo.refused };
  }

  const detected = detectStackScripts(target);
  writeScaffoldFile(join(target, "setup"), detected.setup, force, lines, join(name, "setup"), true);
  const verifyContent = options.verify === false ? VERIFY_NOOP_SCRIPT : detected.verify;
  writeScaffoldFile(join(target, "verify"), verifyContent, force, lines, join(name, "verify"), true);
  const gitDir = trustedGitDir(target);
  if (gitDir !== undefined) {
    gitSync(target, gitDir, ["add", "--chmod=+x", "setup", "verify"]);
  }
  writeScaffoldFile(
    join(target, "checks", "servers.json"),
    '{\n  "servers": []\n}\n',
    force,
    lines,
    join(name, "checks/servers.json"),
  );

  if (options.docs !== false) {
    writeScaffoldFile(join(target, "GLOSSARY.md"), glossaryTemplate(name), force, lines, join(name, "GLOSSARY.md"));
    writeScaffoldFile(join(target, "AGENTS.md"), agentsTemplate(name), force, lines, join(name, "AGENTS.md"));
  }

  writeScaffoldFile(
    join(target, ".guild", "PRINCIPLES.md"),
    principlesTemplate(name),
    force,
    lines,
    join(name, ".guild/PRINCIPLES.md"),
  );
  writeScaffoldFile(
    join(target, ".guild", "GOALS.md"),
    goalsTemplate(name),
    force,
    lines,
    join(name, ".guild/GOALS.md"),
  );
  writeScaffoldFile(
    join(target, ".guild", "preferences.md"),
    preferencesTemplate(name),
    force,
    lines,
    join(name, ".guild/preferences.md"),
  );

  if (options.ci !== false) {
    const ciResult = ciProject(name, force);
    if ("refused" in ciResult) {
      if (!ciResult.refused.includes("already exists")) {
        return { refused: ciResult.refused };
      }
      lines.push(`skipped ${join(name, ".github/workflows/ci.yml")} (already exists)`);
    } else {
      lines.push(ciResult.line);
    }
  }

  const tickets: TicketsMode = options.tickets ?? (isGitHubOrigin(repo.inferredOrigin) ? "github" : "local");
  const cardPath = join(HOME_ROOT, "cards", `${name}.md`);
  writeScaffoldFile(cardPath, cardTemplate(name, tickets), force, lines, join("cards", `${name}.md`));

  const privateProjectDir = join(HOME_ROOT, "state", "projects", name);
  writeScaffoldFile(
    join(privateProjectDir, "notes.md"),
    notesTemplate(name),
    force,
    lines,
    join("state", "projects", name, "notes.md"),
  );
  writeScaffoldFile(
    join(privateProjectDir, "MEMORY.md"),
    memoryTemplate(name),
    force,
    lines,
    join("state", "projects", name, "MEMORY.md"),
  );
  const topicsDir = join(privateProjectDir, "topics");
  if (!existsSync(topicsDir)) {
    mkdirSync(topicsDir, { recursive: true });
    lines.push(`created ${join("state", "projects", name, "topics")}`);
  }

  if (options.check === false) {
    return { lines, passed: true };
  }

  const dirty = gitSync(target, undefined, ["status", "--porcelain"]);
  if (dirty.status === 0 && dirty.stdout.trim() !== "") {
    lines.push(`next: commit (and push if using a remote) the scaffolded files in ${name}, then run \`guild project check ${name}\``);
    return { lines, passed: true };
  }

  const checkResult = await checkProject(name);
  if ("refused" in checkResult) {
    return { refused: checkResult.refused };
  }
  lines.push(...checkResult.lines);
  return { lines, passed: checkResult.passed };
}
