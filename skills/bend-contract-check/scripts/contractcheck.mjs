#!/usr/bin/env node
// contractcheck: one file, no dependencies, Node 18+.
//
// Compares the code under test with a reference model (a compiled Bend model) after every
// event, reduces each disagreement to a small JSON replay, and shows that deliberate faults
// are caught. Also scaffolds contract folders and rechecks Bend laws.
//
// Exit codes: 0 = agreement, 1 = behavioral difference, a missed fault or mutant, or a failed
//             kernel verdict, 2 = setup, input, contract or tool error.
// Run `node contractcheck.mjs help` for commands.

import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath, pathToFileURL} from 'node:url';

const VERSION = '0.11.0';
export const RAISED = '<raised>';
export const MISSING = '<missing>'; // a row or field that one side does not report
const SELF = fileURLToPath(import.meta.url);
const VERDICT = 'ALL PROOFS CHECK';
const STDERR_TAIL = 40; // harness stderr lines kept for error messages
// Fixed file names in <contract>/model.
const SOURCE = 'Model.bend', COMPILED = 'model.mjs', LAWS = 'LAWS.bend', PROOF = 'PROOF.bend';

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

const sameDifference = (x, y) =>
  x.key === y.key && x.field === y.field && same(x.model, y.model) && same(x.code, y.code);

// The difference d first, then the other fields of its row that differ at the same step.
const sameRow = (found, d) => [d, ...found.filter(x => x !== d && x.step === d.step && x.key === d.key)];

const errorName = error => (error instanceof Error ? error.name : `thrown ${typeof error}`);

// Drive in-process code (code.make). An exception from apply() becomes a RAISED row at that step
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
export async function reduceFailure(events, failure, compare, shrink, budget = 2000) {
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
      for (const event of shrink(trace[i])) {
        if (spent >= budget) return trace;
        const candidate = [...trace.slice(0, i), event, ...trace.slice(i + 1)];
        if (await reproduces(candidate)) { trace = candidate; continue outer; }
      }
    }
    return trace;
  }
  return trace;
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
    this.timeout = (spec.timeoutSeconds ?? 60) * 1000;
    this.waiting = [];
    this.error = null;
    // Harness startup logs repeat on every run: keep the tail for errors unless asked to stream it.
    const verbose = Boolean(process.env.CONTRACTCHECK_VERBOSE);
    this.stderrTail = [];
    this.child = spawn(spec.command[0], spec.command.slice(1), {
      cwd: path.resolve(base, spec.cwd ?? '.'),
      env: {...process.env, ...(spec.env ?? {})},
      stdio: ['pipe', 'pipe', verbose ? 'inherit' : 'pipe'],
    });
    if (!verbose) {
      createInterface({input: this.child.stderr}).on('line', line => {
        this.stderrTail.push(line);
        if (this.stderrTail.length > STDERR_TAIL) this.stderrTail.shift();
      });
    }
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

  withStderr(message) {
    if (!this.stderrTail.length) return message;
    return `${message}\n--- last ${this.stderrTail.length} stderr line(s) from ${this.label} ` +
      `(CONTRACTCHECK_VERBOSE=1 streams all) ---\n${this.stderrTail.join('\n')}`;
  }

  fail(message) {
    if (!this.error) this.error = new SetupError(this.withStderr(`${this.label}: ${message}`));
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
    if (reply && Object.hasOwn(reply, 'error')) throw new SetupError(this.withStderr(`${this.label}: ${reply.error}`));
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

const isVariantList = v => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === 'string') && v.includes('correct');

async function loadContract(dir) {
  const file = path.join(dir, 'contract.mjs');
  if (!fs.existsSync(file)) throw new SetupError(`No contract.mjs in ${dir}`);
  const mod = await import(pathToFileURL(file).href);
  const missing = ['name', 'code', 'model', 'cases'].filter(k => mod[k] === undefined);
  if (missing.length) throw new SetupError(`contract.mjs is missing: ${missing.join(', ')}`);
  if (typeof mod.code?.make === 'function') {
    if (!isVariantList(mod.code.variants)) {
      throw new SetupError("contract.mjs: code.variants must be an array of strings that includes 'correct'");
    }
  } else if (mod.code?.command === undefined) {
    throw new SetupError('contract.mjs: code must be {variants, make(variant)} or a harness {command: [...]}');
  }
  if (typeof mod.model !== 'function' && mod.model?.command === undefined) {
    throw new SetupError('contract.mjs: model must be a function (traces) => observations or {command: [...]}');
  }
  return mod;
}

