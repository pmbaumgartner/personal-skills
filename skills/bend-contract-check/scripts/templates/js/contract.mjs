// Contract: {{title}}. Wiring, cases and shrinking.
// Code: JavaScript code under test, driven in-process through code.make(variant).
// Model: the Bend model (model/model.mjs), called in-process through model/bridge.mjs.
// Run: node <runner>/contractcheck.mjs check --contract <this folder>
// TODO: import the code under test, for example:
// import {FareCap} from '../../src/fare-cap.js';
import fs from 'node:fs';

// Deliberate faults, added by `init --keep`.
const faults = new URL('./faults.mjs', import.meta.url);
const {FAULTS} = fs.existsSync(faults) ? await import(faults) : {FAULTS: {}};

export const name = '{{contract_id}}';

// TODO: replace null with the real class or function. Faults override one decision each.
const VARIANTS = {correct: null, ...FAULTS};

export const code = {
  variants: Object.keys(VARIANTS),
  // Return a fresh object for one run: apply(event) and observe() -> {rowKey: {field: value}}.
  // apply() may throw: the runner records a "<raised>" row with the error's name and goes on.
  // apply() and observe() may be async.
  make(variant) {
    const Impl = VARIANTS[variant];
    throw new Error('TODO: wrap Impl in {apply(event), observe()}');
  },
};

// Fixed inputs that the model needs (a config, a schedule). Take them from fixtures or the
// specification, never from values that the application computed.
const context = {};

// The model side: one observation list per trace, from the compiled Bend model.
export async function model(traces) {
  const {evaluate} = await import('./model/bridge.mjs'); // loaded on first use
  return evaluate(context, traces);
}

// [name, events] pairs. Names must stay unique after replay-file sanitization
// (runs of characters other than letters, digits, "_", "." and "-" become "-").
export function cases({seed, random, rng}) {
  const named = {
    // TODO: first a recorded or reported incident, then edge cases from the specification:
    // 'incident-1234': [event, event],
    // 'empty': [],
  };
  const out = Object.entries(named);
  // TODO: every pair (or triple) of a few representative events, in each order.
  for (let i = 0; i < random; i++) {
    // TODO: out.push([`random-${i}`, [valid events built with rng.int(lo, hi) and rng.pick(list)]]);
  }
  return out;
}

// Optional. Yield strictly smaller events that are still valid inputs. Used to reduce failures.
export function* shrink(event) {}

// Optional. Readable text for a row key in failure output.
export function describeRow(rowKey) {
  return `row ${rowKey}`;
}
