/**
 * The Project's server list (day-4 ticket 07): only the Verifier starts a Project's app, so the PreToolUse Rail
 * denies a Worker's shell command that starts one. The list is the Project's `checks/servers.json` at the Ticket's
 * base commit (the Runner reads it there, gate/base-config.ts, and passes it as GUILD_SERVERS, one line of JSON), so
 * a Worker cannot change it from its copy of the Project. The file has this shape:
 *   { "servers": ["uvicorn", "./start.sh", "npm run dev", "vite"] }
 *
 * Matching (a guard, not a sandbox; the Runner's stop at Worker exit is the backstop): a command is split into
 * segments at `;`, `&`, `|`, `(`, `)`, backticks and newlines (so `$(...)` and `&&` start new segments). Quoted text
 * is opaque: nothing inside quotes counts. Each segment's first word is a command start, and so is the word after
 * each wrapper (`nohup`, `exec`, `time`, `npx`, `bash`, `sh`, `python`/`python3`, `env` with its VAR=x pairs,
 * `uv run`, `poetry run`), skipping VAR=x pairs and `-` options. A command start matches an entry when the entry's
 * words are the command's words from that start, in a row. Path words match by basename (`.venv/bin/uvicorn` is
 * `uvicorn`, `./start.sh` is `start.sh`).
 */
import { errorMessage } from "../config/errors.ts";

export const SERVERS_CONFIG = "checks/servers.json";
/** The largest servers file the Runner accepts at the base commit (16 KB). */
export const SERVERS_MAX_BYTES = 16 * 1024;
/** The environment variable the Runner passes a Worker: the validated list as one line of JSON. */
export const SERVERS_ENV = "GUILD_SERVERS";

/** Characters that end a word and a segment. */
const SEPARATORS = new Set([";", "&", "|", "(", ")", "`", "\n"]);

/** Stands in for a quoted string: it never equals an entry's word. */
const OPAQUE = "\u0000";

/** Commands that run the command after them, so a server named after one still starts. */
const WRAPPERS = new Set(["nohup", "exec", "time", "npx", "bash", "sh", "python", "python3", "env", "uv", "poetry"]);

/** `VAR=value` as a word of its own. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** The last path component of a word (`./start.sh` is `start.sh`); the word itself when it has no slash. */
export function basename(word: string): string {
  const slash = word.lastIndexOf("/");
  return slash === -1 ? word : word.slice(slash + 1);
}

/** Split an entry or a line into its shell words (whitespace and the separators), path words by basename. */
export function shellWords(text: string): string[] {
  return text
    .split(/[\s;&|()'"`]+/)
    .filter((w) => w !== "")
    .map(basename);
}

/** Parse a servers file's text (or GUILD_SERVERS). Throws with a one-line reason naming the file when it is not valid. */
export function parseServers(text: string): string[][] {
  if (Buffer.byteLength(text) > SERVERS_MAX_BYTES) throw new Error(`${SERVERS_CONFIG} is over 16 KB`);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${SERVERS_CONFIG} is not valid JSON (${errorMessage(err).split("\n")[0]})`, { cause: err });
  }
  const servers = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>).servers : undefined;
  if (!Array.isArray(servers) || !servers.every((s): s is string => typeof s === "string" && shellWords(s).length > 0)) {
    throw new Error(`${SERVERS_CONFIG}: "servers" must be an array of non-empty strings`);
  }
  return servers.map(shellWords);
}

/** The words of each command segment, with quoted text as OPAQUE. */
export function commandSegments(command: string): string[][] {
  const segments: string[][] = [];
  let segment: string[] = [];
  let word = "";
  let inWord = false;
  const endWord = () => {
    if (inWord) segment.push(word);
    word = "";
    inWord = false;
  };
  const endSegment = () => {
    endWord();
    if (segment.length > 0) segments.push(segment);
    segment = [];
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === "'" || c === '"') {
      const close = command.indexOf(c, i + 1);
      word += OPAQUE;
      inWord = true;
      i = close === -1 ? command.length : close;
    } else if (c === "\\") {
      word += command[i + 1] ?? "";
      inWord = true;
      i++;
    } else if (c === "\n" || SEPARATORS.has(c)) {
      endSegment();
    } else if (/\s/.test(c)) {
      endWord();
    } else {
      word += c;
      inWord = true;
    }
  }
  endSegment();
  return segments;
}

/** The words from each command start in one segment: its first word, and the first word after each wrapper. */
export function commandStarts(words: string[]): string[][] {
  const starts: string[][] = [];
  let i = 0;
  for (;;) {
    while (i < words.length && ASSIGNMENT.test(words[i])) i++;
    if (i >= words.length) return starts;
    starts.push(words.slice(i).map(basename));
    const name = basename(words[i]);
    if (!WRAPPERS.has(name)) return starts;
    i++;
    if ((name === "uv" || name === "poetry") && words[i] === "run") i++;
    else if (name === "uv" || name === "poetry") return starts;
    while (i < words.length && words[i].startsWith("-")) i++;
  }
}

/** Whether `command` starts one of the servers (entries from parseServers). */
export function startsServer(command: string, servers: string[][]): boolean {
  const starts = commandSegments(command).flatMap(commandStarts);
  return servers.some((entry) => starts.some((words) => entry.every((w, j) => words[j] === w)));
}
