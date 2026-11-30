import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, tempDir } from "../harness.ts";
import { passingChange, queue, runner, setup, workerChanges, type Run } from "../runner-setup.ts";

/** Two Workers at a time (GUILD_CONFIG reaches the Runner). */
function twoWorkers(t: Run): void {
  const file = join(tempDir("guild-config-"), "guild.config.json");
  writeFileSync(file, JSON.stringify({ workers: 2 }));
  t.env.GUILD_CONFIG = file;
}

/** When a Ticket's Worker started or ended, from a STUB_WORK_LOG of "<start|end> <ticket> <ms>" lines. */
function when(log: string, kind: "start" | "end", ticket: string): number {
  const line = log.split("\n").find((l) => l.startsWith(`${kind} ${ticket} `));
  assert.ok(line, `${kind} ${ticket} is in the log`);
  return Number(line.split(" ")[2]);
}

/** Queue H-02, H-03 and H-04 with these `touches:` lists; two Workers, each working 600 ms. Returns the Worker log's path. */
async function queueThree(t: Run, touches: Record<string, string[] | undefined>): Promise<string> {
  for (const id of ["H-02", "H-03", "H-04"]) await queue(t, id, "builder", { touches: touches[id] });
  workerChanges(t, passingChange, "H-02");
  workerChanges(t, { "src/three.ts": "export const three = 3;\n" }, "H-03");
  workerChanges(t, { "src/four.ts": "export const four = 4;\n" }, "H-04");
  twoWorkers(t);
  t.env.STUB_WORK_LOG = join(tempDir("guild-touches-"), "work.log");
  t.env.STUB_WORK_MS = "600";
  return t.env.STUB_WORK_LOG;
}

test("two Tickets that touch the same file never run together: the later one waits, a Ticket that touches other files runs beside the first, and one line says why", async () => {
  const t = setup();
  const log = await queueThree(t, { "H-02": ["src/shared.ts", "src/a.ts"], "H-03": ["src/shared.ts"], "H-04": ["src/other.ts"] });
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const text = readFileSync(log, "utf8");
  assert.ok(when(text, "start", "H-03") >= when(text, "end", "H-02"), "H-03 started only after H-02's Worker ended");
  assert.ok(when(text, "start", "H-04") < when(text, "end", "H-02"), "H-04 ran beside H-02");
  assert.equal(r.stdout.match(/H-03: waits for H-02 \(both touch src\/shared\.ts\)/g)?.length, 1, r.stdout);
  for (const id of ["H-02", "H-03", "H-04"]) assert.match(r.stdout, new RegExp(`${id}: held`));
});

test("Tickets with no touches never wait for each other (today's behaviour)", async () => {
  const t = setup();
  const log = await queueThree(t, {});
  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  const text = readFileSync(log, "utf8");
  assert.ok(when(text, "start", "H-03") < when(text, "end", "H-02"), "H-03 ran beside H-02");
  assert.doesNotMatch(r.stdout, /waits for/);
});
