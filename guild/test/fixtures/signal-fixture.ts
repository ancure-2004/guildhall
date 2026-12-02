/**
 * For processes.test.ts: a process that waits until a signal stops it, with one child started through the
 * harness that the signal must stop too. SIGNAL_FIXTURE_DIR gets sleep.pid, then ready once the handlers are in place.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startProcess } from "../processes.ts";

const dir = process.env.SIGNAL_FIXTURE_DIR?.trim() || "";
if (!dir) throw new Error("SIGNAL_FIXTURE_DIR must be set and non-empty");
const child = startProcess("sleep", ["1000"], { stdio: "ignore" });
writeFileSync(join(dir, "sleep.pid"), String(child.pid));
writeFileSync(join(dir, "ready"), "");
setInterval(() => {}, 1000);
