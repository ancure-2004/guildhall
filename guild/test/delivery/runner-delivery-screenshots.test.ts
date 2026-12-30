/** Screenshots in the PR (day-4 ticket 10): uploaded to the private Evidence repo with gh api and linked in the body, never committed to the Project. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "../harness.ts";
import { deliverySettings, ghCalls, prCreates, privateWords, remoteBranches, screenshotVerifier, withDelivery } from "../delivery-setup.ts";
import { passingChange, queue, runner, setup, workerChanges } from "../runner-setup.ts";

test("the Verifier's screenshots go to the Evidence repo with gh api and the body links them; none is committed to the Project", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["home.png", "journeys/lead page.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /H-02: ready - /);
  const uploads = ghCalls(log).filter((c) => c.argv[0] === "api");
  assert.equal(uploads.length, 4, "the after screenshots, then the base run's (ticket 12)");
  assert.deepEqual(uploads.map((u) => u.argv.slice(1, 4)), [
    ["--method", "PUT", "repos/evidence-owner/evidence-store/contents/herald/H-02/attempt-1/home.png"],
    ["--method", "PUT", "repos/evidence-owner/evidence-store/contents/herald/H-02/attempt-1/journeys/lead_page.png"],
    ["--method", "PUT", "repos/evidence-owner/evidence-store/contents/herald/H-02/attempt-1/before/home.png"],
    ["--method", "PUT", "repos/evidence-owner/evidence-store/contents/herald/H-02/attempt-1/before/journeys/lead_page.png"],
  ]);
  const sent = JSON.parse(uploads[0].stdin) as { content: string };
  assert.equal(Buffer.from(sent.content, "base64").subarray(1, 4).toString(), "PNG");
  const body = prCreates(log)[0].bodyFile ?? "";
  assert.match(body, /\(https:\/\/github\.com\/evidence-owner\/evidence-store\/blob\/main\/herald\/H-02\/attempt-1\/home\.png\?raw=true\)/);
  assert.match(body, /\[journeys\/lead_page\.png\]/);
  assert.equal(t.fixture.git("-C", bare, "ls-tree", "-r", "--name-only", "feat/add-a-constant-h-02").split("\n").some((f) => f.endsWith(".png")), false, "no screenshot is committed to the Project");
  assert.deepEqual(remoteBranches(t, bare), ["feat/add-a-constant-h-02", "main"]);
});

test("no screenshots: nothing is uploaded and the Evidence section says none", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "api").length, 0);
  assert.match(prCreates(log)[0].bodyFile ?? "", /Screenshots:\*\* none\./);
});

test("screenshots but no Evidence repo configured Block before any push, with one line saying how to configure it", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  screenshotVerifier(t, ["home.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - the Verifier left screenshots but no Evidence repo is set: put \{"evidenceRepo": "owner\/name"\} \(a private repo\) in state\/delivery\.json$/m);
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
  assert.equal(ghCalls(log).length, 0);
});

test("a screenshot upload that fails Blocks and keeps the copy", async () => {
  const t = setup();
  withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["home.png"]);
  t.env.STUB_GH_FAIL = "api";
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - uploading a screenshot failed: .*api refused/);
  assert.equal(existsSync(join(t.projects, "herald--H-02")), true);
});

test("a Ticket that is not visual uploads nothing, even when the Verifier left screenshots, and the Evidence section says screenshots are off", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["home.png"]);
  await queue(t);
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "api").length, 0);
  assert.match(prCreates(log)[0].bodyFile ?? "", /Screenshots:\*\* off for this Ticket/);
});

test("a file named .png whose bytes are not an image is not uploaded", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["real.png"], "not an image");
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "api").length, 0);
});

test("a screenshot whose bytes hold a private word Blocks the Ticket before anything is pushed", async () => {
  const t = setup();
  const { bare, log } = withDelivery(t);
  privateWords(t, "bluebird");
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["home.png"], "\\211PNG\\r\\n\\032\\nBluebird dashboard");
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: blocked - .*screenshot #1/);
  assert.deepEqual(remoteBranches(t, bare), ["main"]);
  assert.equal(ghCalls(log).length, 0);
});

test("Playwright's HTML-report copies are neither listed in the body nor uploaded; only the journeys/results screenshots are", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["journeys/results/login.png", "journeys/results/cart.png", "journeys/report/data/3f2a9c.png", "journeys/report/data/9b1c07.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  const uploads = ghCalls(log).filter((c) => c.argv[0] === "api").map((u) => u.argv[3]).filter((p) => !p.includes("/before/"));
  assert.deepEqual(uploads, [
    "repos/evidence-owner/evidence-store/contents/herald/H-02/attempt-1/journeys/results/cart.png",
    "repos/evidence-owner/evidence-store/contents/herald/H-02/attempt-1/journeys/results/login.png",
  ]);
  const body = prCreates(log)[0].bodyFile ?? "";
  assert.match(body, /\[journeys\/results\/cart\.png\]/);
  assert.match(body, /\[journeys\/results\/login\.png\]/);
  assert.doesNotMatch(body, /report\/data/, "no report copy is in the table or a link");
});

test("a Verifier that left only report copies uploads nothing and the Evidence section says none", async () => {
  const t = setup();
  const { log } = withDelivery(t);
  deliverySettings(t, { evidenceRepo: "evidence-owner/evidence-store" });
  screenshotVerifier(t, ["journeys/report/data/3f2a9c.png"]);
  await queue(t, "H-02", "builder", { visual: true });
  workerChanges(t, passingChange);

  const r = await runner(t);
  assert.match(r.stdout, /H-02: ready - /);
  assert.equal(ghCalls(log).filter((c) => c.argv[0] === "api").length, 0);
  const body = prCreates(log)[0].bodyFile ?? "";
  assert.match(body, /Screenshots:\*\* none\./);
  assert.doesNotMatch(body, /report\/data/);
});
