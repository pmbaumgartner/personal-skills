//! Harness for the {{title}} contract: drives the real code, nothing else.
//!
//! Request (one JSON line):  {"variant": name, "traces": [[event, ...], ...]}
//! Reply (one JSON line):    {"ok": [[observation, ...], ...]} or {"error": "message"}
//! Debug output must go to stderr (eprintln!), never stdout.

use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::io::{self, BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};

// TODO: import the code under test (add it to Cargo.toml first), for example:
// use fare_cap::FareCap;

/// A fresh instance of the code under test, for one trace.
struct System {
    // TODO: the real object, for example `cap: FareCap`.
}

impl System {
    fn new(variant: &str) -> Result<System, String> {
        match variant {
            "correct" => Ok(System {}), // TODO: build the real object
            // Faults: one arm per name in `variants` in contract.mjs.
            other => Err(format!("unknown variant {other}")),
        }
    }

    /// Feed one event (JSON, as the cases wrote it) to the code under test.
    /// Return Err(error type name) when the code rejects it.
    fn apply(&mut self, event: &Value) -> Result<(), String> {
        todo!("drive the code under test with {event}")
    }

    /// What a user or caller can see: {"rowKey": {"field": value}}.
    fn observe(&self) -> Map<String, Value> {
        todo!("read the visible state")
    }
}

/// The observation before the first event and after each event. An error or a panic in
/// apply() becomes a "<raised>" row at that step, and the trace goes on.
fn run(variant: &str, events: &[Value]) -> Result<Vec<Value>, String> {
    let mut system = System::new(variant)?;
    let mut states = vec![Value::Object(system.observe())];
    for event in events {
        let raised = match catch_unwind(AssertUnwindSafe(|| system.apply(event))) {
            Ok(Ok(())) => None,
            Ok(Err(name)) => Some(name),
            Err(_) => Some("panic".to_string()),
        };
        let mut rows = system.observe();
        if let Some(name) = raised {
            rows.insert("<raised>".to_string(), json!({ "exception": name }));
        }
        states.push(Value::Object(rows));
    }
    Ok(states)
}

/// The runner's request. Events stay untyped JSON: their shape is whatever the cases write.
#[derive(Deserialize)]
struct Request {
    variant: String,
    traces: Vec<Vec<Value>>,
}

fn handle(line: &str) -> Result<Vec<Vec<Value>>, String> {
    let request: Request = serde_json::from_str(line).map_err(|e| e.to_string())?;
    request
        .traces
        .iter()
        .map(|trace| run(&request.variant, trace))
        .collect()
}

fn main() {
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let line = line.expect("read stdin");
        let reply = match handle(&line) {
            Ok(traces) => json!({ "ok": traces }),
            Err(message) => json!({ "error": message }),
        };
        writeln!(out, "{reply}").expect("write stdout");
        out.flush().expect("flush stdout");
    }
}
