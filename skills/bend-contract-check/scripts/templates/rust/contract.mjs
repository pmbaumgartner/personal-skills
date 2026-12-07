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

export {cases, shrink, describeRow} from './cases.mjs';
