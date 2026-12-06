// Contract: {{title}}. Wiring, cases and shrinking.
// Subject: the Python code under test, driven by harness.py (JSON lines).
// Reference: the Bend model, called in-process through model/bridge.mjs.
// Run: node <runner>/contractcheck.mjs check --contract <this folder>
export const name = '{{contract_id}}';

// "correct" is the real code. Add the name of each fault in faults.py (init --keep adds it).
export const variants = ['correct'];

// Run the harness in the project's own environment, so the application imports resolve:
// ['uv', 'run', '--python', '3.12', 'python', 'harness.py'] (take the version from
// .python-version or CI; uv run creates or syncs .venv), or ['../../.venv/bin/python', 'harness.py'].
// If the package is not installed in that environment, set PYTHONPATH to the folder that holds
// it, for example {PYTHONPATH: fileURLToPath(new URL('../../src/', import.meta.url))} with
// import {fileURLToPath} from 'node:url'.
export const subject = {
  command: ['python3', 'harness.py'],
  env: {},
};

// Fixed inputs that the model needs (a config, a schedule). Take them from fixtures or the
// specification, never from values that the application computed. Inputs that both sides need
// (a grid of query times, a config) go in one JSON file in this folder that this file and
// harness.py both read, so they are written once.
const context = {};

export async function reference(traces) {
  const {evaluate} = await import('./model/bridge.mjs'); // loaded on first use
  return evaluate(context, traces);
}

export function cases({seed, generated, rng}) {
  const named = {
    // TODO: first a recorded or reported incident, then edge cases from the specification:
    // 'incident-1234': [event, event],
    // 'empty': [],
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
