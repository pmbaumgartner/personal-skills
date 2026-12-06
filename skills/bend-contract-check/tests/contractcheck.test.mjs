// Self-tests for the skill. Run from the skill root: node --test tests/contractcheck.test.mjs
// Needs Node 18+. The transit tests also need python3 (for the harness). No Bend needed:
// verify-model is tested with a stub in place of `bend`, which checks only this tool's logic.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {describe, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {MISSING, RAISED, differences, drive, dropListItems, makeRng, reduceFailure, same} from '../scripts/contractcheck.mjs';

const SKILL = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const RUNNER = path.join(SKILL, 'scripts', 'contractcheck.mjs');
const TRANSIT = path.join(SKILL, 'examples', 'transit');
const HAS_PYTHON = spawnSync('python3', ['--version']).status === 0;
const HAS_BEND = spawnSync(process.env.BEND || 'bend', ['version']).status === 0;

function cli(args, {cwd, env} = {}) {
  const run = spawnSync(process.execPath, [RUNNER, ...args.map(String)],
                        {cwd, env: {...process.env, ...env}, encoding: 'utf8', timeout: 120000});
  return {code: run.status, out: run.stdout + run.stderr};
}

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'cc-test-'));
}

function write(base, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(base, name)), {recursive: true});
    fs.writeFileSync(path.join(base, name), text);
  }
}

// ------------------------------------------------------------------ units

describe('units', () => {
  test('a transient mismatch is found even when the end state agrees', () => {
    const rows = x => ({sample: {value: x}});
    const found = [...differences([rows(0), rows(1), rows(0)], [rows(0), rows(2), rows(0)])];
    assert.deepEqual(found.map(d => [d.step, d.model, d.code]), [[1, 1, 2]]);
  });

  test('an absent field or row is <missing>, not null', () => {
    const found = [...differences([{r: {v: null}}], [{r: {}, extra: {v: 1}}])];
    assert.deepEqual(found.map(d => [d.key, d.field, d.model, d.code]),
                     [['extra', '<row>', MISSING, {v: 1}], ['r', 'v', null, MISSING]]);
  });

  test('an apply() exception becomes a row and the run continues', async () => {
    const make = () => ({n: 0, apply(e) { if (e === 'bad') throw new TypeError(e); this.n++; },
                         observe() { return {r: {n: this.n}}; }});
    const got = await drive(make, 'correct', ['ok', 'bad', 'ok']);
    assert.deepEqual(got[2], {r: {n: 1}, [RAISED]: {exception: 'TypeError'}});
    assert.deepEqual(got[3], {r: {n: 2}});
  });

  test('an observe() exception fills the remaining steps', async () => {
    const make = () => ({n: 0, apply() { this.n++; }, observe() { if (this.n === 1) throw new Error('x'); return {}; }});
    const got = await drive(make, 'correct', [1, 2, 3]);
    assert.equal(got.length, 4);
    assert.deepEqual(got[3], {[RAISED]: {exception: 'Error', during: 'observe'}});
  });

  test('observations are copied, so later mutation cannot change them', async () => {
    const rows = {r: {n: 0}};
    const got = await drive(() => ({apply() { rows.r.n++; }, observe: () => rows}), 'correct', [1]);
    assert.deepEqual(got.map(s => s.r.n), [0, 1]);
  });

  test('reduction stops at the budget with a non-shrinking shrinker', async () => {
    const compare = async trace => differences(Array(trace.length + 1).fill({r: {v: 0}}),
                                               [{r: {v: 0}}, ...Array(trace.length).fill({r: {v: 1}})]);
    const first = (await compare(['x', 'y'])).next().value;
    const trace = await reduceFailure(['x', 'y'], first, compare, e => [e], 50);
    assert.deepEqual(trace, ['x']);
  });

  test('dropListItems and same()', () => {
    assert.deepEqual([...dropListItems({a: [1, [2, 3]]})],
                     [{a: [[2, 3]]}, {a: [1]}, {a: [1, [3]]}, {a: [1, [2]]}]);
    assert.ok(same({a: [1, {b: null}]}, {a: [1, {b: null}]}));
    assert.ok(!same({a: 1}, {a: 1, b: undefined}));
    assert.ok(!same([1], {0: 1}));
  });

  test('the seeded generator is deterministic and in range', () => {
    const a = makeRng(19), b = makeRng(19);
    const xs = Array.from({length: 200}, () => a.int(3, 7));
    assert.deepEqual(xs, Array.from({length: 200}, () => b.int(3, 7)));
    assert.ok(xs.every(x => x >= 3 && x <= 7) && new Set(xs).size === 5);
  });
});

