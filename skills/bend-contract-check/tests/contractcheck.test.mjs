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
import {MISSING, RAISED, differences, drive, findBend, makeRng, reduceFailure, same} from '../scripts/contractcheck.mjs';

const SKILL = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const RUNNER = path.join(SKILL, 'scripts', 'contractcheck.mjs');
const TRANSIT = path.join(SKILL, 'examples', 'transit');
const HAS_PYTHON = spawnSync('python3', ['--version']).status === 0;
const BEND = findBend();
const HAS_BEND = BEND !== null && spawnSync(BEND, ['version']).status === 0;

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

  test('same() compares JSON values exactly', () => {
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
    assert.match(out, /118 traces, 536 observed states, 7504 row comparisons \(seed 19, random 64\)/);
  });

  test('the fixed cases give the same counts as the original Python runner', () => {
    const {code, out} = cli(['check', ...args, '--random', 0], {cwd: TRANSIT});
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
export const code = {variants: Object.keys(IMPL), make: variant => new IMPL[variant]()};
export function model(traces) {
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
export function cases({random, rng}) {
  const out = [['fill', [{add: 4}, {add: 4}, {add: 4}]], ['empty', []]];
  for (let i = 0; i < random; i++) {
    out.push([\`gen-\${i}\`, Array.from({length: rng.int(1, 6)}, () => ({add: rng.int(${min}, 6)}))]);
  }
  return out;
}
export function* shrink(e) { if (e.add > 0) yield {add: e.add - 1}; }
`;

describe('toy contract, in-process JS code', () => {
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
    assert.equal(JSON.parse(fs.readFileSync(path.join(base, 'r/fill.json'), 'utf8')).random, 64);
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
      export const code = {variants: ['correct'],
                           make: () => ({n: 0, apply() { this.n++; }, observe() { return {r: {a: this.n, b: -this.n, c: 0}}; }})};
      export const model = traces => traces.map(t => t.map(() => ({r: {a: 0, b: 0, c: 0}})).concat([{r: {a: 0, b: 0, c: 0}}]));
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
      export const code = {variants: ['correct'], make: () => ({v: 0, apply(e) { this.v = e.v; }, observe() { return {r: {v: this.v}}; }})};
      export const model = traces => traces.map(t => [{r: {v: 0}}, ...t.map(e => ({r: {v: e.want}}))]);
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
      ['missing exports', "export const name = 'x';\n", /missing: code, model, cases/],
      ['no cases', TOY().replace("const out = [['fill', [{add: 4}, {add: 4}, {add: 4}]], ['empty', []]];", 'const out = [];'),
       /no cases/],
      ['case names that share a replay file', TOY().replace("['empty', []]", "['empty', []], ['a b', []], ['a/b', []]"),
       /cases "a b" and "a\/b" both have the replay name a-b/],
      ['adapter error', TOY().replace('const out =', 'null.x; const out ='), /TypeError/],
    ];
    for (const [label, source, message] of cases) {
      const base = tmpdir();
      write(base, {'toy/contract.mjs': source});
      const {code, out} = run(base, ['check', '--random', 0]);
      assert.equal(code, 2, `${label}: ${out}`);
      assert.match(out, message, label);
    }
    const base = tmpdir();
    write(base, {'toy/contract.mjs': TOY().replace('variants: Object.keys(IMPL)', "variants: ['correct']")});
    assert.match(run(base, ['faults']).out, /No faults/);
    assert.equal(run(base, ['check', '--variant', 'nope']).code, 2);
  });

  test('options are strict per command', () => {
    const base = tmpdir();
    write(base, {'toy/contract.mjs': TOY()});
    for (const args of [['faults', '--variant', 'no-cap'], ['list', '--outdir', 'r'], ['replay', 'r.json', '--seed', 1],
                        ['compile', '--random', 0], ['check', 'extra'], ['check', '--generated', 0]]) {
      const {code, out} = run(base, args);
      assert.equal(code, 2, `${args.join(' ')}: ${out}`);
      assert.match(out, /Unknown option|Unexpected argument/, args.join(' '));
    }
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
    const request = JSON.parse(line);
    if (request.variants) {
      console.log(JSON.stringify({ok: process.env.VARIANTS ? JSON.parse(process.env.VARIANTS) : Object.keys(variants)}));
      continue;
    }
    const {variant, traces} = request;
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

const COMMAND_CONTRACT = (model, harnessEnv = '{}') => `
export const name = 'toy-js-harness';
export const code = {command: [process.execPath, 'harness.mjs'], env: ${harnessEnv}};
export const model = ${model};
export function cases() { return [['fill', [{add: 4}, {add: 4}, {add: 4}]], ['one', [{add: 1}]]]; }
`;

const MODEL_FN = `traces => traces.map(events => {
  let value = 0; const s = [{counter: {value}}];
  for (const e of events) { value = Math.min(10, value + e.add); s.push({counter: {value}}); }
  return s;
})`;

describe('process sides', () => {
  test('code in another process (any language) is checked and its fault caught', () => {
    const base = tmpdir();
    write(base, {'c/harness.mjs': HARNESS, 'c/contract.mjs': COMMAND_CONTRACT(MODEL_FN)});
    assert.equal(cli(['check', '--contract', 'c'], {cwd: base}).code, 0);
    const {code, out} = cli(['check', '--contract', 'c', '--variant', 'cap-9'], {cwd: base});
    assert.equal(code, 1, out);
    assert.match(out, /value: model 10, code 9/);
  });

  test('the harness reports its variants: faults and --variant use them, and "correct" is required', () => {
    const base = tmpdir();
    write(base, {'c/harness.mjs': HARNESS, 'c/contract.mjs': COMMAND_CONTRACT(MODEL_FN)});
    let r = cli(['faults', '--contract', 'c'], {cwd: base});
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /CAUGHT cap-9/);
    r = cli(['check', '--contract', 'c', '--variant', 'cap-8'], {cwd: base});
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /Unknown variant "cap-8"; available: correct, cap-9/);
    for (const variants of ['["cap-9"]', '"correct"']) {
      r = cli(['check', '--contract', 'c'], {cwd: base, env: {VARIANTS: variants}});
      assert.equal(r.code, 2, r.out);
      assert.match(r.out, /must be a list of strings that includes "correct"/);
    }
  });

  test('a stray stdout line from a harness is a protocol error (exit 2)', () => {
    const base = tmpdir();
    write(base, {'c/harness.mjs': HARNESS, 'c/contract.mjs': COMMAND_CONTRACT(MODEL_FN, "{STRAY: '1'}")});
    const {code, out} = cli(['check', '--contract', 'c'], {cwd: base});
    assert.equal(code, 2, out);
    assert.match(out, /(not JSON|unexpected line).*debug output must go to stderr/);
  });

  test('a model process that dies, hangs or reports an error exits 2', () => {
    for (const [script, message] of [["console.error('startup noise'); process.exit(3);",
                                      /exited before answering[\s\S]*stderr line\(s\)[\s\S]*startup noise/],
                                     ['setInterval(() => {}, 1000);', /no reply after 1 s/],
                                     ["console.log(JSON.stringify({error: 'model refused'}));", /model refused/]]) {
      const base = tmpdir();
      const model = `{command: [process.execPath, 'ref.mjs'], timeoutSeconds: 1}`;
      write(base, {'c/harness.mjs': HARNESS, 'c/ref.mjs': script, 'c/contract.mjs': COMMAND_CONTRACT(model)});
      const {code, out} = cli(['check', '--contract', 'c'], {cwd: base});
      assert.equal(code, 2, out);
      assert.match(out, message);
    }
  });
});

// ------------------------------------------------------------------ init and CI path

test('transit: a model mutant is caught or missed by the cases', {skip: !(HAS_PYTHON && HAS_BEND)}, () => {
  const run = (...mutant) => cli(['check', '--contract', 'contracts/mbta_boarding', '--mutant', ...mutant], {cwd: TRANSIT});
  let r = run('Nat.is_gt(t, s)', 'Nat.is_ge(t, s)');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /CAUGHT mutant.*mutated model/);
  r = run('Nat.mul(hour, 3600n)', 'Nat.mul(hour, 3600n )');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /MISSED mutant/);
});

describe('init', () => {
  const HARNESS_FILES = {python: ['harness.py', '.gitignore'], js: [], rust: ['harness/Cargo.toml', 'harness/src/main.rs', '.gitignore'], command: []};

  test('creates a sketch contract for each harness, with nothing else in the repo', () => {
    for (const [harness, extra] of Object.entries(HARNESS_FILES)) {
      const repo = tmpdir();
      const {code, out} = cli(['init', '--repo', repo, '--name', 'fare_cap', '--harness', harness]);
      assert.equal(code, 0, out);
      const dir = path.join(repo, 'contracts', 'fare_cap');
      for (const file of ['CONTRACT.md', 'contract.mjs', 'model/Model.bend', 'model/bridge.mjs', ...extra]) {
        assert.ok(fs.existsSync(path.join(dir, file)), `${harness}: ${file}`);
      }
      for (const file of ['model/LAWS.bend', 'faults.py', 'faults.mjs', 'replays']) {
        assert.ok(!fs.existsSync(path.join(dir, file)), `${harness}: ${file}`);
      }
      assert.ok(fs.readFileSync(path.join(dir, 'contract.mjs'), 'utf8').includes("'fare-cap-v1'"));
      assert.ok(!fs.existsSync(path.join(repo, 'contracts', 'contractcheck.mjs')));
      // The template loads and has every required export; it stops only because it has no cases yet.
      const listed = cli(['list', '--contract', 'contracts/fare_cap'], {cwd: repo});
      assert.equal(listed.code, 2, listed.out);
      assert.match(listed.out, /no cases/, harness);
    }
  });

  test('the Python harness template runs without faults.py', {skip: !HAS_PYTHON}, () => {
    const repo = tmpdir();
    cli(['init', '--repo', repo, '--name', 'fare_cap', '--harness', 'python']);
    const run = spawnSync('python3', ['harness.py'], {cwd: path.join(repo, 'contracts/fare_cap'), encoding: 'utf8',
                                                      input: '{"variants": true}\n{"variant": "correct", "traces": [[]]}\n'});
    const [variants, traces] = run.stdout.trim().split('\n');
    assert.deepEqual(JSON.parse(variants), {ok: ['correct']}, run.stderr);
    assert.match(traces, /^\{"error": "NotImplementedError: TODO/, run.stderr);
  });

  test('never touches an existing contract and rejects bad names', () => {
    const repo = tmpdir();
    // No default harness: a new contract needs --harness.
    assert.equal(cli(['init', '--repo', repo, '--name', 'fare_cap']).code, 2);
    assert.ok(!fs.existsSync(path.join(repo, 'contracts')));
    cli(['init', '--repo', repo, '--name', 'fare_cap', '--harness', 'python']);
    const file = path.join(repo, 'contracts/fare_cap/contract.mjs');
    fs.writeFileSync(file, '// edited\n');
    fs.rmSync(path.join(repo, 'contracts/fare_cap/model/Model.bend'));
    const {code, out} = cli(['init', '--repo', repo, '--name', 'fare_cap']);
    assert.equal(code, 0, out);
    assert.equal(fs.readFileSync(file, 'utf8'), '// edited\n');
    assert.ok(!fs.existsSync(path.join(repo, 'contracts/fare_cap/model/Model.bend')));
    for (const name of ['Fare-Cap', '1x']) assert.equal(cli(['init', '--repo', repo, '--name', name, '--harness', 'js']).code, 2);
  });

  test('--prove and --keep add their files to an existing contract and change nothing else', () => {
    const repo = tmpdir();
    cli(['init', '--repo', repo, '--name', 'fare_cap', '--harness', 'js']);
    const dir = path.join(repo, 'contracts/fare_cap');
    fs.writeFileSync(path.join(dir, 'contract.mjs'), '// edited\n');
    // Keep must know the harness of an existing contract to pick its faults file.
    assert.equal(cli(['init', '--repo', repo, '--name', 'fare_cap', '--keep']).code, 2);
    const {code, out} = cli(['init', '--repo', repo, '--name', 'fare_cap', '--harness', 'js', '--prove', '--keep']);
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
    assert.equal(cli(['init', '--repo', repo, '--name', 'mbta_boarding', '--harness', 'python', '--keep']).code, 0);
    assert.equal(fs.readFileSync(faults, 'utf8'), before);
    const copy = path.join(repo, 'contracts', 'contractcheck.mjs');
    const run = spawnSync(process.execPath, [copy, 'check', '--contract', 'contracts/mbta_boarding'],
                          {cwd: repo, encoding: 'utf8'});
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const init = spawnSync(process.execPath, [copy, 'init', '--repo', repo, '--name', 'other', '--harness', 'js'], {encoding: 'utf8'});
    assert.equal(init.status, 2);
    assert.match(init.stderr, /templates folder/);
  });
});

// ------------------------------------------------------------------ Bend commands (stub bend)

const STUB_BEND = `#!/usr/bin/env node
// Stand-in for bend. Compiling copies the source, so a Model.bend written in JS "compiles" to a
// loadable model.mjs. A verdict passes unless the sibling Model.bend says "is_ge".
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), src = args[0];
if (args.includes('version')) { console.log('bend 2.0.40'); process.exit(0); }
if (fs.readFileSync(src, 'utf8').includes('TYPEERR')) { console.log('type error'); process.exit(1); }
if (args.length === 1) process.exit(0);
if (args.includes('--verdict')) {
  if (process.env.STUB_NO_KERNEL) { console.log('Error: BendTT infrastructure: the kernel did not build'); process.exit(1); }
  const model = fs.readFileSync(path.join(path.dirname(src), 'Model.bend'), 'utf8');
  if (model.includes('is_ge') || fs.readFileSync(src, 'utf8').includes('BROKEN')) { console.log('law failed'); process.exit(1); }
  console.log('ALL PROOFS CHECK');
  process.exit(0);
}
fs.copyFileSync(src, args[args.indexOf('-o') + 1]);
`;

function stubBend(base) {
  const stub = path.join(base, 'bend');
  fs.writeFileSync(stub, STUB_BEND, {mode: 0o755});
  return stub;
}

describe('verify-model and compile with a stub bend', () => {
  function setup() {
    const base = tmpdir();
    const stub = stubBend(base);
    write(base, {
      'model/Model.bend': 'def newer(t: Nat, s: Nat) -> Bool:\n  Nat.is_gt(t, s)\n',
      'model/LAWS.bend': 'import ./Model.bend as M\nlaw a:\n  for t: Nat\n  {x == x : Nat}\n',
      'model/PROOF.bend': 'import ./LAWS.bend as Laws\ndef Laws.a(t):\n  {==}\n',
    });
    const verify = (...extra) => cli(['verify-model', '--contract', base, ...extra], {env: {BEND: stub}});
    const compile = () => cli(['compile', '--contract', base], {env: {BEND: stub}});
    return {base, verify, compile};
  }

  test('checks the compiled file against Model.bend and never writes it', () => {
    const {base, verify, compile} = setup();
    const compiled = path.join(base, 'model/model.mjs');
    let r = verify();
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /model.mjs is missing; run compile/);
    assert.ok(!fs.existsSync(compiled));
    assert.equal(compile().code, 0);
    r = verify();
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /PASS model.mjs matches/);
    fs.writeFileSync(path.join(base, 'model/Model.bend'), 'def newer(t: Nat, s: Nat) -> Bool:\n  Nat.is_gt(s, t)\n');
    const before = fs.readFileSync(compiled);
    r = verify();
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /differs.*run compile/);
    assert.deepEqual(fs.readFileSync(compiled), before);
  });

  test('fails on open claims, empty laws and a failed verdict', () => {
    const {base, verify, compile} = setup();
    compile();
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

  test('mutants must be caught by a law; ill-typed or absent mutants are setup errors', () => {
    const {verify, compile} = setup();
    compile();
    let r = verify('--mutant', 'Nat.is_gt(t, s)', 'Nat.is_ge(t, s)');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /CAUGHT mutant/);
    r = verify('--mutant', 'newer', 'fresher');
    assert.equal(r.code, 1);
    assert.match(r.out, /MISSED mutant/);
    r = verify('--mutant', 'newer', 'fresher', '--mutant', 'Nat.is_gt(t, s)', 'TYPEERR');
    assert.equal(r.code, 2, 'INVALID takes precedence over MISSED');
    assert.match(r.out, /INVALID mutant/);
    assert.equal(verify('--mutant', 'absent text', 'x').code, 2);
  });

  test('a kernel that cannot run is a setup error, not a failed law or a caught mutant', () => {
    const {base, compile} = setup();
    compile();
    const r = cli(['verify-model', '--contract', base, '--mutant', 'Nat.is_gt(t, s)', 'Nat.is_ge(t, s)'],
      {env: {BEND: path.join(base, 'bend'), STUB_NO_KERNEL: '1'}});
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /BendTT kernel cannot run/);
    assert.doesNotMatch(r.out, /CAUGHT|FAIL kernel verdict/);
  });

  test('compile needs only bend, not the kernel; a model that does not check is a setup error', () => {
    const {base} = setup();
    const stub = path.join(base, 'bend');
    let r = cli(['compile', '--contract', base], {env: {BEND: stub, STUB_NO_KERNEL: '1'}});
    assert.equal(r.code, 0, r.out);
    assert.match(fs.readFileSync(path.join(base, 'model/model.mjs'), 'utf8'), /Nat\.is_gt/);
    fs.writeFileSync(path.join(base, 'model/Model.bend'), 'TYPEERR\n');
    r = cli(['compile', '--contract', base], {env: {BEND: stub}});
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /does not compile/);
  });

  test('a missing bend is a setup error', () => {
    const {base} = setup();
    const r = cli(['verify-model', '--contract', base], {env: {BEND: '/nonexistent/bend'}});
    assert.equal(r.code, 2);
    assert.match(r.out, /Bend not found.*references\/install\.md/);
  });
});

// A toy contract whose "Bend" model is JS, so the stub can compile mutants of it.
const MUTANT_CONTRACT = {
  'c/model/Model.bend': 'export default {cap: 10};\n',
  'c/model/bridge.mjs': `const {default: model} = await import(process.env.CONTRACTCHECK_MODEL ?? './model.mjs');
export const evaluate = traces => traces.map(events => {
  let value = 0; const s = [{counter: {value}}];
  for (const e of events) { value = Math.min(model.cap, value + e.add); s.push({counter: {value}}); }
  return s;
});`,
  'c/contract.mjs': `import {evaluate} from './model/bridge.mjs';
export const name = 'toy-mutants';
const counter = () => ({value: 0, apply(e) { this.value = Math.min(10, this.value + e.add); },
                        observe() { return {counter: {value: this.value}}; }});
export const code = {variants: ['correct'], make: counter};
export const model = evaluate;
export const cases = () => [['fill', [{add: 4}, {add: 4}, {add: 4}]]];`,
};

describe('check --mutant with a stub bend', () => {
  function setup() {
    const base = tmpdir();
    const stub = stubBend(base);
    write(base, MUTANT_CONTRACT);
    assert.equal(cli(['compile', '--contract', 'c'], {cwd: base, env: {BEND: stub}}).code, 0);
    const check = (...args) => cli(['check', '--contract', 'c', ...args], {cwd: base, env: {BEND: stub}});
    return {base, check};
  }

  test('mutants are CAUGHT, MISSED or INVALID, and the real model.mjs is never written', () => {
    const {base, check} = setup();
    const compiled = path.join(base, 'c/model/model.mjs');
    const before = fs.readFileSync(compiled);
    const mtime = fs.statSync(compiled).mtimeMs;
    let r = check('--mutant', 'cap: 10', 'cap: 12');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /CAUGHT mutant.*mutated model[\s\S]*value: model 12, code 10/);
    r = check('--mutant', 'cap: 10', 'cap: 10, unused: 1');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /MISSED mutant/);
    r = check('--mutant', 'cap: 10', 'cap: 10, unused: 1', '--mutant', 'cap: 10', 'TYPEERR');
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /INVALID mutant/);
    assert.deepEqual(fs.readFileSync(compiled), before);
    assert.equal(fs.statSync(compiled).mtimeMs, mtime);
    assert.equal(check().code, 0, 'the real model still agrees with the code');
  });

  test('control uses fresh source, runs once, and preserves case selection and generation parameters', () => {
    const {base, check} = setup();
    const compiled = path.join(base, 'c/model/model.mjs');
    fs.writeFileSync(compiled, 'export default {cap: 99};');
    const contract = path.join(base, 'c/contract.mjs');
    fs.writeFileSync(contract, fs.readFileSync(contract, 'utf8').replace(
      "export const cases = () => [['fill', [{add: 4}, {add: 4}, {add: 4}]]];",
      `export const cases = ({seed, random}) => {
        if (seed !== 7 || random !== 3) throw Error('wrong generation parameters');
        return [['fill', [{add: 4}, {add: 4}, {add: 4}]], ['excluded', [{add: 99}]]];
      };`));
    const stub = path.join(base, 'bend');
    fs.appendFileSync(stub, `\nfs.appendFileSync(${JSON.stringify(path.join(base, 'builds'))}, 'build\\n');\n`);
    const r = check('--seed', '7', '--random', '3', '--case', 'fill',
      '--mutant', 'cap: 10', 'cap: 12', '--mutant', 'cap: 10', 'cap: 11');
    assert.equal(r.code, 0, r.out);
    assert.equal((r.out.match(/CAUGHT mutant/g) ?? []).length, 2);
    assert.doesNotMatch(r.out, /excluded/);
    assert.equal(fs.readFileSync(path.join(base, 'builds'), 'utf8'), 'build\nbuild\nbuild\n');
    assert.equal(fs.readFileSync(compiled, 'utf8'), 'export default {cap: 99};');
  });

  test('a failing control stops scoring, and control setup errors remain exit 2', () => {
    const {base, check} = setup();
    const source = path.join(base, 'c/model/Model.bend');
    fs.writeFileSync(source, 'export default {cap: 9};');
    let r = check('--mutant', 'cap: 9', 'cap: 12');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /--case/);
    assert.doesNotMatch(r.out, /CAUGHT|MISSED|INVALID/);
    fs.writeFileSync(source, 'TYPEERR');
    r = check('--mutant', 'TYPEERR', 'export default {cap: 12};');
    assert.equal(r.code, 2, r.out);
    fs.writeFileSync(source, 'export default {cap: 10};');
    r = check('--case', 'unknown', '--mutant', 'cap: 10', 'cap: 12');
    assert.equal(r.code, 2, r.out);
    assert.doesNotMatch(r.out, /CAUGHT|MISSED|INVALID/);
  });

  test('a bridge that ignores CONTRACTCHECK_MODEL, --variant or --outdir with --mutant are setup errors', () => {
    const {base, check} = setup();
    for (const extra of [['--variant', 'correct'], ['--outdir', 'r']]) {
      const r = check('--mutant', 'cap: 10', 'cap: 12', ...extra);
      assert.equal(r.code, 2, r.out);
      assert.match(r.out, /drop --variant and --outdir/);
    }
    const bridge = path.join(base, 'c/model/bridge.mjs');
    fs.writeFileSync(bridge, fs.readFileSync(bridge, 'utf8').replace("process.env.CONTRACTCHECK_MODEL ?? './model.mjs'", "'./model.mjs'"));
    const r = check('--mutant', 'cap: 10', 'cap: 12');
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /must load the model through CONTRACTCHECK_MODEL/);
  });
});

