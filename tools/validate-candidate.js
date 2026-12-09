// Refuses a candidate commit unless it is one commit whose only parent is main and whose change
// touches regular text files under src/ only. Usage, inside a git repository holding both commits:
//   node tools/validate-candidate.js <main sha> <candidate sha>
// Exit 0: accepted. Exit 1: refused (one line per problem: `candidate refused: <code> <path>`).
// Exit 2: usage or git failure. Paths are printed JSON-escaped, never raw.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SHA = /^[0-9a-f]{40}$/;
const REGULAR = '100644';
const MAX_BLOB = 64 * 1024;

// One problem per entry and rule. Each entry: { oldMode, newMode, status, path }.
export function judgeEntries(entries) {
  const problems = [];
  if (entries.length === 0) problems.push({ code: 'empty', path: '' });
  for (const e of entries) {
    const segs = e.path.split('/');
    if (e.path.startsWith('/') || segs.some((s) => s === '' || s === '.' || s === '..')) {
      problems.push({ code: 'dotdot', path: e.path });
    }
    if (segs.some((s) => s.toLowerCase().startsWith('.git'))) problems.push({ code: 'dotgit', path: e.path });
    if (segs[0] !== 'src' || segs.length < 2) problems.push({ code: 'outside-src', path: e.path });
    if (!['A', 'M', 'D'].includes(e.status)) problems.push({ code: 'status', path: e.path });
    const modes = [e.oldMode, e.newMode];
    if (modes.includes('120000')) problems.push({ code: 'symlink', path: e.path });
    if (modes.includes('160000')) problems.push({ code: 'submodule', path: e.path });
    const want = e.status === 'A' ? ['000000', REGULAR] : e.status === 'D' ? [REGULAR, '000000'] : [REGULAR, REGULAR];
    if (e.oldMode !== want[0] || e.newMode !== want[1]) problems.push({ code: 'mode', path: e.path });
  }
  return problems;
}

// A blob is text when it holds no NUL byte, is valid UTF-8 and is at most 64 KiB.
export function judgeBlob(path, data) {
  const problems = [];
  if (data.length > MAX_BLOB) problems.push({ code: 'too-large', path });
  if (data.includes(0)) problems.push({ code: 'binary', path });
  else {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch {
      problems.push({ code: 'binary', path });
    }
  }
  return problems;
}

// `git diff-tree -r -z --raw --no-renames --full-index` output into entries.
export function parseRaw(buf) {
  const parts = buf.toString('latin1').split('\0');
  const entries = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const head = parts[i];
    if (head === '') break;
    const m = /^:([0-7]{6}) ([0-7]{6}) ([0-9a-f]{40}) ([0-9a-f]{40}) ([A-Z])[0-9]*$/.exec(head);
    if (!m) throw new Error('unreadable diff-tree line');
    entries.push({ oldMode: m[1], newMode: m[2], oldId: m[3], newId: m[4], status: m[5],
      path: Buffer.from(parts[i + 1], 'latin1').toString('utf8') });
  }
  return entries;
}

function git(args, opts = {}) {
  return execFileSync('git', args, { maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
}

export function validate(mainSha, candSha, cwd = process.cwd()) {
  if (!SHA.test(mainSha) || !SHA.test(candSha)) return [{ code: 'usage', path: '' }];
  const run = (args) => git(args, { cwd });
  const type = run(['cat-file', '-t', candSha]).toString().trim();
  if (type !== 'commit') return [{ code: 'not-commit', path: '' }];
  const parents = run(['rev-list', '--parents', '-n', '1', candSha]).toString().trim().split(' ').slice(1);
  const problems = [];
  if (parents.length !== 1 || parents[0] !== mainSha) problems.push({ code: 'parent', path: '' });
  const entries = parseRaw(run(['diff-tree', '-r', '-z', '--raw', '--no-renames', '--full-index', mainSha, candSha]));
  problems.push(...judgeEntries(entries));
  for (const e of entries) {
    if (e.newMode === REGULAR) problems.push(...judgeBlob(e.path, run(['cat-file', 'blob', e.newId])));
  }
  return problems;
}

function main(argv) {
  if (argv.length !== 2) {
    process.stderr.write('usage: node tools/validate-candidate.js <main sha> <candidate sha>\n');
    return 2;
  }
  let problems;
  try {
    problems = validate(argv[0], argv[1]);
  } catch {
    process.stdout.write('candidate refused: git-failure ""\n');
    return 2;
  }
  for (const p of problems) process.stdout.write(`candidate refused: ${p.code} ${JSON.stringify(p.path)}\n`);
  if (problems.length) return 1;
  process.stdout.write('candidate accepted: src/ text changes only, parent is main\n');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = main(process.argv.slice(2));
