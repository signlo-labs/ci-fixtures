import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateBase } from '../tools/candidate-base.js';
import { validate } from '../tools/validate-candidate.js';
import { scratch, git, commitTree } from './helpers.js';

const MAIN_FILES = {
  'package.json': { data: '{"type":"module"}\n' },
  'src/a.js': { data: 'export const a = 1;\n' },
  'checks/required.js': { data: '// check\n' },
};

test('t_candidate_base_on_main', () => {
  const repo = scratch('cb-');
  git(repo, ['init', '-q', '--template=', '.']);
  const m0 = commitTree(repo, MAIN_FILES, [], 'main\n');
  const cand = commitTree(repo, { ...MAIN_FILES, 'src/a.js': { data: 'export const a = 2;\n' } }, [m0], 'candidate\n');
  // main moves: a README, then a new fixture commit
  const m1 = commitTree(repo, { ...MAIN_FILES, 'README.md': { data: 'A small JavaScript project.\n' } }, [m0], 'readme\n');
  const m2 = commitTree(repo, { ...MAIN_FILES, 'README.md': { data: 'A small JavaScript project.\n' }, 'src/b.js': { data: 'export const b = 1;\n' } }, [m1], 'more\n');
  for (const main of [m0, m1, m2]) {
    assert.deepEqual(candidateBase(main, cand, repo), { base: m0 }, 'a candidate on any main of the history keeps its base');
  }
  // the old rule refused the same candidate once main moved; against its base it is accepted
  assert.ok(validate(m1, cand, repo).some((p) => p.code === 'parent'), 'checked against the moved main, the parent rule refuses');
  assert.deepEqual(validate(candidateBase(m2, cand, repo).base, cand, repo), [], 'checked against its base, the candidate is accepted');
  // refusals: a base not on main, a merge, a root, an unknown or malformed commit
  const side = commitTree(repo, { ...MAIN_FILES, 'src/a.js': { data: 'export const a = 9;\n' } }, [m0], 'side\n');
  const onSide = commitTree(repo, { ...MAIN_FILES, 'src/a.js': { data: 'export const a = 3;\n' } }, [side], 'candidate on a side commit\n');
  assert.deepEqual(candidateBase(m2, onSide, repo), { refused: 'base-not-on-main' }, 'candidate base refused: not on main');
  const merge = commitTree(repo, MAIN_FILES, [m0, side], 'merge\n');
  assert.deepEqual(candidateBase(m2, merge, repo), { refused: 'merge' }, 'candidate base refused: a merge');
  const root = commitTree(repo, { 'src/a.js': { data: 'x\n' } }, [], 'root\n');
  assert.deepEqual(candidateBase(m2, root, repo), { refused: 'no-parent' }, 'candidate base refused: no parent');
  assert.deepEqual(candidateBase(m2, 'f'.repeat(40), repo), { refused: 'unknown-commit' }, 'candidate base refused: unknown');
  assert.deepEqual(candidateBase('main', cand, repo), { refused: 'usage' }, 'candidate base refused: not a sha');
});
