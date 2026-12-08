/**
 * `guild init [path]`: initialize a new Guildhall Home directory with starter templates,
 * roles, playbooks, skills, optional git init, harness adapter wiring, and `~/.config/guildhall/home`.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { installAgy, writeAgyHomeHooks } from "../../../adapters/agy/install.ts";
import { installClaudeCode, writeClaudeCodeHomeHooks } from "../../../adapters/claude-code/install.ts";
import { installOpencode, writeOpencodeHomeHooks } from "../../../adapters/opencode/install.ts";
import { InstallLog } from "../../../adapters/install-log.ts";
import type { Command } from "../cli.ts";
import { reviewerDefaultsFor, type AdapterName } from "../config/config.ts";
import { errorMessage } from "../config/errors.ts";
import { gitSync } from "../sandbox/git-safe.ts";
import { PACKAGE_ROOT } from "../config/home-root.ts";

type AdapterChoice = AdapterName | "none";

type InitOptions = {
  target?: string;
  yes: boolean;
  adapter?: AdapterChoice;
  git: boolean;
};

const VALID_ADAPTERS = new Set<AdapterChoice>(["agy", "claude-code", "opencode", "none"]);

const STARTER_AGENTS_MD = `# Guildhall

This is your Guildhall Home.

## Every session

1. Read \`ABOUT_ME.md\` (private, gitignored) for your preferences.
2. Run \`guild today\` to see open Requests and Tickets.
`;

const STARTER_ABOUT_ME_MD = `# About Me

Private (gitignored). Add your preferences for your planning agent here.

## Talking to me

- Keep responses concise and direct.
`;

const STARTER_STANDARDS_BASE = `# Base Coding Standards

- Keep functions small, single-purpose, and well-named.
- Write tests for new behaviour and bug fixes.
`;

const STARTER_GITIGNORE = `ABOUT_ME.md
HANDOVER.md
.private-words
.env
backlog/
cards/
evidence/
ideas/
projects/
state/
node_modules/
`;

const PRIVATE_DIRS = ["backlog", "cards", "projects", "state", "evidence", "ideas"];

function userHome(): string {
  return process.env.HOME || homedir();
}

function defaultTargetDir(): string {
  const cwd = process.cwd();
  try {
    if (readdirSync(cwd).length === 0) return cwd;
  } catch {
    return join(userHome(), "guildhall");
  }
  return join(userHome(), "guildhall");
}

function parseArgs(args: string[]): InitOptions | { error: string } | "help" {
  const opts: InitOptions = { yes: false, git: true };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") return "help";
    if (arg === "--yes" || arg === "-y") {
      opts.yes = true;
    } else if (arg === "--no-git") {
      opts.git = false;
    } else if (arg === "--adapter") {
      const val = args[++i];
      if (val === "claude") {
        return { error: "invalid --adapter value: claude. Use 'claude-code' instead." };
      }
      if (!val || !VALID_ADAPTERS.has(val as AdapterChoice)) {
        return { error: `invalid --adapter value: ${val ?? "(missing)"}. Expected agy|claude-code|opencode|none.` };
      }
      opts.adapter = val as AdapterChoice;
    } else if (arg.startsWith("-")) {
      return { error: `unknown option: ${arg}` };
    } else if (opts.target === undefined) {
      opts.target = arg;
    } else {
      return { error: `unexpected argument: ${arg}` };
    }
  }
  return opts;
}

async function promptMissing(opts: InitOptions): Promise<InitOptions> {
  const isTty = process.stdin.isTTY === true;
  const interactive = !opts.yes && (isTty || process.env.GUILD_FORCE_TTY === "1");
  const fallbackTarget = opts.target ?? defaultTargetDir();
  if (!interactive) {
    return { ...opts, target: resolve(fallbackTarget), adapter: opts.adapter ?? "claude-code" };
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const targetAnswer = opts.target ?? ((await rl.question(`Home directory [${fallbackTarget}]: `)).trim() || fallbackTarget);
    let adapter = opts.adapter;
    if (!adapter) {
      const raw = (await rl.question("Harness adapter (claude-code/opencode/agy/none) [claude-code]: ")).trim().toLowerCase();
      adapter = VALID_ADAPTERS.has(raw as AdapterChoice) ? (raw as AdapterChoice) : "claude-code";
    }
    let git = opts.git;
    if (git) {
      const rawGit = (await rl.question("Initialize git repository? [Y/n]: ")).trim().toLowerCase();
      if (rawGit.startsWith("n")) git = false;
    }
    return { ...opts, target: resolve(targetAnswer), adapter, git };
  } finally {
    rl.close();
  }
}

function copyDirIfPresent(src: string, dest: string): void {
  if (existsSync(src)) {
    cpSync(src, dest, { recursive: true });
  }
}

function starterConfig(adapter: AdapterChoice): Record<string, unknown> {
  const resolved: AdapterName = adapter === "none" ? "claude-code" : adapter;
  const reviewer = reviewerDefaultsFor(resolved);
  return {
    adapter: resolved,
    workers: 2,
    attempts: 3,
    ...(Object.keys(reviewer).length > 0 ? { reviewer } : {}),
  };
}

function scaffoldHome(target: string, adapter: AdapterChoice): void {
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, "AGENTS.md"), STARTER_AGENTS_MD, "utf8");
  writeFileSync(join(target, "ABOUT_ME.md"), STARTER_ABOUT_ME_MD, "utf8");
  writeFileSync(join(target, "guild.config.json"), `${JSON.stringify(starterConfig(adapter), null, 2)}\n`, "utf8");
  writeFileSync(join(target, ".gitignore"), STARTER_GITIGNORE, "utf8");

  copyDirIfPresent(join(PACKAGE_ROOT, "roles"), join(target, "roles"));
  copyDirIfPresent(join(PACKAGE_ROOT, "playbooks"), join(target, "playbooks"));
  copyDirIfPresent(join(PACKAGE_ROOT, "skills"), join(target, "skills"));

  const standardsDir = join(target, "standards");
  mkdirSync(standardsDir, { recursive: true });
  const pkgStandard = join(PACKAGE_ROOT, "standards", "base.md");
  if (existsSync(pkgStandard)) {
    cpSync(pkgStandard, join(standardsDir, "base.md"));
  } else {
    writeFileSync(join(standardsDir, "base.md"), STARTER_STANDARDS_BASE, "utf8");
  }

  for (const dir of PRIVATE_DIRS) {
    mkdirSync(join(target, dir), { recursive: true });
  }
}

function writeHomePointer(target: string): void {
  const pointerDir = join(userHome(), ".config", "guildhall");
  mkdirSync(pointerDir, { recursive: true });
  writeFileSync(join(pointerDir, "home"), `${target}\n`, "utf8");
}

function installAdapter(adapter: AdapterChoice, target: string, hasGit: boolean): void {
  if (adapter === "none") return;
  const log = new InstallLog();
  if (adapter === "agy") {
    installAgy({ homeRoot: target, userHome: userHome() }, log);
    if (hasGit) writeAgyHomeHooks({ homeRoot: target }, target, log);
    return;
  }
  if (adapter === "claude-code") {
    installClaudeCode({ homeRoot: target, userHome: userHome() }, log);
    if (hasGit) writeClaudeCodeHomeHooks({ homeRoot: target }, target, log);
    return;
  }
  installOpencode({ homeRoot: target, userHome: userHome() }, log);
  if (hasGit) writeOpencodeHomeHooks({ homeRoot: target }, target, log);
}

const initCommand: Command = {
  name: "init",
  usage: "init [path] [--yes] [--adapter <agy|claude-code|opencode|none>] [--no-git]",
  summary: "Initialize a new Guildhall Home directory",
  async run(args) {
    const parsed = parseArgs(args);
    if (parsed === "help") {
      console.log("Usage: guild init [path] [--yes] [--adapter <agy|claude-code|opencode|none>] [--no-git]");
      return 0;
    }
    if ("error" in parsed) {
      console.error(`guild init: ${parsed.error}`);
      return 1;
    }

    const opts = await promptMissing(parsed);
    const target = opts.target!;

    if (existsSync(join(target, "guild.config.json"))) {
      console.error(`guild init: ${target} is already initialized (guild.config.json exists).`);
      return 1;
    }

    try {
      const adapter = opts.adapter ?? "claude-code";
      scaffoldHome(target, adapter);
      let hasGit = existsSync(join(target, ".git"));
      if (opts.git && !hasGit) {
        const res = gitSync(target, undefined, ["init"]);
        if (res.status !== 0) {
          console.error(`guild init: git init failed: ${res.stderr.trim()}`);
          return 1;
        }
        hasGit = true;
      }
      installAdapter(opts.adapter ?? "claude-code", target, hasGit);
      writeHomePointer(target);
    } catch (err) {
      console.error(`guild init: ${errorMessage(err)}`);
      return 1;
    }

    console.log(`Initialized Guildhall Home at ${target}`);
    console.log("");
    console.log("Next Steps:");
    console.log(`  1. Edit ${join(target, "ABOUT_ME.md")} with your preferences.`);
    console.log(`  2. Run 'guild today' from anywhere to view your Backlog.`);
    return 0;
  },
};

export default initCommand;