// ------------------------------------------------------------------ transit example

describe('transit example (Python app behind a harness, Bend model in-process)', {skip: !HAS_PYTHON && 'python3 not found'}, () => {
  const args = ['--contract', 'contracts/mbta_boarding'];

  test('the correct board passes', () => {
    const {code, out} = cli(['check', ...args], {cwd: TRANSIT});
    assert.equal(code, 0, out);
    assert.match(out, /118 traces, 536 observed states, 7504 row comparisons \(seed 19, generated 64\)/);
  });

  test('the fixed cases give the same counts as the original Python runner', () => {
    const {code, out} = cli(['check', ...args, '--generated', 0], {cwd: TRANSIT});
    assert.equal(code, 0, out);
    assert.match(out, /54 traces, 159 observed states, 2226 row comparisons/);
  });

  test('every fault is caught and matches the recorded replay', () => {
    const dir = tmpdir();
    const {code, out} = cli(['faults', ...args, '--outdir', dir], {cwd: TRANSIT});
    assert.equal(code, 0, out);
    const recorded = path.join(TRANSIT, 'contracts/mbta_boarding/replays');
    for (const file of fs.readdirSync(recorded)) {
      const fresh = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const old = JSON.parse(fs.readFileSync(path.join(recorded, file), 'utf8'));
      assert.deepEqual([fresh.events, fresh.difference], [old.events, old.difference], file);
    }
  });

  test('the sticky failure reduces from 3 to 2 events', () => {
    const {code, out} = cli(['check', ...args, '--variant', 'sticky', '--case', 'withdrawn'], {cwd: TRANSIT});
    assert.equal(code, 1, out);
    assert.match(out, /reduced trace: 3 -> 2 events/);
  });
});

// ------------------------------------------------------------------ toy contracts

const TOY = ({predict = false, min = 0} = {}) => `
export const name = 'toy-counter';
export const variants = ['correct', 'no-cap', 'not-atomic'];
class Counter {
  constructor() { this.value = 0; }
  apply(e) { if (e.add < 0) throw new RangeError('negative'); this.value = Math.min(10, this.value + e.add); }
  observe() { return {counter: {value: this.value}}; }
}
class NoCap extends Counter {
  apply(e) { if (e.add < 0) throw new RangeError('negative'); this.value += e.add; }
}
class NotAtomic extends Counter {
  apply(e) { if (e.add < 0) { this.value += 1; throw new RangeError('negative'); } super.apply(e); }
}
const IMPL = {'correct': Counter, 'no-cap': NoCap, 'not-atomic': NotAtomic};
export function make(variant) { return new IMPL[variant](); }
export function reference(traces) {
  return traces.map(events => {
    let value = 0;
    const states = [{counter: {value}}];
    for (const e of events) {
      if (e.add < 0) {
        states.push(${predict} ? {counter: {value}, '<raised>': {exception: 'RangeError'}} : {counter: {value}});
      } else {
        value = Math.min(10, value + e.add);
        states.push({counter: {value}});
      }
    }
    return states;
  });
}
export function cases({generated, rng}) {
  const out = [['fill', [{add: 4}, {add: 4}, {add: 4}]], ['empty', []]];
  for (let i = 0; i < generated; i++) {
    out.push([\`gen-\${i}\`, Array.from({length: rng.int(1, 6)}, () => ({add: rng.int(${min}, 6)}))]);
  }
  return out;
}
export function* smaller(e) { if (e.add > 0) yield {add: e.add - 1}; }
`;

