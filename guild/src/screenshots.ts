/**
 * The screenshots a Verifier left in an Attempt's Evidence folder (day-4 ticket 10, and the base run's of ticket 12): the one walker
 * that delivery and the before run both use, so the list of what counts as a screenshot is in one place. The folders are written by
 * boxed code, so they are read without following a link: only regular image files of a sane size whose first bytes match their extension.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The folder under an Attempt's Evidence folder that holds the base run's screenshots (gate-before.ts); the branch's walk skips it. */
export const BEFORE_FOLDER = "before";

/** The folder Playwright's HTML report keeps copies of the screenshots in (`journeys/report/data/<hash>.png`); they repeat the results' images, so the walk skips it. */
const REPORT_FOLDER = "journeys/report";

/** The biggest screenshot that is uploaded: 10 MB. */
const MAX_SHOT_BYTES = 10 * 1024 * 1024;

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

/** A journey's name: a screenshot's path without its extension (`checkout/cart.png` is `checkout/cart`). */
export const journeyOf = (rel: string): string => rel.replace(/\.[^./]+$/, "");

/** Whether a file's first bytes are the image kind its extension says (PNG, JPEG, GIF or WebP): a text file named .png is not a screenshot. */
function hasMagic(head: Buffer, name: string): boolean {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "png") return head.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (ext === "jpg" || ext === "jpeg") return head.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  if (ext === "gif") return /^GIF8[79]a$/.test(head.subarray(0, 6).toString("latin1"));
  if (ext === "webp") return head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
  return false;
}

/** The screenshots under `dir` (relative paths, sorted); the top-level BEFORE_FOLDER and the report folder are skipped, the rest of the tree is walked. */
export function screenshotsIn(dir: string): string[] {
  const found: string[] = [];
  const walk = (rel: string): void => {
    let names;
    try {
      names = readdirSync(join(dir, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) {
      const path = rel === "" ? n.name : `${rel}/${n.name}`;
      if (n.isDirectory()) { if (path !== BEFORE_FOLDER && path !== REPORT_FOLDER) walk(path); }
      else if (n.isFile() && IMAGE.test(n.name) && lstatSync(join(dir, path)).size <= MAX_SHOT_BYTES && hasMagic(readFileSync(join(dir, path)).subarray(0, 12), n.name)) found.push(path);
    }
  };
  walk("");
  return found.sort();
}
