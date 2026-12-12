import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkWorkflow } from '../tools/check-workflow.js';

const WF = readFileSync(new URL('../.github/workflows/verify.yml', import.meta.url), 'utf8');
const codes = (text) => checkWorkflow(text).map((p) => p.code);
const swap = (from, to) => {
  assert.ok(WF.includes(from), `fixture text present: ${from.slice(0, 40)}`);
  return WF.replace(from, to);
};
const pinLine = WF.split('\n').find((l) => l.includes('uses: actions/checkout@'));
const SECOND_JOB = [
  '  extra:', '    runs-on: ubuntu-24.04', '    timeout-minutes: 10', '    permissions:', '      contents: read',
  '    defaults:', '      run:', '        shell: bash', '    steps:', '      - name: extra', '        run: |', '          echo extra', ''].join('\n');

const VARIANTS = [
  ['checkout by tag', () => swap(pinLine, pinLine.replace(/@.*$/, '@v4')), 'pin'],
  ['on push', () => swap('on:\n  workflow_dispatch:', 'on:\n  push:\n    branches: main\n  workflow_dispatch:'), 'on.dispatch-only'],
  ['a second job', () => WF + SECOND_JOB, 'jobs.count'],
  ['concurrency', () => swap('    timeout-minutes: 10\n', '    timeout-minutes: 10\n    concurrency: verify\n'), 'concurrency'],
  ['an expression in a run block', () => swap('echo "nonce $NONCE"', 'echo "nonce ${{ inputs.nonce }}"'), 'expression-in-run'],
  ['a matrix', () => swap('    timeout-minutes: 10\n', '    timeout-minutes: 10\n    strategy:\n      max-parallel: 2\n'), 'matrix'],
  ['a secret', () => swap('          NONCE: ${{ inputs.nonce }}\n', '          NONCE: ${{ inputs.nonce }}\n          KEY: ${{ secrets.KEY }}\n'), 'secret'],
  ['write permissions', () => swap('permissions:\n  contents: read\njobs:', 'permissions:\n  contents: write\njobs:'), 'permissions'],
  ['a longer timeout', () => swap('timeout-minutes: 10', 'timeout-minutes: 30'), 'timeout'],
  ['another runner', () => swap('runs-on: ubuntu-24.04', 'runs-on: ubuntu-latest'), 'runs-on'],
  ['an unchecked input', () => swap('          [[ "$NONCE" =~ ^[0-9a-f]{32}$ ]] || { echo "nonce refused"; exit 1; }\n', ''), 'input-guard'],
  ['an input default', () => swap('        type: string\n      candidate_sha:', '        type: string\n        default: DEMO-1\n      candidate_sha:'), 'on.inputs'],
  ['an extra line in a run block', () => swap('          echo "nonce $NONCE"\n', '          echo "nonce $NONCE"\n          env | base64\n'), 'run-body'],
  ['an anchor', () => swap('    runs-on: ubuntu-24.04', '    runs-on: &r ubuntu-24.04'), 'yaml'],
  // the candidate's recorded base, not the dispatched main, is what every check runs against
  ['the validator against main', () => swap('node tools/validate-candidate.js "$base" "$CANDIDATE_SHA"', 'node tools/validate-candidate.js "$GITHUB_SHA" "$CANDIDATE_SHA"'), 'step.call'],
  ['the required script on main\'s checks', () => swap('tools/run-required.sh required "$base" "$CANDIDATE_SHA"', 'tools/run-required.sh required "$GITHUB_SHA" "$CANDIDATE_SHA"'), 'step.call'],
  ['prepare on main', () => swap('tools/run-required.sh required "$base" "$base"', 'tools/run-required.sh required "$GITHUB_SHA" "$GITHUB_SHA"'), 'step.call'],
  ['no base check before the required script', () => swap('          base="$(node tools/candidate-base.js "$GITHUB_SHA" "$CANDIDATE_SHA")" || { echo "candidate base refused"; exit 1; }\n          tools/run-required.sh required "$base" "$CANDIDATE_SHA"', '          tools/run-required.sh required "$base" "$CANDIDATE_SHA"'), 'step.base'],
];

test('t_workflow_pinned_dispatch_only', () => {
  assert.deepEqual(checkWorkflow(WF), [], 'the repository workflow passes every rule');
  for (const [name, make, code] of VARIANTS) {
    assert.ok(codes(make()).includes(code), `workflow variant refused: ${name}`);
  }
});
