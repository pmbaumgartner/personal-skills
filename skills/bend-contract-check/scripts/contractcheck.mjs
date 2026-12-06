#!/usr/bin/env node
// contractcheck: one file, no dependencies, Node 18+.
//
// Compares the code under test with a reference model (a compiled Bend model) after every
// event, reduces each disagreement to a small JSON replay, and shows that deliberate faults
// are caught. Also scaffolds contract folders and rechecks Bend laws.
//
// Exit codes: 0 = agreement, 1 = behavioral difference (or a fault not caught),
//             2 = setup, input, contract or tool error.
// Run `node contractcheck.mjs help` for commands.

import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const VERSION = '0.7.0';
export const RAISED = '<raised>';
export const MISSING = '<missing>'; // a row or field that one side does not report
const SELF = fileURLToPath(import.meta.url);
const VERDICT = 'ALL PROOFS CHECK';

class SetupError extends Error {}

// ---------------------------------------------------------------- JSON values and RNG

export function same(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
}

const snapshot = value => JSON.parse(JSON.stringify(value));

// Seeded generator for cases (mulberry32). int(lo, hi) is inclusive.
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: list => list[Math.floor(next() * list.length)],
  };
}

// ---------------------------------------------------------------- comparison and reduction

const keysOf = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();

const valueIn = (object, key) => (Object.hasOwn(object, key) ? object[key] : MISSING);

// Every row field where the model and the code disagree, in step order.
export function* differences(model, code) {
  if (!Array.isArray(model) || !Array.isArray(code) || model.length !== code.length) {
    throw new SetupError(`The model gave ${model?.length} observations and the code ${code?.length}. ` +
      'Each side must emit the initial observation and one after every event');
  }
  for (let step = 0; step < model.length; step++) {
    const want = model[step], got = code[step];
    for (const key of keysOf(want, got)) {
      if (!Object.hasOwn(want, key) || !Object.hasOwn(got, key)) {
        yield {step, key, field: '<row>', model: valueIn(want, key), code: valueIn(got, key)};
        continue;
      }
      const a = want[key], b = got[key];
      for (const field of keysOf(a, b)) {
        if (!Object.hasOwn(a, field) || !Object.hasOwn(b, field) || !same(a[field], b[field])) {
          yield {step, key, field, model: valueIn(a, field), code: valueIn(b, field)};
        }
      }
    }
  }
}

export const sameDifference = (x, y) =>
  x.key === y.key && x.field === y.field && same(x.model, y.model) && same(x.code, y.code);

// The difference d first, then the other fields of its row that differ at the same step.
const sameRow = (found, d) => [d, ...found.filter(x => x !== d && x.step === d.step && x.key === d.key)];

const errorName = error => (error instanceof Error ? error.name : `thrown ${typeof error}`);

// Drive an in-process subject. An exception from apply() becomes a RAISED row at that step
// and the run continues, so a non-atomic failure stays visible. observe() failing ends the run.
export async function drive(make, variant, events) {
  const system = await make(variant);
  const states = [snapshot(await system.observe())];
  for (let i = 0; i < events.length; i++) {
    let extra = {};
    try {
      await system.apply(events[i]);
    } catch (error) {
      extra = {[RAISED]: {exception: errorName(error)}};
    }
    let rows;
    try {
      rows = snapshot(await system.observe());
    } catch (error) {
      const stuck = {[RAISED]: {exception: errorName(error), during: 'observe'}};
      while (states.length <= events.length) states.push(stuck);
      return states;
    }
    states.push({...rows, ...extra});
  }
  return states;
}

// Delete events and shrink payloads while the same row, field and values still differ.
export async function reduceFailure(events, failure, compare, smaller, budget = 2000) {
  let trace = events.slice(0, failure.step); // later events cannot cause the first divergence
  let spent = 0;
  const reproduces = async candidate => {
    spent++;
    for (const d of await compare(candidate)) if (sameDifference(d, failure)) return true;
    return false;
  };
  outer: while (spent < budget) {
    for (let i = 0; i < trace.length; i++) {
      const without = [...trace.slice(0, i), ...trace.slice(i + 1)];
      if (await reproduces(without)) { trace = without; continue outer; }
      for (const event of smaller(trace[i])) {
        if (spent >= budget) return trace;
        const candidate = [...trace.slice(0, i), event, ...trace.slice(i + 1)];
        if (await reproduces(candidate)) { trace = candidate; continue outer; }
      }
    }
    return trace;
  }
  return trace;
}

// A generic shrinker: copies of a JSON value with one list element removed, at any depth.
// Use it only if every such deletion keeps the event a valid input.
export function* dropListItems(value) {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) yield [...value.slice(0, i), ...value.slice(i + 1)];
    for (let i = 0; i < value.length; i++) {
      for (const smaller of dropListItems(value[i])) yield [...value.slice(0, i), smaller, ...value.slice(i + 1)];
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      for (const smaller of dropListItems(item)) yield {...value, [key]: smaller};
    }
  }
}

// ---------------------------------------------------------------- JSON-lines processes

