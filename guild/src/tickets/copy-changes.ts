/**
 * What a Ticket's copy changed since the base commit, decided WITHOUT trusting the copy's git (day-4 ticket 16; ADR 0008). A boxed
 * program owns everything in its copy's `.git` (config, attributes, hooks, objects, refs, replace refs), so the Runner never runs
 * git there. Instead:
 * - the base's files, modes, blob ids and sizes come from the Master's copy (`git ls-tree`, git-safe.ts);
 * - a file whose size differs from the base blob's is changed without being read; a file of the same size is hashed by its content
 *   with `git hash-object --no-filters`, run in the Master's copy, so the copy's config and `.gitattributes` are never read (no
 *   filter, no textconv, no end-of-line conversion); a symlink is hashed as its target text, never followed; a file over HASH_CAP is
 *   never read: it counts as changed (size and mtime stand for it in the signature);
 * - a file the base does not have counts as added unless the BASE's own `.gitignore` files ignore it (read from the base's blobs and
 *   applied in a throwaway empty repo, never from the copy), and the Runner's own `.agents/hooks.json` is left out;
 * - a base file missing from the copy, or with another mode or id, is deleted or changed; a submodule path must still be a folder.
 * `signature` fingerprints every changed path's content, so the Gate can run it again after its last step and see what a step changed.
 * Added lines for the "no switching checks off" step come from a no-index diff of the base's blob against the copy's file, in the
 * same kind of throwaway repo. Every git call has a time limit. Nothing here writes outside a throwaway folder.
 */
import { runSync } from "../runner/steps.ts";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { gitSync, gitUntrustedCopy, trustedGitDir } from "../sandbox/git-safe.ts";
import { MAX_GIT_OUTPUT, neutralRepo } from "../project/neutral-repo.ts";
import { reachableWithoutLinks } from "../sandbox/regular-file.ts";

/** Files the Runner writes into a Ticket's copy itself (the Rails): never judged as the Worker's change. */
export const RUNNER_FILES = [".agents/hooks.json", ".claude/settings.local.json", ".opencode/plugin/guildhall.ts", ".opencode/opencode.json"];

/** A file bigger than this (50 MB) is never hashed: it counts as changed, and size and mtime stand for its content. */
export const HASH_CAP = 50 * 1024 * 1024;

/** A code file bigger than this (5 MB) is never read for its added lines: the Gate refuses it as unreadable. */
export const READ_CAP = 5 * 1024 * 1024;

/** How long one hashing git call may run before it is killed and the Gate cannot decide: 2 minutes. */
const HASH_TIMEOUT_MS = 2 * 60_000;

/** One entry of the base tree: its mode ("100644", "100755", "120000", "160000" for a submodule), object id and size (-1 for a submodule). */
type BaseEntry = { mode: string; id: string; size: number };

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
  /** The files (and links) the copy holds that the base does not have and the base's `.gitignore` files ignore: installed tools, caches, build output. Sorted. */
  ignored: string[];
  /** The base's blob ids by path, for reading a file's text at the base. */
  baseIds: Map<string, string>;
  /** A fingerprint of every changed path's content and mode, to compare with a later run (changesBetween). */
  signature: Map<string, string>;
};

/** A line the copy added to a file, by its number in the copy and its text. */
export type AddedLine = { line: number; text: string };

/**
 * Whether the Project's drive keeps the executable bit: the Master's copy's own core.fileMode (git sets it false when it
 * clones onto a drive like NTFS, where every file shows executable). Read from the Master's copy, never the Ticket's.
 */
function keepsExecBit(master: string): boolean {
  const r = gitSync(master, trustedGitDir(master), ["config", "--get", "core.fileMode"], MAX_GIT_OUTPUT);
  return r.stdout?.trim().toLowerCase() !== "false";
}

