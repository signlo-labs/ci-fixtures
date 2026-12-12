// Checks .github/workflows/verify.yml against the rules of plan B2a (and, since the C1 review, the candidate's
// recorded base: every check runs against it, tools/candidate-base.js): workflow_dispatch only, three
// string inputs reaching steps only through env: and checked first, one job, no matrix, no
// concurrency, runs-on ubuntu-24.04, timeout 10, contents read, no secret, every action pinned
// by a full sha, no expression in a run: block. It reads a strict YAML subset (block mappings,
// sequences of mappings, plain or quoted scalars, `|` literals, full-line comments) and refuses
// any other YAML form. Usage: node tools/check-workflow.js [path]. Exit 0 only with no problem.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RUN_NAME = 'verify ${{ inputs.fixture }} ${{ inputs.candidate_sha }} ${{ inputs.nonce }}';
export const INPUTS = {
  FIXTURE: { input: 'fixture', guard: '[[ "$FIXTURE" =~ ^DEMO-[0-9]+$ ]] || { echo "fixture refused"; exit 1; }' },
  CANDIDATE_SHA: { input: 'candidate_sha', guard: '[[ "$CANDIDATE_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "candidate_sha refused"; exit 1; }' },
  NONCE: { input: 'nonce', guard: '[[ "$NONCE" =~ ^[0-9a-f]{32}$ ]] || { echo "nonce refused"; exit 1; }' },
};
export const STEP_NAMES = ['checkout', 'candidate', 'prepare', 'required-script'];
const STEP_ENV = { candidate: ['FIXTURE', 'CANDIDATE_SHA'], prepare: ['NONCE', 'CANDIDATE_SHA'], 'required-script': ['CANDIDATE_SHA'] };
// Each check runs against the candidate's recorded base, an ancestor of the dispatched main (tools/candidate-base.js):
// the result is a function of (base, candidate) alone, so it does not change when main moves.
const BASE_LINE = 'base="$(node tools/candidate-base.js "$GITHUB_SHA" "$CANDIDATE_SHA")" || { echo "candidate base refused"; exit 1; }';
const STEP_CALLS = {
  candidate: 'node tools/validate-candidate.js "$base" "$CANDIDATE_SHA"',
  prepare: 'tools/run-required.sh required "$base" "$base"',
  'required-script': 'tools/run-required.sh required "$base" "$CANDIDATE_SHA"',
};
const PIN = /^actions\/checkout@[0-9a-f]{40}$/;
// Each run block, pinned whole: nothing may be added before, between or after the checked lines.
export const RUN_BODIES = {
  "candidate": "[[ \"$FIXTURE\" =~ ^DEMO-[0-9]+$ ]] || { echo \"fixture refused\"; exit 1; }\n[[ \"$CANDIDATE_SHA\" =~ ^[0-9a-f]{40}$ ]] || { echo \"candidate_sha refused\"; exit 1; }\n[ \"$GITHUB_REF\" = \"refs/heads/main\" ] || { echo \"not dispatched on main\"; exit 1; }\n[ \"$(git rev-parse HEAD)\" = \"$GITHUB_SHA\" ] || { echo \"checkout is not the dispatched commit\"; exit 1; }\nnamed=\"$(git rev-parse --verify --quiet \"refs/remotes/origin/candidate/$FIXTURE^{commit}\")\" || { echo \"no candidate ref for this fixture\"; exit 1; }\n[ \"$named\" = \"$CANDIDATE_SHA\" ] || { echo \"candidate_sha is not the commit its candidate ref names\"; exit 1; }\nbase=\"$(node tools/candidate-base.js \"$GITHUB_SHA\" \"$CANDIDATE_SHA\")\" || { echo \"candidate base refused\"; exit 1; }\nnode tools/validate-candidate.js \"$base\" \"$CANDIDATE_SHA\"\n",
  "prepare": "[[ \"$NONCE\" =~ ^[0-9a-f]{32}$ ]] || { echo \"nonce refused\"; exit 1; }\n[[ \"$CANDIDATE_SHA\" =~ ^[0-9a-f]{40}$ ]] || { echo \"candidate_sha refused\"; exit 1; }\necho \"nonce $NONCE\"\nbase=\"$(node tools/candidate-base.js \"$GITHUB_SHA\" \"$CANDIDATE_SHA\")\" || { echo \"candidate base refused\"; exit 1; }\ntools/run-required.sh required \"$base\" \"$base\"\n",
  "required-script": "[[ \"$CANDIDATE_SHA\" =~ ^[0-9a-f]{40}$ ]] || { echo \"candidate_sha refused\"; exit 1; }\nbase=\"$(node tools/candidate-base.js \"$GITHUB_SHA\" \"$CANDIDATE_SHA\")\" || { echo \"candidate base refused\"; exit 1; }\ntools/run-required.sh required \"$base\" \"$CANDIDATE_SHA\"\n",
};

