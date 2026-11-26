/**
 * What a Ticket's copy changed since the base commit, decided WITHOUT trusting the copy's git (day-4 ticket 16; ADR 0008). A boxed
 * program owns everything in its copy's `.git` (config, attributes, hooks, objects, refs, replace refs), so the Runner never runs
 * git there. Instead:
 * - the base's files, modes and blob ids come from the Master's copy (`git ls-tree`, git-safe.ts);
 * - each file in the Ticket's copy is hashed by its content with `git hash-object --no-filters`, run in the Master's copy, so the
 *   copy's config and `.gitattributes` are never read (no filter, no textconv, no end-of-line conversion), and a symlink is hashed
 *   as its target text, never followed;
 * - a file the base does not have counts as added unless the BASE's own `.gitignore` files ignore it (read from the base's blobs and
 *   applied in a throwaway empty repo, never from the copy), and the Runner's own `.agents/hooks.json` is left out;
 * - a base file missing from the copy, or with another mode or id, is deleted or changed.
 * Added lines for the "no switching checks off" step come from a no-index diff of the base's blob against the copy's file, in the
 * same throwaway repo. Nothing here writes outside a throwaway folder.
 */
import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { gitSync, safeGitCommand, trustedGitDir } from "./git-safe.ts";
import { MAX_GIT_OUTPUT, neutralRepo } from "./neutral-repo.ts";
import { reachableWithoutLinks } from "./regular-file.ts";

/** Files the Runner writes into a Ticket's copy itself (the Rails): never judged as the Worker's change. */
export const RUNNER_FILES = [".agents/hooks.json"];

/** One entry of the base tree: its mode ("100644", "100755", "120000", "160000" for a submodule), and its object id. */
type BaseEntry = { mode: string; id: string };

/** What a Ticket's copy changed since the base, and what is needed to read the base's text of each file. */
export type CopyChanges = {
  /** The Master's copy and the Ticket's copy. */
  master: string;
  copy: string;
  base: string;
  /** Every changed, added and deleted path (relative to the copy), sorted. */
  files: string[];
  /** The paths in `files` the base does not have. */
  fresh: Set<string>;
  /** The base's blob ids by path, for reading a file's text at the base. */
  baseIds: Map<string, string>;
};

/** A line the copy added to a file, by its number in the copy and its text. */
export type AddedLine = { line: number; text: string };

/** The base commit's tree, every file by path (`git ls-tree -r`, run in the Master's copy); undefined when git fails. */
function baseTree(master: string, base: string): Map<string, BaseEntry> | undefined {
  const r = gitSync(master, trustedGitDir(master), ["ls-tree", "-r", "-z", "--full-tree", base], MAX_GIT_OUTPUT);
  if (r.status !== 0) return undefined;
  const tree = new Map<string, BaseEntry>();
  for (const record of r.stdout.split("\0").filter(Boolean)) {
    const tab = record.indexOf("\t");
    const [mode = "", , id = ""] = record.slice(0, tab).split(" ");
    tree.set(record.slice(tab + 1), { mode, id });
  }
  return tree;
}

/** What the copy holds at one path: a regular file (executable or not), a symlink, or something else (a FIFO, a socket). */
type CopyEntry = { kind: "file"; mode: "100644" | "100755" } | { kind: "link" } | { kind: "other" };

/** Every non-folder entry of the copy by path, its root `.git` left out, never following a link; undefined when a folder cannot be read. */
function copyEntries(copy: string): Map<string, CopyEntry> | undefined {
  const entries = new Map<string, CopyEntry>();
  const walk = (rel: string): boolean => {
    let names;
    try {
      names = readdirSync(join(copy, rel), { withFileTypes: true });
    } catch {
      return false;
    }
    for (const name of names) {
      const path = rel === "" ? name.name : `${rel}/${name.name}`;
      if (path === ".git") continue;
      if (name.isDirectory()) {
        if (!walk(path)) return false;
      } else if (name.isSymbolicLink()) {
        entries.set(path, { kind: "link" });
      } else if (name.isFile()) {
        const stat = lstatSync(join(copy, path));
        entries.set(path, { kind: "file", mode: (stat.mode & 0o100) !== 0 ? "100755" : "100644" });
      } else {
        entries.set(path, { kind: "other" });
      }
    }
    return true;
  };
  return walk("") ? entries : undefined;
}

/**
 * The object ids git would give these regular files' content, hashed with `git hash-object --no-filters --stdin-paths` in the
 * Master's copy (so neither the Ticket's copy's config nor its .gitattributes is read). A path with a newline in it cannot go
 * through that list and is hashed by its content on stdin instead. Undefined when git fails.
 */
function hashFiles(master: string, copy: string, paths: string[]): Map<string, string> | undefined {
  const trusted = trustedGitDir(master);
  const run = (args: string[], input: string | Buffer): string[] | undefined => {
    const command = safeGitCommand(master, trusted, args);
    if ("refused" in command) return undefined;
    const r = spawnSync(command.file, command.args, { cwd: master, env: command.env, input, encoding: "utf8", maxBuffer: MAX_GIT_OUTPUT });
    return r.status === 0 ? (r.stdout ?? "").split("\n").filter(Boolean) : undefined;
  };
  const ids = new Map<string, string>();
  const listable = paths.filter((p) => !p.includes("\n"));
  const listed = listable.length === 0 ? [] : run(["hash-object", "--no-filters", "--stdin-paths"], listable.map((p) => `${join(copy, p)}\n`).join(""));
  if (listed === undefined || listed.length !== listable.length) return undefined;
  listable.forEach((p, i) => ids.set(p, listed[i]));
  for (const p of paths.filter((q) => q.includes("\n"))) {
    const one = run(["hash-object", "--no-filters", "--stdin"], readFileSync(join(copy, p)));
    if (one === undefined) return undefined;
    ids.set(p, one[0]);
  }
  return ids;
}

