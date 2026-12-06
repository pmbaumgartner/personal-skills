"""Harness for the MBTA boarding-status contract: drives the real Board, nothing else.

Requests and replies are one JSON line each:
  {"variants": true}                               -> {"ok": ["correct", *FAULTS]}
  {"variant": name, "traces": [[event, ...], ...]} -> {"ok": [[observation, ...], ...]}
Either may reply {"error": "message"}. Standard library only. Debug output must go to stderr.
"""

import json
import sys
from pathlib import Path

from transit.board import Board, timetable  # the application, found through PYTHONPATH

from faults import FAULTS

SCHEDULE = json.loads(
    (Path(__file__).resolve().parent / "fixtures" / "schedule.json").read_text()
)
DEPARTURES = timetable(SCHEDULE)
VARIANTS = {"correct": Board, **FAULTS}


def run(variant, events):
    board = VARIANTS[variant](DEPARTURES)
    states = [board.observe()]
    for event in events:
        raised = {}
        try:
            board.apply(event)
        except Exception as error:
            # Recorded as an observable row, not a harness failure.
            raised = {"<raised>": {"exception": type(error).__name__}}
        try:
            rows = board.observe()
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
