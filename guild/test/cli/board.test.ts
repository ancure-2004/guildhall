import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runGuild, startGuild, test, until } from "../harness.ts";
import { boardHome } from "../board-setup.ts";

const once = (w: number, h: number, extra: string[] = []) => ["board", "--once", "--width", String(w), "--height", String(h), ...extra];
/** Terminal columns of a line: East Asian wide characters and emoji take two, combining marks none. */
function columns(line: string): number {
  let n = 0;
  for (const ch of line) {
    const c = ch.codePointAt(0)!;
    if (/\p{M}/u.test(ch)) continue;
    n += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f300 && c <= 0x1faff) ? 2 : 1;
  }
  return n;
}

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
    assert.match(out, /▛██▜ +H-02 +builder/);
    assert.match(out, /▙▘▝▟ +att 2\/3 +turn 23\/80/);
    assert.match(out, /● BLD ▸ ○ GATE ▸ ○ REV/);
    assert.match(out, /▛▀▀▜ +H-03 +\?/);
    assert.match(out, /✓ BLD ▸ ● GATE ▸ ○ REV/);
    assert.match(out, /^├─ Verifier queue ─+┤$/m);
    assert.match(out, /1\. H-03 .*verifying/);
    assert.match(out, /2\. H-04 .*waiting/);
    assert.match(out, /^├─ Ready \(today\) ─+┤$/m);
    assert.match(out, /✓ H-10 +PR #18/);
    assert.doesNotMatch(out, /H-30/);
    assert.match(out, /^├─ Blocked ─+┤$/m);
    assert.match(out, /▛××▜ +H-20 +\?/);
    assert.match(out, /▙▄▄▟ +Seam tests: exit 2/);
    assert.match(out, /✗ BLD ▸ ○ GATE ▸ ○ REV/);
    assert.match(out, /^├─ Requests ─+┤$/m);
    assert.match(out, /3 queued · 1 found today \(1 !\)/);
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
  assert.match(r.stdout, /^├─ Running · none ─+┤$/m);
  assert.match(r.stdout, /^├─ Verifier queue · none ─+┤$/m);
});

test("no line is wider than --width, at 45, 60 and 70, with long reasons, wide glyphs and a long Ticket id", async () => {
  const f = await boardHome({ blocked: 2, long: true, wide: true });
  try {
    for (const w of [38, 45, 60, 70, 120]) {
      const r = await runGuild(once(w, 30), { env: f.t.env });
      assert.equal(r.code, 0, r.stderr);
      const lines = r.stdout.trimEnd().split("\n");
      for (const line of lines) assert.equal(columns(line), w, `width ${w}: ${line}`);
    }
  } finally {
    f.stop();
  }
});

test("a short pane keeps Running and Blocked rows, shows the rows that fit and +N more for the rest", async () => {
  const f = await boardHome({ ready: 5, blocked: 3 });
  try {
    const r = await runGuild(once(50, 28), { env: f.t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /H-02 +builder/);
    for (const id of ["H-20", "H-21", "H-22"]) assert.match(r.stdout, new RegExp(`▛××▜ +${id}`));
    assert.match(r.stdout, /✓ H-10/);
    assert.match(r.stdout, /\+4 more/);
    assert.ok(r.stdout.trimEnd().split("\n").length <= 28, r.stdout);
    const tall = await runGuild(once(50, 40), { env: f.t.env });
    assert.doesNotMatch(tall.stdout, /\+\d+ more/);
    assert.match(tall.stdout, /✓ H-14/);
  } finally {
    f.stop();
  }
});

test("a quiet board is short, and --height is honoured", async () => {
  const f = await boardHome();
  f.stop();
  const quiet = await runGuild(once(45, 30), { env: { ...f.t.env, GUILD_STATE: join(f.t.state, "nowhere") } });
  assert.ok(quiet.stdout.trimEnd().split("\n").length <= 12, quiet.stdout);
  const tight = await runGuild(once(45, 18), { env: f.t.env });
  assert.equal(tight.code, 0, tight.stderr);
  assert.ok(tight.stdout.trimEnd().split("\n").length <= 18, tight.stdout);
});

test("a long Ticket id is cut, never the attempt and turn tail", async () => {
  const f = await boardHome({ long: true });
  try {
    const r = await runGuild(once(45, 30), { env: f.t.env });
    assert.match(r.stdout, /│ {2}▛██▜ {2}H-LONG[^\n]*… +\? │/);
    assert.match(r.stdout, /│ {2}▙▘▝▟ {2}att 1\/3 +turn 0\/80 +│/);
  } finally {
    f.stop();
  }
});

test("no colour codes when stdout is not a terminal, and nothing written to the Backlog", async () => {
  const f = await boardHome();
  try {
    const before = readFileSync(f.t.env.GUILD_BACKLOG, "utf8");
    const plain = await runGuild(once(50, 30), { env: f.t.env });
    assert.doesNotMatch(plain.stdout, ANSI);
    assert.equal(readFileSync(f.t.env.GUILD_BACKLOG, "utf8"), before);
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
    assert.equal(r.stdout.split("\x1b[?25h").length - 1, 1, "restored once");
  } finally {
    f.stop();
  }
});

test("the terminal is restored on SIGHUP and SIGTERM too", async () => {
  const f = await boardHome();
  try {
    for (const signal of ["SIGHUP", "SIGTERM"] as const) {
      const run = startGuild(["board", "--screen", "--width", "50", "--height", "30"], { env: f.t.env });
      let out = "";
      run.child.stdout?.on("data", (d) => (out += d));
      await until(() => out.includes("guild board"), 20_000);
      run.child.kill(signal);
      const r = await run.result;
      assert.ok(r.stdout.endsWith("\x1b[?25h\x1b[?1049l"), `${signal}: restored last`);
    }
  } finally {
    f.stop();
  }
});

test("a closed stdout ends the board cleanly", async () => {
  const f = await boardHome();
  try {
    const run = startGuild(["board", "--width", "50", "--height", "30", "--every", "1"], { env: f.t.env });
    await until(() => run.child.stdout?.readableLength !== undefined, 5_000);
    run.child.stdout?.once("data", () => run.child.stdout?.destroy());
    const r = await Promise.race([run.result, new Promise<null>((done) => setTimeout(() => done(null), 15_000))]);
    assert.notEqual(r, null, "the board kept running after its stdout closed");
    assert.equal(r?.code, 0, r?.stderr ?? "");
  } finally {
    f.stop();
  }
});

test("a bad option is refused in one line", async () => {
  const r = await runGuild(["board", "--width", "nope"]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /guild board: /);
});

test("ultra-narrow (38) uses compact badges and full-screen (120) renders 3-zone Inspector and Factory Feed", async () => {
  const f = await boardHome();
  try {
    const ultra = await runGuild(once(38, 30), { env: f.t.env });
    assert.equal(ultra.code, 0, ultra.stderr);
    assert.match(ultra.stdout, /▛▜ H-02/);
    assert.match(ultra.stdout, /● B ▸ ○ G ▸ ○ R/);
    assert.match(ultra.stdout, /×× H-20/);
    const full = await runGuild(once(120, 35), { env: f.t.env });
    assert.equal(full.code, 0, full.stderr);
    assert.match(full.stdout, /┏━▶ H-02/);
    assert.match(full.stdout, /Inspector: H-02/);
    assert.match(full.stdout, /Live Log/);
    assert.match(full.stdout, /Git Commits/);
    assert.match(full.stdout, /Factory Feed & Queue/);
  } finally {
    f.stop();
  }
});