// One JSON request per line in, one reply per line out: {"ok": value} or {"error": "message"}.
// Any other stdout line is a protocol error: debug output must go to stderr.
class JsonLinesProcess {
  constructor(spec, base, label) {
    if (!Array.isArray(spec.command) || spec.command.length === 0) {
      throw new SetupError(`${label}.command must be a non-empty array, e.g. ['python3', 'harness.py']`);
    }
    this.label = label;
    this.timeout = (spec.timeout ?? 60) * 1000;
    this.waiting = [];
    this.error = null;
    this.child = spawn(spec.command[0], spec.command.slice(1), {
      cwd: path.resolve(base, spec.cwd ?? '.'),
      env: {...process.env, ...(spec.env ?? {})},
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    this.closed = new Promise(resolve => this.child.on('close', resolve));
    this.child.on('error', e => this.fail(`cannot start ${spec.command[0]}: ${e.message}`));
    this.child.on('close', code => this.fail(`exited before answering (code ${code})`));
    this.child.stdin.on('error', e => this.fail(`stdin closed (${e.message})`));
    createInterface({input: this.child.stdout}).on('line', line => {
      const waiter = this.waiting.shift();
      if (waiter) waiter.resolve(line);
      else this.fail(`wrote an unexpected line: ${JSON.stringify(line.slice(0, 200))} (debug output must go to stderr)`);
    });
  }

  fail(message) {
    if (!this.error) this.error = new SetupError(`${this.label}: ${message}`);
    for (const waiter of this.waiting.splice(0)) waiter.reject(this.error);
  }

  async request(payload) {
    if (this.error) throw this.error;
    const line = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter(w => w !== waiter);
        reject(new SetupError(`${this.label}: no reply after ${this.timeout / 1000} s`));
      }, this.timeout);
      const waiter = {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      };
      this.waiting.push(waiter);
      this.child.stdin.write(JSON.stringify(payload) + '\n');
    });
    let reply;
    try {
      reply = JSON.parse(line);
    } catch {
      throw new SetupError(`${this.label}: wrote a line that is not JSON: ${JSON.stringify(line.slice(0, 200))} (debug output must go to stderr)`);
    }
    if (reply && Object.hasOwn(reply, 'error')) throw new SetupError(`${this.label}: ${reply.error}`);
    if (!reply || !Object.hasOwn(reply, 'ok')) {
      throw new SetupError(`${this.label}: reply has neither "ok" nor "error": ${JSON.stringify(line.slice(0, 200))}`);
    }
    return reply.ok;
  }

  async close() {
    this.error ??= new SetupError(`${this.label}: closed`);
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill('SIGKILL'), 2000);
    await this.closed;
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- contracts

async function loadContract(dir) {
  const file = path.join(dir, 'contract.mjs');
  if (!fs.existsSync(file)) throw new SetupError(`No contract.mjs in ${dir}`);
  const mod = await import(pathToFileURL(file).href);
  const missing = ['name', 'variants', 'cases', 'reference'].filter(k => mod[k] === undefined);
  if (mod.make === undefined && mod.subject === undefined) missing.push('make(variant) or subject = {command}');
  if (missing.length) throw new SetupError(`contract.mjs is missing: ${missing.join(', ')}`);
  if (!Array.isArray(mod.variants) || !mod.variants.includes('correct')) {
    throw new SetupError("contract.mjs: variants must be an array that includes 'correct'");
  }
  return mod;
}

// Both sides map a batch of traces to one observation list per trace.
function openSides(contract, dir) {
  const closers = [];
  let subject, reference;
  if (typeof contract.make === 'function') {
    subject = async (variant, traces) => {
      const out = [];
      for (const events of traces) out.push(await drive(contract.make, variant, events));
      return out;
    };
  } else {
    const proc = new JsonLinesProcess(contract.subject, dir, 'subject');
    closers.push(() => proc.close());
    subject = (variant, traces) => proc.request({variant, traces});
  }
  if (typeof contract.reference === 'function') {
    reference = async traces => snapshot(await contract.reference(traces));
  } else {
    const proc = new JsonLinesProcess(contract.reference, dir, 'reference');
    closers.push(() => proc.close());
    reference = traces => proc.request({traces});
  }
  const checked = (label, fn) => async (...args) => {
    const traces = args.at(-1);
    const out = await fn(...args);
    if (!Array.isArray(out) || out.length !== traces.length) {
      throw new SetupError(`${label} returned ${Array.isArray(out) ? out.length : typeof out} results for ${traces.length} traces`);
    }
    return out;
  };
  return {
    subject: checked('subject', subject),
    reference: checked('reference', reference),
    close: () => Promise.all(closers.map(c => c())),
  };
}

const describe = (contract, key) => {
  if (key === RAISED) return 'the application raised an exception';
  try {
    return contract.describe ? contract.describe(key) : `row ${key}`;
  } catch {
    return `row ${key}`;
  }
};

