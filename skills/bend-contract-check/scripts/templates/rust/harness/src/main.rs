//! Harness for the {{title}} contract: drives the real code, nothing else.
//!
//! Requests and replies are one JSON line each:
//!   {"variants": true}                               -> {"ok": VARIANTS}
//!   {"variant": name, "traces": [[event, ...], ...]} -> {"ok": [[observation, ...], ...]}
//! Either may reply {"error": "message"}. Debug output must go to stderr (eprintln!), never stdout.

use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::io::{self, BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};

// TODO: import the code under test (add it to Cargo.toml first), for example:
// use fare_cap::FareCap;

/// "correct" (the real code) and one name per deliberate fault. The runner asks for this list.
const VARIANTS: &[&str] = &["correct"];

/// A fresh instance of the code under test, for one trace.
struct System {
    // TODO: the real object, for example `cap: FareCap`.
}

impl System {
    fn new(variant: &str) -> Result<System, String> {
        match variant {
            "correct" => Ok(System {}), // TODO: build the real object
            // Faults: one arm per name in VARIANTS.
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

/// The two requests of the protocol. Events stay untyped JSON: their shape is whatever the
/// cases write.
#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Request {
    Variants { variants: bool },
    Run { variant: String, traces: Vec<Vec<Value>> },
}

fn handle(line: &str) -> Result<Value, String> {
    match serde_json::from_str(line).map_err(|e| format!("not a valid request: {e}"))? {
        Request::Variants { variants: true } => Ok(json!(VARIANTS)),
        Request::Variants { variants: false } => Err("variants must be true".to_string()),
        Request::Run { variant, traces } => {
            let mut out = Vec::new();
            for events in &traces {
                out.push(json!(run(&variant, events)?));
            }
            Ok(Value::Array(out))
        }
    }
}

fn main() {
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let line = line.expect("read stdin");
        let reply = match handle(&line) {
            Ok(value) => json!({ "ok": value }),
            Err(message) => json!({ "error": message }),
        };
        writeln!(out, "{reply}").expect("write stdout");
        out.flush().expect("flush stdout");
    }
}
