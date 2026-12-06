"""Harness for the MBTA boarding-status contract: drives the real Board, nothing else.

Request (one JSON line):  {"variant": name, "traces": [[event, ...], ...]}
Reply (one JSON line):    {"ok": [[observation, ...], ...]} or {"error": "message"}
Standard library only. Debug output must go to stderr.
"""
import json
from pathlib import Path
import sys

from transit.board import Board, timetable  # the application, found through PYTHONPATH
from faults import FAULTS

SCHEDULE = json.loads((Path(__file__).resolve().parent / "fixtures" / "schedule.json").read_text())
DEPARTURES = timetable(SCHEDULE)
VARIANTS = {"correct": Board, **FAULTS}


def run(variant, events):
    board = VARIANTS[variant](DEPARTURES)
    states = [board.observe()]
    for event in events:
        raised = {}
        try:
            board.apply(event)
        except Exception as error:  # recorded as an observable row, not a harness failure
            raised = {"<raised>": {"exception": type(error).__name__}}
        try:
            rows = board.observe()
        except Exception as error:
            stuck = {"<raised>": {"exception": type(error).__name__, "during": "observe"}}
            return states + [stuck] * (len(events) + 1 - len(states))
        states.append({**rows, **raised})
    return states


for line in sys.stdin:
    try:
        request = json.loads(line)
        reply = {"ok": [run(request["variant"], events) for events in request["traces"]]}
    except Exception as error:
        reply = {"error": f"{type(error).__name__}: {error}"}
    print(json.dumps(reply), flush=True)
