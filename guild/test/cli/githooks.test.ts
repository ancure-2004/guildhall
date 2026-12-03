import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from '../harness.ts';

const PRE_COMMIT_PATH = path.resolve('.githooks/pre-commit');
const PRE_PUSH_PATH = path.resolve('.githooks/pre-push');

test('pre-commit runs privacy-check, skips typecheck/lint on docs-only, and runs typecheck + lint (not test:quick) on code', () => {
  const hook = fs.readFileSync(PRE_COMMIT_PATH, 'utf8');

  assert.match(hook, /node guild\/bin\/guild\.ts privacy-check/);
  assert.match(hook, /if \[ -z "\$non_docs" \]; then\s*\n\s*exit 0/);
  assert.match(hook, /npm run typecheck --silent && npm run lint --silent/);
  assert.doesNotMatch(hook, /npm run test:quick/);
});

test('pre-push drains stdin and exits 0 without running npm run test:full', () => {
  const hook = fs.readFileSync(PRE_PUSH_PATH, 'utf8');

  assert.match(hook, /cat > \/dev\/null/);
  assert.doesNotMatch(hook, /npm run test:full/);
});
