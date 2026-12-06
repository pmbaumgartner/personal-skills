import Base
import ./Board.bend as B
import ./LAWS.bend as Laws

def Laws.cancellation_precedes_stop_status(skipped):
  match skipped:
    case True{}:
      {==}
    case False{}:
      {==}

def Laws.skipping_is_explicit(seq):
  {==}

def Laws.empty_snapshot_restores_timetable(trip, day, seq):
  {==}

def Laws.replacement_discards_all_old_rows(old, incoming):
  {==}

def Laws.older_or_tied_keeps_all_old_rows(old, incoming):
  {==}

def Laws.duplicate_timestamp_is_not_newer(t):
  match t:
    case 0n:
      {==}
    case 1n+p:
      Laws.duplicate_timestamp_is_not_newer(p)

def Laws.later_timestamp_is_newer(t):
  match t:
    case 0n:
      {==}
    case 1n+p:
      Laws.later_timestamp_is_newer(p)

def Laws.earlier_timestamp_is_not_newer(t):
  match t:
    case 0n:
      {==}
    case 1n+p:
      Laws.earlier_timestamp_is_not_newer(p)

def Laws.withdrawing_feed_entry_restores_listing(t, rows, trip, day, seq):
  %Equal.sym(Bool, B.newer(1n+t, t), True{}, Laws.later_timestamp_is_newer(t)) : {B.read_frame(B.choose(_, B.Snapshot{t, rows}, B.Snapshot{1n+t, []}), trip, day, seq) == B.Listed{} : B.Status}
  {==}

def Laws.any_same_timestamp_snapshot_is_ignored(t, rows, other):
  %Equal.sym(Bool, B.newer(t, t), False{}, Laws.duplicate_timestamp_is_not_newer(t)) : {B.choose(_, B.Snapshot{t, rows}, B.Snapshot{t, other}) == B.Snapshot{t, rows} : B.Frame}
  {==}

def Laws.unrelated_trip_or_service_day_has_no_effect(id, date, cancelled, stops, rest, trip, day, seq, misses):
  same = Bool.and(Nat.is_eq(id, trip), Nat.is_eq(date, day))
  %Equal.sym(Bool, same, False{}, misses) : {B.select_status(_, B.classify(cancelled, B.includes(stops, seq)), B.lookup(rest, trip, day, seq)) == B.lookup(rest, trip, day, seq) : B.Status}
  {==}

def Laws.single_skipped_visit_leaves_other_visits_listed(skipped, watch, different):
  %Equal.sym(Bool, Nat.is_eq(skipped, watch), False{}, different) : {B.classify(False{}, Bool.or(_, False{})) == B.Listed{} : B.Status}
  {==}

def Laws.all_strictly_newer_snapshots_replace(old, incoming, fresh):
  is_new = B.newer(B.stamp(incoming), B.stamp(old))
  %Equal.sym(Bool, is_new, True{}, fresh) : {B.choose(_, old, incoming) == incoming : B.Frame}
  {==}

def Laws.all_non_newer_snapshots_are_ignored(old, incoming, stale):
  is_new = B.newer(B.stamp(incoming), B.stamp(old))
  %Equal.sym(Bool, is_new, False{}, stale) : {B.choose(_, old, incoming) == old : B.Frame}
  {==}