test('doctor reports what can run, and exits 2 when a need is not met', () => {
  let {code, out} = cli(['doctor']);
  assert.equal(code, 0, out);
  assert.match(out, /can run existing contracts \(check, replay, faults\): yes/);
  ({code, out} = cli(['doctor', '--need', 'prove'], {env: {BEND: '/nonexistent/bend'}}));
  assert.equal(code, 2, out);
});

test('all-rows replay uses the first divergent step, while default follows recorded row', t => {
  const dir = tmpdir();
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  write(dir, {
    'contract.mjs': `export const name = 'review';
export const code = {variants: ['correct'], make: () => ({apply() {}, observe: () => ({a: {v: 0}, b: {v: 0}})})};
export const model = () => [[{a: {v: 1}, b: {v: 2}}, {a: {v: 3}, b: {v: 4}}]];
export const cases = () => [];`,
    'replay.json': JSON.stringify({contract: 'review', case: 'rows', variant: 'correct', events: [1],
                                  difference: {key: 'b', field: 'v'}}),
  });
  const args = ['replay', '--contract', dir, path.join(dir, 'replay.json')];
  const normal = cli(args), all = cli([...args, '--all-rows']);
  assert.equal(normal.code, 1, normal.out);
  assert.doesNotMatch(normal.out, /row a/);
  assert.match(normal.out, /row b/);
  assert.equal(all.code, 1, all.out);
  assert.match(all.out, /row a, after 0/);
  assert.match(all.out, /row b, after 0/);
  assert.doesNotMatch(all.out, /after 1|model 3|model 4/);
});

