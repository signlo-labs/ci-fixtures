// The registered required check of this repository. Plain node:test, no dependency. The verify
// workflow runs it (through tools/run-required.sh) on main's src/ and on a candidate's src/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify, parseKey } from '../src/index.js';

test('slugify lowercases and joins words with single hyphens', () => {
  assert.equal(slugify('Fix Login Bug'), 'fix-login-bug');
  assert.equal(slugify('  Retry  --  on 503  '), 'retry-on-503');
});

test('slugify drops accents and punctuation', () => {
  assert.equal(slugify('Café: crème brûlée!'), 'cafe-creme-brulee');
});

test('slugify keeps at most 48 characters and never ends with a hyphen', () => {
  const s = slugify('a'.repeat(47) + ' b c');
  assert.ok(s.length <= 48);
  assert.ok(!s.endsWith('-'));
});

test('slugify refuses a non-string', () => {
  assert.throws(() => slugify(7), TypeError);
});

test('parseKey reads a project and a number', () => {
  assert.deepEqual(parseKey('DEMO-7'), { project: 'DEMO', number: 7 });
  assert.equal(parseKey('demo-7'), null);
  assert.equal(parseKey('DEMO-07'), null);
  assert.equal(parseKey('DEMO-'), null);
});