describe('toy contract, in-process JS subject', () => {
  const run = (base, args) => cli([...args, '--contract', 'toy'], {cwd: base});

  test('passes, and a fault is caught with its exact values', () => {
    const base = tmpdir();
    write(base, {'toy/contract.mjs': TOY()});
    assert.equal(run(base, ['check', '--outdir', 'pass']).code, 0);
    assert.ok(!fs.existsSync(path.join(base, 'pass')), 'a PASS writes no replay folder');
    const {code, out} = run(base, ['check', '--variant', 'no-cap', '--outdir', 'r', '--case', 'fill']);
    assert.equal(code, 1, out);
    const record = JSON.parse(fs.readFileSync(path.join(base, 'r/fill.json'), 'utf8'));
    // Reduction keeps the exact values of the first difference (4+4+4 = 12 vs cap 10).
    assert.deepEqual([record.case, record.difference.model, record.difference.code], ['fill', 10, 12]);
    assert.equal(run(base, ['replay', 'r/fill.json', '--variant', 'correct']).code, 0);
  });

  test('an exception the model does not predict is a reducible difference', () => {
    const base = tmpdir();
    write(base, {'toy/contract.mjs': TOY({min: -2})});
    const {code, out} = run(base, ['check', '--outdir', 'r']);
    assert.equal(code, 1, out);
    assert.match(out, /the application raised an exception/);
    const [file] = fs.readdirSync(path.join(base, 'r'));
    const record = JSON.parse(fs.readFileSync(path.join(base, 'r', file), 'utf8'));
    assert.equal(record.events.length, 1);
    assert.deepEqual([record.difference.model, record.difference.code], [MISSING, {exception: 'RangeError'}]);
    assert.match(out, /<row>: model <missing>, code \{"exception":"RangeError"\}/);
  });

  test('a predicted rejection agrees, and a non-atomic rejection is caught', () => {
    const base = tmpdir();
    write(base, {'toy/contract.mjs': TOY({predict: true, min: -2})});
    assert.equal(run(base, ['check']).code, 0);
    const {code, out} = run(base, ['check', '--variant', 'not-atomic']);
    assert.equal(code, 1, out);
    assert.match(out, /value: model/);
  });

  test('every differing field of the row is listed; the replay keeps the first', () => {
    const base = tmpdir();
    write(base, {'toy/contract.mjs': `
      export const name = 'two-fields';
      export const variants = ['correct'];
      export const make = () => ({n: 0, apply() { this.n++; }, observe() { return {r: {a: this.n, b: -this.n, c: 0}}; }});
      export const reference = traces => traces.map(t => t.map(() => ({r: {a: 0, b: 0, c: 0}})).concat([{r: {a: 0, b: 0, c: 0}}]));
      export const cases = () => [['one', [{}]]];`});
    const {code, out} = run(base, ['check', '--outdir', 'r']);
    assert.equal(code, 1, out);
    assert.match(out, /a: model 0, code 1\n\s+b: model 0, code -1\n/);
    assert.doesNotMatch(out, / c: /);
    const record = JSON.parse(fs.readFileSync(path.join(base, 'r/one.json'), 'utf8'));
    assert.deepEqual(record.difference, {step: 1, key: 'r', field: 'a', model: 0, code: 1});
  });

  test('check reports each distinct difference once, with one replay each', () => {
    const base = tmpdir();
    write(base, {'toy/contract.mjs': `
      export const name = 'groups';
      export const variants = ['correct'];
      export const make = () => ({v: 0, apply(e) { this.v = e.v; }, observe() { return {r: {v: this.v}}; }});
      export const reference = traces => traces.map(t => [{r: {v: 0}}, ...t.map(e => ({r: {v: e.want}}))]);
      export const cases = () => [['a', [{v: 1, want: 0}]], ['b', [{v: 2, want: 0}]], ['c', [{v: 1, want: 0}]]];`});
    const {code, out} = run(base, ['check', '--outdir', 'r']);
    assert.equal(code, 1, out);
    assert.match(out, /2 distinct differences in 3 of 3 traces/);
    assert.match(out, /1\. a \(\+1 more trace with the same difference\)/);
    assert.match(out, /2\. b\n/);
    assert.deepEqual(fs.readdirSync(path.join(base, 'r')).sort(), ['a.json', 'b.json']);
  });

  test('setup problems exit 2, never 1', () => {
    const cases = [
      ['missing exports', "export const name = 'x';\nexport const variants = ['correct'];\n",
       /missing: cases, reference, make\(variant\) or subject/],
      ['no cases', TOY().replace("const out = [['fill', [{add: 4}, {add: 4}, {add: 4}]], ['empty', []]];", 'const out = [];'),
       /no cases/],
      ['adapter error', TOY().replace('const out =', 'null.x; const out ='), /TypeError/],
    ];
    for (const [label, source, message] of cases) {
      const base = tmpdir();
      write(base, {'toy/contract.mjs': source});
      const {code, out} = run(base, ['check', '--generated', 0]);
      assert.equal(code, 2, `${label}: ${out}`);
      assert.match(out, message, label);
    }
    const base = tmpdir();
    write(base, {'toy/contract.mjs': TOY().replace("['correct', 'no-cap', 'not-atomic']", "['correct']")});
    assert.match(run(base, ['faults']).out, /No faults registered/);
    assert.equal(run(base, ['check', '--variant', 'nope']).code, 2);
  });
});

