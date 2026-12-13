import { readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { PACKAGE_ROOT } from "./config/home-root.ts";
import { asObject, readJson } from "./config/json.ts";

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

/** The commands folder; GUILD_COMMANDS_DIR replaces it in tests. */
function commandsDir(): string {
  return process.env.GUILD_COMMANDS_DIR || join(import.meta.dirname, "commands");
}

const COMMAND_EXT = extname(import.meta.filename);

/** The Command in one file, or why the file is not one. */
async function loadCommand(dir: string, file: string): Promise<Command | string> {
  const name = file.slice(0, -COMMAND_EXT.length);
  try {
    const mod = (await import(pathToFileURL(join(dir, file)).href)) as { default?: Partial<Command> };
    const command = mod.default;
    if (command?.name === name && typeof command.run === "function") return command as Command;
    return `must default-export the Command named "${name}"`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/**
 * Every command file, sorted by name. A bad file is skipped with a stderr line
 * naming it, so it breaks only itself and never the Rails in `guild hook`.
 */
async function loadCommands(): Promise<{ commands: Command[]; skipped: Map<string, string> }> {
  const dir = commandsDir();
  const files = readdirSync(dir).filter((f) => f.endsWith(COMMAND_EXT) && !f.endsWith(".d.ts")).sort();
  const loaded = await Promise.all(files.map((file) => loadCommand(dir, file)));
  const commands: Command[] = [];
  const skipped = new Map<string, string>();
  loaded.forEach((result, i) => {
    if (typeof result === "string") {
      console.error(`guild: skipped commands/${files[i]}: ${result}`);
      skipped.set(files[i].slice(0, -COMMAND_EXT.length), result);
    } else {
      commands.push(result);
    }
  });
  return { commands, skipped };
}

function version(): string {
  const version = asObject(readJson(join(PACKAGE_ROOT, "package.json")))?.version;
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
  const { commands, skipped } = await loadCommands();
  if (first === undefined || first === "--help" || first === "-h" || first === "help") {
    console.log(help(commands));
    return 0;
  }
  const command = commands.find((c) => c.name === first);
  if (!command) {
    const loadError = skipped.get(first);
    if (loadError !== undefined) {
      console.error(`guild: command '${first}' failed to load: ${loadError}`);
    } else {
      console.error(`guild: unknown command: ${first}. Run 'guild --help'.`);
    }
    return 1;
  }
  return command.run(rest);
}
