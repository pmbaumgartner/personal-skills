// MBTA boarding-status contract: wiring, cases and shrinking.
// Subject: the Python board in app/transit/board.py, driven by harness.py (JSON lines).
// Reference: the Bend model (model/board.mjs), called in-process through model/bridge.mjs.
// Run: node <runner>/contractcheck.mjs check --contract <this folder>
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {evaluate} from './model/bridge.mjs';

const read = name => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const schedule = read('schedule.json');

// Independent frozen UTC equivalents of the two service-day origins. Dates use EST.
// Intentionally independent of the application's timezone and service-time conversion.
const ANCHORS = {'20261129': 1795928400, '20261206': 1796533200};

export const name = 'mbta-boarding-status-v1';

// "correct" is the real Board. The others are deliberate faults in faults.py.
export const variants = ['correct', 'sticky', 'stale', 'date-alias', 'skip-tail', 'midnight'];

// The application stays in Python. Swap the command for ['uv', 'run', 'python', 'harness.py']
// or a virtualenv's python to use the project's own environment.
export const subject = {
  command: ['python3', 'harness.py'],
  env: {PYTHONPATH: fileURLToPath(new URL('../../app/', import.meta.url))},
};

// The bridge only encodes raw feed fields. Python's derived results never enter it.
export function reference(traces) {
  return evaluate({schedule, anchors: ANCHORS}, traces);
}

// One real capture plus ordered, delayed and conflicting deliveries built from it.
export function cases({generated, rng}) {
  const actual = read('mbta-snapshot.json');
  const stamp = actual.header.timestamp;
  const frame = (t, entities) => ({header: {...actual.header, timestamp: t}, entity: entities});
  const bus = JSON.parse(JSON.stringify(actual.entity.find(e => e.trip_update.trip.route_id === '112')));
  bus.trip_update.stop_time_update = [{stop_sequence: 42, stop_id: '5670', schedule_relationship: 'SKIPPED'}];
  const cancel = actual.entity.find(e => e.trip_update.trip.schedule_relationship === 'CANCELED');
  const palette = [frame(stamp, []), frame(stamp, [cancel]), frame(stamp, [bus]), actual];
  const named = {
    'captured': [actual],
    'withdrawn': [frame(stamp - 1, []), frame(stamp, [cancel]), frame(stamp + 1, [])],
    'late-delivery': [frame(stamp + 1, [cancel]), frame(stamp, [])],
    'equal-timestamp-conflict': [actual, frame(stamp, [])],
    'one-visit-skipped': [frame(stamp, [bus])],
    'timetable-only': [],
  };
  const out = Object.entries(named);
  // Every pair of the four payloads under older, equal and newer delivery times.
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
      for (const delta of [-1, 0, 1]) {
        out.push([`pair-${a}-${b}-${delta}`, [palette[a], frame(stamp + delta, palette[b].entity)]]);
      }
    }
  }
  for (let i = 0; i < generated; i++) {
    const length = rng.int(3, 7);
    out.push([`generated-${i}`, Array.from({length}, () => frame(stamp + rng.int(0, 4), rng.pick(palette).entity))]);
  }
  return out;
}

// Preserve well-formed TripUpdates when reducing the data.
export function* smaller(feed) {
  const entities = feed.entity ?? [];
  for (let i = 0; i < entities.length; i++) {
    yield {...feed, entity: [...entities.slice(0, i), ...entities.slice(i + 1)]};
    const update = entities[i].trip_update;
    const stops = update.stop_time_update ?? [];
    if (stops.length > 1 || update.trip.schedule_relationship === 'CANCELED') {
      for (let j = 0; j < stops.length; j++) {
        const reduced = {...update, stop_time_update: [...stops.slice(0, j), ...stops.slice(j + 1)]};
        yield {...feed, entity: [...entities.slice(0, i), {...entities[i], trip_update: reduced}, ...entities.slice(i + 1)]};
      }
    }
  }
}

const departures = schedule.service_dates.flatMap(day => schedule.departures.map(d => ({...d, day})));

export function describe(key) {
  const d = departures.find(d => `${d.day}/${d.trip_id}/${d.stop_sequence}` === key);
  return d ? `route ${d.route}, ${d.stop_name}, service ${d.day}, trip ${d.trip_id}, stop #${d.stop_sequence}`
           : `row ${key}`;
}
