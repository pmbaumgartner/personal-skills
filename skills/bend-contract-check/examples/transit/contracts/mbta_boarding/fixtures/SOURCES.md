# Fixture provenance

Transit data provided by the Massachusetts Department of Transportation (MassDOT) and the Massachusetts Bay Transportation Authority (MBTA). The source feeds are distributed under the [MassDOT Developers License Agreement](https://www.mass.gov/doc/developers-license-agreement-11132009/download). The demonstration is independent of the agencies.

## Scheduled service

`schedule.json` contains seven boardable stop visits from the official [MBTA GTFS schedule](https://cdn.mbta.com/MBTA_GTFS.zip). The source ZIP had SHA-256 `9a71635b9d76190614c353ce692eaef6e06e1feecbb5e379c1f90747e384992c`. Its feed version was `Winter 2027, 2026-12-03T14:41:27+00:00, version D`. This URL rotates. The included rows freeze the inputs used for the run.

To reconstruct the extract with that ZIP, join `stop_times.txt` to `trips.txt` by trip ID and to `stops.txt` by stop ID. Retain the following trip IDs and stop sequence numbers. Each selected stop permits pickup.

- `78068372`, route 112, visits 42, 43 and 44.
- `78878322`, Blue Line to Bowdoin, visits 1 and 60.
- `78878129`, late Blue Line to Bowdoin, visits 40 and 80.

All three have service ID `FallSunday`. Its calendar includes November 29 and December 6, 2026. The two UTC service-day anchors are 05:00 UTC on each respective date. The after-midnight departure at Aquarium belongs to the preceding Sunday service date.

## Recorded realtime input

`mbta-snapshot.json` is a two-entity excerpt of the MBTA [TripUpdates JSON feed](https://cdn.mbta.com/realtime/TripUpdates.json). The header timestamp was **2026-12-06 14:23:54 UTC**, Unix `1796567034`. The entire downloaded response contained 785 entities and had SHA-256 `df9113492a9f49618afc8aa97818bce99398b0d6709085450a44774fd58006c6`.

The excerpt preserves the header and the complete entities for trips `78068372` and `78878322`, including the list of skipped stops on the cancelled train. Formatting was changed for readability. The Python board showed identical monitored rows when run on the original 785-entity response. The input is a past observation, rather than a current service advisory. [MBTA JSON encoding](https://github.com/mbta/gtfs-documentation/blob/master/reference/gtfs-realtime.md)

The cases in `contracts/mbta_boarding/contract.mjs` reuse selected records and deliberately change timestamps, stop selections, or feed membership. They exercise application behavior under plausible deliveries. The replays in `contracts/mbta_boarding/replays/` are reduced test inputs.

## Toolchain

`contracts/mbta_boarding/model/model.mjs` is generated from `Model.bend` in the same folder by Bend 2.0.40. The generated artifact contains Bend runtime helpers. The upstream license is included at `contracts/mbta_boarding/model/BEND-LICENSE.txt`. The CLI executes the bundled JavaScript with Node to allow an offline demo without installing a proof toolchain.
