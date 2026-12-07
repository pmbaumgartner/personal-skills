// [name, events] pairs. Names must stay unique after replay-file sanitization
// (runs of characters other than letters, digits, "_", "." and "-" become "-").
export function cases({seed, random, rng}) {
  const named = {
    // TODO: first a recorded or reported incident, then edge cases from the specification:
    // 'incident-1234': [event, event],
    // 'empty': [],
  };
  const out = Object.entries(named);
  // TODO: every pair (or triple) of a few representative events, in each order.
  for (let i = 0; i < random; i++) {
    // TODO: out.push([`random-${i}`, [valid events built with rng.int(lo, hi) and rng.pick(list)]]);
  }
  return out;
}

// Optional. Yield strictly smaller events that are still valid inputs. Used to reduce failures.
export function* shrink(event) {}

// Optional. Readable text for a row key in failure output.
export function describeRow(rowKey) {
  return `row ${rowKey}`;
}