async function selectCases(contract, seed, generated, only = []) {
  const raw = await contract.cases({seed, generated, rng: makeRng(seed)});
  const cases = (Array.isArray(raw) ? raw : Object.entries(raw)).map(c => (Array.isArray(c) ? c : [c.name, c.events]));
  if (cases.length === 0) throw new SetupError('cases() returned no cases; a check of nothing proves nothing');
  for (const [name, events] of cases) {
    if (typeof name !== 'string' || !Array.isArray(events)) throw new SetupError('each case must be [name, events[]]');
  }
  if (only.length === 0) return cases;
  const unknown = only.filter(name => !cases.some(([n]) => n === name));
  if (unknown.length) throw new SetupError(`Unknown case(s): ${unknown.join(', ')}`);
  return cases.filter(([name]) => only.includes(name));
}

// Check every case. Failures with the same field and values count as one difference (the same
// rule failing on another row is usually the same bug); the first case of each is reduced.
// `all: false` stops at the first failure (faults only needs one).
const MAX_GROUPS = 10;

async function check(contract, sides, variant, seed, generated, only, {all = false} = {}) {
  const cases = await selectCases(contract, seed, generated, only);
  const shrink = contract.smaller ?? (() => []);
  const tally = {passed: true, traces: 0, failed: 0, states: 0, rows: 0, unreduced: 0};
  const groups = new Map();
  for (let start = 0; start < cases.length; start += 32) {
    const batch = cases.slice(start, start + 32);
    const traces = batch.map(([, events]) => events);
    const [want, got] = await Promise.all([sides.reference(traces), sides.subject(variant, traces)]);
    for (let i = 0; i < batch.length; i++) {
      tally.traces++;
      tally.states += want[i].length;
      tally.rows += want[i].reduce((n, step) => n + Object.keys(step).length, 0);
      const first = differences(want[i], got[i]).next().value;
      if (!first) continue;
      tally.failed++;
      const id = JSON.stringify([first.field, first.model, first.code]);
      if (groups.has(id)) { groups.get(id).others++; continue; }
      if (groups.size >= MAX_GROUPS) { tally.unreduced++; continue; }
      const compare = async candidate => {
        const [w, g] = await Promise.all([sides.reference([candidate]), sides.subject(variant, [candidate])]);
        return differences(w[0], g[0]);
      };
      const [name, events] = batch[i];
      const trace = await reduceFailure(events, first, compare, shrink);
      const found = [...await compare(trace)];
      const row = sameRow(found, found.find(d => sameDifference(d, first)));
      const failure = {case: name, original: events.length, trace, difference: row[0], row, others: 0};
      if (!all) return {...tally, passed: false, failures: [failure]};
      groups.set(id, failure);
    }
  }
  return groups.size ? {...tally, passed: false, failures: [...groups.values()]} : tally;
}

function saveReplay(file, contract, outcome, variant, seed, generated) {
  const record = {contract: contract.name, case: outcome.case, variant, seed, generated,
                  events: outcome.trace, difference: outcome.difference};
  fs.mkdirSync(path.dirname(path.resolve(file)), {recursive: true});
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
}

async function replayCase(contract, sides, record, variant) {
  if (record.contract !== contract.name) {
    throw new SetupError(`Replay file belongs to ${JSON.stringify(record.contract)}, not ${JSON.stringify(contract.name)}`);
  }
  const [want, got] = await Promise.all([sides.reference([record.events]), sides.subject(variant, [record.events])]);
  const found = [...differences(want[0], got[0])];
  if (found.length === 0) return {row: null, states: want[0].length};
  const orig = record.difference ?? {};
  return {row: sameRow(found, found.find(d => d.key === orig.key && d.field === orig.field) ?? found[0]),
          states: want[0].length};
}

const show = value => (value === MISSING ? MISSING : JSON.stringify(value));

// row: the differing fields of one row at one step (see sameRow).
function printDifference(contract, row) {
  console.log(`  ${describe(contract, row[0].key)}, after ${row[0].step} event(s):`);
  for (const d of row) console.log(`    ${d.field}: model ${show(d.model)}, code ${show(d.code)}`);
}

function selfCommand() {
  const rel = path.relative(process.cwd(), SELF);
  return `node ${rel.startsWith('..') ? SELF : rel}`;
}

// ---------------------------------------------------------------- commands

async function withContract(opts, body) {
  if (!opts.contract) throw new SetupError('Give --contract DIR (a folder with contract.mjs)');
  const dir = path.resolve(opts.contract);
  const contract = await loadContract(dir);
  if (opts.variant !== undefined && !contract.variants.includes(opts.variant)) {
    throw new SetupError(`Unknown variant ${JSON.stringify(opts.variant)}; available: ${contract.variants.join(', ')}`);
  }
  const sides = openSides(contract, dir);
  try {
    return await body(contract, sides);
  } finally {
    await sides.close();
  }
}

const bendNoise = text => text.split('\n')
  .filter(line => !/^(SOME PROOFS FAIL|ALL PROOFS CHECK|Use --verdict.*)$/.test(line.trim())).join('\n').trim();

