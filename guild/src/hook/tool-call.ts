// The one place that maps a harness tool call to the files it writes.
// agy's file-tool names and arg keys are NOT documented (only run_command's
// `CommandLine` is). Names below come from agy's agent files and skills; arg
// keys are guesses. Confirm both with a real payload in ticket 12 and update here.
// Until then: any tool whose name looks like a write is treated as one, and its
// path args are found by key name, case-insensitively. A write tool whose path
// can't be found is denied by the caller (fail closed).
import type { ToolCall } from "./input.ts";

const WRITE_TOOLS = new Set([
  "write_to_file",
  "replace_file_content",
  "multi_replace_file_content",
  "write_file",
  "edit_file",
  "create_file",
  "delete_file",
  "move_file",
  "rename_file",
]);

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

/** Files this call writes, or "none" when it writes no file. */
export function writeTargets(call: ToolCall): string[] | "none" {
  const name = call.name.toLowerCase();
  if (!WRITE_TOOLS.has(name) && !WRITE_NAME.test(name)) return "none";
  const paths: string[] = [];
  for (const [key, value] of Object.entries(call.args)) {
    if (!PATH_KEYS.has(key.toLowerCase().replace(/[_-]/g, ""))) continue;
    if (typeof value === "string" && value) paths.push(value);
    else if (Array.isArray(value)) paths.push(...value.filter((v): v is string => typeof v === "string" && v !== ""));
  }
  return paths;
}
