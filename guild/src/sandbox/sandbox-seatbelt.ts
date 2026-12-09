/**
 * macOS Seatbelt (`sandbox-exec`) backend for `sandbox.ts` (Spec 0005, macos-compatibility.1).
 * Pure module: builds a deny-default SBPL profile with `-D` parameters (no inline path escaping),
 * discovers `sandbox-exec`, and constructs the Seatbelt command, args, and environment.
 * Writes nothing to disk itself.
 */
import { existsSync, realpathSync } from "node:fs";
import { basename, delimiter, dirname, join } from "node:path";
import { executable, HOME_DIRS, HOME_FILES } from "./sandbox.ts";

/** The `mktemp` shim for a Box's bin dir: Apple's mktemp ignores TMPDIR and picks the host's per-user temp dir, which the profile denies. */
export const MKTEMP_SHIM = `#!/bin/sh
[ -n "$TMPDIR" ] || exec /usr/bin/mktemp "$@"
skip= opts=1
for a; do
  if [ -n "$skip" ]; then skip=; continue; fi
  case $opts$a in
    1--) opts= ;;
    1--tmpdir*) exec /usr/bin/mktemp "$@" ;;
    1--*) ;;
    1-?*)
      o=\${a#-}
      o=\${a#-"\${o%%[pt]*}"}
      case $o in
        p*) exec /usr/bin/mktemp "$@" ;;
        t) skip=1 ;;
      esac
      ;;
    *) exec /usr/bin/mktemp "$@" ;;
  esac
done
exec /usr/bin/mktemp -p "$TMPDIR" "$@"
`;

/** System directories every Box may read. */
export const SYSTEM_READ_ROOTS: readonly string[] = [
  "/bin",
  "/sbin",
  "/usr",
  "/System",
  "/Library",
  "/opt",
  "/private/etc",
  "/private/var/db",
  "/private/var/select",
];

/** Default macOS `sandbox-exec` path. */
const DEFAULT_SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/** Fallback Xcode/CLT developer directories when `DEVELOPER_DIR` is unset. */
const DEFAULT_DEVELOPER_DIRS = ["/Applications/Xcode.app/Contents/Developer", "/Library/Developer/CommandLineTools"];

/** Container engine directories under `$HOME` denied inside the Box. */
const ENGINE_HOME_DIRS = [".docker", ".colima", ".orbstack"];

/** Container engine sockets outside `$HOME` denied inside the Box. */
const ENGINE_SOCKETS = ["/private/var/run/docker.sock", "/private/var/run/com.docker.vmnetd.sock", "/var/run/docker.sock"];

/** Base deny-default SBPL policy: processes, sysctls, system services, devices, and open egress. */
const SBPL_BASE = `(version 1)
(deny default)

(allow process-exec)
(allow process-fork)
(allow signal (target same-sandbox))
(allow process-info* (target same-sandbox))

(allow sysctl-read
  (sysctl-name "hw.activecpu")
  (sysctl-name "hw.byteorder")
  (sysctl-name "hw.cpufamily")
  (sysctl-name "hw.cputype")
  (sysctl-name "hw.logicalcpu")
  (sysctl-name "hw.logicalcpu_max")
  (sysctl-name "hw.machine")
  (sysctl-name "hw.memsize")
  (sysctl-name "hw.model")
  (sysctl-name "hw.ncpu")
  (sysctl-name "hw.pagesize")
  (sysctl-name "hw.physicalcpu")
  (sysctl-name "hw.physicalcpu_max")
  (sysctl-name "kern.argmax")
  (sysctl-name "kern.hostname")
  (sysctl-name "kern.maxfilesperproc")
  (sysctl-name "kern.maxproc")
  (sysctl-name "kern.osproductversion")
  (sysctl-name "kern.osrelease")
  (sysctl-name "kern.ostype")
  (sysctl-name "kern.osversion")
  (sysctl-name "kern.version")
  (sysctl-name "vm.loadavg"))

(allow ipc-posix-sem)
(allow ipc-posix-shm-read* (ipc-posix-name "apple.shm.notification_center"))

(allow mach-lookup
  (global-name "com.apple.system.opendirectoryd.libinfo")
  (global-name "com.apple.system.opendirectoryd.membership")
  (global-name "com.apple.system.DirectoryService.libinfo_v1")
  (global-name "com.apple.system.logger")
  (global-name "com.apple.system.notification_center")
  (global-name "com.apple.bsd.dirhelper")
  (global-name "com.apple.logd")
  (global-name "com.apple.secinitd")
  (global-name "com.apple.trustd")
  (global-name "com.apple.SecurityServer")
  (global-name "com.apple.networkd")
  (global-name "com.apple.SystemConfiguration.DNSConfiguration")
  (global-name "com.apple.SystemConfiguration.configd"))

(allow file-read-metadata)
(allow file-read* (literal "/"))

(allow pseudo-tty)
(allow file-read* file-write* file-ioctl
  (literal "/dev/null")
  (literal "/dev/zero")
  (literal "/dev/tty")
  (literal "/dev/ptmx")
  (literal "/dev/dtracehelper")
  (regex #"^/dev/ttys[0-9]+$"))
(allow file-read* (literal "/dev/random") (literal "/dev/urandom"))
(allow file-read-data file-write-data (subpath "/dev/fd"))

(allow network*)`;

/** The `sandbox-exec` binary: `$GUILD_SANDBOX_EXEC` when set and executable, else `/usr/bin/sandbox-exec`. */
export function sandboxExecBinary(): string | undefined {
  const configured = process.env.GUILD_SANDBOX_EXEC;
  if (configured !== undefined && configured !== "") return executable(configured) ? configured : undefined;
  return executable(DEFAULT_SANDBOX_EXEC) ? DEFAULT_SANDBOX_EXEC : undefined;
}

