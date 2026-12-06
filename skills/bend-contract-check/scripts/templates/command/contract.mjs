// Contract: {{title}}. Wiring, cases and shrinking.
// Code: code under test in any language, behind a small harness program (JSON lines).
// Model: the Bend model (model/model.mjs), called in-process through model/bridge.mjs.
// Run: node <runner>/contractcheck.mjs check --contract <this folder>
//
// Harness protocol. The harness reads one JSON line per request from stdin and writes one
// JSON line per reply to stdout:
//   {"variants": true}
//     -> {"ok": ["correct", ...]}   every variant it implements: "correct" (the real code)
//                                   and one name per deliberate fault. Sent once, at start.
//   {"variant": "correct", "traces": [[event, ...], ...]}
//     -> {"ok": [[observation, ...], ...]}
// Either request may get {"error": "message"} instead. For each trace the harness builds a
// fresh instance of the code under test and records the observation before the first event
// and after each event. One observation is {"rowKey": {"field": value}}. If applying an event
// throws, add the row {"<raised>": {"exception": "<ErrorTypeName>"}} to that step and go on
// with the next event. Write debug output to stderr only. See the skill's Python harness
// template for a complete example (about 60 lines).

export const name = '{{contract_id}}';

export const code = {
  command: ['TODO', 'harness'], // for example ['go', 'run', './harness'] or ['npx', 'tsx', 'harness.ts']
  cwd: '.',                     // relative to this folder
  env: {},
  timeoutSeconds: 60,           // per request
};

// Fixed inputs that the model needs (a config, a schedule). Take them from fixtures or the
// specification, never from values that the application computed. Inputs that both sides need
// (a grid of query times, a config) go in one JSON file in this folder that this file and
// the harness both read, so they are written once.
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
