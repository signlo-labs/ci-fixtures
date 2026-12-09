// Shared helpers of the offline tests: a scratch directory under TMPDIR and an isolated git.
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

export function scratch(prefix) {
  return mkdtempSync(join(process.env.TMPDIR || tmpdir(), prefix));
}

const GIT_ENV = {
  PATH: '/usr/local/bin:/usr/bin:/bin', HOME: process.env.HOME || '/w', LC_ALL: 'C',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'demo test', GIT_AUTHOR_EMAIL: 'demo-test@example.invalid',
  GIT_COMMITTER_NAME: 'demo test', GIT_COMMITTER_EMAIL: 'demo-test@example.invalid',
  GIT_AUTHOR_DATE: '2026-12-09T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-09T00:00:00Z',
};

export function git(cwd, args, input, extraEnv = {}) {
  const p = spawnSync('git', args, { cwd, input, env: { ...GIT_ENV, ...extraEnv }, maxBuffer: 16 << 20 });
  if (p.status !== 0) throw new Error(`git ${args[0]} failed: ${p.stderr}`);
  return p.stdout.toString().trim();
}

// A commit whose tree is `files` (path -> { data, mode }) on top of nothing, with `parents`.
export function commitTree(repo, files, parents, message) {
  const env = { GIT_INDEX_FILE: join(repo, '.git', 'test-index') };
  git(repo, ['read-tree', '--empty'], undefined, env);
  for (const [path, f] of Object.entries(files)) {
    const oid = f.oid || git(repo, ['hash-object', '-w', '--stdin'], f.data);
    git(repo, ['update-index', '--add', '--cacheinfo', `${f.mode || '100644'},${oid},${path}`], undefined, env);
  }
  const tree = git(repo, ['write-tree'], undefined, env);
  const pa = parents.flatMap((p) => ['-p', p]);
  return git(repo, ['commit-tree', tree, ...pa], message || 'test commit\n');
}
