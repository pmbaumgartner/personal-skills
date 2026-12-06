"""Harness for the {{title}} contract: drives the real code, nothing else.

Requests and replies are one JSON line each:
  {"variants": true}                               -> {"ok": ["correct", *FAULTS]}
  {"variant": name, "traces": [[event, ...], ...]} -> {"ok": [[observation, ...], ...]}
Either may reply {"error": "message"}. Standard library only. Debug output must go to stderr.
"""

import json
import sys

# TODO: import the code under test, for example:
# from billing.caps import FareCap

try:
    from faults import FAULTS  # deliberate faults, added by `init --keep`
except ModuleNotFoundError as missing:
    if missing.name != "faults":
        raise
    FAULTS = {}

# TODO: replace None with the real class or function. Faults override one decision each.
VARIANTS = {"correct": None, **FAULTS}


def make(variant):
    """Return a fresh object with apply(event) and observe() -> {row_key: {field: value}}."""
    raise NotImplementedError("TODO: wrap VARIANTS[variant]")


def run(variant, events):
    system = make(variant)
    states = [system.observe()]
    for event in events:
        raised = {}
        try:
            system.apply(event)
        except Exception as error:
            # Recorded as an observable row, not a harness failure.
            raised = {"<raised>": {"exception": type(error).__name__}}
        try:
            rows = system.observe()
        except Exception as error:
            stuck = {
                "<raised>": {"exception": type(error).__name__, "during": "observe"}
            }
            return states + [stuck] * (len(events) + 1 - len(states))
        states.append({**rows, **raised})
    return states


def handle(request):
    if request.get("variants"):
        return list(VARIANTS)
    return [run(request["variant"], events) for events in request["traces"]]


for line in sys.stdin:
    try:
        reply = {"ok": handle(json.loads(line))}
    except Exception as error:
        reply = {"error": f"{type(error).__name__}: {error}"}
    print(json.dumps(reply), flush=True)
