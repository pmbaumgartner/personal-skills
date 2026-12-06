// Transport only. The compiled Bend model makes every decision that this contract checks.
// contract.mjs calls evaluate(context, traces). It returns one observation list per trace:
// the state before the first event, then after each event.
// One observation is {rowKey: {field: value}}.
// The runner sets CONTRACTCHECK_MODEL to a mutated model for `check --mutant`; keep this line.
const {default: model} = await import(process.env.CONTRACTCHECK_MODEL ?? './model.mjs');

// Bend List from a JS array. Calls do not consume it: the same list can be passed twice.
export function list(values) {
  return values.reduceRight((tail, head) => ({$: 'Con', head, tail}), {$: 'Nil'});
}

// JS array from a Bend List (for a model that returns a list).
export function array(value) {
  const out = [];
  for (let node = value; node.$ === 'Con'; node = node.tail) out.push(node.head);
  return out;
}

export function evaluate(context, traces) {
  // Bijection from opaque text IDs to Nat, shared by event and query encoders.
  const ids = new Map();
  const id = text => {
    if (!ids.has(text)) ids.set(text, ids.size + 1);
    return ids.get(text);
  };

  // TODO: copy raw fields of one event into model data. No filtering by business rules here;
  // list every unavoidable encoding choice under "Not covered" in CONTRACT.md.
  // Reduction can delete any event of a case, so accept any subsequence of a valid case.
  function encode(event) {
    throw new Error('bridge.mjs: encode() is not written yet');
  }

  // TODO: for each observable row, ask the model and return {rowKey: {field: value}}.
  // Example: {[key]: {status: model.status(history, id(trip), day).$.toLowerCase()}}
  function observe(history) {
    throw new Error('bridge.mjs: observe() is not written yet');
  }

  return traces.map(events => {
    const frames = events.map(encode);
    // The state is a pure function of the event prefix, so each step asks the model again.
    return Array.from({length: frames.length + 1}, (_, step) => observe(list(frames.slice(0, step))));
  });
}
