// The one place that maps a harness tool call to the files it writes, or the
// shell command it runs.
// agy's file-tool names and arg keys are NOT documented (only run_command's
// `CommandLine` is). Names below come from agy's agent files and skills; arg
// keys are guesses. Confirm both with a real payload in ticket 12 and update here.
// Until then: any tool whose name looks like a write is treated as one, and its
// path args are found by key name, case-insensitively. A write tool whose path
// can't be found is denied by the caller (fail closed).
import type { ToolCall } from "./input.ts";

/**
 * agy's tool names, shared with the agy Adapter (adapters/agy/install.ts).
 * - `all`: the grants that mean "all tools" in an agent file; an agent without
 *   `tools` gets only a small read-only default (migrate-agent-settings/SKILL.md).
 * - `fileWrite`: tools that write files: the grant names above plus the tool-call
 *   names seen in agy's agent files and skills.
 * - `shell`: tools that run a shell command (documented: `run_command`, arg `CommandLine`).
 */
export const AGY_TOOLS = {
  all: ["read_file", "edit_file", "write_file", "run_command", "manage_task", "search_web"],
  fileWrite: new Set([
    "write_to_file",
    "replace_file_content",
    "multi_replace_file_content",
    "write_file",
    "edit_file",
    "create_file",
    "delete_file",
    "move_file",
    "rename_file",
  ]),
  shell: new Set(["run_command"]),
} as const;

/** Shell tools under similar names in other harnesses, judged like agy's. */
const OTHER_SHELL_TOOLS = new Set(["run_shell_command", "execute_command", "run_terminal_command", "bash", "shell"]);

/** Name looks like a file mutation even if it's not in the list above. */
const WRITE_NAME = /(write|edit|replace|create|delete|remove|move|rename)[_-]?.*file|file.*(write|edit|replace|create|delete|remove|move|rename)/i;

/** Arg keys (lowercased, `_`/`-` removed) that hold a path the tool writes. */
const PATH_KEYS = new Set([
  "targetfile",
  "absolutepath",
  "filepath",
  "file",
  "path",
  "filename",
  "destination",
  "destinationpath",
  "targetpath",
  "source",
  "sourcepath",
  "newpath",
  "oldpath",
]);

/** Arg keys (lowercased, `_`/`-` removed) that hold the command line. */
const COMMAND_KEYS = new Set(["commandline", "command", "cmd"]);

/** The command line a shell tool runs; undefined when the call is not a shell tool. "" when no command is found. */
export function shellCommand(call: ToolCall): string | undefined {
  const name = call.name.toLowerCase();
  if (!AGY_TOOLS.shell.has(name) && !OTHER_SHELL_TOOLS.has(name)) return undefined;
  for (const [key, value] of Object.entries(call.args)) {
    if (!COMMAND_KEYS.has(key.toLowerCase().replace(/[_-]/g, ""))) continue;
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.filter((v) => typeof v === "string").join(" ");
  }
  return "";
}

/** Files this call writes, or "none" when it writes no file. */
export function writeTargets(call: ToolCall): string[] | "none" {
  const name = call.name.toLowerCase();
  if (!AGY_TOOLS.fileWrite.has(name) && !WRITE_NAME.test(name)) return "none";
  const paths: string[] = [];
  for (const [key, value] of Object.entries(call.args)) {
    if (!PATH_KEYS.has(key.toLowerCase().replace(/[_-]/g, ""))) continue;
    if (typeof value === "string" && value) paths.push(value);
    else if (Array.isArray(value)) paths.push(...value.filter((v): v is string => typeof v === "string" && v !== ""));
  }
  return paths;
}
