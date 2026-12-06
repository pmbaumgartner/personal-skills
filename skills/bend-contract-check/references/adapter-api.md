# contract.mjs, the harness protocol, and commands

Read this in steps 4 to 6 and for Keep. `cc` means `node <path>/contractcheck.mjs`.

## Contents
1. The two sides
2. contract.mjs exports
3. Observations and the `<raised>` row
4. Driving the code under test (JS in-process, a harness in any language, and recipes)
5. The reference side
6. Reduction
7. Replay files
8. Commands and exit codes

## 1. The two sides

The runner compares two sides on the same traces (lists of JSON events):

- **subject** (`code` in failure output): the real code under test, and its deliberate faults
  (variants).
- **reference** (`model` in failure output): the compiled Bend model, behind
  `model/bridge.mjs`.

Each side maps a batch of traces to one observation list per trace. The runner sends up to
32 traces per batch, and one trace at a time while it reduces a failure.

## 2. contract.mjs exports

The contract folder holds `contract.mjs`. The runner imports it; nothing else is required.

| Export | Required | Meaning |
|---|---|---|
| `name` | yes | Stable contract id, stored in replay files. Change it when the claim changes. |
| `variants` | yes | Array of names. Must include `'correct'`; the others are faults. |
| `make(variant)` | one of | In-process JS subject: return a fresh `{apply(event), observe()}`. |
| `subject` | these two | `{command: [...], cwd?, env?, timeout?}`: a harness process (any language). |
| `reference` | yes | `(traces) => observations[][]` (usually calls the bridge), or `{command: [...]}`. |
| `cases({seed, generated, rng})` | yes | Array of `[name, events]`, or an object `{name: events}`. Must not be empty. |
| `smaller(event)` | no | Generator of strictly smaller valid events, for reduction. |
| `describe(rowKey)` | no | Readable text for a row in failure output. |

`rng` is a seeded generator with `int(lo, hi)` (inclusive), `pick(list)` and `next()` (0 to 1).
Use it for generated cases so that a seed reproduces them. Functions may be `async`.
`cwd` in a command is relative to the contract folder (default: the contract folder).
`timeout` is in seconds per request (default 60).

The runner also exports helpers for tests and custom tools: `differences`, `drive`,
`reduceFailure`, `dropListItems`, `makeRng`, `same`, `RAISED`. Contracts do not need to
import them.

## 3. Observations and the `<raised>` row

An observation is `{rowKey: {field: value, ...}, ...}`. A side returns one observation
before the first event and one after each event: a trace of n events gives n + 1.

- Row keys are stable strings, for example `"20261206/78878322/1"`.
- Values must be JSON. Large integers above 2^53 lose precision in JSON; use strings.
- Missing rows and missing fields are differences. Values compare by JSON structure, so
  `1` and `1.0` from a Python harness are equal.

Failure output and replay files call the reference side `model` and the subject side `code`.
A row or field absent on one side prints as `<missing>`. The output lists every field of the
row that differs at that step; reduction (section 6) keys on the first one.

When applying an event raises, the subject adds `{"<raised>": {"exception": "<TypeName>"}}`
to that step's observation and goes on with the next event, so a non-atomic failure stays
visible. If observing raises, the subject fills the remaining steps with
`{"<raised>": {"exception": "<TypeName>", "during": "observe"}}`. The runner does this for
`make()`; a harness does it itself (the templates do). Only the type name is compared.
If the contract includes rejection, the bridge emits the same `<raised>` row at that step,
and the other rows show the state that the application must keep.

## 4. Driving the code under test

### JavaScript or TypeScript: in-process `make()`

```js
import {Board} from '../../src/board.js';
import {FAULTS} from './faults.mjs';   // added by init --keep
const VARIANTS = {correct: Board, ...FAULTS};
export const variants = Object.keys(VARIANTS);
export function make(variant) {
  const board = new VARIANTS[variant](config);
  return {apply: feed => board.apply(feed), observe: () => board.rows()};
}
```

The runner copies each observation, so returning internal state is safe. `make()` may be
async. The runner drives `make()` traces one at a time, in order, but the reference side runs
at the same time as the subject: fake only what the subject uses.

### TypeScript

Node 22.18 and later (and 23.6 and later) load a `.ts` file directly when it uses only
erasable syntax (no `enum`, `namespace` or parameter properties), so `--lang js` can
`import` the code under test with no build step. Path aliases from `tsconfig.json` (`@/...`)
do not resolve this way in value imports (type-only imports are erased and are fine). For
those, or for other syntax, use tsx or a loader, or a harness
(`['npx', 'tsx', 'harness.ts']`).

### Code that reads the clock or timers, or keeps module state

When the code calls `Date.now`, `setTimeout` or `fetch` itself and keeps state at module
level, with no parameter to inject them, drive it from `make()` like this:

