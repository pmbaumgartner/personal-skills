import Base
import ./Model.bend as B

law cancellation_precedes_stop_status:
  for skipped: Bool
  {B.classify(True{}, skipped) == B.Cancelled{} : B.Status}

law skipping_is_explicit:
  for seq: Nat
  {B.classify(False{}, B.includes([], seq)) == B.Listed{} : B.Status}

law empty_snapshot_restores_timetable:
  for trip: Nat
  for day: Nat
  for seq: Nat
  {B.lookup([], trip, day, seq) == B.Listed{} : B.Status}

law replacement_discards_all_old_rows:
  for old: B.Frame
  for incoming: B.Frame
  {B.choose(True{}, old, incoming) == incoming : B.Frame}

law older_or_tied_keeps_all_old_rows:
  for old: B.Frame
  for incoming: B.Frame
  {B.choose(False{}, old, incoming) == old : B.Frame}

law duplicate_timestamp_is_not_newer:
  for +t: Nat
  {B.newer(t, t) == False{} : Bool}

law later_timestamp_is_newer:
  for +t: Nat
  {B.newer(1n+t, t) == True{} : Bool}

law earlier_timestamp_is_not_newer:
  for +t: Nat
  {B.newer(t, 1n+t) == False{} : Bool}

# A real snapshot transition, quantified over the previous contents and every watched stop.
law withdrawing_feed_entry_restores_listing:
  for +t: Nat
  for rows: List<&2, B.Update>
  for trip: Nat
  for day: Nat
  for seq: Nat
  {B.read_frame(B.accept(B.Snapshot{t, rows}, B.Snapshot{1n+t, []}), trip, day, seq) == B.Listed{} : B.Status}

law any_same_timestamp_snapshot_is_ignored:
  for +t: Nat
  for +rows: List<&2, B.Update>
  for other: List<&2, B.Update>
  {B.accept(B.Snapshot{t, rows}, B.Snapshot{t, other}) == B.Snapshot{t, rows} : B.Frame}

law unrelated_trip_or_service_day_has_no_effect:
  for +id: Nat
  for +date: Nat
  for cancelled: Bool
  for stops: List<&2, Nat>
  for +rest: List<&2, B.Update>
  for +trip: Nat
  for +day: Nat
  for +seq: Nat
  for misses: {Bool.and(Nat.is_eq(id, trip), Nat.is_eq(date, day)) == False{} : Bool}
  {B.lookup(Con{B.Trip{id, date, cancelled, stops}, rest}, trip, day, seq) == B.lookup(rest, trip, day, seq) : B.Status}

law single_skipped_visit_leaves_other_visits_listed:
  for +skipped: Nat
  for +watch: Nat
  for different: {Nat.is_eq(skipped, watch) == False{} : Bool}
  {B.classify(False{}, B.includes([skipped], watch)) == B.Listed{} : B.Status}

law all_strictly_newer_snapshots_replace:
  for +old: B.Frame
  for +incoming: B.Frame
  for fresh: {B.newer(B.stamp(incoming), B.stamp(old)) == True{} : Bool}
  {B.accept(old, incoming) == incoming : B.Frame}

law all_non_newer_snapshots_are_ignored:
  for +old: B.Frame
  for +incoming: B.Frame
  for stale: {B.newer(B.stamp(incoming), B.stamp(old)) == False{} : Bool}
  {B.accept(old, incoming) == old : B.Frame}