/** On a drive that keeps no executable bit, a file's mode is not on the drive to read: like git, take the base's mode for a file the base has, and 100644 for a new one, so content alone decides. */
function takeBaseModes(entries: Map<string, CopyEntry>, tree: Map<string, BaseEntry>): void {
  for (const [path, entry] of entries) {
    if (entry.kind !== "file") continue;
    const was = tree.get(path)?.mode;
    entries.set(path, { ...entry, mode: was === "100755" ? "100755" : "100644" });
  }
}

/** The base commit's tree, every file by path with its size (`git ls-tree -r -l`, run in the Master's copy); undefined when git fails. */
function baseTree(master: string, base: string): Map<string, BaseEntry> | undefined {
  const r = gitSync(master, trustedGitDir(master), ["ls-tree", "-r", "-l", "-z", "--full-tree", base], MAX_GIT_OUTPUT);
  if (r.status !== 0) return undefined;
  const tree = new Map<string, BaseEntry>();
  for (const record of r.stdout.split("\0").filter(Boolean)) {
    const tab = record.indexOf("\t");
    const [mode = "", , id = "", size = "-"] = record.slice(0, tab).split(/\s+/);
    tree.set(record.slice(tab + 1), { mode, id, size: size === "-" ? -1 : Number(size) });
  }
  return tree;
}

/** What the copy holds at one path: a regular file (executable or not) with its size and mtime, a symlink, or something else (a FIFO, a socket). */
type CopyEntry = { kind: "file"; mode: "100644" | "100755"; size: number; mtimeMs: number } | { kind: "link" } | { kind: "other" };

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
        entries.set(path, { kind: "file", mode: (stat.mode & 0o100) !== 0 ? "100755" : "100644", size: stat.size, mtimeMs: stat.mtimeMs });
      } else {
        entries.set(path, { kind: "other" });
      }
    }
    return true;
  };
  return walk("") ? entries : undefined;
}

/** `git hash-object` in the Master's copy with these arguments and input: the ids it printed, or undefined when it failed or timed out. */
function hashRun(master: string, args: string[], input: string | Buffer): string[] | undefined {
  const trusted = trustedGitDir(master);
  if (trusted === undefined) throw new Error(`${master}/.git is not a git folder`);
  const command = gitUntrustedCopy(master, trusted, args);
  if ("refused" in command) return undefined;
  const r = runSync(command.file, command.args, { cwd: master, env: command.env, input, encoding: "utf8", maxBuffer: MAX_GIT_OUTPUT, timeout: HASH_TIMEOUT_MS, killSignal: "SIGKILL" });
  return r.status === 0 ? (r.stdout ?? "").split("\n").filter(Boolean) : undefined;
}

/**
 * The object ids git would give these regular files' content (`hash-object --no-filters --stdin-paths` in the Master's copy, so
 * neither the Ticket's copy's config nor its .gitattributes is read). A path with a newline in it cannot go through that list and
 * is hashed by its content on stdin instead. Undefined when git fails.
 */
function hashFiles(master: string, copy: string, paths: string[]): Map<string, string> | undefined {
  const ids = new Map<string, string>();
  const listable = paths.filter((p) => !p.includes("\n"));
  const listed = listable.length === 0 ? [] : hashRun(master, ["hash-object", "--no-filters", "--stdin-paths"], listable.map((p) => `${join(copy, p)}\n`).join(""));
  if (listed === undefined || listed.length !== listable.length) return undefined;
  listable.forEach((p, i) => ids.set(p, listed[i]));
  for (const p of paths.filter((q) => q.includes("\n"))) {
    const one = hashRun(master, ["hash-object", "--no-filters", "--stdin"], readFileSync(join(copy, p)));
    if (one === undefined) return undefined;
    ids.set(p, one[0]);
  }
  return ids;
}

