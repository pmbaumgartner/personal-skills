// Contract: {{title}}. Wiring, cases and shrinking.
// Subject: the Rust code under test, driven by the harness crate in harness/ (JSON lines).
// Reference: the Bend model, called in-process through model/bridge.mjs.
// Run: node <runner>/contractcheck.mjs check --contract <this folder>
//
// harness/src/main.rs speaks the protocol; fill in its TODOs. Build it before each check:
//   cargo build --release --manifest-path harness/Cargo.toml
// Faults are variants that main.rs implements (one match arm each).

export const name = '{{contract_id}}';

// "correct" is the real code. Add the name of each fault that main.rs implements.
export const variants = ['correct'];

export const subject = {
  command: ['./harness/target/release/harness'], // relative to this folder
  env: {},
  timeout: 60,                                   // seconds per request
};

// Fixed inputs that the model needs (a config, a schedule). Take them from fixtures or the
// specification, never from values that the application computed. Inputs that both sides need
// (a grid of query times, a config) go in one JSON file in this folder that this file and
// harness/src/main.rs both read, so they are written once.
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
