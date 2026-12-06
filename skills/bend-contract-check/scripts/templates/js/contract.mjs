// Contract: {{title}}. Wiring, cases and shrinking.
// Subject: JavaScript code under test, driven in-process through make(variant).
// Reference: the Bend model, called in-process through model/bridge.mjs.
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
export const variants = Object.keys(VARIANTS);

// Return a fresh object for one run: apply(event) and observe() -> {rowKey: {field: value}}.
// apply() may throw: the runner records a "<raised>" row with the error's name and goes on.
// apply() and observe() may be async.
export function make(variant) {
  const Impl = VARIANTS[variant];
  throw new Error('TODO: wrap Impl in {apply(event), observe()}');
}

// Fixed inputs that the model needs (a config, a schedule). Take them from fixtures or the
// specification, never from values that the application computed.
const context = {};

export async function reference(traces) {
  const {evaluate} = await import('./model/bridge.mjs'); // loaded on first use
  return evaluate(context, traces);
}

export function cases({seed, generated, rng}) {
  const named = {
    // TODO: first a recorded or reported incident, then edge cases from the specification.
  };
  const out = Object.entries(named);
  // TODO: every pair (or triple) of a few representative events, in each order.
  for (let i = 0; i < generated; i++) {
    // TODO: out.push([`generated-${i}`, [valid events built with rng.int(lo, hi) and rng.pick(list)]]);
  }
  return out;
}

// Yield strictly smaller events that are still valid inputs. Used to reduce failures.
export function* smaller(event) {}

// Readable text for a row key in failure output.
export function describe(key) {
  return `row ${key}`;
}