/** The object id of a symlink's target text, which is what git stores for a link. */
function hashLink(master: string, copy: string, path: string): string | undefined {
  return hashRun(master, ["hash-object", "--no-filters", "--stdin"], readlinkSync(join(copy, path)))?.[0];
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

/** Whether a submodule path is still a folder in the copy (a file, a link or nothing there is a swap). */
function isFolder(copy: string, path: string): boolean {
  return lstatSync(join(copy, path), { throwIfNoEntry: false })?.isDirectory() === true;
}

/**
 * Everything the Ticket's copy changed since `base`, compared with the base tree of the Master's copy (see the file's header);
 * undefined when it cannot be decided (git fails or times out, a folder cannot be read), which never passes.
 */
export function copyChanges(master: string, copy: string, base: string): CopyChanges | undefined {
  const tree = baseTree(master, base);
  const entries = copyEntries(copy);
  if (tree === undefined || entries === undefined) return undefined;
  if (!keepsExecBit(master)) takeBaseModes(entries, tree);
  const added = [...entries.keys()].filter((p) => !tree.has(p) && !RUNNER_FILES.includes(p));
  const ignored = ignoredByBase(master, tree, added);
  if (ignored === undefined) return undefined;
  const fresh = new Set(added.filter((p) => !ignored.has(p)));
  const changed = new Set<string>(fresh);
  const sameSize: string[] = [];
  for (const [path, entry] of tree) {
    const here = entries.get(path);
    if (entry.mode === "160000") {
      if (here !== undefined || !isFolder(copy, path)) changed.add(path);
    } else if (here === undefined || here.kind === "other") {
      changed.add(path);
    } else if (here.kind === "link") {
      if (entry.mode !== "120000" || hashLink(master, copy, path) !== entry.id) changed.add(path);
    } else if (entry.mode !== here.mode || entry.size !== here.size || here.size > HASH_CAP) {
      changed.add(path);
    } else {
      sameSize.push(path);
    }
  }
  const same = hashFiles(master, copy, sameSize);
  if (same === undefined) return undefined;
  for (const path of sameSize) if (same.get(path) !== tree.get(path)?.id) changed.add(path);
  const files = [...changed].sort();
  const signature = signatureOf(master, copy, files, entries);
  if (signature === undefined) return undefined;
  const ignoredFiles = added.filter((p) => ignored.has(p)).sort();
  return { master, copy, base, files, fresh, ignored: ignoredFiles, baseIds: new Map([...tree].map(([path, entry]) => [path, entry.id])), signature };
}

/** A fingerprint of each changed path: its content id and mode, its link target, `size:mtime` for a file over HASH_CAP, or `gone`; undefined when hashing fails. */
function signatureOf(master: string, copy: string, files: string[], entries: Map<string, CopyEntry>): Map<string, string> | undefined {
  const small = files.filter((p) => {
    const here = entries.get(p);
    return here?.kind === "file" && here.size <= HASH_CAP;
  });
  const ids = hashFiles(master, copy, small);
  if (ids === undefined) return undefined;
  const signature = new Map<string, string>();
  for (const path of files) {
    const here = entries.get(path);
    if (here === undefined) signature.set(path, "gone");
    else if (here.kind === "link") signature.set(path, `link ${readlinkSync(join(copy, path))}`);
    else if (here.kind === "other") signature.set(path, "other");
    else signature.set(path, here.size > HASH_CAP ? `big ${here.mode} ${here.size} ${here.mtimeMs}` : `${here.mode} ${ids.get(path) ?? ""}`);
  }
  return signature;
}

/** The paths whose fingerprint differs between two runs of copyChanges on the same copy (changed, added, removed, or a changed file edited again), sorted. */
export function changesBetween(before: CopyChanges, after: CopyChanges): string[] {
  const paths = new Set([...before.signature.keys(), ...after.signature.keys()]);
  return [...paths].filter((p) => before.signature.get(p) !== after.signature.get(p)).sort();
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
 * reachable without a link has none to judge. Undefined when the base's text or the copy's file cannot be read, is over
 * READ_CAP, or git fails.
 */
export function addedLines(changes: CopyChanges, file: string): AddedLine[] | undefined {
  const stat = reachableWithoutLinks(changes.copy, file, false) ? lstatSync(join(changes.copy, file), { throwIfNoEntry: false }) : undefined;
  if (stat === undefined) return [];
  if (stat.size > READ_CAP) return undefined;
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