/** The object id of a symlink's target text, which is what git stores for a link. */
function hashLink(master: string, copy: string, path: string): string | undefined {
  const command = safeGitCommand(master, trustedGitDir(master), ["hash-object", "--no-filters", "--stdin"]);
  if ("refused" in command) return undefined;
  const r = spawnSync(command.file, command.args, { cwd: master, env: command.env, input: readlinkSync(join(copy, path)), encoding: "utf8" });
  return r.status === 0 ? (r.stdout ?? "").trim() : undefined;
}

/** The paths (of `paths`) the BASE's .gitignore files ignore, applied in a throwaway repo that holds only those files; undefined when git fails. */
function ignoredByBase(master: string, tree: Map<string, BaseEntry>, paths: string[]): Set<string> | undefined {
  if (paths.length === 0) return new Set();
  const repo = neutralRepo();
  try {
    for (const [path, entry] of tree) {
      if (path.split("/").pop() !== ".gitignore" || (entry.mode !== "100644" && entry.mode !== "100755")) continue;
      const blob = gitSync(master, trustedGitDir(master), ["cat-file", "blob", entry.id], MAX_GIT_OUTPUT);
      if (blob.status !== 0) return undefined;
      repo.put(path, blob.stdout);
    }
    const r = repo.run(["-c", "core.excludesFile=/dev/null", "check-ignore", "--no-index", "-z", "--stdin"], paths.join("\0") + "\0");
    if (r.status !== 0 && r.status !== 1) return undefined;
    return new Set(r.stdout.split("\0").filter(Boolean));
  } finally {
    repo.done();
  }
}

/**
 * Everything the Ticket's copy changed since `base`, compared with the base tree of the Master's copy (see the file's header);
 * undefined when it cannot be decided (git fails, a folder cannot be read), which never passes.
 */
export function copyChanges(master: string, copy: string, base: string): CopyChanges | undefined {
  const tree = baseTree(master, base);
  const entries = copyEntries(copy);
  if (tree === undefined || entries === undefined) return undefined;
  const changed = new Set<string>();
  const regular = [...tree.keys()].filter((p) => entries.get(p)?.kind === "file" && tree.get(p)?.mode !== "160000");
  const ids = hashFiles(master, copy, regular);
  if (ids === undefined) return undefined;
  for (const [path, entry] of tree) {
    if (entry.mode === "160000") continue;
    const here = entries.get(path);
    if (here === undefined || here.kind === "other") changed.add(path);
    else if (here.kind === "link") {
      if (entry.mode !== "120000" || hashLink(master, copy, path) !== entry.id) changed.add(path);
    } else if (entry.mode !== here.mode || ids.get(path) !== entry.id) changed.add(path);
  }
  const added = [...entries.keys()].filter((p) => !tree.has(p) && !RUNNER_FILES.includes(p));
  const ignored = ignoredByBase(master, tree, added);
  if (ignored === undefined) return undefined;
  const fresh = new Set(added.filter((p) => !ignored.has(p)));
  for (const path of fresh) changed.add(path);
  for (const path of RUNNER_FILES) changed.delete(path);
  return { master, copy, base, files: [...changed].sort(), fresh, baseIds: new Map([...tree].map(([path, entry]) => [path, entry.id])) };
}

/** The file's text at the base commit ("" when the base has none), read from the Master's copy; undefined when git fails. */
export function baseText(changes: CopyChanges, file: string): string | undefined {
  const id = changes.baseIds.get(file);
  if (id === undefined) return "";
  const r = gitSync(changes.master, trustedGitDir(changes.master), ["cat-file", "blob", id], MAX_GIT_OUTPUT);
  return r.status === 0 ? r.stdout : undefined;
}

/** A hunk header of a zero-context diff: the first added line's number in the copy. */
const HUNK = /^@@ -\S+ \+(\d+)/;

/**
 * The lines the copy's file added since the base: a zero-context no-index diff of the base's text against the copy's file
 * (both written into a throwaway repo, so no config or attribute of the copy is read). A file that is not a regular file
 * reachable without a link has none to judge. Undefined when the base's text or the copy's file cannot be read, or git fails.
 */
export function addedLines(changes: CopyChanges, file: string): AddedLine[] | undefined {
  if (!reachableWithoutLinks(changes.copy, file, false) || lstatSync(join(changes.copy, file), { throwIfNoEntry: false }) === undefined) return [];
  const before = baseText(changes, file);
  if (before === undefined) return undefined;
  let now: Buffer;
  try {
    now = readFileSync(join(changes.copy, file));
  } catch {
    return undefined;
  }
  const repo = neutralRepo();
  try {
    repo.put("before", before);
    repo.put("after", now);
    const r = repo.run(["diff", "--no-index", "--no-ext-diff", "--no-textconv", "--no-color", "-U0", "--", "before", "after"]);
    if (r.status !== 0 && r.status !== 1) return undefined;
    const added: AddedLine[] = [];
    let next: number | undefined;
    for (const text of r.stdout.split("\n")) {
      const hunk = HUNK.exec(text);
      if (hunk) next = Number(hunk[1]);
      else if (next !== undefined && text.startsWith("+")) {
        added.push({ line: next, text: text.slice(1) });
        next += 1;
      }
    }
    return added;
  } finally {
    repo.done();
  }
}
