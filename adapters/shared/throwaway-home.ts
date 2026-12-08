/**
 * Shared throwaway home and copy-cleanup helpers for isolated Workers (ADR 0006, eslint.config.js FILE_OWNERS).
 */
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MKTEMP_SHIM } from "../../guild/src/sandbox/sandbox-seatbelt.ts";

/** The folders of one Worker's throwaway copies under its records folder: the agy state, the login copy, and the macOS throwaway home. */
const COPIES = ["gemini", "agy-login", "home"];

/** Creates `<records>/home/tmp` and `<records>/home/bin/mktemp` for a macOS Seatbelt Worker's throwaway `HOME` and `TMPDIR`, returning `<records>/home`. */
export function makeThrowawayHome(records: string): string {
  const dir = join(records, "home");
  mkdirSync(join(dir, "tmp"), { recursive: true });
  mkdirSync(join(dir, "bin"), { recursive: true });
  const mktemp = join(dir, "bin", "mktemp");
  writeFileSync(mktemp, MKTEMP_SHIM);
  chmodSync(mktemp, 0o755);
  return dir;
}

/** Copy `relPath` from `realHome` into `boxHome` when it exists (for example, OAuth credentials). */
export function seedThrowawayHomeFile(boxHome: string, realHome: string, relPath: string): void {
  const src = join(realHome, relPath);
  if (!existsSync(src) || !lstatSync(src).isFile()) return;
  const dst = join(boxHome, relPath);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
}

/** Delete one Worker's throwaway copies under `records` (the agy state, the login copy, and the macOS throwaway home). */
export function removeThrowawayCopies(records: string): void {
  for (const copy of COPIES) rmSync(join(records, copy), { recursive: true, force: true });
}
