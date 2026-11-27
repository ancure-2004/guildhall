import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, startGuild, test, until } from "./harness.ts";
import { boardHome } from "./board-setup.ts";

const once = (w: number, h: number, extra: string[] = []) => ["board", "--once", "--width", String(w), "--height", String(h), ...extra];
const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[`);

test("board --once prints one frame with every section, from a Home with Tickets in every state", async () => {
  const f = await boardHome();
  try {
    const r = await runGuild(once(50, 30), { env: f.t.env });
    assert.equal(r.code, 0, r.stderr);
    const out = r.stdout;
    assert.match(out, /^╭─ guild board ─+ \d\d:\d\d ─╮$/m);
    assert.match(out, /Runner ● running +slots 2\/2/);
    assert.match(out, /^├─ Running ─+┤$/m);
    assert.match(out, /H-02 builder +att 2\/3 +turn 23\/80/);
    assert.match(out, /^├─ Verifier queue ─+┤$/m);
    assert.match(out, /1\. H-03 .*verifying/);
    assert.match(out, /2\. H-04 .*waiting/);
    assert.match(out, /^├─ Ready \(today\) ─+┤$/m);
    assert.match(out, /✓ H-10 +PR #18/);
    assert.match(out, /^├─ Blocked ─+┤$/m);
    assert.match(out, /✗ H-20 +Seam tests: exit 2/);
    assert.match(out, /^├─ Requests ─+┤$/m);
    assert.match(out, /3 queued · 1 found today \(1 ⚠\)/);
    assert.match(out, /^╰─+╯$/m);
  } finally {
    f.stop();
  }
});

test("board shows a Runner that is not running and empty sections", async () => {
  const f = await boardHome();
  f.stop();
  const r = await runGuild(once(50, 30), { env: { ...f.t.env, GUILD_STATE: join(f.t.state, "nowhere") } });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /Runner ○ not running/);
  assert.match(r.stdout, /│ none +│/);
});

test("no line is wider than --width, at 45, 60 and 70, even with long reasons", async () => {
  const f = await boardHome({ blocked: 2 });
  try {
    for (const w of [45, 60, 70]) {
      const r = await runGuild(once(w, 30), { env: f.t.env });
      assert.equal(r.code, 0, r.stderr);
      const lines = r.stdout.trimEnd().split("\n");
      for (const line of lines) assert.equal([...line].length, w, `width ${w}: ${line}`);
    }
  } finally {
    f.stop();
  }
});

test("a short pane keeps Running and Blocked rows and shrinks the rest to +N more", async () => {
  const f = await boardHome({ ready: 5, blocked: 3 });
  try {
    const r = await runGuild(once(50, 18), { env: f.t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02 builder/);
    for (const id of ["H-20", "H-21", "H-22"]) assert.match(r.stdout, new RegExp(`✗ ${id}`));
    assert.match(r.stdout, /\+\d+ more/);
    assert.ok(r.stdout.trimEnd().split("\n").length <= 18, r.stdout);
    const tall = await runGuild(once(50, 40), { env: f.t.env });
    assert.doesNotMatch(tall.stdout, /\+\d+ more/);
    assert.match(tall.stdout, /✓ H-14/);
  } finally {
    f.stop();
  }
});

test("no colour codes when stdout is not a terminal, colour with --color, and nothing written to the Backlog", async () => {
  const f = await boardHome();
  try {
    const before = readFileSync(f.t.env.GUILD_BACKLOG, "utf8");
    const plain = await runGuild(once(50, 30), { env: f.t.env });
    assert.doesNotMatch(plain.stdout, ANSI);
    const colour = await runGuild(once(50, 30, ["--color"]), { env: f.t.env });
    assert.match(colour.stdout, new RegExp(`${ESC}\\[3[123]m`));
    assert.equal(readFileSync(f.t.env.GUILD_BACKLOG, "utf8"), before);
    const quiet = await runGuild(once(50, 30, ["--color"]), { env: { ...f.t.env, NO_COLOR: "1" } });
    assert.doesNotMatch(quiet.stdout, ANSI);
  } finally {
    f.stop();
  }
});

test("without --once it redraws and, on Ctrl-C, shows the cursor again and exits 0", async () => {
  const f = await boardHome();
  try {
    const run = startGuild(["board", "--screen", "--width", "50", "--height", "30", "--every", "1"], { env: f.t.env });
    let out = "";
    run.child.stdout?.on("data", (d) => (out += d));
    await until(() => (out.match(/guild board/g) ?? []).length >= 2, 20_000);
    assert.ok(out.includes("\x1b[?25l"), "cursor hidden");
    run.child.kill("SIGINT");
    const r = await run.result;
    assert.equal(r.code, 0, r.stderr);
    assert.ok(r.stdout.endsWith("\x1b[?25h\x1b[?1049l"), "cursor and screen restored last");
  } finally {
    f.stop();
  }
});

test("a bad option is refused in one line", async () => {
  const r = await runGuild(["board", "--width", "nope"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /guild board: /);
});
