"""Harness for the {{title}} contract: drives the real code, nothing else.

Request (one JSON line):  {"variant": name, "traces": [[event, ...], ...]}
Reply (one JSON line):    {"ok": [[observation, ...], ...]} or {"error": "message"}
Standard library only. Debug output must go to stderr.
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
        except (
            Exception
        ) as error:  # recorded as an observable row, not a harness failure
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


for line in sys.stdin:
    try:
        request = json.loads(line)
        reply = {
            "ok": [run(request["variant"], events) for events in request["traces"]]
        }
    except Exception as error:
        reply = {"error": f"{type(error).__name__}: {error}"}
    print(json.dumps(reply), flush=True)