/** Collects `-D` parameter entries and returns `(param "KEY")` references. */
class Params {
  readonly entries: [string, string][] = [];

  /** Registers `value` under a unique `prefix_N` key and returns its SBPL `(param "...")` reference. */
  ref(prefix: string, value: string): string {
    const key = `${prefix}_${String(this.entries.length)}`;
    this.entries.push([key, value]);
    return `(param "${key}")`;
  }
}

/** Formats `(allow <ops> (subpath ...))` for a non-empty list of parameter references. */
function allowSubpaths(operations: string, refs: readonly string[]): string[] {
  if (refs.length === 0) return [];
  return [`(allow ${operations}\n${refs.map((r) => `  (subpath ${r})`).join("\n")})`];
}

/** Input to `buildSeatbeltProfile`. */
export type SeatbeltProfileInput = {
  readableRoots: readonly string[];
  writableRoots: readonly string[];
  realHome: string;
  homeRoot: string;
  denyRealHome: boolean;
};

/** Built SBPL profile text and its `-D` parameter pairs. */
export type SeatbeltProfile = {
  profile: string;
  params: readonly (readonly [string, string])[];
};

/** Resolves symlinks for Seatbelt `-D` params (`/tmp` -> `/private/tmp`), resolving parent when target is missing. */
function resolveReal(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    try {
      return join(realpathSync(dirname(p)), basename(p));
    } catch {
      return p;
    }
  }
}

/** Existing `PATH` directories safe to allow read-only inside the Box (skips empty entries, `realHome` itself, and Home private dirs). */
function pathDirs(envPath: string | undefined, realHome: string, homeRoot: string): string[] {
  const priv = HOME_DIRS.map((d) => join(homeRoot, d));
  return (envPath ?? "")
    .split(delimiter)
    .filter((d) => d !== "" && d !== realHome && !priv.some((p) => d === p || d.startsWith(`${p}/`)) && existsSync(d));
}

/** Builds a deny-default SBPL profile with `-D` parameters for all paths. */
export function buildSeatbeltProfile(input: SeatbeltProfileInput): SeatbeltProfile {
  const params = new Params();
  const developerDir = process.env.DEVELOPER_DIR;
  const fallbackDevDirs = developerDir ? [developerDir] : DEFAULT_DEVELOPER_DIRS.filter((d) => existsSync(d));
  const readRoots = [...new Set([...SYSTEM_READ_ROOTS, ...fallbackDevDirs, ...input.readableRoots].map(resolveReal))];
  const writeRoots = [...new Set(input.writableRoots.map(resolveReal))];

  const readRefs = readRoots.map((p) => params.ref("READ", p));
  const writeRefs = writeRoots.map((p) => params.ref("WRITE", p));

  const broadDenyFilters: string[] = [];
  if (input.denyRealHome && input.realHome !== "") {
    broadDenyFilters.push(`  (subpath ${params.ref("DENY_HOME", resolveReal(input.realHome))})`);
  }
  for (const dir of HOME_DIRS) {
    broadDenyFilters.push(`  (subpath ${params.ref("DENY_PRIV", resolveReal(join(input.homeRoot, dir)))})`);
  }
  for (const file of HOME_FILES) {
    broadDenyFilters.push(`  (literal ${params.ref("DENY_PRIV_FILE", resolveReal(join(input.homeRoot, file)))})`);
  }

  const narrowDenyFilters: string[] = [];
  if (input.realHome !== "") {
    for (const dir of ENGINE_HOME_DIRS) {
      narrowDenyFilters.push(`  (subpath ${params.ref("DENY_ENGINE", resolveReal(join(input.realHome, dir)))})`);
    }
  }
  for (const sock of ENGINE_SOCKETS) {
    narrowDenyFilters.push(`  (literal ${params.ref("DENY_SOCK", sock)})`);
  }

  const profile = [
    SBPL_BASE,
    `(deny file-read* file-write*\n${broadDenyFilters.join("\n")})`,
    ...allowSubpaths("file-read* file-map-executable", readRefs),
    ...allowSubpaths("file-read* file-write* file-map-executable", writeRefs),
    `(deny file-read* file-write*\n${narrowDenyFilters.join("\n")})`,
    "",
  ].join("\n");

  return { profile, params: params.entries };
}

/** Builds the Seatbelt `sandbox-exec` arguments and environment for a boxed command. */
export function seatbeltCommand(
  argv: string[],
  input: SeatbeltProfileInput,
  env: NodeJS.ProcessEnv,
  tmpdir: string,
  binDir?: string,
): { file: string; args: string[]; env: NodeJS.ProcessEnv } {
  const { profile, params } = buildSeatbeltProfile({
    ...input,
    readableRoots: [...input.readableRoots, ...pathDirs(env.PATH, input.realHome, input.homeRoot)],
  });
  const paramArgs = params.flatMap(([key, value]) => ["-D", `${key}=${value}`]);
  const pathPrefix = binDir !== undefined && binDir !== "" ? `${binDir}${delimiter}` : "";
  const boxedEnv: NodeJS.ProcessEnv = {
    ...env,
    TMPDIR: tmpdir,
    xcrun_db: join(tmpdir, "xcrun_db"),
    ...(pathPrefix !== "" ? { PATH: `${pathPrefix}${env.PATH ?? ""}` } : {}),
  };
  return {
    file: sandboxExecBinary() ?? DEFAULT_SANDBOX_EXEC,
    args: ["-p", profile, ...paramArgs, "--", ...argv],
    env: boxedEnv,
  };
}
