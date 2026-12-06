"""Deliberate faults for evaluating the checker. Each overrides one production decision."""

from transit.board import Board


class StickyCancellation(Board):
    def replace(self, trips):
        self.trips.update(trips)


class StaleDelivery(Board):
    def accepts(self, stamp):
        return True


class DateAlias(Board):
    def trip_key(self, trip, day):
        return trip


class SkipTail(Board):
    def is_skipped(self, seq, skipped):
        return any(previous <= seq for previous in skipped)


class MidnightWrap(Board):
    def epoch(self, departure):
        return departure.anchor + (super().epoch(departure) - departure.anchor) % 86_400


FAULTS = {
    "sticky": StickyCancellation,
    "stale": StaleDelivery,
    "date-alias": DateAlias,
    "skip-tail": SkipTail,
    "midnight": MidnightWrap,
}
