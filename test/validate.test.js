import test from 'node:test';
import assert from 'node:assert/strict';
import { validate, judgeEntries } from '../tools/validate-candidate.js';
import { scratch, git, commitTree } from './helpers.js';

const MAIN_FILES = {
  'package.json': { data: '{"type":"module"}\n' },
  'src/a.js': { data: 'export const a = 1;\n' },
  'test/x.test.js': { data: '// test\n' },
  'tools/t.js': { data: '// tool\n' },
  '.github/workflows/verify.yml': { data: 'name: verify\n' },
};

test('t_validate_candidate_refusals', () => {
  const repo = scratch('vc-');
  git(repo, ['init', '-q', '--template=', '.']);
  const main = commitTree(repo, MAIN_FILES, [], 'main\n');
  const blob = (data) => git(repo, ['hash-object', '-w', '--stdin'], data);
  const cand = (over, parents = [main]) => {
    const files = { ...MAIN_FILES };
    for (const [p, f] of Object.entries(over)) {
      if (f === null) delete files[p];
      else files[p] = f;
    }
    return commitTree(repo, files, parents, 'candidate\n');
  };
  const codes = (sha) => validate(main, sha, repo).map((p) => p.code);

  assert.deepEqual(codes(cand({ 'src/a.js': { data: 'export const a = 2;\n' } })), [], 'a src/ text change is accepted');
  assert.deepEqual(codes(cand({ 'src/b.js': { data: 'export const b = 1;\n' }, 'src/a.js': null })), [], 'add and delete under src/ accepted');
  const cases = [
    ['a .github/ change outside src/', cand({ '.github/workflows/verify.yml': { data: 'name: other\n' } }), 'outside-src'],
    ['a tools/ change', cand({ 'tools/t.js': { data: '// changed\n' } }), 'outside-src'],
    ['a root file change', cand({ 'package.json': { data: '{}\n' } }), 'outside-src'],
    ['a symlink', cand({ 'src/link': { oid: blob('../tools/t.js'), mode: '120000' } }), 'symlink'],
    ['a mode change', cand({ 'src/a.js': { data: 'export const a = 1;\n', mode: '100755' } }), 'mode'],
    ['a binary file', cand({ 'src/b.bin': { data: Buffer.from([0x41, 0x00, 0x42]) } }), 'binary'],
    ['invalid UTF-8', cand({ 'src/b.js': { data: Buffer.from([0x2f, 0x2f, 0xff, 0x0a]) } }), 'binary'],
    ['a submodule', cand({ 'src/sub': { oid: main, mode: '160000' } }), 'submodule'],
    ['a .gitattributes under src/', cand({ 'src/.gitattributes': { data: '* export-ignore\n' } }), 'dotgit'],
    ['no change', cand({}), 'empty'],
    ['a parent other than main', cand({ 'src/a.js': { data: 'x\n' } }, [cand({ 'src/a.js': { data: 'y\n' } })]), 'parent'],
    ['a large file', cand({ 'src/big.js': { data: '//' + 'x'.repeat(70000) + '\n' } }), 'too-large'],
  ];
  // The spec's two forbidden areas: any refusal counts, whichever rule gives it.
  assert.ok(codes(cand({ '.github/workflows/verify.yml': { data: 'name: other\n' } })).length > 0, 'candidate refused: a .github/ change');
  assert.ok(codes(cand({ 'test/x.test.js': { data: '// changed\n' } })).length > 0, 'candidate refused: a test/ change');
  for (const [name, sha, code] of cases) {
    assert.ok(codes(sha).includes(code), `candidate refused: ${name}`);
  }
  // Paths git itself will not store are refused by the entry rules.
  const raw = (path) => ({ oldMode: '000000', newMode: '100644', status: 'A', path });
  for (const p of ['src/../tools/t.js', '/src/a.js', 'src//a.js', 'src/./a.js']) {
    assert.ok(judgeEntries([raw(p)]).some((x) => x.code === 'dotdot'), `candidate refused: path ${p}`);
  }
});
