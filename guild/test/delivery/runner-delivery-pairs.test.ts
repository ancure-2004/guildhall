/** The PR body's Evidence pairs (day-4 ticket 12, part B): each journey's before and after screenshot side by side, "new" where the base made none, and the before screenshots uploaded too. */
import assert from "node:assert/strict";
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { deliverySettings, ghCalls, pairVerifier, prCreates, remoteBranches, screenshotVerifier, withDelivery } from "../delivery-setup.ts";
import { passingChange, queue, runner, setup, workerChanges } from "../runner-setup.ts";

const EVIDENCE = "https://github.com/evidence-owner/evidence-store/blob/main/herald/H-02/attempt-1";
const shot = (path: string) => `![${path}](${EVIDENCE}/${path}?raw=true)`;

test("a visual: yes Ticket's body pairs each journey's before and after screenshot", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  pairVerifier(t, ["login.png", "checkout/cart.png"], ["login.png", "checkout/cart.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = (prCreates(log)[0].bodyFile ?? "");
  assert.ok(body.includes(`| Journey | Before | After |\n| --- | --- | --- |\n| checkout/cart | ${shot("before/checkout/cart.png")} | ${shot("checkout/cart.png")} |\n| login | ${shot("before/login.png")} | ${shot("login.png")} |`), body);
  assert.ok(body.indexOf("## Verification") < body.indexOf("| Journey") && body.indexOf("| Journey") < body.indexOf("## Merge Danger & Undo"), "the table sits in the Verification section");
});

test("a journey with no base screenshot shows new in its Before cell, and the Ticket is still ready", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  pairVerifier(t, ["login.png", "signup.png"], ["login.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = (prCreates(log)[0].bodyFile ?? "");
  assert.ok(body.includes(`| signup | new | ${shot("signup.png")} |`), body);
});

test("a failed base run shows every journey as new, with one line saying the before run did not run and why", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  pairVerifier(t, ["login.png", "signup.png"], "fail");
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = (prCreates(log)[0].bodyFile ?? "");
  assert.ok(body.includes(`| login | new | ${shot("login.png")} |\n| signup | new | ${shot("signup.png")} |`), body);
  assert.match(body, /The before run did not run \(failed: Verifier exit 1\); every journey shows new\./);
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "api" && c.stdin.includes("BEFORE")).length, 0, "no base screenshot is uploaded");
});

test("before screenshots are uploaded once each under the attempt's before folder, and recorded in delivered.json before each upload", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  pairVerifier(t, ["login.png", "checkout/cart.png"], ["login.png", "checkout/cart.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const uploads = ghCalls(log).filter((c) => c.argv[0] === "api");
  const paths = uploads.map((u) => u.argv[3].replace("repos/evidence-owner/evidence-store/contents/", ""));
  assert.deepEqual(paths, [
    "herald/H-02/attempt-1/checkout/cart.png",
    "herald/H-02/attempt-1/login.png",
    "herald/H-02/attempt-1/before/checkout/cart.png",
    "herald/H-02/attempt-1/before/login.png",
  ]);
  const beforeSent = Buffer.from((JSON.parse(uploads[2].stdin) as { content: string }).content, "base64");
  assert.equal(beforeSent.toString("latin1").includes("BEFORE"), true, "the uploaded before file is the base run's");
  const recorded = JSON.parse(readFileSync(join(t.state, "runs", "H-02", "delivered.json"), "utf8")) as { repo: string; paths: string[] };
  assert.equal(recorded.repo, "evidence-owner/evidence-store");
  assert.deepEqual(recorded.paths, paths);
});

test("visual: no uploads nothing and its body has no pair table", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  pairVerifier(t, ["login.png"], ["login.png"]);
  await queue(t, "H-02", "builder", { visual: false });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "api").length, 0);
  const body = (prCreates(log)[0].bodyFile ?? "");
  assert.doesNotMatch(body, /Screenshots:\*\*/);
  assert.equal(body.includes("| Journey |"), false);
});

test("a pipe in a journey name is escaped in its table cell, so it stays one cell", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  pairVerifier(t, ["a|b.png"], ["a|b.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = prCreates(log)[0].bodyFile ?? "";
  assert.ok(body.includes("| a\\|b | ![before/a_b.png]"), body);
});

test("a branch Verifier that writes its own before.json and before/ has them replaced by the real base run's", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  t.fixture.write("verify", `#!/bin/sh
if [ -z "$VERIFY_JOURNEYS" ]; then
  mkdir -p "$VERIFY_EVIDENCE_DIR/before"
  echo junk > "$VERIFY_EVIDENCE_DIR/before.json"
  printf '\\211PNG\\r\\n\\032\\nPLANTED' > "$VERIFY_EVIDENCE_DIR/before/planted.png"
  printf '\\211PNG\\r\\n\\032\\nAFTER' > "$VERIFY_EVIDENCE_DIR/login.png"
  exit 0
fi
printf '\\211PNG\\r\\n\\032\\nBEFORE' > "$VERIFY_EVIDENCE_DIR/login.png"
exit 0
`);
  chmodSync(join(t.fixture.dir, "verify"), 0o755);
  t.fixture.git("add", "-A");
  t.fixture.git("commit", "-q", "-m", "planting verifier");
  t.fixture.git("push", "-q", "origin", "main");
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = prCreates(log)[0].bodyFile ?? "";
  assert.ok(body.includes(`| login | ${shot("before/login.png")} | ${shot("login.png")} |`), body);
  assert.equal(body.includes("did not run"), false, "the real base run ran, so the planted before.json does not stand in for it");
  const paths = ghCalls(log).filter((c) => c.argv[0] === "api").map((c) => c.argv[3]);
  assert.equal(paths.some((p) => p.endsWith("before/planted.png")), false, "the planted file is never uploaded");
});

test("two screenshots whose names map to the same Evidence path Block before any upload, naming their places in the list", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["a b.png", "a_b.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - screenshots #1 and #2 would both upload to the same Evidence path; nothing pushed, nothing uploaded$/m);
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "api").length, 0);
});

test("the pair table has one row per journeys/results screenshot; report copies on either run get no row", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  const names = ["journeys/results/login.png", "journeys/report/data/3f2a9c.png"];
  pairVerifier(t, names, names);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const body = prCreates(log)[0].bodyFile ?? "";
  const rows = body.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Journey") && !l.startsWith("| ---"));
  assert.deepEqual(rows, [`| journeys/results/login | ${shot("before/journeys/results/login.png")} | ${shot("journeys/results/login.png")} |`]);
  assert.doesNotMatch(body, /report\/data/);
});
