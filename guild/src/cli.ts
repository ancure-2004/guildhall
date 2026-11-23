import { readFileSync } from "node:fs";
import { join } from "node:path";
import { backlogCommands } from "./backlog.ts";
import { hookCommand } from "./hook/index.ts";
import { adapterCommand } from "./adapter.ts";

const HOME_ROOT = join(import.meta.dirname, "../..");

/**
 * One top-level `guild` command. Later tickets add theirs to COMMANDS
 * (e.g. `request`, `today`, `hook`, `adapter`); each parses its own args.
 */
export type Command = {
  name: string;
  /** Shown in `guild --help`, e.g. "request add <text> --project <name|home>". */
  usage: string;
  summary: string;
  /** Returns the exit code. */
  run(args: string[]): Promise<number> | number;
};

const COMMANDS: Command[] = [
  ...backlogCommands,
  hookCommand,
  adapterCommand,
];

function version(): string {
  const pkg = JSON.parse(readFileSync(join(HOME_ROOT, "package.json"), "utf8"));
  return pkg.version;
}

function help(): string {
  const lines = [
    "Usage: guild <command> [args]",
    "",
    "Commands:",
    ...COMMANDS.map((c) => `  ${c.usage.padEnd(36)} ${c.summary}`),
    `  ${"--help".padEnd(36)} Show this help`,
    `  ${"--version".padEnd(36)} Show the version`,
  ];
  return lines.join("\n");
}

/** Parses argv, runs one command, returns the process exit code. */
export async function main(argv: string[]): Promise<number> {
  const [first, ...rest] = argv;
  if (first === "--version" || first === "-v") {
    console.log(version());
    return 0;
  }
  if (first === undefined || first === "--help" || first === "-h" || first === "help") {
    console.log(help());
    return 0;
  }
  const command = COMMANDS.find((c) => c.name === first);
  if (!command) {
    console.error(`guild: unknown command: ${first}. Run 'guild --help'.`);
    return 1;
  }
  return command.run(rest);
}
