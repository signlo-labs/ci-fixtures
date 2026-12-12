// The base a candidate is checked against: its one recorded parent, which must be an ancestor of (or equal to)
// the dispatched main. So a run's result depends on (base, candidate) alone and stays the same when main moves
// (a README or a new fixture on main), while a candidate whose parent is not in main's history is refused.
// Usage, inside a git repository holding both commits:
//   node tools/candidate-base.js <main sha> <candidate sha>
// Exit 0: prints the base sha. Exit 1: refused (one line `candidate base refused: <code>`). Exit 2: usage or git failure.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SHA = /^[0-9a-f]{40}$/;

function git(args, cwd) {
  const p = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 20 });
  return { status: p.status, out: (p.stdout || '').trim() };
}

/** { base } or { refused: code } or { error } for the candidate against the dispatched main. */
export function candidateBase(mainSha, candSha, cwd = process.cwd()) {
  if (!SHA.test(mainSha) || !SHA.test(candSha)) return { refused: 'usage' };
  const cand = git(['rev-parse', '--verify', '--quiet', candSha + '^{commit}'], cwd);
  const main = git(['rev-parse', '--verify', '--quiet', mainSha + '^{commit}'], cwd);
  if (cand.status !== 0 || cand.out !== candSha || main.status !== 0 || main.out !== mainSha) return { refused: 'unknown-commit' };
  const parents = git(['rev-list', '--parents', '-n', '1', candSha], cwd);
  if (parents.status !== 0) return { error: 'git' };
  const ps = parents.out.split(' ').slice(1);
  if (ps.length !== 1) return { refused: ps.length === 0 ? 'no-parent' : 'merge' };
  const base = ps[0];
  // the base must be main itself or one of its ancestors: `git merge-base --is-ancestor` answers 0 yes, 1 no
  const anc = git(['merge-base', '--is-ancestor', base, mainSha], cwd);
  if (anc.status === 1) return { refused: 'base-not-on-main' };
  if (anc.status !== 0) return { error: 'git' };
  return { base };
}

function main(argv) {
  if (argv.length !== 2) {
    process.stderr.write('usage: node tools/candidate-base.js <main sha> <candidate sha>\n');
    return 2;
  }
  const r = candidateBase(argv[0], argv[1]);
  if (r.error) return 2;
  if (r.refused) {
    process.stdout.write(`candidate base refused: ${r.refused}\n`);
    return r.refused === 'usage' ? 2 : 1;
  }
  process.stdout.write(r.base + '\n');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = main(process.argv.slice(2));