// Both sides map a batch of traces to one observation list per trace. A code harness is asked
// for its variants once, right after it starts. In-process adapters get their own JSON inputs
// just like harnesses, so one side cannot change what its peer (or a replay) receives.
async function openSides(contract, dir) {
  const procs = [];
  const start = (spec, label) => {
    const proc = new JsonLinesProcess(spec, dir, label);
    procs.push(proc);
    return proc;
  };
  const close = () => Promise.all(procs.map(p => p.close()));
  try {
    let code, model, variants;
    if (typeof contract.code.make === 'function') {
      variants = contract.code.variants;
      code = async (variant, traces) => {
        const out = [];
        for (const events of traces) out.push(await drive(contract.code.make, variant, snapshot(events)));
        return out;
      };
    } else {
      const proc = start(contract.code, 'code harness');
      variants = await proc.request({variants: true});
      if (!isVariantList(variants)) {
        throw new SetupError('code harness: the reply to {"variants": true} must be a list of strings that includes ' +
          `"correct", got ${JSON.stringify(variants)?.slice(0, 200)}`);
      }
      code = (variant, traces) => proc.request({variant, traces});
    }
    if (typeof contract.model === 'function') {
      model = async traces => snapshot(await contract.model(snapshot(traces)));
    } else {
      const proc = start(contract.model, 'model process');
      model = traces => proc.request({traces});
    }
    const checked = (label, fn) => async (...args) => {
      const traces = args.at(-1);
      const lengths = traces.map(events => events.length + 1);
      const out = await fn(...args);
      if (!Array.isArray(out) || out.length !== traces.length) {
        throw new SetupError(`${label} returned ${Array.isArray(out) ? out.length : typeof out} results for ${traces.length} traces`);
      }
      for (let i = 0; i < out.length; i++) {
        if (!Array.isArray(out[i]) || out[i].length !== lengths[i]) {
          throw new SetupError(`${label}: wrong observations for trace ${i}; expected ${lengths[i]} (initial plus one per event)`);
        }
      }
      return out;
    };
    return {variants, code: checked('code', code), model: checked('model', model), close};
  } catch (error) {
    await close();
    throw error;
  }
}

const describeRow = (contract, key) => {
  if (key === RAISED) return 'the application raised an exception';
  try {
    return contract.describeRow ? contract.describeRow(key) : `row ${key}`;
  } catch {
    return `row ${key}`;
  }
};

// The replay file name of a case (or a fault variant).
const replayName = name => name.replace(/[^\w.-]+/g, '-');

