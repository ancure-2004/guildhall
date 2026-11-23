import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { HOME_ROOT } from "./home-root.ts";
import { asObject, readJson } from "./json.ts";

/**
 * One top-level `guild` command; each parses its own args. A command is a file
 * guild/src/commands/<name>.ts whose default export is the Command named <name>
 * (ADR 0006: new work adds a file, not a line in a shared list).
 */
export type Command = {
  name: string;
  /** Shown in `guild --help`, e.g. "request add <text> --project <name|home>". */
  usage: string;
  summary: string;
  /** Returns the exit code. */
  run(args: string[]): Promise<number> | number;
};

const COMMANDS_DIR = join(import.meta.dirname, "commands");

/** Every command file, sorted by name. A file that isn't a Command named after it is an error naming the file. */
async function loadCommands(): Promise<Command[]> {
  const files = readdirSync(COMMANDS_DIR).filter((f) => f.endsWith(".ts")).sort();
  return Promise.all(
    files.map(async (file) => {
      const name = file.slice(0, -".ts".length);
      const mod = (await import(pathToFileURL(join(COMMANDS_DIR, file)).href)) as { default?: Partial<Command> };
      const command = mod.default;
      if (command?.name !== name || typeof command.run !== "function") {
        throw new Error(`guild/src/commands/${file} must default-export the Command named "${name}"`);
      }
      return command as Command;
    }),
  );
}

function version(): string {
  const version = asObject(readJson(join(HOME_ROOT, "package.json")))?.version;
  return typeof version === "string" ? version : "unknown";
}

function help(commands: Command[]): string {
  const lines = [
    "Usage: guild <command> [args]",
    "",
    "Commands:",
    ...commands.map((c) => `  ${c.usage.padEnd(36)} ${c.summary}`),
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
  const commands = await loadCommands();
  if (first === undefined || first === "--help" || first === "-h" || first === "help") {
    console.log(help(commands));
    return 0;
  }
  const command = commands.find((c) => c.name === first);
  if (!command) {
    console.error(`guild: unknown command: ${first}. Run 'guild --help'.`);
    return 1;
  }
  return command.run(rest);
}
