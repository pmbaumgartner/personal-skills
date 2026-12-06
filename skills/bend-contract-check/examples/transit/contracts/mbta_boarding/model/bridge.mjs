// Transport only. The compiled Bend model makes the state and time decisions.
// contract.mjs calls evaluate(context, traces) in-process; no extra process is needed.
// The runner sets CONTRACTCHECK_MODEL to a mutated model for `check --mutant`.
const {default: model} = await import(process.env.CONTRACTCHECK_MODEL ?? './model.mjs');

function list(values) {
  return values.reduceRight((tail, head) => ({$: 'Con', head, tail}), {$: 'Nil'});
}

export function evaluate({schedule, anchors}, traces) {
  // Bijection shared by event and query encoders, including unknown trip IDs.
  const ids = new Map();
  function id(text) {
    if (!ids.has(text)) ids.set(text, ids.size + 1);
    return ids.get(text);
  }
  const watches = schedule.service_dates.flatMap(day => schedule.departures.map(row => {
    const [h, m, s] = row.departure_time.split(':').map(Number);
    return {id: id(row.trip_id), day: Number(day), seq: row.stop_sequence,
            key: [day, row.trip_id, row.stop_sequence].join('/'),
            at: model.scheduled_epoch(anchors[day], h, m, s)};
  }));
  function encode(feed) {
    const rows = (feed.entity ?? []).filter(e => e.trip_update).map(({trip_update: u}) => ({
      $: 'Trip', trip: id(u.trip.trip_id), day: Number(u.trip.start_date),
      cancelled: u.trip.schedule_relationship === 'CANCELED',
      skips: list((u.stop_time_update ?? []).filter(s => s.schedule_relationship === 'SKIPPED')
                                           .map(s => s.stop_sequence))
    }));
    return {$: 'Snapshot', stamp: feed.header.timestamp, rows: list(rows)};
  }
  return traces.map(events => {
    const frames = events.map(encode);
    return Array.from({length: frames.length + 1}, (_, step) => {
      const history = list(frames.slice(0, step));
      return Object.fromEntries(watches.map(w => [w.key, {
        status: model.departure(history, w.id, w.day, w.seq).$.toLowerCase(),
        scheduled_epoch: w.at
      }]));
    });
  });
}