test('doctor and compile use local Bend without replacing an explicit override', t => {
  const base = tmpdir();
  t.after(() => fs.rmSync(base, {recursive: true, force: true}));
  fs.mkdirSync(path.join(base, 'bin'));
  const local = stubBend(path.join(base, 'bin'));
  write(base, {'c/model/Model.bend': 'def f(t: Nat) -> Nat:\n  t\n'});
  // PATH holds only node, which the stub needs; Bend must come from BEND_HOME.
  const env = {PATH: path.dirname(process.execPath), BEND: undefined, BEND_HOME: base};
  const run = cli(['doctor'], {env});
  assert.equal(run.code, 0, run.out);
  assert.ok(run.out.includes(`ok  bend ${local} bend 2.0.40`), run.out);
  assert.equal(cli(['compile', '--contract', path.join(base, 'c')], {env}).code, 0);
  const explicit = cli(['doctor'], {env: {...env, BEND: '/explicit/missing'}});
  assert.doesNotMatch(explicit.out, new RegExp(local));
  assert.notEqual(cli(['compile', '--contract', path.join(base, 'c')], {env: {...env, BEND: '/explicit/missing'}}).code, 0);
});

test('Bend runs with telemetry off unless the user set the variables', t => {
  const base = tmpdir();
  t.after(() => fs.rmSync(base, {recursive: true, force: true}));
  const stub = path.join(base, 'bend');
  fs.writeFileSync(stub, '#!/bin/sh\necho "bend $BEND_NO_TELEMETRY/$DO_NOT_TRACK"\n', {mode: 0o755});
  const env = {BEND: stub, BEND_NO_TELEMETRY: undefined, DO_NOT_TRACK: undefined};
  assert.match(cli(['doctor'], {env}).out, /ok {2}bend \S+ bend 1\/1/);
  assert.match(cli(['doctor'], {env: {...env, BEND_NO_TELEMETRY: '0'}}).out, /ok {2}bend \S+ bend 0\/1/);
});