export class YamlSubsetError extends Error {}

// ---------------------------------------------------------------- the YAML subset
function scalar(raw, lineNo) {
  const v = raw.trim();
  const fail = (why) => { throw new YamlSubsetError(`line ${lineNo}: ${why}`); };
  if (v === '') return '';
  if (v[0] === "'") {
    if (v.length < 2 || v[v.length - 1] !== "'" || v.slice(1, -1).replace(/''/g, '').includes("'")) fail('bad single-quoted scalar');
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (v[0] === '"') {
    if (v.length < 2 || v[v.length - 1] !== '"' || /["\\]/.test(v.slice(1, -1))) fail('bad double-quoted scalar');
    return v.slice(1, -1);
  }
  if (/^[{[&*!|>%@`,?:-]/.test(v) && !/^-[^ ]/.test(v)) fail('flow, anchor, alias, tag or block indicator refused');
  if (/ #/.test(v)) fail('inline comment refused');
  if (/: /.test(v) || v.endsWith(':')) fail('nested mapping in a scalar refused');
  return v;
}

export function parseYamlSubset(text) {
  if (/[\t\r]/.test(text)) throw new YamlSubsetError('tab or carriage return refused');
  const lines = text.split('\n');
  const toks = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(#.*)?$/.test(line)) continue;
    if (/^(---|\.\.\.)/.test(line)) throw new YamlSubsetError(`line ${i + 1}: document marker refused`);
    toks.push({ indent: line.length - line.trimStart().length, text: line.trimStart(), no: i + 1, idx: i });
  }
  let pos = 0;
  const KEY = /^([A-Za-z_][A-Za-z0-9_-]*):(?: (.*))?$/;

  function block(indent) {
    const t = toks[pos];
    if (!t || t.indent !== indent) throw new YamlSubsetError(`line ${t ? t.no : 'end'}: bad indentation`);
    return t.text.startsWith('- ') || t.text === '-' ? seq(indent) : map(indent);
  }

  function value(rest, t, ownIndent) {
    if (rest === undefined || rest === '') {
      const n = toks[pos];
      if (!n || n.indent <= ownIndent) throw new YamlSubsetError(`line ${t.no}: empty value refused`);
      return block(n.indent);
    }
    if (rest === '|') {
      const out = [];
      let inner = null;
      let j = t.idx + 1;
      for (; j < lines.length; j++) {
        const l = lines[j];
        if (l.trim() === '') { out.push(''); continue; }
        const ind = l.length - l.trimStart().length;
        if (ind <= ownIndent) break;
        if (inner === null) inner = ind;
        if (ind < inner) throw new YamlSubsetError(`line ${j + 1}: literal block indentation`);
        out.push(l.slice(inner));
      }
      while (pos < toks.length && toks[pos].idx < j) pos++;
      while (out.length && out[out.length - 1] === '') out.pop();
      return out.join('\n') + '\n';
    }
    return scalar(rest, t.no);
  }

  function map(indent) {
    const obj = Object.create(null);
    while (pos < toks.length && toks[pos].indent === indent && !toks[pos].text.startsWith('-')) {
      const t = toks[pos];
      const m = KEY.exec(t.text);
      if (!m) throw new YamlSubsetError(`line ${t.no}: not a plain key`);
      if (Object.prototype.hasOwnProperty.call(obj, m[1])) throw new YamlSubsetError(`line ${t.no}: duplicate key ${m[1]}`);
      pos++;
      obj[m[1]] = value(m[2], t, indent);
    }
    if (pos < toks.length && toks[pos].indent > indent) throw new YamlSubsetError(`line ${toks[pos].no}: bad indentation`);
    return obj;
  }

  function seq(indent) {
    const arr = [];
    while (pos < toks.length && toks[pos].indent === indent && (toks[pos].text.startsWith('- ') || toks[pos].text === '-')) {
      const t = toks[pos];
      const rest = t.text === '-' ? '' : t.text.slice(2);
      if (!KEY.test(rest)) throw new YamlSubsetError(`line ${t.no}: a sequence item must be a mapping`);
      // Re-read the item as a mapping indented two more.
      toks[pos] = { ...t, indent: indent + 2, text: rest };
      arr.push(map(indent + 2));
    }
    return arr;
  }

  const root = block(0);
  if (pos !== toks.length) throw new YamlSubsetError(`line ${toks[pos].no}: trailing content`);
  return root;
}

// ---------------------------------------------------------------- the rules
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v) => (isMap(v) ? Object.keys(v) : []);
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

function strings(v, path, out) {
  if (typeof v === 'string') out.push({ path, v });
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out));
  else if (isMap(v)) for (const k of Object.keys(v)) { out.push({ path: `${path}.${k}#key`, v: k }); strings(v[k], `${path}.${k}`, out); }
  return out;
}

export function checkWorkflow(text) {
  const problems = [];
  const add = (code, detail) => problems.push({ code, detail });
  let wf;
  try {
    wf = parseYamlSubset(text);
  } catch (e) {
    if (e instanceof YamlSubsetError) return [{ code: 'yaml', detail: e.message }];
    throw e;
  }
  if (!isMap(wf)) return [{ code: 'yaml', detail: 'top level is not a mapping' }];
  if (!sameSet(keys(wf), ['name', 'run-name', 'on', 'permissions', 'jobs'])) add('top.keys', keys(wf).join(','));
  if (wf['run-name'] !== RUN_NAME) add('run-name', String(wf['run-name']));

  // on: workflow_dispatch only, exactly three required string inputs without a default
  const on = wf.on;
  if (!isMap(on) || !sameSet(keys(on), ['workflow_dispatch'])) add('on.dispatch-only', keys(on).join(',') || String(on));
  const wd = isMap(on) ? on.workflow_dispatch : undefined;
  const inputs = isMap(wd) ? wd.inputs : undefined;
  if (!isMap(wd) || !sameSet(keys(wd), ['inputs']) || !isMap(inputs)
      || !sameSet(keys(inputs), Object.values(INPUTS).map((x) => x.input))) add('on.inputs', 'inputs are not exactly fixture, candidate_sha, nonce');
  else for (const [name, inp] of Object.entries(inputs)) {
    if (!isMap(inp) || !sameSet(keys(inp), ['description', 'required', 'type']) || inp.required !== 'true' || inp.type !== 'string') {
      add('on.inputs', `input ${name} is not a required string without a default`);
    }
  }

  const permsOk = (p) => isMap(p) && sameSet(keys(p), ['contents']) && p.contents === 'read';
  if (!permsOk(wf.permissions)) add('permissions', 'top-level permissions are not exactly contents: read');

  // one job
  const jobs = wf.jobs;
  const jobNames = keys(jobs);
  if (jobNames.length !== 1) add('jobs.count', `${jobNames.length} jobs`);
  for (const jn of jobNames) {
    const job = jobs[jn];
    if (!isMap(job)) { add('job.shape', jn); continue; }
    for (const k of keys(job)) {
      if (k === 'concurrency') add('concurrency', jn);
      else if (k === 'strategy') add('matrix', jn);
      else if (!['runs-on', 'timeout-minutes', 'permissions', 'defaults', 'steps'].includes(k)) add('job.keys', `${jn}.${k}`);
    }
    if (job['runs-on'] !== 'ubuntu-24.04') add('runs-on', String(job['runs-on']));
    if (job['timeout-minutes'] !== '10') add('timeout', String(job['timeout-minutes']));
    if (!permsOk(job.permissions)) add('permissions', `${jn} permissions are not exactly contents: read`);
    const d = job.defaults;
    if (!isMap(d) || !sameSet(keys(d), ['run']) || !isMap(d.run) || !sameSet(keys(d.run), ['shell']) || d.run.shell !== 'bash') {
      add('defaults', `${jn} defaults are not exactly run.shell bash`);
    }
    const steps = Array.isArray(job.steps) ? job.steps : [];
    if (!sameSet(steps.map((s) => s && s.name), STEP_NAMES) || steps.length !== 4
        || steps.some((s, i) => s.name !== STEP_NAMES[i])) add('steps.names', steps.map((s) => s && s.name).join(','));
    for (const s of steps) {
      if (!isMap(s)) continue;
      if (s.name === 'checkout') {
        if (!sameSet(keys(s), ['name', 'uses', 'with'])) add('step.keys', 'checkout');
        if (!isMap(s.with) || !sameSet(keys(s.with), ['fetch-depth', 'persist-credentials'])
            || s.with['fetch-depth'] !== '0' || s.with['persist-credentials'] !== 'false') add('checkout.with', 'fetch-depth 0 and persist-credentials false only');
        continue;
      }
      if (!sameSet(keys(s), ['name', 'env', 'run'])) add('step.keys', String(s.name));
      const env = isMap(s.env) ? s.env : {};
      const want = STEP_ENV[s.name] || [];
      if (!sameSet(keys(env), want)) add('step.env', `${s.name}: ${keys(env).join(',')}`);
      for (const [k, v] of Object.entries(env)) {
        if (!INPUTS[k] || v !== '${{ inputs.' + INPUTS[k].input + ' }}') add('step.env', `${s.name}.${k}`);
      }
      const runLines = typeof s.run === 'string' ? s.run.split('\n') : [];
      const guards = runLines.slice(0, want.length);
      if (!sameSet(guards, want.map((k) => INPUTS[k].guard))) add('input-guard', `${s.name}: inputs not checked first`);
      if (STEP_CALLS[s.name] && !runLines.includes(STEP_CALLS[s.name])) add('step.call', s.name);
      if (STEP_CALLS[s.name] && !(runLines.includes(BASE_LINE) && runLines.indexOf(BASE_LINE) < runLines.indexOf(STEP_CALLS[s.name]))) add('step.base', s.name);
      if (s.name === 'prepare' && runLines[want.length] !== 'echo "nonce $NONCE"') add('step.call', 'prepare echoes the nonce');
      if (RUN_BODIES[s.name] !== undefined && s.run !== RUN_BODIES[s.name]) add('run-body', s.name);
    }
  }

  // actions pinned by full sha, checkout only
  for (const { path, v } of strings(wf, '', [])) {
    if (path.endsWith('.uses') && !PIN.test(v)) add('pin', v);
    if (/\$\{\{/.test(v)) {
      const okRunName = path === '.run-name' && v === RUN_NAME;
      const okEnv = /\.env\.[A-Z_]+$/.test(path) && /^\$\{\{ inputs\.[a-z_]+ \}\}$/.test(v);
      if (/\.run$/.test(path)) add('expression-in-run', path);
      else if (!okRunName && !okEnv) add('expression', path);
    }
    if (/\bsecrets\b/.test(v) || /\bgithub\.token\b/.test(v) || /GITHUB_TOKEN/.test(v)) add('secret', path);
  }
  return problems;
}

function main(argv) {
  const path = argv[0] || '.github/workflows/verify.yml';
  const problems = checkWorkflow(readFileSync(path, 'utf8'));
  for (const p of problems) process.stdout.write(`workflow refused: ${p.code} ${JSON.stringify(p.detail)}\n`);
  if (!problems.length) process.stdout.write('workflow accepted\n');
  return problems.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = main(process.argv.slice(2));