// Swap a mutated compiled model in, rerun check in a fresh process, and always put the real one back.
async function checkModelMutants(opts) {
  if (!opts.contract) throw new SetupError('Give --contract DIR (a folder with contract.mjs)');
  const modelDir = path.resolve(opts.contract, 'model');
  const source = path.join(modelDir, opts.source);
  const artifact = path.join(modelDir, opts.artifact);
  for (const file of [source, artifact]) {
    if (!fs.existsSync(file)) throw new SetupError(`missing ${file}; run compile first`);
  }
  const sourceText = fs.readFileSync(source, 'utf8');
  const original = fs.readFileSync(artifact);
  const restore = () => fs.writeFileSync(artifact, original);
  const onSignal = () => { restore(); process.exit(2); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-model-mutant-'));
  let missed = false, invalid = false;
  try {
    for (const [oldText, newText] of opts['model-mutant']) {
      if (sourceText.split(oldText).length !== 2) {
        throw new SetupError(`mutant text must occur exactly once in ${opts.source}: ${JSON.stringify(oldText)}`);
      }
      const copy = path.join(tmp, `m${fs.readdirSync(tmp).length}`);
      fs.cpSync(modelDir, copy, {recursive: true});
      fs.writeFileSync(path.join(copy, opts.source), sourceText.replace(oldText, () => newText));
      const built = runBend([path.join(copy, opts.source), '-o', path.join(copy, opts.artifact)], copy);
      if (built.status !== 0) {
        invalid = true;
        console.log(`INVALID model mutant ${show(oldText)} -> ${show(newText)}: it does not compile\n${bendNoise(built.text)}`);
        continue;
      }
      fs.copyFileSync(path.join(copy, opts.artifact), artifact);
      const args = ['check', '--contract', opts.contract, '--seed', String(opts.seed), '--generated', String(opts.generated),
                    ...opts.case.flatMap(name => ['--case', name])];
      const run = spawnSync(process.execPath, [SELF, ...args], {encoding: 'utf8'});
      restore();
      const text = ((run.stdout ?? '') + (run.stderr ?? '')).trim();
      if (run.status === 1) {
        console.log(`CAUGHT model mutant ${show(oldText)} -> ${show(newText)} ("model" below is the mutated model)`);
        console.log(text.split('\n').filter(line => !line.includes(' replay ')).map(line => `  ${line}`).join('\n'));
      } else if (run.status === 0) {
        missed = true;
        console.log(`MISSED model mutant ${show(oldText)} -> ${show(newText)}: no case tells it apart; add cases or rows that reach it`);
      } else {
        throw new SetupError(`check did not run on the mutated model:\n${text}`);
      }
    }
  } finally {
    restore();
    fs.rmSync(tmp, {recursive: true, force: true});
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
  if (missed) return 1;
  return invalid ? 2 : 0;
}

async function cmdCheck(opts) {
  if (opts['model-mutant'].length) return checkModelMutants(opts);
  return withContract(opts, async (contract, sides) => {
    const variant = opts.variant ?? 'correct';
    const out = await check(contract, sides, variant, opts.seed, opts.generated, opts.case, {all: true});
    if (out.passed) {
      console.log(`PASS ${contract.name}, ${variant}: ${out.traces} traces, ${out.states} observed states, ` +
                  `${out.rows} row comparisons (seed ${opts.seed}, generated ${opts.generated})`);
      return 0;
    }
    const n = out.failures.length + (out.unreduced ? '+' : '');
    console.log(`FAIL ${contract.name}, ${variant}: ${n} distinct difference${n === 1 ? '' : 's'} ` +
                `in ${out.failed} of ${out.traces} traces`);
    out.failures.forEach((failure, i) => {
      const more = failure.others ? ` (+${failure.others} more trace${failure.others === 1 ? '' : 's'} with the same difference)` : '';
      console.log(`\n${i + 1}. ${failure.case}${more}`);
      printDifference(contract, failure.row);
      console.log(`  reduced trace: ${failure.original} -> ${failure.trace.length} events`);
      if (opts.outdir) {
        const file = path.join(opts.outdir, `${String(failure.case).replace(/[^\w.-]+/g, '-')}.json`);
        saveReplay(file, contract, failure, variant, opts.seed, opts.generated);
        console.log(`  replay: ${selfCommand()} replay ${file} --contract ${opts.contract}`);
      }
    });
    if (out.unreduced) {
      console.log(`\n${out.unreduced} more failing traces show other differences; fix these first or narrow with --case`);
    }
    return 1;
  });
}

async function cmdReplay(opts) {
  if (opts._.length !== 1) throw new SetupError('replay needs one replay file');
  const record = JSON.parse(fs.readFileSync(opts._[0], 'utf8'));
  const variant = opts.variant ?? record.variant;
  return withContract({...opts, variant}, async (contract, sides) => {
    const {row, states} = await replayCase(contract, sides, record, variant);
    if (!row) {
      console.log(`PASS ${record.case} (${variant}): all ${states} states agree`);
      return 0;
    }
    console.log(`FAIL ${record.case} (${variant})`);
    printDifference(contract, row);
    return 1;
  });
}

async function cmdFaults(opts) {
  return withContract(opts, async (contract, sides) => {
    const faults = contract.variants.filter(v => v !== 'correct');
    if (faults.length === 0) throw new SetupError("No faults registered: add at least one variant besides 'correct'");
    const base = await check(contract, sides, 'correct', opts.seed, opts.generated);
    if (!base.passed) {
      console.log(`FAIL ${contract.name}: the correct variant disagrees with the model; fix that first`);
      printDifference(contract, base.failures[0].row);
      return 1;
    }
    console.log(`${contract.name}: correct variant PASS (${base.traces} traces)`);
    // Default: a fresh temporary folder, so a plain run never rewrites committed replays.
    const outdir = opts.outdir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-faults-'));
    let healthy = true;
    for (const variant of faults) {
      const result = await check(contract, sides, variant, opts.seed, opts.generated);
      if (result.passed) {
        healthy = false;
        console.log(`MISSED ${variant}: no case reaches this fault. Add cases or observables.`);
        continue;
      }
      const out = result.failures[0];
      const file = path.join(outdir, `${variant}.json`);
      saveReplay(file, contract, out, variant, opts.seed, opts.generated);
      const control = await replayCase(contract, sides, JSON.parse(fs.readFileSync(file, 'utf8')), 'correct');
      healthy &&= !control.row;
      console.log(`CAUGHT ${variant}: case ${out.case}, ${out.original} -> ${out.trace.length} events, ` +
                  `control ${control.row ? 'FAIL' : 'PASS'} -> ${file}`);
      printDifference(contract, out.row);
    }
    return healthy ? 0 : 1;
  });
}

async function cmdList(opts) {
  if (!opts.contract) throw new SetupError('Give --contract DIR (a folder with contract.mjs)');
  const contract = await loadContract(path.resolve(opts.contract));
  const cases = await selectCases(contract, opts.seed, opts.generated);
  console.log(`contract: ${contract.name}`);
  console.log(`variants: ${contract.variants.join(', ')}`);
  console.log(`subject: ${contract.make ? 'in-process make()' : contract.subject.command.join(' ')}`);
  console.log(`reference: ${typeof contract.reference === 'function' ? 'in-process function' : contract.reference.command.join(' ')}`);
  console.log(`cases (seed ${opts.seed}, generated ${opts.generated}): ${cases.length}`);
  for (const [name, events] of cases) console.log(`  ${name}  ${events.length} event(s)`);
  return 0;
}

// ---------------------------------------------------------------- Bend: verify-model

function which(command) {
  if (command.includes(path.sep)) return fs.existsSync(command) ? command : null;
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(dir, command);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch { /* keep looking */ }
  }
  return null;
}

function bendBinary() {
  const binary = process.env.BEND || 'bend';
  if (!which(binary)) {
    throw new SetupError(`Bend not found (${JSON.stringify(binary)}). Install it ` +
      '(see the skill\'s references/bend-modeling.md) or set BEND=/path/to/bend.');
  }
  return binary;
}

function runBend(args, cwd) {
  const run = spawnSync(bendBinary(), args, {cwd, encoding: 'utf8'});
  if (run.error) throw new SetupError(`cannot run Bend: ${run.error.message}`);
  return {status: run.status, text: (run.stdout ?? '') + (run.stderr ?? '')};
}

function verdict(dir, proof) {
  const {status, text} = runBend([path.join(dir, proof), '--verdict'], dir);
  // A kernel that cannot run says nothing about the laws: not a failed law, not a killed mutant.
  const infra = text.split('\n').find(line => line.includes('BendTT infrastructure'));
  if (infra) throw new SetupError(`the BendTT kernel cannot run (${infra.replace(/^Error:\s*/, '')}). Run doctor.`);
  return {passed: status === 0 && text.includes(VERDICT), text};
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function staticReview(dir, source, laws, proof) {
  const notes = [];
  let failed = false;
  const proofText = fs.readFileSync(path.join(dir, proof), 'utf8');
  const alias = proofText.match(new RegExp(`import\\s+\\./${escapeRe(laws)}\\s+as\\s+(\\w+)`));
  if (fs.existsSync(path.join(dir, laws)) && alias) {
    const claimed = [...fs.readFileSync(path.join(dir, laws), 'utf8').matchAll(/^law\s+(\w+)\s*:/gm)].map(m => m[1]);
    const proved = new Set([...proofText.matchAll(new RegExp(`^def\\s+${alias[1]}\\.(\\w+)\\s*\\(`, 'gm'))].map(m => m[1]));
    if (claimed.length === 0) {
      failed = true;
      notes.push(`no laws in ${laws}: a verdict with nothing to prove proves nothing`);
    }
    const open = claimed.filter(name => !proved.has(name));
    if (open.length) {
      failed = true;
      notes.push(`open claims (no proof def): ${open.join(', ')}`);
    }
    notes.push(`${claimed.length} law(s) in ${laws}, ${proved.size} proof def(s) in ${proof}`);
  }
  const holes = [...new Set(proofText.match(/\?\w+/g) ?? [])];
  if (holes.length) {
    failed = true;
    notes.push(`holes left in proofs: ${holes.sort().join(', ')}`);
  }
  if (fs.readFileSync(path.join(dir, source), 'utf8').includes('@unsafe')) {
    notes.push(`WARNING: ${source} uses @unsafe; dependent defs are outside the proof guarantee`);
  }
  return {failed, notes};
}

async function cmdVerifyModel(opts) {
  if (opts._.length !== 1) throw new SetupError('verify-model needs the model folder');
  const dir = path.resolve(opts._[0]);
  for (const name of [opts.source, opts.proof]) {
    if (!fs.existsSync(path.join(dir, name))) throw new SetupError(`missing ${path.join(dir, name)}`);
  }
  let ok = true;
  const review = staticReview(dir, opts.source, opts.laws, opts.proof);
  review.notes.forEach(note => console.log(note));
  ok &&= !review.failed;

  const v = verdict(dir, opts.proof);
  process.stdout.write(v.text.endsWith('\n') || !v.text ? v.text : v.text + '\n');
  if (!v.passed) {
    console.log('FAIL kernel verdict');
    return 1;
  }
  console.log('PASS kernel verdict');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-'));
  try {
    const rebuilt = path.join(tmp, opts.artifact);
    const compiled = runBend([path.join(dir, opts.source), '-o', rebuilt], dir);
    if (compiled.status !== 0) {
      console.log(compiled.text);
      console.log(`FAIL could not compile ${opts.source}`);
      return 1;
    }
    const shipped = path.join(dir, opts.artifact);
    if (opts.update) {
      fs.copyFileSync(rebuilt, shipped);
      console.log(`UPDATED ${opts.artifact} from ${opts.source}`);
    } else if (!fs.existsSync(shipped)) {
      console.log(`FAIL ${opts.artifact} is missing; rerun with --update to create it`);
      ok = false;
    } else if (!fs.readFileSync(rebuilt).equals(fs.readFileSync(shipped))) {
      console.log(`FAIL ${opts.artifact} differs from this compiler's output of ${opts.source}; inspect before replacing (--update)`);
      ok = false;
    } else {
      console.log(`PASS ${opts.artifact} matches freshly compiled ${opts.source}`);
    }
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }

  let invalid = false;
  for (const [oldText, newText] of opts.mutant) {
    const sourceText = fs.readFileSync(path.join(dir, opts.source), 'utf8');
    if (sourceText.split(oldText).length !== 2) {
      throw new SetupError(`mutant text must occur exactly once in ${opts.source}: ${JSON.stringify(oldText)}`);
    }
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-mutant-'));
    try {
      const copy = path.join(tmpDir, 'model');
      fs.cpSync(dir, copy, {recursive: true});
      fs.writeFileSync(path.join(copy, opts.source), sourceText.replace(oldText, () => newText));
      // A mutant that does not type-check proves nothing about the laws.
      if (runBend([path.join(copy, opts.source)], copy).status !== 0) {
        invalid = true;
        console.log(`INVALID mutant ${show(oldText)} -> ${show(newText)}: the mutated model does not check; write a well-typed mutant`);
        continue;
      }
      if (verdict(copy, opts.proof).passed) {
        ok = false;
        console.log(`SURVIVED mutant ${show(oldText)} -> ${show(newText)}: no law notices this change`);
      } else {
        console.log(`KILLED mutant ${show(oldText)} -> ${show(newText)}`);
      }
    } finally {
      fs.rmSync(tmpDir, {recursive: true, force: true});
    }
  }
  if (!ok) return 1;
  return invalid ? 2 : 0;
}

async function cmdCompile(opts) {
  if (opts._.length !== 1) throw new SetupError('compile needs the model folder');
  const dir = path.resolve(opts._[0]);
  if (!fs.existsSync(path.join(dir, opts.source))) throw new SetupError(`missing ${path.join(dir, opts.source)}`);
  const compiled = runBend([path.join(dir, opts.source), '-o', path.join(dir, opts.artifact)], dir);
  if (compiled.status !== 0) {
    throw new SetupError(`${opts.source} does not compile:\n${bendNoise(compiled.text)}`);
  }
  console.log(`COMPILED ${opts.artifact} from ${opts.source} (Bend's checker only; laws are proven by verify-model)`);
  return 0;
}

// ---------------------------------------------------------------- doctor and init

function versionOf(command, args = ['--version']) {
  if (!which(command)) return null;
  const run = spawnSync(command, args, {encoding: 'utf8', timeout: 20000});
  return ((run.stdout || run.stderr || '').trim().split('\n')[0]) || '(no version output)';
}

async function cmdDoctor(opts) {
  const major = Number(process.versions.node?.split('.')[0] ?? 0);
  const runtime = process.versions.bun ? `bun ${process.versions.bun}` : `node ${process.version}`;
  const nodeOk = process.versions.bun !== undefined || major >= 18;
  console.log(`${nodeOk ? 'ok ' : 'NO '} ${runtime} (need Node 18+)`);
  const py = versionOf('python3');
  console.log(`${py ? 'ok ' : '-- '} python3 ${py ?? 'not found'} (only for Python harnesses)`);
  const uv = versionOf('uv');
  console.log(`${uv ? 'ok ' : '-- '} uv ${uv ?? 'not found'} (optional: run a harness in the project environment)`);
  const bendName = process.env.BEND || 'bend';
  const bend = versionOf(bendName, ['version']);
  if (bend) {
    console.log(`ok  bend ${which(bendName)} ${bend}`);
  } else {
    console.log(`--  bend not found (${JSON.stringify(bendName)}). Needed to write a model, compile it, and check laws.`);
    console.log("    Install: see the skill's references/install.md. Or set BEND=/path/to/bend.");
  }
  // Run a real verdict on an empty file: the only reliable test that the BendTT kernel runs here.
  // A cached kernel needs no Lean; building one (about 35 s, once) needs Lean v4.34.0.
  let kernel = null;
  if (bend) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-doctor-'));
    try {
      fs.writeFileSync(path.join(tmp, 'PROOF.bend'), 'import Base\n');
      const run = spawnSync(which(bendName), ['PROOF.bend', '--verdict'], {cwd: tmp, encoding: 'utf8', timeout: 600000});
      const text = (run.stdout ?? '') + (run.stderr ?? '');
      kernel = run.status === 0 && text.includes(VERDICT) ? 'ok' : text.trim().split('\n').pop() || `exit ${run.status}`;
    } finally {
      fs.rmSync(tmp, {recursive: true, force: true});
    }
  }
  if (kernel === 'ok') {
    console.log('ok  kernel: bend --verdict runs');
  } else if (bend) {
    console.log(`--  kernel: bend --verdict cannot run (${kernel.slice(0, 300)})`);
    console.log("    It needs Lean v4.34.0 once, to build the kernel: see the skill's references/install.md.");
  }
  console.log('');
  console.log(`can run existing contracts (check, replay, faults): ${nodeOk ? 'yes' : 'no'}`);
  console.log(`can write and compile models (bend --check-only):  ${bend ? 'yes' : 'no'}`);
  console.log(`can prove laws (verify-model):                      ${kernel === 'ok' ? 'yes' : 'no'}`);
  return nodeOk && (opts.need !== 'bend' || kernel === 'ok') ? 0 : 1;
}

const LANGS = ['python', 'js', 'rust', 'command'];

function copyTemplates(source, target, replacements, created) {
  for (const entry of fs.readdirSync(source, {withFileTypes: true})) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyTemplates(from, to, replacements, created);
      continue;
    }
    if (fs.existsSync(to)) continue;
    fs.mkdirSync(target, {recursive: true});
    let text = fs.readFileSync(from, 'utf8');
    for (const [key, value] of Object.entries(replacements)) text = text.replaceAll(`{{${key}}}`, value);
    fs.writeFileSync(to, text);
    created.push(to);
  }
}

