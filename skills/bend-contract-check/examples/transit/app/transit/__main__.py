"""Show scheduled departures and known disruptions for a service date in the sample timetable."""
import argparse
from datetime import datetime
import json
from pathlib import Path
from zoneinfo import ZoneInfo
from .board import Board, timetable

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def read(name):
    return json.loads((FIXTURES / name).read_text())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--day", default="20261206", help="GTFS service date (YYYYMMDD)")
    parser.add_argument("--feed", action="append", type=Path,
                        help="full-snapshot JSON file, repeat in arrival order; defaults to the recorded extract")
    args = parser.parse_args()
    data = read("schedule.json")
    if args.day not in data["service_dates"]:
        parser.error("available service dates: "+", ".join(data["service_dates"]))
    board = Board(timetable(data))
    try:
        for path in args.feed or [FIXTURES/"mbta-snapshot.json"]:
            board.apply(json.loads(path.read_text()))
    except (OSError, ValueError, KeyError, TypeError) as err:
        parser.error(str(err))
    print(f"MBTA | scheduled times, {data['timezone']} | service date {args.day}")
    print("Listed = no skip or cancellation in the accepted snapshot.")
    observed = board.observe()
    for d in sorted((d for d in board.departures if d.day == args.day), key=board.epoch):
        row = observed[d.key]
        when = datetime.fromtimestamp(row["scheduled_epoch"], ZoneInfo(data["timezone"]))
        print(f"{when:%b %d %H:%M}  {d.route:>4}  {row['status']:>9}  {d.stop_name}")
    print("Schedule and realtime data provided by MassDOT and the MBTA.")


if __name__ == "__main__":
    main()
