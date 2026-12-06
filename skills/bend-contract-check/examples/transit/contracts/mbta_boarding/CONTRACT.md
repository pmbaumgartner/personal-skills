# Contract: MBTA departure board boarding status

Id: `mbta-boarding-status-v1` · Status: verified (see Results) · Owner: the board's maintainers

This file is the claim. The model, the laws and the adapter agree with it.

## The decision

For each watched stop visit, the board shows `listed`, `cancelled` or `skipped`, and the
scheduled departure instant. The status comes from the latest accepted GTFS Realtime
TripUpdates full snapshot. The instant comes from the timetable and the service day.

## Where it lives

- Code under test: `app/transit/board.py`, class `Board` (`apply(feed)`, `observe()`), driven by
  `harness.py` (standard library only) through the JSON-lines protocol.
- Not touched: the application. It imports nothing from this folder.

## Specification sources

- GTFS Realtime reference: full snapshots (`FULL_DATASET`) replace the previous one.
  https://gtfs.org/documentation/realtime/reference/
- GTFS Realtime best practices: producers should send monotonic timestamps.
  https://gtfs.org/documentation/realtime/realtime-best-practices/
- GTFS Schedule reference: the service-day origin is local noon minus twelve elapsed hours,
  and times may pass 24:00:00. https://gtfs.org/documentation/schedule/reference/
- MBTA feed notes. https://github.com/mbta/gtfs-documentation/blob/master/reference/gtfs-realtime.md
- Local choice of the maintainers: a snapshot with the same timestamp as the accepted one is
  ignored (the first one wins).

## Events (inputs)

- One event is one TripUpdates feed as JSON (`header` + `entity`), as the board receives it.
- In scope: `FULL_DATASET` snapshots; trips that are `SCHEDULED` or `CANCELED`; stop updates
  that are `SKIPPED`; explicit `start_date` and `stop_sequence`.
- Not generated: differential feeds, duplicate updates for one trip instance, other trip
  relationships (for example `ADDED`), malformed timestamps. The application rejects these;
  `app/tests/` covers the first two, including that a rejected snapshot changes nothing.

## Observables (rows)

- Row key: `<service date>/<trip id>/<stop sequence>`, for each watched visit on each service date.
- Fields:
  - `status`: `listed` (in the timetable, and no cancellation or skip in the accepted
    snapshot), `cancelled` (the trip on that service date), `skipped` (that stop sequence).
  - `scheduled_epoch`: Unix seconds of the scheduled departure.

## Claims

Each maps to laws in `model/LAWS.bend`.

1. A strictly newer snapshot replaces the accepted one completely
   (`replacement_discards_all_old_rows`, `all_strictly_newer_snapshots_replace`,
   `later_timestamp_is_newer`).
2. An older or same-timestamp snapshot changes nothing (`older_or_tied_keeps_all_old_rows`,
   `all_non_newer_snapshots_are_ignored`, `any_same_timestamp_snapshot_is_ignored`,
   `duplicate_timestamp_is_not_newer`, `earlier_timestamp_is_not_newer`).
3. A newer snapshot that omits a trip restores the timetable for every watched visit,
   whatever was there before (`withdrawing_feed_entry_restores_listing`, `empty_snapshot_restores_timetable`).
4. An update applies only to the same trip on the same service date
   (`unrelated_trip_or_service_day_has_no_effect`).
5. Cancellation takes precedence over stop status (`cancellation_precedes_stop_status`).
6. Only stop sequences named as skipped are skipped (`skipping_is_explicit`,
   `single_skipped_visit_leaves_other_visits_listed`).
7. The scheduled instant is the service-day origin plus the timetable time, including times
   past 24:00 (checked by execution; the model computes it with `scheduled_epoch`).

## Not covered

Proven by the kernel: claims 1 to 6, about the model.

Checked by execution only:

- Bridge encoding (`model/bridge.mjs`): trip IDs mapped to Nat by a bijection; `start_date`
  read as a Nat; a trip counts as cancelled if `schedule_relationship` is `CANCELED`; a stop
  counts as skipped if its `schedule_relationship` is `SKIPPED`.
- Driving the application: `harness.py` builds a fresh `Board` per trace and records
  `observe()` after each feed.
- Fixed constants: `ANCHORS` in `contract.mjs`, the UTC instants of the two service-day origins,
  fixed by hand (05:00 UTC, EST) and independent of the application's timezone code.
- Fixture extraction (see `fixtures/SOURCES.md`) and JavaScript execution of the compiled model.

## Out of scope

Live arrival estimates, frequency-based trips, added trips, service alerts, differential feeds.

## Open questions for the owner

None open. The same-timestamp rule above was a local decision, recorded as such.

## Results

- Kernel: `ALL PROOFS CHECK` for 14 laws (Bend 2.0.40, kernel built with Lean 4.34.0);
  `board.mjs` matched a fresh compile. Model mutant: allowing equal timestamps broke the proof.
- Check: `PASS mbta-boarding-status-v1, correct: 118 traces, 536 observed states, 7504 row comparisons (seed 19, generated 64)`;
  with seed 127 and 250 generated: 304 traces, 23520 row comparisons. The 54 fixed cases give
  2226 row comparisons. (The original Python runner reported 7630 and 23170: its generated
  cases came from Python's random module. The fixed cases and all fault replays are the same.)
- Faults: `sticky`, `stale`, `date-alias`, `skip-tail`, `midnight` all CAUGHT; each reduced
  replay passes on `correct`.
