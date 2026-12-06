import copy
from datetime import datetime, timezone
import json
from pathlib import Path
import unittest
from transit.board import Board, service_anchor, timetable

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def read(name):
    return json.loads((FIXTURES / name).read_text())


class BoardContracts(unittest.TestCase):
    def setUp(self):
        self.feed = read("mbta-snapshot.json")
        self.board = Board(timetable(read("schedule.json")))

    def test_observed_disruptions_are_limited_to_their_service_and_visit(self):
        self.board.apply(self.feed)
        view = self.board.observe()
        for key, status in {
            "20261206/78878322/1": "cancelled", "20261129/78878322/1": "listed",
            "20261206/78068372/42": "listed", "20261206/78068372/43": "skipped",
            "20261206/78068372/44": "skipped",
        }.items():
            self.assertEqual(view[key]["status"], status, key)

    def test_empty_full_snapshot_removes_preceding_information(self):
        self.board.apply(self.feed)
        empty = {"header": {**self.feed["header"], "timestamp": self.board.stamp + 1}, "entity": []}
        self.board.apply(empty)
        self.assertEqual({r["status"] for r in self.board.observe().values()}, {"listed"})

    def test_empty_entity_field_can_be_omitted(self):
        self.board.apply(self.feed)
        self.board.apply({"header": {**self.feed["header"], "timestamp": self.board.stamp + 1}})
        self.assertTrue(all(row["status"] == "listed" for row in self.board.observe().values()))

    def test_old_duplicate_and_tied_deliveries_preserve_the_first_snapshot(self):
        self.board.apply(self.feed)
        before = self.board.observe()
        self.board.apply(self.feed)
        for delta in [0, -1]:
            empty = {"header": {**self.feed["header"], "timestamp": self.board.stamp + delta}, "entity": []}
            self.board.apply(empty)
            self.assertEqual(self.board.observe(), before)

    def test_validation_failure_is_atomic(self):
        self.board.apply(self.feed)
        before = self.board.observe(), self.board.stamp
        newer = copy.deepcopy(self.feed)
        newer["header"]["timestamp"] += 1
        newer["entity"].append(newer["entity"][0])
        with self.assertRaises(ValueError):
            self.board.apply(newer)
        self.assertEqual((self.board.observe(), self.board.stamp), before)

    def test_differential_feed_is_rejected(self):
        self.feed["header"]["incrementality"] = "DIFFERENTIAL"
        with self.assertRaises(ValueError):
            self.board.apply(self.feed)
        self.assertEqual(self.board.stamp, 0)

    def test_overnight_service_and_daylight_saving_origins(self):
        t = self.board.observe()["20261206/78878129/80"]["scheduled_epoch"]
        self.assertEqual(datetime.fromtimestamp(t, timezone.utc).isoformat(), "2026-12-07T05:07:00+00:00")
        # Independently specified UTC instants for the spring and autumn clock changes in Boston.
        for day, instant in [("20260308","2026-03-08T04:00:00+00:00"),
                             ("20261101","2026-11-01T05:00:00+00:00")]:
            self.assertEqual(service_anchor(day, "America/New_York"),
                             datetime.fromisoformat(instant).timestamp())