async function cmdInit(opts) {
  const templates = path.join(path.dirname(SELF), 'templates');
  if (!fs.existsSync(templates)) {
    throw new SetupError(`init needs the templates folder next to ${SELF}; run init from the skill's scripts/ folder`);
  }
  if (!opts.repo || !opts.name) throw new SetupError('init needs --repo PATH and --name snake_name');
  if (!/^[a-z][a-z0-9_]*$/.test(opts.name)) throw new SetupError('--name must be snake_case: lowercase letters, digits and underscores');
  if (opts.lang !== undefined && !LANGS.includes(opts.lang)) throw new SetupError(`--lang must be one of: ${LANGS.join(', ')}`);
  const repo = path.resolve(opts.repo);
  if (!fs.statSync(repo, {throwIfNoEntry: false})?.isDirectory()) throw new SetupError(`--repo is not a folder: ${repo}`);

  const base = path.join(repo, opts['contracts-dir']);
  const contractDir = path.join(base, opts.name);
  const title = opts.title ?? opts.name.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const replacements = {name: opts.name, title, contract_id: `${opts.name.replaceAll('_', '-')}-v1`};
  const created = [], kept = [];
  const exists = fs.existsSync(contractDir);
  // The faults file depends on the language, which an existing contract does not record.
  if (exists && opts.keep && opts.lang === undefined) {
    throw new SetupError(`${contractDir} exists: give its --lang with --keep, so init adds the right faults file`);
  }
  const lang = opts.lang ?? 'python';
  if (exists) {
    kept.push(contractDir); // an existing contract only gains the optional sets, never the sketch files
  } else {
    copyTemplates(path.join(templates, 'common'), contractDir, replacements, created);
    copyTemplates(path.join(templates, lang), contractDir, replacements, created);
  }
  if (opts.prove) copyTemplates(path.join(templates, 'prove'), contractDir, replacements, created);
  const runnerCopy = path.join(base, 'contractcheck.mjs');
  if (opts.keep) {
    const faults = path.join(templates, 'keep', lang);
    if (fs.existsSync(faults)) copyTemplates(faults, contractDir, replacements, created);
    const open = path.join(contractDir, 'replays', 'open');
    if (!fs.existsSync(open)) {
      fs.mkdirSync(open, {recursive: true});
      created.push(open + path.sep);
    }
    if (fs.existsSync(runnerCopy)) kept.push(runnerCopy);
    else {
      fs.copyFileSync(SELF, runnerCopy);
      created.push(runnerCopy);
    }
  }
  for (const p of created) console.log(`created ${path.relative(repo, p)}`);
  for (const p of kept) console.log(`kept    ${path.relative(repo, p)} (already exists)`);
  const runner = fs.existsSync(runnerCopy) ? `node ${path.join(opts['contracts-dir'], 'contractcheck.mjs')}` : `node ${SELF}`;
  const folder = path.join(opts['contracts-dir'], opts.name);
  const build = lang === 'rust' ? `\n     (build it: cp Cargo.lock ${folder}/harness/ if the repo has one, then
      cargo build --release --offline --manifest-path ${folder}/harness/Cargo.toml)` : '';
  console.log(`
Next, from ${repo}:
  1. Write the claim in ${folder}/CONTRACT.md.
  2. Write ${folder}/model/Model.bend from the claim, then:
       ${runner} compile ${folder}/model
  3. Write ${folder}/model/bridge.mjs, the cases in contract.mjs${lang === 'js' ? ' and make()' : ' and the harness'}${build}, then:
       ${runner} check --contract ${folder} --outdir ${folder}/replays/open`);
  return 0;
}

