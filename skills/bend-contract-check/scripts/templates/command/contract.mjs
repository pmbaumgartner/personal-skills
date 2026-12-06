// Contract: {{title}}. Wiring, cases and shrinking.
// Subject: code under test in any language, behind a small harness program (JSON lines).
// Reference: the Bend model, called in-process through model/bridge.mjs.
// Run: node <runner>/contractcheck.mjs check --contract <this folder>
//
// Harness protocol. The harness reads one JSON line per request from stdin:
//   {"variant": "correct", "traces": [[event, ...], ...]}
// For each trace it builds a fresh instance of the code under test, records the observation
// before the first event and after each event, and writes one JSON line to stdout:
//   {"ok": [[observation, ...], ...]}   or   {"error": "message"}
// One observation is {"rowKey": {"field": value}}. If applying an event throws, add the row
// {"<raised>": {"exception": "<ErrorTypeName>"}} to that step and go on with the next event.
// Write debug output to stderr only. See the skill's Python harness template for a complete
// example (about 40 lines). Faults are variants that the harness implements.

export const name = '{{contract_id}}';

// "correct" is the real code. Add the name of each fault that the harness implements.
export const variants = ['correct'];

export const subject = {
  command: ['TODO', 'harness'], // for example ['go', 'run', './harness'] or ['npx', 'tsx', 'harness.ts']
  cwd: '.',                     // relative to this folder
  env: {},
  timeout: 60,                  // seconds per request
};

// Fixed inputs that the model needs (a config, a schedule). Take them from fixtures or the
// specification, never from values that the application computed. Inputs that both sides need
// (a grid of query times, a config) go in one JSON file in this folder that this file and
// the harness both read, so they are written once.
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
  for (let i = 0; i < generated; i++) {
    // TODO: out.push([`generated-${i}`, [valid events built with rng.int(lo, hi) and rng.pick(list)]]);
  }
  return out;
}

export function* smaller(event) {}

export function describe(key) {
  return `row ${key}`;
}