// ------------------------------------------------------------------ processes

const HARNESS = `
import {createInterface} from 'node:readline';
const STRAY = process.env.STRAY === '1';
function counter(cap) {
  let value = 0;
  return {apply(e) { if (e.add < 0) throw new RangeError('negative'); value = Math.min(cap, value + e.add); },
          observe() { return {counter: {value}}; }};
}
const variants = {'correct': () => counter(10), 'cap-9': () => counter(9)};
for await (const line of createInterface({input: process.stdin})) {
  if (STRAY) console.log('debug: got a request');
  try {
    const {variant, traces} = JSON.parse(line);
    const ok = traces.map(events => {
      const app = variants[variant]();
      const states = [app.observe()];
      for (const e of events) {
        let raised = {};
        try { app.apply(e); } catch (err) { raised = {'<raised>': {exception: err.name}}; }
        states.push({...app.observe(), ...raised});
      }
      return states;
    });
    console.log(JSON.stringify({ok}));
  } catch (error) { console.log(JSON.stringify({error: String(error)})); }
}
`;

const COMMAND_CONTRACT = (reference, subjectEnv = '{}') => `
export const name = 'toy-js-harness';
export const variants = ['correct', 'cap-9'];
export const subject = {command: [process.execPath, 'harness.mjs'], env: ${subjectEnv}};
export const reference = ${reference};
export function cases() { return [['fill', [{add: 4}, {add: 4}, {add: 4}]], ['one', [{add: 1}]]]; }
`;

const REFERENCE_FN = `traces => traces.map(events => {
  let value = 0; const s = [{counter: {value}}];
  for (const e of events) { value = Math.min(10, value + e.add); s.push({counter: {value}}); }
  return s;
})`;

describe('process sides', () => {
  test('a subject in another process (any language) is checked and its fault caught', () => {
    const base = tmpdir();
    write(base, {'c/harness.mjs': HARNESS, 'c/contract.mjs': COMMAND_CONTRACT(REFERENCE_FN)});
    assert.equal(cli(['check', '--contract', 'c'], {cwd: base}).code, 0);
    const {code, out} = cli(['check', '--contract', 'c', '--variant', 'cap-9'], {cwd: base});
    assert.equal(code, 1, out);
    assert.match(out, /value: model 10, code 9/);
  });

  test('a stray stdout line from a harness is a protocol error (exit 2)', () => {
    const base = tmpdir();
    write(base, {'c/harness.mjs': HARNESS, 'c/contract.mjs': COMMAND_CONTRACT(REFERENCE_FN, "{STRAY: '1'}")});
    const {code, out} = cli(['check', '--contract', 'c'], {cwd: base});
    assert.equal(code, 2, out);
    assert.match(out, /(not JSON|unexpected line).*debug output must go to stderr/);
  });

  test('a reference process that dies, hangs or reports an error exits 2', () => {
    for (const [script, message] of [['process.exit(3);', /exited before answering/],
                                     ['setInterval(() => {}, 1000);', /no reply after 1 s/],
                                     ["console.log(JSON.stringify({error: 'model refused'}));", /model refused/]]) {
      const base = tmpdir();
      const reference = `{command: [process.execPath, 'ref.mjs'], timeout: 1}`;
      write(base, {'c/harness.mjs': HARNESS, 'c/ref.mjs': script, 'c/contract.mjs': COMMAND_CONTRACT(reference)});
      const {code, out} = cli(['check', '--contract', 'c'], {cwd: base});
      assert.equal(code, 2, out);
      assert.match(out, message);
    }
  });
});