// ---------------------------------------------------------------- CLI

const COMMON = {
  contract: {}, variant: {}, seed: {type: 'int', default: 19}, generated: {type: 'int', default: 64},
};
const COMMANDS = {
  check: {run: cmdCheck, spec: {...COMMON, case: {repeat: true}, outdir: {}, 'model-mutant': {repeat: true, arity: 2},
                                source: {default: 'Model.bend'}, artifact: {default: 'model.mjs'}},
          help: 'check --contract DIR [--variant V] [--case NAME]... [--seed S] [--generated N] [--outdir DIR] [--model-mutant OLD NEW]... [--source Model.bend]'},
  replay: {run: cmdReplay, spec: {contract: {}, variant: {}}, help: 'replay FILE --contract DIR [--variant V]'},
  faults: {run: cmdFaults, spec: {...COMMON, outdir: {}},
           help: 'faults --contract DIR [--outdir DIR] [--seed S] [--generated N]'},
  list: {run: cmdList, spec: COMMON, help: 'list --contract DIR [--seed S] [--generated N]'},
  compile: {run: cmdCompile, spec: {source: {default: 'Model.bend'}, artifact: {default: 'model.mjs'}},
            help: 'compile MODEL_DIR [--source Model.bend] [--artifact model.mjs]'},
  'verify-model': {run: cmdVerifyModel,
                   spec: {source: {default: 'Model.bend'}, laws: {default: 'LAWS.bend'}, proof: {default: 'PROOF.bend'},
                          artifact: {default: 'model.mjs'}, update: {type: 'flag'}, mutant: {repeat: true, arity: 2}},
                   help: 'verify-model MODEL_DIR [--source Model.bend] [--laws LAWS.bend] [--proof PROOF.bend] [--artifact model.mjs] [--update] [--mutant OLD NEW]...'},
  init: {run: cmdInit,
         spec: {repo: {}, name: {}, title: {}, lang: {}, 'contracts-dir': {default: 'contracts'}, prove: {type: 'flag'}, keep: {type: 'flag'}},
         help: `init --repo PATH --name snake_name [--title T] [--lang ${LANGS.join('|')}] [--contracts-dir contracts] [--prove] [--keep]`},
  doctor: {run: cmdDoctor, spec: {need: {default: 'run'}}, help: 'doctor [--need bend]'},
};

