import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from '../harness.ts';

const WORKFLOW_PATH = path.resolve('.github/workflows/ci.yml');

function readWorkflow(): string {
  assert.ok(
    fs.existsSync(WORKFLOW_PATH),
    `Expected workflow file at ${WORKFLOW_PATH}`,
  );
  return fs.readFileSync(WORKFLOW_PATH, 'utf8');
}

test('ci.yml sets least-privilege permissions, triggers, concurrency, and fork-PR guard', () => {
  const yml = readWorkflow();

  assert.match(yml, /permissions:\s*\n\s+contents:\s*read/);

  assert.match(yml, /\bon:\s*\n[\s\S]*\bpush:/);
  assert.match(yml, /\bon:\s*\n[\s\S]*\bpull_request:/);
  assert.match(yml, /\bon:\s*\n[\s\S]*\bworkflow_dispatch:/);

  assert.match(yml, /concurrency:\s*\n[\s\S]*group:\s*\$\{\{\s*github\.workflow\s*\}\}-\$\{\{\s*github\.ref\s*\}\}/);
  assert.match(yml, /cancel-in-progress:\s*true/);

  assert.match(
    yml,
    /if:\s*github\.event_name\s*!=\s*'pull_request'\s*\|\|\s*github\.event\.pull_request\.head\.repo\.full_name\s*!=\s*github\.repository/,
  );
});

test('ci.yml runs on ubuntu-latest with Node 26, npm cache, ./setup, and npm run test:full (not test:quick)', () => {
  const yml = readWorkflow();

  assert.match(yml, /runs-on:\s*ubuntu-latest/);
  assert.match(yml, /uses:\s*actions\/checkout@/);
  assert.match(yml, /uses:\s*actions\/setup-node@/);
  assert.match(yml, /node-version:\s*['"]?26['"]?/);
  assert.match(yml, /cache:\s*['"]?npm['"]?/);
  assert.match(yml, /run:\s*\.\/setup/);
  assert.match(yml, /run:\s*npm run test:full/);

  assert.doesNotMatch(yml, /npm run test:quick/);
});