- Put time in the events (`{"advance": 400}`, `{"respond": 429}`), and keep a virtual clock
  in the subject object.
- Load a fresh copy of the module for each trace, so module state starts clean:
  `await import('../../src/client.ts?instance=' + ++n)`.
- Replace the globals only while `apply()` runs, and put the real ones back in a `finally`.
  The fake `setTimeout` records callbacks with their due time; `advance` runs the due ones in
  order. After each step, let pending promises settle (for example, await the real
  `setImmediate` a few times) before `observe()` reads the rows.
- `AbortSignal.timeout` and other timers inside Node's internals do not go through the global
  `setTimeout`, so the fake does not control them. Set such timeouts out of reach (or fake
  them too) and list them under "Not covered".
- List the fakes under "Not covered", and keep them as small as the claim allows.

### Python

Run the harness with the project's interpreter and environment. Take the version from
`.python-version` or CI (`uv run --python 3.12 python harness.py`): a bare `uv run` may pick
a newer Python than the project's dependencies support, and it creates or syncs `.venv`.
Set `PYTHONPATH` only if the package is not installed in that environment (often `src/`).
The first `uv run` creates `.venv` and can take a minute: run the harness command once before
`check`, so the first request does not time out. The template's `.gitignore` covers the
`__pycache__/` that the harness's imports leave in the contract folder.

### Rust and other compiled languages