// ------------------------------------------------------------------ init and CI path

test('a model mutant is caught or missed, and the compiled model is always restored', {skip: !(HAS_PYTHON && HAS_BEND)}, () => {
  const repo = tmpdir();
  fs.cpSync(TRANSIT, repo, {recursive: true});
  const compiled = path.join(repo, 'contracts/mbta_boarding/model/board.mjs');
  const before = fs.readFileSync(compiled);
  const run = (...mutant) => cli(['check', '--contract', 'contracts/mbta_boarding', '--source', 'Board.bend',
                                  '--artifact', 'board.mjs', '--model-mutant', ...mutant], {cwd: repo});
  let r = run('Nat.is_gt(t, s)', 'Nat.is_ge(t, s)');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /CAUGHT model mutant.*mutated model/);
  r = run('Nat.mul(hour, 3600n)', 'Nat.mul(hour, 3600n )');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /MISSED model mutant/);
  assert.deepEqual(fs.readFileSync(compiled), before);
});

describe('init', () => {
  const LANG_FILES = {python: ['harness.py', '.gitignore'], js: [], rust: ['harness/Cargo.toml', 'harness/src/main.rs', '.gitignore'], command: []};

  test('creates a sketch contract for each language, with nothing else in the repo', () => {
    for (const [lang, extra] of Object.entries(LANG_FILES)) {
      const repo = tmpdir();
      const {code, out} = cli(['init', '--repo', repo, '--name', 'fare_cap', '--lang', lang]);
      assert.equal(code, 0, out);
      const dir = path.join(repo, 'contracts', 'fare_cap');
      for (const file of ['CONTRACT.md', 'contract.mjs', 'model/Model.bend', 'model/bridge.mjs', ...extra]) {
        assert.ok(fs.existsSync(path.join(dir, file)), `${lang}: ${file}`);
      }
      for (const file of ['model/LAWS.bend', 'faults.py', 'faults.mjs', 'replays']) {
        assert.ok(!fs.existsSync(path.join(dir, file)), `${lang}: ${file}`);
      }
      assert.ok(fs.readFileSync(path.join(dir, 'contract.mjs'), 'utf8').includes("'fare-cap-v1'"));
      assert.ok(!fs.existsSync(path.join(repo, 'contracts', 'contractcheck.mjs')));
      // The template loads and has every required export; it stops only because it has no cases yet.
      const listed = cli(['list', '--contract', 'contracts/fare_cap'], {cwd: repo});
      assert.equal(listed.code, 2, listed.out);
      assert.match(listed.out, /no cases/, lang);
    }
  });

  test('the Python harness template runs without faults.py', {skip: !HAS_PYTHON}, () => {
    const repo = tmpdir();
    cli(['init', '--repo', repo, '--name', 'fare_cap', '--lang', 'python']);
    const run = spawnSync('python3', ['harness.py'], {cwd: path.join(repo, 'contracts/fare_cap'), encoding: 'utf8',
                                                      input: '{"variant": "correct", "traces": [[]]}\n'});
    assert.match(run.stdout, /^\{"error": "NotImplementedError: TODO/, run.stderr);
  });

  test('never touches an existing contract and rejects bad names', () => {
    const repo = tmpdir();
    cli(['init', '--repo', repo, '--name', 'fare_cap']);
    const file = path.join(repo, 'contracts/fare_cap/contract.mjs');
    fs.writeFileSync(file, '// edited\n');
    fs.rmSync(path.join(repo, 'contracts/fare_cap/model/Model.bend'));
    const {code, out} = cli(['init', '--repo', repo, '--name', 'fare_cap']);
    assert.equal(code, 0, out);
    assert.equal(fs.readFileSync(file, 'utf8'), '// edited\n');
    assert.ok(!fs.existsSync(path.join(repo, 'contracts/fare_cap/model/Model.bend')));
    for (const name of ['Fare-Cap', '1x']) assert.equal(cli(['init', '--repo', repo, '--name', name]).code, 2);
  });

  test('--prove and --keep add their files to an existing contract and change nothing else', () => {
    const repo = tmpdir();
    cli(['init', '--repo', repo, '--name', 'fare_cap', '--lang', 'js']);
    const dir = path.join(repo, 'contracts/fare_cap');
    fs.writeFileSync(path.join(dir, 'contract.mjs'), '// edited\n');
    // Keep must know the language of an existing contract to pick its faults file.
    assert.equal(cli(['init', '--repo', repo, '--name', 'fare_cap', '--keep']).code, 2);
    const {code, out} = cli(['init', '--repo', repo, '--name', 'fare_cap', '--lang', 'js', '--prove', '--keep']);
    assert.equal(code, 0, out);
    assert.equal(fs.readFileSync(path.join(dir, 'contract.mjs'), 'utf8'), '// edited\n');
    for (const f of ['model/LAWS.bend', 'model/PROOF.bend', 'faults.mjs', 'replays/open', '../contractcheck.mjs']) {
      assert.ok(fs.existsSync(path.join(dir, f)), f);
    }
    assert.ok(!fs.existsSync(path.join(dir, 'faults.py')));
  });

  test('a contract kept with --keep runs the transit check without the skill (CI path)', {skip: !HAS_PYTHON}, () => {
    const repo = tmpdir();
    fs.cpSync(TRANSIT, repo, {recursive: true});
    const faults = path.join(repo, 'contracts/mbta_boarding/faults.py');
    const before = fs.readFileSync(faults, 'utf8');
    assert.equal(cli(['init', '--repo', repo, '--name', 'mbta_boarding', '--lang', 'python', '--keep']).code, 0);
    assert.equal(fs.readFileSync(faults, 'utf8'), before);
    const copy = path.join(repo, 'contracts', 'contractcheck.mjs');
    const run = spawnSync(process.execPath, [copy, 'check', '--contract', 'contracts/mbta_boarding'],
                          {cwd: repo, encoding: 'utf8'});
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const init = spawnSync(process.execPath, [copy, 'init', '--repo', repo, '--name', 'other'], {encoding: 'utf8'});
    assert.equal(init.status, 2);
    assert.match(init.stderr, /templates folder/);
  });
});

// ------------------------------------------------------------------ verify-model (stub bend)

const STUB_BEND = `#!/usr/bin/env node
// Stand-in for bend: a verdict passes unless the sibling Model.bend says "is_ge".
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const args = process.argv.slice(2), src = args[0];
if (args.includes('version')) { console.log('bend 2.0.40'); process.exit(0); }
if (args.length === 1) process.exit(fs.readFileSync(src, 'utf8').includes('TYPEERR') ? 1 : 0);
if (args.includes('--verdict')) {
  if (process.env.STUB_NO_KERNEL) { console.log('Error: BendTT infrastructure: the kernel did not build'); process.exit(1); }
  const model = fs.readFileSync(path.join(path.dirname(src), 'Model.bend'), 'utf8');
  if (model.includes('is_ge') || fs.readFileSync(src, 'utf8').includes('BROKEN')) { console.log('law failed'); process.exit(1); }
  console.log('ALL PROOFS CHECK');
  process.exit(0);
}
if (fs.readFileSync(src, 'utf8').includes('TYPEERR')) { console.log('type error'); process.exit(1); }
const out = args[args.indexOf('-o') + 1];
fs.writeFileSync(out, '// compiled ' + crypto.createHash('sha256').update(fs.readFileSync(src)).digest('hex') + '\\n');
`;

describe('verify-model with a stub bend', () => {
  function setup() {
    const base = tmpdir();
    const stub = path.join(base, 'bend');
    fs.writeFileSync(stub, STUB_BEND, {mode: 0o755});
    write(base, {
      'model/Model.bend': 'def newer(t: Nat, s: Nat) -> Bool:\n  Nat.is_gt(t, s)\n',
      'model/LAWS.bend': 'import ./Model.bend as M\nlaw a:\n  for t: Nat\n  {x == x : Nat}\n',
      'model/PROOF.bend': 'import ./LAWS.bend as Laws\ndef Laws.a(t):\n  {==}\n',
    });
    const verify = (...extra) => cli(['verify-model', path.join(base, 'model'), ...extra], {env: {BEND: stub}});
    return {base, verify};
  }

  test('creates, matches and detects drift of the compiled file', () => {
    const {base, verify} = setup();
    let r = verify();
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /model.mjs is missing/);
    assert.equal(verify('--update').code, 0);
    r = verify();
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /PASS model.mjs matches/);
    fs.writeFileSync(path.join(base, 'model/Model.bend'), 'def newer(t: Nat, s: Nat) -> Bool:\n  Nat.is_gt(s, t)\n');
    assert.match(verify().out, /differs/);
  });

  test('fails on open claims, empty laws and a failed verdict', () => {
    const {base, verify} = setup();
    verify('--update');
    fs.appendFileSync(path.join(base, 'model/LAWS.bend'), 'law b:\n  for t: Nat\n  {y == y : Nat}\n');
    let r = verify();
    assert.equal(r.code, 1);
    assert.match(r.out, /open claims \(no proof def\): b/);
    fs.writeFileSync(path.join(base, 'model/LAWS.bend'), 'import ./Model.bend as M\n');
    assert.match(verify().out, /no laws/);
    fs.writeFileSync(path.join(base, 'model/PROOF.bend'), 'import ./LAWS.bend as Laws\ndef Laws.a(t):\n  BROKEN\n');
    r = verify();
    assert.equal(r.code, 1);
    assert.match(r.out, /FAIL kernel verdict/);
  });

  test('mutants must be killed; ill-typed or absent mutants are setup errors', () => {
    const {verify} = setup();
    verify('--update');
    let r = verify('--mutant', 'Nat.is_gt(t, s)', 'Nat.is_ge(t, s)');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /KILLED/);
    r = verify('--mutant', 'newer', 'fresher');
    assert.equal(r.code, 1);
    assert.match(r.out, /SURVIVED/);
    r = verify('--mutant', 'Nat.is_gt(t, s)', 'TYPEERR');
    assert.equal(r.code, 2);
    assert.match(r.out, /INVALID/);
    assert.equal(verify('--mutant', 'absent text', 'x').code, 2);
  });

  test('a kernel that cannot run is a setup error, not a failed law or a killed mutant', () => {
    const {base, verify} = setup();
    verify('--update');
    const stub = path.join(base, 'bend');
    const r = cli(['verify-model', path.join(base, 'model'), '--mutant', 'Nat.is_gt(t, s)', 'Nat.is_ge(t, s)'],
      {env: {BEND: stub, STUB_NO_KERNEL: '1'}});
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /BendTT kernel cannot run/);
    assert.doesNotMatch(r.out, /KILLED|FAIL kernel verdict/);
  });

  test('compile needs only bend, not the kernel; a model that does not check is a setup error', () => {
    const {base} = setup();
    const stub = path.join(base, 'bend');
    const model = path.join(base, 'model');
    let r = cli(['compile', model], {env: {BEND: stub, STUB_NO_KERNEL: '1'}});
    assert.equal(r.code, 0, r.out);
    assert.match(fs.readFileSync(path.join(model, 'model.mjs'), 'utf8'), /compiled/);
    fs.writeFileSync(path.join(model, 'Model.bend'), 'TYPEERR\n');
    r = cli(['compile', model], {env: {BEND: stub}});
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /does not compile/);
  });

  test('a missing bend is a setup error', () => {
    const {base} = setup();
    const r = cli(['verify-model', path.join(base, 'model')], {env: {BEND: '/nonexistent/bend'}});
    assert.equal(r.code, 2);
    assert.match(r.out, /Bend not found/);
  });
});

test('doctor reports what can run', () => {
  const {code, out} = cli(['doctor']);
  assert.equal(code, 0, out);
  assert.match(out, /can run existing contracts \(check, replay, faults\): yes/);
});
