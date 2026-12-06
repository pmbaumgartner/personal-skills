"""Scheduled boarding status from one GTFS-Realtime TripUpdates producer."""
from dataclasses import dataclass
from datetime import datetime, time
from zoneinfo import ZoneInfo


def service_anchor(date, zone):
    day = datetime.strptime(date, "%Y%m%d").date()
    # GTFS defines the origin as local noon minus twelve *elapsed* hours.
    return int(datetime.combine(day, time(12), ZoneInfo(zone)).timestamp()) - 43_200


@dataclass(frozen=True)
class Departure:
    trip_id: str
    day: str
    seq: int
    stop_name: str
    route: str
    hhmmss: str
    anchor: int

    @property
    def key(self):
        return f"{self.day}/{self.trip_id}/{self.seq}"


def timetable(schedule):
    return [Departure(row["trip_id"], day, row["stop_sequence"], row["stop_name"],
                      row["route"], row["departure_time"], service_anchor(day, schedule["timezone"]))
            for day in schedule["service_dates"] for row in schedule["departures"]]


@dataclass(frozen=True)
class Trip:
    cancelled: bool
    skipped: frozenset


class Board:
    def __init__(self, departures):
        self.departures = departures
        self.watched_ids = {d.trip_id for d in departures}
        self.stamp = 0
        self.trips = {}

    def trip_key(self, trip, day):
        return trip, day

    def accepts(self, stamp):
        return stamp > self.stamp

    def replace(self, trips):
        self.trips = trips

    def apply(self, feed):
        header = feed["header"]
        if header.get("incrementality", "FULL_DATASET") != "FULL_DATASET":
            raise ValueError("Only FULL_DATASET snapshots are supported")
        stamp = header["timestamp"]
        if type(stamp) is not int or not 0 < stamp <= 2**53 - 1:
            raise ValueError("Expected a positive, exactly representable Unix timestamp")
        if not self.accepts(stamp):
            return
        trips = {}
        for entity in feed.get("entity", []):
            update = entity.get("trip_update")
            if update is None:
                continue
            desc = update["trip"]
            if desc.get("trip_id") not in self.watched_ids:
                continue
            key = self.trip_key(desc["trip_id"], desc["start_date"])
            relation = desc.get("schedule_relationship", "SCHEDULED")
            if relation not in ("SCHEDULED", "CANCELED"):
                raise ValueError(f"Unsupported trip relationship {relation}")
            if key in trips:
                raise ValueError(f"Multiple updates for one trip instance: {key}")
            skipped = frozenset(s["stop_sequence"] for s in update.get("stop_time_update", [])
                                if s.get("schedule_relationship") == "SKIPPED")
            trips[key] = Trip(relation == "CANCELED", skipped)
        self.replace(trips)
        self.stamp = stamp

    def is_skipped(self, seq, skipped):
        return seq in skipped

    def epoch(self, departure):
        h, m, s = map(int, departure.hhmmss.split(":"))
        if h < 0 or not (0 <= m < 60 and 0 <= s < 60):
            raise ValueError(f"Invalid departure time {departure.hhmmss}")
        return departure.anchor + h * 3600 + m * 60 + s

    def observe(self):
        rows = {}
        for d in self.departures:
            trip = self.trips.get(self.trip_key(d.trip_id, d.day))
            status = "listed"
            if trip and trip.cancelled:
                status = "cancelled"
            elif trip and self.is_skipped(d.seq, trip.skipped):
                status = "skipped"
            rows[d.key] = {"status": status, "scheduled_epoch": self.epoch(d)}
        return rows
