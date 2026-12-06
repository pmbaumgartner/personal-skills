// Contract: {{title}}. Wiring, cases and shrinking.
// Code: the Rust code under test, driven by the harness crate in harness/ (JSON lines).
// Model: the Bend model (model/model.mjs), called in-process through model/bridge.mjs.
// Run: node <runner>/contractcheck.mjs check --contract <this folder>
//
// harness/src/main.rs speaks the protocol; fill in its TODOs. Build it before each check:
//   cargo build --release --manifest-path harness/Cargo.toml
// Faults are variants that main.rs implements (one match arm each, named in VARIANTS there);
// the runner asks the harness for the list.

export const name = '{{contract_id}}';

export const code = {
  command: ['./harness/target/release/harness'], // relative to this folder
  env: {},
  timeoutSeconds: 60,                            // per request
};

// Fixed inputs that the model needs (a config, a schedule). Take them from fixtures or the
// specification, never from values that the application computed. Inputs that both sides need
// (a grid of query times, a config) go in one JSON file in this folder that this file and
// harness/src/main.rs both read, so they are written once.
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