function parse(argv, spec) {
  const out = {_: []};
  for (const [key, opt] of Object.entries(spec)) {
    if (opt.repeat) out[key] = [];
    else if (opt.default !== undefined) out[key] = opt.default;
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { out._.push(arg); continue; }
    const key = arg.slice(2);
    const opt = spec[key];
    if (!opt) throw new SetupError(`Unknown option ${arg}`);
    if (opt.type === 'flag') { out[key] = true; continue; }
    const n = opt.arity ?? 1;
    const values = argv.slice(i + 1, i + 1 + n);
    if (values.length < n) throw new SetupError(`${arg} needs ${n} value(s)`);
    i += n;
    let value = n === 1 ? values[0] : values;
    if (opt.type === 'int') {
      value = Number(value);
      if (!Number.isInteger(value)) throw new SetupError(`${arg} needs an integer`);
    }
    if (opt.repeat) out[key].push(value);
    else out[key] = value;
  }
  if (out.generated !== undefined && out.generated < 0) throw new SetupError('--generated must be nonnegative');
  return out;
}

function usage() {
  console.log(`contractcheck ${VERSION}: compare code with a reference model, reduce failures, replay them.\n`);
  for (const {help} of Object.values(COMMANDS)) console.log(`  node contractcheck.mjs ${help}`);
  console.log('\nExit codes: 0 agreement, 1 behavioral difference or a fault not caught, 2 setup or tool error.');
}

export async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    usage();
    return name ? 0 : 2;
  }
  const command = COMMANDS[name];
  try {
    if (!command) throw new SetupError(`Unknown command ${JSON.stringify(name)}. Run: node contractcheck.mjs help`);
    return await command.run(parse(rest, command.spec));
  } catch (error) {
    // Every non-behavioral problem exits 2, never 1.
    console.error(`ERROR: ${error instanceof SetupError ? error.message : `${errorName(error)}: ${error?.message ?? error}`}`);
    if (!(error instanceof SetupError) && error?.stack) console.error(error.stack);
    return 2;
  }
}

const invoked = process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(SELF);
if (invoked) {
  process.on('unhandledRejection', error => {
    console.error(`ERROR: ${error?.message ?? error}`);
    process.exit(2);
  });
  main(process.argv.slice(2)).then(code => { process.exitCode = code; });
}