// ------------------------------------------------------------------ inspect CLI

describe('inspect CLI', () => {
  function inspect(source, args = []) {
    const base = tmpdir();
    write(base, {'contract.mjs': source});
    return spawnSync(process.execPath, [RUNNER, 'inspect', '--contract', base, ...args],
                     {encoding: 'utf8', timeout: 10000});
  }
  const source = `
    export const name = 'inspection';
    export function cases({seed, random}) { return [['chosen', [null, {n: seed + random}]], ['empty', []]]; }
    let runs = 0;
    export function model(traces) {
      if (++runs !== 1) throw Error('second evaluation');
      return traces.map(events => {
        const out = [{r: {n: 0, extra: true}}];
        let n = 0;
        for (const e of events) { n += e?.n ?? 1; if (e) e.n = -999; out.push({r: {n, extra: true}}); }
        return out;
      });
    }
    export const code = {variants: ['correct', 'fault'], make(variant) {
      let n = 0;
      return {apply(e) { n += e?.n ?? 1; if (e) e.n = -888; },
        observe() { return {r: {n: n + (variant === 'fault' ? 1 : 0), extra: true}}; }};
    }};
    export function shrink() { throw Error('must not shrink'); }
  `;
  test('emits full aligned observations, raw null events, and isolated inputs in one JSON object', () => {
    const run = inspect(source, ['--case', 'chosen', '--seed', '7', '--random', '2']);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stderr, '');
    const rows = [0, 1, 10].map(n => ({r: {n, extra: true}}));
    assert.deepEqual(JSON.parse(run.stdout), {
      contract: 'inspection', case: 'chosen', variant: 'correct',
      steps: rows.map((model, step) => ({step, ...(step ? {event: step === 1 ? null : {n: 9}} : {}), model, code: model})),
    });
  });
  test('reports differences without shrinking or rerunning, including initial differences', () => {
    const run = inspect(source, ['--case', 'empty', '--variant', 'fault']);
    assert.equal(run.status, 1, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout).steps, [{step: 0,
      model: {r: {n: 0, extra: true}}, code: {r: {n: 1, extra: true}}}]);
  });
  test('rejects missing, repeated, unknown selections and unsupported options', () => {
    for (const args of [[], ['--case', 'chosen', '--case', 'empty'], ['--case', 'absent'],
      ['--case', 'chosen', '--variant', 'absent'], ['--case', 'chosen', '--outdir', 'x']]) {
      const run = inspect(source, args);
      assert.equal(run.status, 2, run.stderr);
      assert.equal(run.stdout, '');
    }
  });
  test('rejects equally truncated or overlong observations from process sides', () => {
    for (const count of [0, 2]) {
      const harness = `import readline from 'node:readline';
        readline.createInterface({input: process.stdin}).on('line', line => {
          const req = JSON.parse(line);
          console.log(JSON.stringify({ok: req.variants ? ['correct'] : req.traces.map(() => Array(${count}).fill({}))}));
        });`;
      const spec = JSON.stringify({command: [process.execPath, '--input-type=module', '-e', harness]});
      const run = inspect(`export const name = 'bad'; export const cases = () => [['empty', []]];
        export const model = ${spec}; export const code = ${spec};`, ['--case', 'empty']);
      assert.equal(run.status, 2, run.stderr);
      assert.match(run.stderr, /initial plus one per event/);
      assert.equal(run.stdout, '');
    }
  });
});
