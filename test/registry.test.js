import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, cpSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scratch } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'fixtures/registry.json'), 'utf8'));

function runRequired(changes) {
  const dir = scratch('reg-');
  for (const p of ['package.json', 'checks', 'src']) cpSync(join(ROOT, p), join(dir, p), { recursive: true });
  for (const [path, text] of Object.entries(changes)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const p = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'checks/required.js'], { cwd: dir, env, timeout: 120000 });
  return { status: p.status, out: p.stdout.toString() + p.stderr.toString() };
}

test('t_registry_fixtures_expected', () => {
  assert.deepEqual(Object.keys(REG.fixtures), ['DEMO-1', 'DEMO-2', 'DEMO-7'], 'the registry holds DEMO-1, DEMO-2 and DEMO-7');
  assert.equal(runRequired({}).status, 0, 'main passes the required check');
  const runner = readFileSync(join(ROOT, 'tools/run-required.sh'), 'utf8');
  const tops = readFileSync(join(ROOT, 'checks/required.js'), 'utf8').split('\n').filter((l) => l.startsWith('test(')).length;
  assert.ok(runner.includes(`REQUIRED_TESTS=${tops} `), 'the runner expects the required check\'s test count');
  for (const [key, fx] of Object.entries(REG.fixtures)) {
    assert.ok(Object.keys(fx.changes).length > 0 && Object.keys(fx.changes).every((p) => /^src\/[A-Za-z0-9_.-]+$/.test(p)),
      `fixture ${key} changes src/ only`);
    const r = runRequired(fx.changes);
    if (fx.expect === 'pass') assert.equal(r.status, 0, `fixture ${key} passes the required check`);
    else assert.notEqual(r.status, 0, `fixture ${key} fails the required check`);
    if (fx.canary) assert.ok(r.out.includes(fx.canary), `fixture ${key} code prints its canary`);
    else assert.ok(!r.out.includes(REG.fixtures['DEMO-7'].canary), `fixture ${key} prints no canary`);
  }
  assert.equal(REG.fixtures['DEMO-7'].expect, 'fail', 'DEMO-7 is the seeded defect');
});
