/**
 * The Master's own GUILD_* settings (GUILD_STATE and GUILD_PROJECTS_DIR in ~/.bashrc since 2026-11-29) must never reach a test:
 * a test that read the real state folder failed the pre-push suite on a real Ticket's spent turn budget.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { HOME_ROOT, runSync, test } from "../harness.ts";

test("a test process started with the Master's GUILD_* settings sees none of them once the harness is loaded", () => {
  const probe = `import(${JSON.stringify(join(HOME_ROOT, "guild/test/harness.ts"))}).then(() => console.log(JSON.stringify(Object.keys(process.env).filter((k) => k.startsWith("GUILD_")))));`;
  const r = runSync(process.execPath, ["--input-type=module", "-e", probe], {
    encoding: "utf8",
    env: { ...process.env, GUILD_STATE: "/nonexistent/real-state", GUILD_PROJECTS_DIR: "/nonexistent/real-projects", GUILD_HOOK_LOG: "/nonexistent/log" },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").pop() ?? "null"), []);
});