async function selectCases(contract, seed, random, only = []) {
  const cases = await contract.cases({seed, random, rng: makeRng(seed)});
  if (!Array.isArray(cases)) throw new SetupError('cases() must return an array of [name, events] pairs');
  if (cases.length === 0) throw new SetupError('cases() returned no cases; a check of nothing proves nothing');
  const names = new Map(); // replay file name -> case name
  for (const c of cases) {
    if (!Array.isArray(c) || typeof c[0] !== 'string' || !Array.isArray(c[1])) {
      throw new SetupError('each case must be [name, events[]]');
    }
    const file = replayName(c[0]);
    if (names.has(file)) {
      throw new SetupError(`cases ${JSON.stringify(names.get(file))} and ${JSON.stringify(c[0])} both have the replay name ` +
        `${file}; give them distinct names`);
    }
    names.set(file, c[0]);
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

async function check(contract, sides, variant, seed, random, only, {all = false} = {}) {
  const cases = await selectCases(contract, seed, random, only);
  const shrink = contract.shrink ?? (() => []);
  const tally = {passed: true, traces: 0, failed: 0, states: 0, rows: 0, unreduced: 0};
  const groups = new Map();
  for (let start = 0; start < cases.length; start += 32) {
    const batch = cases.slice(start, start + 32);
    const traces = batch.map(([, events]) => events);
    const [want, got] = await Promise.all([sides.model(traces), sides.code(variant, traces)]);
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
        const [w, g] = await Promise.all([sides.model([candidate]), sides.code(variant, [candidate])]);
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

function saveReplay(file, contract, outcome, variant, seed, random) {
  const record = {contract: contract.name, case: outcome.case, variant, seed, random,
                  events: outcome.trace, difference: outcome.difference};
  fs.mkdirSync(path.dirname(path.resolve(file)), {recursive: true});
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n');
}

async function replayCase(contract, sides, record, variant, allRows = false) {
  if (record.contract !== contract.name) {
    throw new SetupError(`Replay file belongs to ${JSON.stringify(record.contract)}, not ${JSON.stringify(contract.name)}`);
  }
  const [want, got] = await Promise.all([sides.model([record.events]), sides.code(variant, [record.events])]);
  const found = [...differences(want[0], got[0])];
  if (found.length === 0) return {row: null, states: want[0].length};
  if (allRows) return {row: found.filter(d => d.step === found[0].step), states: want[0].length};
  const orig = record.difference ?? {};
  return {row: sameRow(found, found.find(d => d.key === orig.key && d.field === orig.field) ?? found[0]),
          states: want[0].length};
}

const show = value => (value === MISSING ? MISSING : JSON.stringify(value));

// row: the differing fields of one row at one step (see sameRow).
function printDifference(contract, row) {
  console.log(`  ${describeRow(contract, row[0].key)}, after ${row[0].step} event(s):`);
  for (const d of row) console.log(`    ${d.field}: model ${show(d.model)}, code ${show(d.code)}`);
}

function selfCommand() {
  const rel = path.relative(process.cwd(), SELF);
  return `node ${rel.startsWith('..') ? SELF : rel}`;
}

// ---------------------------------------------------------------- commands

function contractDir(opts) {
  if (!opts.contract) throw new SetupError('Give --contract DIR (a folder with contract.mjs)');
  return path.resolve(opts.contract);
}

async function withContract(opts, body) {
  const dir = contractDir(opts);
  const contract = await loadContract(dir);
  const sides = await openSides(contract, dir);
  try {
    if (opts.variant !== undefined && !sides.variants.includes(opts.variant)) {
      throw new SetupError(`Unknown variant ${JSON.stringify(opts.variant)}; available: ${sides.variants.join(', ')}`);
    }
    return await body(contract, sides);
  } finally {
    await sides.close();
  }
}

async function cmdCheck(opts) {
  if (opts.mutant.length) {
    if (opts.variant !== undefined || opts.outdir !== undefined) {
      throw new SetupError('--mutant checks the correct variant against each mutated model and writes no replays: ' +
        'drop --variant and --outdir');
    }
    return checkMutants(opts);
  }
  return withContract(opts, async (contract, sides) => {
    const variant = opts.variant ?? 'correct';
    const out = await check(contract, sides, variant, opts.seed, opts.random, opts.case, {all: true});
    if (out.passed) {
      console.log(`PASS ${contract.name}, ${variant}: ${out.traces} traces, ${out.states} observed states, ` +
                  `${out.rows} row comparisons (seed ${opts.seed}, random ${opts.random})`);
      return 0;
    }
    const n = out.failures.length + (out.unreduced ? '+' : '');
    console.log(`FAIL ${contract.name}, ${variant}: ${n} distinct difference${n === '1' ? '' : 's'} ` +
                `in ${out.failed} of ${out.traces} traces`);
    out.failures.forEach((failure, i) => {
      const more = failure.others ? ` (+${failure.others} more trace${failure.others === 1 ? '' : 's'} with the same difference)` : '';
      console.log(`\n${i + 1}. ${failure.case}${more}`);
      printDifference(contract, failure.row);
      console.log(`  reduced trace: ${failure.original} -> ${failure.trace.length} events`);
      if (opts.outdir) {
        const file = path.join(opts.outdir, `${replayName(failure.case)}.json`);
        saveReplay(file, contract, failure, variant, opts.seed, opts.random);
        console.log(`  replay: ${selfCommand()} replay --contract ${opts.contract} ${file}`);
      }
    });
    if (out.unreduced) {
      console.log(`\n${out.unreduced} more failing traces show other differences; fix these first or narrow with --case`);
    }
    return 1;
  });
}

async function cmdInspect(opts) {
  if (opts.case.length !== 1) throw new SetupError('inspect requires exactly one --case NAME');
  return withContract(opts, async (contract, sides) => {
    const [[name, events]] = await selectCases(contract, opts.seed, opts.random, opts.case);
    const variant = opts.variant ?? 'correct';
    const [want, got] = await Promise.all([sides.model([events]), sides.code(variant, [events])]);
    const differs = !differences(want[0], got[0]).next().done;
    const steps = want[0].map((model, step) => ({
      step, ...(step ? {event: events[step - 1]} : {}), model, code: got[0][step],
    }));
    console.log(JSON.stringify({contract: contract.name, case: name, variant, steps}, null, 2));
    return differs ? 1 : 0;
  });
}

async function cmdReplay(opts) {
  const record = JSON.parse(fs.readFileSync(opts._[0], 'utf8'));
  const variant = opts.variant ?? record.variant;
  return withContract({...opts, variant}, async (contract, sides) => {
    const {row, states} = await replayCase(contract, sides, record, variant, opts['all-rows']);
    if (!row) {
      console.log(`PASS ${record.case} (${variant}): all ${states} states agree`);
      return 0;
    }
    console.log(`FAIL ${record.case} (${variant})`);
    for (const key of new Set(row.map(d => d.key))) {
      printDifference(contract, row.filter(d => d.key === key));
    }
    return 1;
  });
}

async function cmdFaults(opts) {
  return withContract(opts, async (contract, sides) => {
    const faults = sides.variants.filter(v => v !== 'correct');
    if (faults.length === 0) throw new SetupError("No faults: the code reports no variant besides 'correct'");
    const base = await check(contract, sides, 'correct', opts.seed, opts.random);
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
      const result = await check(contract, sides, variant, opts.seed, opts.random);
      if (result.passed) {
        healthy = false;
        console.log(`MISSED ${variant}: no case reaches this fault. Add cases or observables.`);
        continue;
      }
      const out = result.failures[0];
      const file = path.join(outdir, `${replayName(variant)}.json`);
      saveReplay(file, contract, out, variant, opts.seed, opts.random);
      const control = await replayCase(contract, sides, JSON.parse(fs.readFileSync(file, 'utf8')), 'correct');
      healthy &&= !control.row;
      console.log(`CAUGHT ${variant}: case ${out.case}, ${out.original} -> ${out.trace.length} events, ` +
                  `control ${control.row ? 'FAIL' : 'PASS'} -> ${file}`);
      printDifference(contract, out.row);
    }
    return healthy ? 0 : 1;
  });
}

// Needs no process: a harness's variants are not asked for here.
async function cmdList(opts) {
  const contract = await loadContract(contractDir(opts));
  const cases = await selectCases(contract, opts.seed, opts.random);
  const {code, model} = contract;
  console.log(`contract: ${contract.name}`);
  console.log(`code: ${typeof code.make === 'function' ? `in-process make(), variants ${code.variants.join(', ')}`
                                                      : `harness ${[code.command].flat().join(' ')}`}`);
  console.log(`model: ${typeof model === 'function' ? 'in-process function' : `process ${[model.command].flat().join(' ')}`}`);
  console.log(`cases (seed ${opts.seed}, random ${opts.random}): ${cases.length}`);
  for (const [name, events] of cases) console.log(`  ${name}  ${events.length} event(s)`);
  return 0;
}

// ---------------------------------------------------------------- Bend: mutants

const bendNoise = text => text.split('\n')
  .filter(line => !/^(SOME PROOFS FAIL|ALL PROOFS CHECK|Use --verdict.*)$/.test(line.trim())).join('\n').trim();

const modelDir = opts => path.join(contractDir(opts), 'model');

// Model.bend, after checking that each mutant's old text occurs in it exactly once.
function readSource(dir, mutants) {
  const file = path.join(dir, SOURCE);
  if (!fs.existsSync(file)) throw new SetupError(`missing ${file}`);
  const text = fs.readFileSync(file, 'utf8');
  for (const [oldText] of mutants) {
    if (text.split(oldText).length !== 2) {
      throw new SetupError(`mutant text must occur exactly once in ${SOURCE}: ${JSON.stringify(oldText)}`);
    }
  }
  return text;
}

// A copy of the model folder in a fresh temporary folder, with one edit to Model.bend.
// The caller removes root.
function mutatedCopy(dir, source, edit) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-mutant-'));
  const copy = path.join(root, 'model');
  fs.cpSync(dir, copy, {recursive: true});
  fs.writeFileSync(path.join(copy, SOURCE), edit ? source.replace(edit[0], () => edit[1]) : source);
  return {root, copy};
}

const mutantLabel = ([oldText, newText]) => `mutant ${show(oldText)} -> ${show(newText)}`;
const mutantExit = outcomes => (outcomes.includes('INVALID') ? 2 : outcomes.includes('MISSED') ? 1 : 0);

// Compile each mutated Model.bend in a temporary folder and rerun check in a fresh process that
// loads it through CONTRACTCHECK_MODEL. The contract's own model.mjs is never written.
async function checkMutants(opts) {
  const dir = modelDir(opts);
  const bridge = path.join(dir, 'bridge.mjs');
  if (!fs.existsSync(bridge) || !fs.readFileSync(bridge, 'utf8').includes('CONTRACTCHECK_MODEL')) {
    throw new SetupError(`${bridge} must load the model through CONTRACTCHECK_MODEL:\n` +
      "  const {default: model} = await import(process.env.CONTRACTCHECK_MODEL ?? './model.mjs');\n" +
      'Otherwise every run checks the real model and every mutant is falsely MISSED');
  }
  const source = readSource(dir, opts.mutant);
  const args = ['check', '--contract', opts.contract, '--seed', String(opts.seed), '--random', String(opts.random),
                ...opts.case.flatMap(name => ['--case', name])];
  const runCheck = compiled => {
    const run = spawnSync(process.execPath, [SELF, ...args],
      {encoding: 'utf8', env: {...process.env, CONTRACTCHECK_MODEL: pathToFileURL(compiled).href}});
    return {status: run.status, text: ((run.stdout ?? '') + (run.stderr ?? '')).trim()};
  };
  const control = mutatedCopy(dir, source);
  try {
    const compiled = path.join(control.copy, COMPILED);
    const built = runBend([path.join(control.copy, SOURCE), '-o', compiled], control.copy);
    if (built.status !== 0) throw new SetupError(`${SOURCE} does not compile:\n${bendNoise(built.text)}`);
    const run = runCheck(compiled);
    if (run.status === 1) {
      console.log(`FAIL control: correct variant disagrees with unmodified ${SOURCE}; fix that first. Narrow with --case.\n${run.text}`);
      return 1;
    }
    if (run.status !== 0) throw new SetupError(`control check did not run:\n${run.text}`);
    console.log(`PASS control: correct variant agrees with unmodified ${SOURCE}`);
  } finally {
    fs.rmSync(control.root, {recursive: true, force: true});
  }
  const outcomes = [];
  for (const mutant of opts.mutant) {
    const {root, copy} = mutatedCopy(dir, source, mutant);
    try {
      const compiled = path.join(copy, COMPILED);
      const built = runBend([path.join(copy, SOURCE), '-o', compiled], copy);
      if (built.status !== 0) {
        outcomes.push('INVALID');
        console.log(`INVALID ${mutantLabel(mutant)}: it does not compile\n${bendNoise(built.text)}`);
        continue;
      }
      const run = runCheck(compiled);
      const text = run.text;
      if (run.status === 1) {
        outcomes.push('CAUGHT');
        console.log(`CAUGHT ${mutantLabel(mutant)} ("model" below is the mutated model)`);
        console.log(text.split('\n').map(line => `  ${line}`).join('\n'));
      } else if (run.status === 0) {
        outcomes.push('MISSED');
        console.log(`MISSED ${mutantLabel(mutant)}: no observable difference on the selected cases; this does not necessarily mean cases are missing`);
      } else {
        throw new SetupError(`check did not run on the mutated model:\n${text}`);
      }
    } finally {
      fs.rmSync(root, {recursive: true, force: true});
    }
  }
  return mutantExit(outcomes);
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

// One lookup for every command: an explicit BEND, then PATH, then the local install from
// references/install.md ($BEND_HOME/bin/bend, default ~/.bend/bin/bend). Returns null if none runs.
function findBend() {
  if (process.env.BEND) return which(process.env.BEND);
  const onPath = which('bend');
  if (onPath) return onPath;
  const local = path.resolve(process.env.BEND_HOME || path.join(os.homedir(), '.bend'), 'bin', 'bend');
  try {
    fs.accessSync(local, fs.constants.X_OK);
    if (fs.statSync(local).isFile()) return local;
  } catch { /* no executable local installation */ }
  return null;
}

// Bend pings bend-lang.com daily and its Bun runtime uploads crash reports. Agents often run
// commands in a shell that skips the user's profile, so turn both off here; an explicit value wins.
const bendEnv = () => ({BEND_NO_TELEMETRY: '1', DO_NOT_TRACK: '1', ...process.env});

function bendBinary() {
  const binary = findBend();
  if (!binary) {
    throw new SetupError(`Bend not found (${JSON.stringify(process.env.BEND || 'bend')}). Install it ` +
      '(see the skill\'s references/install.md) or set BEND=/path/to/bend.');
  }
  return binary;
}

function runBend(args, cwd) {
  const run = spawnSync(bendBinary(), args, {cwd, encoding: 'utf8', env: bendEnv()});
  if (run.error) throw new SetupError(`cannot run Bend: ${run.error.message}`);
  return {status: run.status, text: (run.stdout ?? '') + (run.stderr ?? '')};
}

function verdict(dir) {
  const {status, text} = runBend([path.join(dir, PROOF), '--verdict'], dir);
  // A kernel that cannot run says nothing about the laws: not a failed law, not a caught mutant.
  const infra = text.split('\n').find(line => line.includes('BendTT infrastructure'));
  if (infra) throw new SetupError(`the BendTT kernel cannot run (${infra.replace(/^Error:\s*/, '')}). Run doctor.`);
  return {passed: status === 0 && text.includes(VERDICT), text};
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function staticReview(dir) {
  const notes = [];
  let failed = false;
  const proofText = fs.readFileSync(path.join(dir, PROOF), 'utf8');
  const alias = proofText.match(new RegExp(`import\\s+\\./${escapeRe(LAWS)}\\s+as\\s+(\\w+)`));
  if (fs.existsSync(path.join(dir, LAWS)) && alias) {
    const claimed = [...fs.readFileSync(path.join(dir, LAWS), 'utf8').matchAll(/^law\s+(\w+)\s*:/gm)].map(m => m[1]);
    const proved = new Set([...proofText.matchAll(new RegExp(`^def\\s+${alias[1]}\\.(\\w+)\\s*\\(`, 'gm'))].map(m => m[1]));
    if (claimed.length === 0) {
      failed = true;
      notes.push(`no laws in ${LAWS}: a verdict with nothing to prove proves nothing`);
    }
    const open = claimed.filter(name => !proved.has(name));
    if (open.length) {
      failed = true;
      notes.push(`open claims (no proof def): ${open.join(', ')}`);
    }
    notes.push(`${claimed.length} law(s) in ${LAWS}, ${proved.size} proof def(s) in ${PROOF}`);
  }
  const holes = [...new Set(proofText.match(/\?\w+/g) ?? [])];
  if (holes.length) {
    failed = true;
    notes.push(`holes left in proofs: ${holes.sort().join(', ')}`);
  }
  if (fs.readFileSync(path.join(dir, SOURCE), 'utf8').includes('@unsafe')) {
    notes.push(`WARNING: ${SOURCE} uses @unsafe; dependent defs are outside the proof guarantee`);
  }
  return {failed, notes};
}

// Never writes model.mjs: a stale or missing one is a FAIL that says to run compile.
async function cmdVerifyModel(opts) {
  const dir = modelDir(opts);
  if (!fs.existsSync(path.join(dir, PROOF))) throw new SetupError(`missing ${path.join(dir, PROOF)}`);
  const source = readSource(dir, opts.mutant);
  let ok = true;
  const review = staticReview(dir);
  review.notes.forEach(note => console.log(note));
  ok &&= !review.failed;

  const v = verdict(dir);
  process.stdout.write(v.text.endsWith('\n') || !v.text ? v.text : v.text + '\n');
  if (!v.passed) {
    console.log('FAIL kernel verdict');
    return 1;
  }
  console.log('PASS kernel verdict');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-'));
  try {
    const rebuilt = path.join(tmp, COMPILED);
    const compiled = runBend([path.join(dir, SOURCE), '-o', rebuilt], dir);
    if (compiled.status !== 0) throw new SetupError(`${SOURCE} does not compile:\n${bendNoise(compiled.text)}`);
    const shipped = path.join(dir, COMPILED);
    if (!fs.existsSync(shipped)) {
      console.log(`FAIL ${COMPILED} is missing; run compile`);
      ok = false;
    } else if (!fs.readFileSync(rebuilt).equals(fs.readFileSync(shipped))) {
      console.log(`FAIL ${COMPILED} differs from this compiler's output of ${SOURCE}; inspect the change, then run compile`);
      ok = false;
    } else {
      console.log(`PASS ${COMPILED} matches freshly compiled ${SOURCE}`);
    }
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }

  const outcomes = [];
  for (const mutant of opts.mutant) {
    const {root, copy} = mutatedCopy(dir, source, mutant);
    try {
      // A mutant that does not type-check proves nothing about the laws.
      if (runBend([path.join(copy, SOURCE)], copy).status !== 0) {
        outcomes.push('INVALID');
        console.log(`INVALID ${mutantLabel(mutant)}: the mutated model does not check; write a well-typed mutant`);
      } else if (verdict(copy).passed) {
        outcomes.push('MISSED');
        console.log(`MISSED ${mutantLabel(mutant)}: no law notices this change`);
      } else {
        outcomes.push('CAUGHT');
        console.log(`CAUGHT ${mutantLabel(mutant)}: a law fails on it`);
      }
    } finally {
      fs.rmSync(root, {recursive: true, force: true});
    }
  }
  const mutants = mutantExit(outcomes);
  if (mutants === 2) return 2;
  return ok && mutants === 0 ? 0 : 1;
}

async function cmdCompile(opts) {
  const dir = modelDir(opts);
  readSource(dir, []);
  const compiled = runBend([path.join(dir, SOURCE), '-o', path.join(dir, COMPILED)], dir);
  if (compiled.status !== 0) {
    throw new SetupError(`${SOURCE} does not compile:\n${bendNoise(compiled.text)}`);
  }
  console.log(`COMPILED model/${COMPILED} from model/${SOURCE} (Bend's checker only; laws are proven by verify-model)`);
  return 0;
}

// ---------------------------------------------------------------- doctor and init

function versionOf(command, args = ['--version'], env = process.env) {
  if (!which(command)) return null;
  const run = spawnSync(command, args, {encoding: 'utf8', timeout: 20000, env});
  return ((run.stdout || run.stderr || '').trim().split('\n')[0]) || '(no version output)';
}

async function cmdDoctor(opts) {
  if (!['run', 'prove'].includes(opts.need)) throw new SetupError('--need must be run or prove');
  const major = Number(process.versions.node?.split('.')[0] ?? 0);
  const runtime = process.versions.bun ? `bun ${process.versions.bun}` : `node ${process.version}`;
  const nodeOk = process.versions.bun !== undefined || major >= 18;
  console.log(`${nodeOk ? 'ok ' : 'NO '} ${runtime} (need Node 18+)`);
  const py = versionOf('python3');
  console.log(`${py ? 'ok ' : '-- '} python3 ${py ?? 'not found'} (only for Python harnesses)`);
  const uv = versionOf('uv');
  console.log(`${uv ? 'ok ' : '-- '} uv ${uv ?? 'not found'} (optional: run a harness in the project environment)`);
  const bendPath = findBend();
  const bend = bendPath && versionOf(bendPath, ['version'], bendEnv());
  if (bend) {
    console.log(`ok  bend ${bendPath} ${bend}`);
  } else {
    console.log(`--  bend not found (${JSON.stringify(process.env.BEND || 'bend')}). Needed to write a model, compile it, and check laws.`);
    console.log("    Install: see the skill's references/install.md. Or set BEND=/path/to/bend.");
  }
  // Run a real verdict on an empty file: the only reliable test that the BendTT kernel runs here.
  // A cached kernel needs no Lean; building one (about 35 s, once) needs Lean v4.34.0.
  // Only Prove needs the kernel, so the Sketch's doctor skips the probe.
  let kernel = null;
  if (bend && opts.need === 'prove') {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'contractcheck-doctor-'));
    try {
      fs.writeFileSync(path.join(tmp, 'PROOF.bend'), 'import Base\n');
      const run = spawnSync(bendPath, ['PROOF.bend', '--verdict'], {cwd: tmp, encoding: 'utf8', timeout: 600000, env: bendEnv()});
      const text = (run.stdout ?? '') + (run.stderr ?? '');
      kernel = run.status === 0 && text.includes(VERDICT) ? 'ok' : text.trim().split('\n').pop() || `exit ${run.status}`;
    } finally {
      fs.rmSync(tmp, {recursive: true, force: true});
    }
  }
  if (kernel === 'ok') {
    console.log('ok  kernel: bend --verdict runs');
  } else if (bend && opts.need !== 'prove') {
    console.log('--  kernel: not checked (only Prove needs it; run doctor --need prove)');
  } else if (bend) {
    console.log(`--  kernel: bend --verdict cannot run (${kernel.slice(0, 300)})`);
    console.log("    It needs Lean v4.34.0 once, to build the kernel: see the skill's references/install.md.");
  }
  console.log('');
  console.log(`can run existing contracts (check, replay, faults): ${nodeOk ? 'yes' : 'no'}`);
  console.log(`can write and compile models (bend --check-only):  ${bend ? 'yes' : 'no'}`);
  const prove = kernel === 'ok' ? 'yes' : bend && opts.need !== 'prove' ? 'not checked' : 'no';
  console.log(`can prove laws (verify-model):                      ${prove}`);
  return nodeOk && (opts.need !== 'prove' || kernel === 'ok') ? 0 : 2;
}

const HARNESSES = ['python', 'js', 'rust', 'command'];

function copyTemplates(source, target, replacements, created) {
  for (const entry of fs.readdirSync(source, {withFileTypes: true})) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      // Tool caches (.ruff_cache, __pycache__) are not templates; files such as .gitignore are.
      if (entry.name.startsWith('.') || entry.name === '__pycache__') continue;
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
  if (opts.harness !== undefined && !HARNESSES.includes(opts.harness)) {
    throw new SetupError(`--harness must be one of: ${HARNESSES.join(', ')}`);
  }
  const repo = path.resolve(opts.repo);
  if (!fs.statSync(repo, {throwIfNoEntry: false})?.isDirectory()) throw new SetupError(`--repo is not a folder: ${repo}`);

  const base = path.join(repo, opts['contracts-dir']);
  const contractDir = path.join(base, opts.name);
  const title = opts.title ?? opts.name.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
  const replacements = {name: opts.name, title, contract_id: `${opts.name.replaceAll('_', '-')}-v1`};
  const created = [], kept = [];
  const exists = fs.existsSync(contractDir);
  // The sketch files and the faults file depend on the harness, which a contract does not record.
  const {harness} = opts;
  if (harness === undefined && !exists) {
    throw new SetupError(`give --harness ${HARNESSES.join('|')}: it picks the contract.mjs and harness templates`);
  }
  if (harness === undefined && opts.keep) {
    throw new SetupError(`give the contract's --harness with --keep, so init adds the right faults file`);
  }
  if (exists) {
    kept.push(contractDir); // an existing contract only gains the optional sets, never the sketch files
  } else {
    copyTemplates(path.join(templates, 'common'), contractDir, replacements, created);
    copyTemplates(path.join(templates, harness), contractDir, replacements, created);
  }
  if (opts.prove) copyTemplates(path.join(templates, 'prove'), contractDir, replacements, created);
  const runnerCopy = path.join(base, 'contractcheck.mjs');
  if (opts.keep) {
    const faults = path.join(templates, 'keep', harness);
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
  const build = harness === 'rust' ? `\n     (build it: cp Cargo.lock ${folder}/harness/ if the repo has one, then
      cargo build --release --offline --manifest-path ${folder}/harness/Cargo.toml)` : '';
  console.log(`
Next, from ${repo}:
  1. Write the claim in ${folder}/CONTRACT.md.
  2. Write ${folder}/model/Model.bend from the claim, then:
       ${runner} compile --contract ${folder}
  3. Write ${folder}/model/bridge.mjs, one named case in contract.mjs${harness === 'js' ? ' and code.make()' : ' and the harness'}${build}, then inspect that case (replace NAME):
       ${runner} inspect --contract ${folder} --case NAME
  4. Add the remaining cases and run:
       ${runner} check --contract ${folder} --outdir ${folder}/replays/open`);
  return 0;
}

// ---------------------------------------------------------------- CLI

// Options are strict per command. args: the number of positional arguments.
const CASES = {seed: {type: 'int', default: 19}, random: {type: 'int', default: 64}};
const COMMANDS = {
  inspect: {run: cmdInspect, spec: {contract: {}, case: {repeat: true}, variant: {}, ...CASES},
            help: ['inspect --contract DIR --case NAME [--variant V] [--seed S] [--random N]']},
  check: {run: cmdCheck,
          spec: {contract: {}, variant: {}, case: {repeat: true}, ...CASES, outdir: {}, mutant: {repeat: true, arity: 2}},
          help: ['check --contract DIR [--variant V] [--case NAME]... [--seed S] [--random N] [--outdir DIR]',
                 'check --contract DIR --mutant OLD NEW [--mutant OLD NEW]... [--case NAME]... [--seed S] [--random N]']},
  replay: {run: cmdReplay, args: 1, spec: {contract: {}, variant: {}, 'all-rows': {type: 'flag'}}, help: ['replay --contract DIR FILE [--variant V] [--all-rows]']},
  faults: {run: cmdFaults, spec: {contract: {}, outdir: {}, ...CASES},
           help: ['faults --contract DIR [--outdir DIR] [--seed S] [--random N]']},
  list: {run: cmdList, spec: {contract: {}, ...CASES}, help: ['list --contract DIR [--seed S] [--random N]']},
  compile: {run: cmdCompile, spec: {contract: {}}, help: ['compile --contract DIR']},
  'verify-model': {run: cmdVerifyModel, spec: {contract: {}, mutant: {repeat: true, arity: 2}},
                   help: ['verify-model --contract DIR [--mutant OLD NEW]...']},
  init: {run: cmdInit,
         spec: {repo: {}, name: {}, harness: {}, title: {}, 'contracts-dir': {default: 'contracts'}, prove: {type: 'flag'},
                keep: {type: 'flag'}},
         help: [`init --repo PATH --name NAME --harness ${HARNESSES.join('|')} [--title T] [--contracts-dir DIR] [--prove] [--keep]`]},
  doctor: {run: cmdDoctor, spec: {need: {default: 'run'}}, help: ['doctor [--need run|prove]']},
};

function parse(argv, {spec, args = 0, help}) {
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
  if (out._.length !== args) {
    throw new SetupError(`${out._.length > args ? `Unexpected argument ${JSON.stringify(out._[args])}` : 'Missing argument'}. ` +
      `Usage: ${help.join(' | ')}`);
  }
  if (out.random !== undefined && out.random < 0) throw new SetupError('--random must be nonnegative');
  return out;
}

function usage() {
  console.log(`contractcheck ${VERSION}: compare code with a reference model, reduce failures, replay them.\n`);
  for (const {help} of Object.values(COMMANDS)) for (const line of help) console.log(`  node contractcheck.mjs ${line}`);
  console.log('\nExit codes: 0 agreement; 1 behavioral difference, missed fault or mutant, or failed kernel verdict;' +
              '\n2 setup, input or tool error.');
}

async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === 'help' || name === '--help' || name === '-h') {
    usage();
    return name ? 0 : 2;
  }
  const command = COMMANDS[name];
  try {
    if (!command) throw new SetupError(`Unknown command ${JSON.stringify(name)}. Run: node contractcheck.mjs help`);
    return await command.run(parse(rest, command));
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