`cc init --lang rust` adds a harness crate in `harness/`: `Cargo.toml` (with an empty
`[workspace]` table, so the repo's workspace does not claim it, and `serde_json`) and
`src/main.rs` with the protocol loop and a TODO where it drives the crate under test.
`subject.command` points at `harness/target/release/harness`.

- Add the crate under test to `Cargo.toml` as a path dependency, and copy the repo's
  `Cargo.lock` next to it so the same dependency versions resolve (with `--offline` too).
- Build it once before `check` (`cargo build --release --manifest-path harness/Cargo.toml`)
  and point `subject.command` at the binary. A first build inside `check` can exceed the
  request timeout.
- The template's `.gitignore` covers `harness/target/`.

Go and others work the same way: a small program in the contract folder that imports the code
under test and speaks the JSON-lines protocol below.

### Any other language: a harness process

The harness reads one JSON line per request on stdin and writes one JSON line per reply on
stdout:

```
request: {"variant": "correct", "traces": [[event, ...], ...]}
reply:   {"ok": [[observation, ...], ...]}      or      {"error": "message"}
```

For each trace it builds a fresh instance, records the observation before the first event
and after each event, and adds `<raised>` rows as in section 3. Debug output must go to
stderr: any other stdout line is a protocol error (exit 2). Faults are variants that the
harness implements (for example subclasses in `faults.py`).

`examples/transit/contracts/mbta_boarding/harness.py` is a complete harness (about 40 lines,
standard library only). Wire it up in `contract.mjs`:

```js
export const subject = {
  command: ['python3', 'harness.py'],   // the example app is not installed, so PYTHONPATH points at it
  env: {PYTHONPATH: fileURLToPath(new URL('../../app/', import.meta.url))},
};
```

Use the command the project already uses to run code, so the harness sees the project's
dependencies: `uv run --python 3.12 python harness.py`, `../../.venv/bin/python harness.py`,
`go run ./harness`, or a built Rust binary (see above). The runner adds nothing to that
environment except `env`.

Keep the harness thin: it only drives the real code. It must not compute the model's answers.

### A value built from all events so far

Some code builds an immutable value from all its inputs at once (a timeline from segments,
say) instead of taking events one by one. Keep the events in `make()` or the harness, and
rebuild the value from the prefix in `observe()`. If the value cannot exist with no events
(construction raises), catch that inside `observe()` and report it as the `<raised>` row for
that step. Do not let `observe()` raise: then every later step gets the `"during": "observe"`
row (section 3) and the trace shows nothing more. The bridge mirrors that row only if
rejection is part of the claim; otherwise list it under "Not covered".

### Fixed inputs both sides need

Put fixed inputs (a grid of query times, a config) in one JSON file in the contract folder
that `contract.mjs` and the harness both read. Never write them twice in two languages.
Format row keys in one place, or use a format both sides produce identically (for example
integers in fixed units rather than formatted dates or floats).

### Output with no stable keys

When the code returns a list (parsed items, search results) whose entries have no stable
identity, put the inputs in a fixed layout (a small JSON file shared by both sides, as above),
key each output entry by its position in that layout (a slot name found from its offset or
index), and add a count row so that a split or merged entry shows up as a difference.

### Rows with no model counterpart

A sanity row that the model has nothing to say about ("the document parsed with 0 errors")
may be a constant in the bridge. List it under "Not covered".

## 5. The reference side

Usually an in-process function:

```js
import {evaluate} from './model/bridge.mjs';
export function reference(traces) { return evaluate({schedule, anchors: ANCHORS}, traces); }
```

The templates import the bridge lazily (`await import('./model/bridge.mjs')`) so that `list`
works before `model.mjs` exists. A `{command: [...]}` reference uses the same protocol as a
harness, with requests `{"traces": [...]}`. Any reference that is not the compiled Bend model
is a stand-in: never report it as Bend-checked.

The bridge must not take values that the application computed. Fixed inputs (a schedule, a
config, epoch origins) come from fixtures or the specification.

## 6. Reduction

When a trace fails, the runner:
1. drops all events after the step of the first difference;
2. tries to delete one event at a time, then to replace one event with each
   `smaller(event)` result;
3. keeps a change only if the same row, field, model value and code value still differ;
4. repeats until nothing changes, or until 2,000 comparisons.

Reduction can produce any subsequence of a case's events, and events from `smaller()`. The
harness, `make()` and the bridge must accept those: treat an event that no longer makes sense
(a reply to a deleted thread, say) the same way on both sides, or skip it on both, rather
than returning an error. An error turns reduction into exit 2.

Because values are kept fixed, reduction does not search for a "smaller" wrong value. The
result is a short input that shows exactly the first difference. The runner exports
`dropListItems`, a generic shrinker that removes one list element at any depth; use it only
if every such deletion keeps the event valid.

## 7. Replay files

```json
{
  "contract": "mbta-boarding-status-v1",
  "case": "withdrawn",
  "variant": "sticky",
  "seed": 19,
  "generated": 64,
  "events": [ ... ],
  "difference": {"step": 2, "key": "20261206/78878322/1", "field": "status",
                 "model": "listed", "code": "cancelled"}
}
```

`replay` runs the current code and the current model again on `events`. It does not trust the
stored values. Use `--variant correct` to confirm that a fault's replay passes on the real
code, or that a real bug is fixed.

## 8. Commands and exit codes

Run `cc help` for the full list. Paths are relative to the current folder.

| Command | Purpose |
|---|---|
| `check --contract DIR [--variant V] [--case NAME]... [--seed S] [--generated N] [--outdir DIR]` | Compare all (or named) cases. Failures with the same field and values count as one difference; up to 10 are reduced (the first case of each) and printed with how many traces show them, and each replay is written to `--outdir` as `<case>.json`. Writes nothing on PASS. |
| `check --contract DIR --model-mutant OLD NEW [--source Model.bend]` | Compile a copy of the model with `OLD` replaced by `NEW` (Bend only, no kernel; `OLD` must occur exactly once in the source, otherwise exit 2), run the check against it, and put the real `model.mjs` back. `CAUGHT` (exit 0) means the cases can tell the change apart; `MISSED` (exit 1) means they cannot; `INVALID` (exit 2) means it does not compile, often a variable now used twice without `+`. Repeatable. To make OLD unique, include a neighboring line: `$'case Nil{}:\n      WoAgent{}'` in zsh or bash. |
| `replay FILE --contract DIR [--variant V]` | Rerun a saved input. |
| `faults --contract DIR [--outdir DIR]` | Check `correct`, then every fault: each must be caught, and each replay must pass on `correct`. Writes one replay per fault to `--outdir` (default: a new temporary folder). |
| `list --contract DIR` | Show variants, both sides and the cases. |
| `verify-model MODEL_DIR [--source] [--laws] [--proof] [--artifact] [--update] [--mutant OLD NEW]...` | Kernel verdict, compiled-file match, open claims, holes, and model mutants. Needs Bend (`BEND` overrides the binary). |
| `compile MODEL_DIR [--source] [--artifact]` | Compile `Model.bend` to `model.mjs` with Bend's checker. No kernel needed. Exit 2 if it does not check. |
| `init --repo PATH --name NAME [--title] [--lang python\|js\|rust\|command] [--contracts-dir] [--prove] [--keep]` | Create a sketch contract folder. `--prove` adds `LAWS.bend` and `PROOF.bend`. `--keep` adds the language's faults file and `replays/open/`, and copies the runner to `<contracts-dir>/contractcheck.mjs`. On an existing folder, `--prove` and `--keep` add only their own files; `--keep` there needs `--lang` (exit 2 without it). `rust` and `command` get no faults file: faults are variants the harness implements. Needs the skill's `templates/`. |
| `doctor [--need bend]` | Report which phases can run here. |

Exit codes: **0** agreement; **1** behavioral difference, a fault that was not caught, a
fault replay that fails on `correct`, a failed kernel verdict, or a surviving mutant;
**2** setup, contract, protocol or tool error (including a contract with no cases or no
faults, a harness that dies or times out, an ill-typed mutant, or a missing Bend). Any
unexpected exception exits 2, never 1.
