# contract.mjs, the harness protocol, and commands

Read this in steps 4 to 6 and for Keep. `contractcheck` below is shorthand, not an installed
command: it stands for `node <skill>/scripts/contractcheck.mjs`, or
`node contracts/contractcheck.mjs` once Keep has copied the runner into the repo. Type the full
command each time; a shell alias does not last from one command to the next.

## Contents
1. The two sides
2. contract.mjs exports
3. Observations and the `<raised>` row
4. Driving the code under test (JS in-process, a harness in any language, and recipes)
5. The model side
6. Reduction
7. Replay files
8. Commands and exit codes

## 1. The two sides

The runner compares two sides on the same traces (lists of JSON events):

- **code**: the real code under test, and its deliberate faults (variants).
- **model**: the compiled Bend model, behind `model/bridge.mjs`.

Each side maps a batch of traces to one observation list per trace. The runner sends up to
32 traces per batch, and one trace at a time while it reduces a failure.

## 2. contract.mjs exports

The runner imports `contract.mjs`. Scaffolded contracts define `cases`, `shrink`, and
`describeRow` in `cases.mjs` and re-export them from `contract.mjs`.

| Export | Required | Meaning |
|---|---|---|
| `name` | yes | Stable contract id, stored in replay files. Change it when the claim changes. |
| `code` | yes | The code under test: `{variants, make(variant)}` in-process (section 4), or `{command: [...], cwd?, env?, timeoutSeconds?}`, a harness process in any language. |
| `model` | yes | `(traces) => observations[][]` (usually calls the bridge), or `{command: [...], cwd?, env?, timeoutSeconds?}`. |
| `cases({seed, random, rng})` | yes | Array of `[name, events]`. Must not be empty. |
| `shrink(event)` | no | Generator of strictly smaller valid events, for reduction. |
| `describeRow(rowKey)` | no | Readable text for a row in failure output. |

For in-process code, `variants` is an array of names that includes `'correct'`; the others are
faults. A harness reports its own variants (section 4). Case names must stay distinct after
replay-file naming (`name.replace(/[^\w.-]+/g, '-')`); two that collide are a setup error.
`rng` is a seeded generator with `int(lo, hi)` (inclusive), `pick(list)` and `next()` (0 to 1).
Use it for random cases, and make `random` of them (`--random N`, default 64), so that a seed
reproduces them. Functions may be `async`.
`cwd` in a command is relative to the contract folder (default: the contract folder).
`timeoutSeconds` is per request (default 60).

The runner also exports helpers for tests and custom tools: `differences`, `drive`,
`reduceFailure`, `makeRng`, `same`, `RAISED`, `MISSING`. Contracts do not need to import
them.

## 3. Observations and the `<raised>` row

An observation is `{rowKey: {field: value, ...}, ...}`. A side returns one observation
before the first event and one after each event: a trace of n events gives n + 1.

- Row keys are stable strings, for example `"20261206/78878322/1"`.
- Values must be JSON. Large integers above 2^53 lose precision in JSON; use strings.
- Missing rows and missing fields are differences. Values compare by JSON structure, so
  `1` and `1.0` from a Python harness are equal.

A row or field absent on one side prints as `<missing>`. The output lists every field of the
row that differs at that step; reduction (section 6) keys on the first one.

When applying an event raises, the code side adds `{"<raised>": {"exception": "<TypeName>"}}`
to that step's observation and goes on with the next event, so a non-atomic failure stays
visible. If observing raises, the code side fills the remaining steps with
`{"<raised>": {"exception": "<TypeName>", "during": "observe"}}`. The runner does this for
`code.make()`; a harness does it itself (the templates do). Only the type name is compared.
If the contract includes rejection, the bridge emits the same `<raised>` row at that step,
and the other rows show the state that the application must keep.

## 4. Driving the code under test

### JavaScript or TypeScript: in-process `make()`

```js
import {Board} from '../../src/board.js';
import {FAULTS} from './faults.mjs';   // added by init --keep
const VARIANTS = {correct: Board, ...FAULTS};
export const code = {
  variants: Object.keys(VARIANTS),
  make(variant) {
    const board = new VARIANTS[variant](config);
    return {apply: feed => board.apply(feed), observe: () => board.rows()};
  },
};
```

The runner copies each observation, so returning internal state is safe. `make()` may be
async. The runner drives `make()` traces one at a time, in order, but the model side runs
at the same time as the code side: fake only what the code under test uses.

### TypeScript

Node 22.18 and later (and 23.6 and later) load a `.ts` file directly when it uses only
erasable syntax (no `enum`, `namespace` or parameter properties), so `--harness js` can
`import` the code under test with no build step. Path aliases from `tsconfig.json` (`@/...`)
do not resolve this way in value imports (type-only imports are erased and are fine). For
those, or for other syntax, use tsx or a loader, or a harness
(`['npx', 'tsx', 'harness.ts']`).

### Code that reads the clock or timers, or keeps module state

When the code calls `Date.now`, `setTimeout` or `fetch` itself and keeps state at module
level, with no parameter to inject them, drive it from `make()` like this:

- Put time in the events (`{"advance": 400}`, `{"respond": 429}`), and keep a virtual clock
  in the object that `make()` returns.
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

`contractcheck init --harness rust` adds a harness crate in `harness/`: `Cargo.toml` (with an empty
`[workspace]` table, so the repo's workspace does not claim it, and `serde_json`) and
`src/main.rs` with the protocol loop and a TODO where it drives the crate under test.
`code.command` points at `harness/target/release/harness`.

- Add the crate under test to `Cargo.toml` as a path dependency, and copy the repo's
  `Cargo.lock` next to it so the same dependency versions resolve (with `--offline` too).
- If the crate is binary-only, prefer driving its command or protocol when that reaches
  the rule. Otherwise a harness crate can include existing modules with `#[path = "…"] mod …;`
  instead of copying code or adding a library target. Match the application's dependency
  features. If you compile those modules with test-only hooks, record what differs from a
  production build and which entry point the check actually drives.
- Build before `check` (`cargo build --release --manifest-path harness/Cargo.toml`) and
  rebuild after changing either the harness or the code under test. The runner launches
  the configured binary; it does not rebuild it.
- The template's `.gitignore` covers `harness/target/`.

Go and others work the same way: a small program in the contract folder that imports the code
under test and speaks the JSON-lines protocol below.

### Any other language: a harness process

The harness reads one JSON line per request on stdin and writes one JSON line per reply on
stdout:

```
request: {"variants": true}
reply:   {"ok": ["correct", ...]}
request: {"variant": "correct", "traces": [[event, ...], ...]}
reply:   {"ok": [[observation, ...], ...]}
```

Either reply may be `{"error": "message"}` instead. The runner asks for the variants once, right
after it starts the harness; the list must include `"correct"`, and the others are faults.

For each trace it builds a fresh instance, records the observation before the first event
and after each event, and adds `<raised>` rows as in section 3. Debug output must go to
stderr: any other stdout line is a protocol error (exit 2). Faults are variants that the
harness implements and reports (for example subclasses in `faults.py`).

`examples/transit/contracts/mbta_boarding/harness.py` is a complete harness (about 50 lines,
standard library only). Wire it up in `contract.mjs`:

```js
export const code = {
  command: ['python3', 'harness.py'],   // the example app is not installed, so PYTHONPATH points at it
  env: {PYTHONPATH: fileURLToPath(new URL('../../app/', import.meta.url))},
};
```

Use the command the project already uses to run code, so the harness sees the project's
dependencies: `uv run --python 3.12 python harness.py`, `../../.venv/bin/python harness.py`,
`go run ./harness`, or a built Rust binary (see above). The runner adds nothing to that
environment except `env`.

Decode the harness event and load its fixtures outside the exception handler for the
application call, even when setup depends on the first event. Return `{"error": "..."}` if
setup fails. For an import check, a missing fixture CSV is a harness error. A deliberately
malformed CSV inside a valid event must reach the real importer: its refusal is application
behavior. Don’t reject that payload in the harness. If refusal must leave records unchanged,
read the records afterward.

### Code inside a framework

Most setup failures in application frameworks come from the harness, not the code under test.
Settle these before the first case:

- **Run it the way the project runs its tests.** Copy the test command from the project's
  Makefile, CI config or test-runner config. Use the same working directory (often the
  package or service folder, not the repository root), the same settings or config module,
  and the test database or in-memory store that the test suite uses. Send one request to the
  harness by hand before `check`.
- **Build fixtures the way the tests do.** Use the project's test factories or builders
  instead of guessing field names. Read the schema for required fields and constraints
  (not-null, unique, check constraints, foreign keys). Generate only events that satisfy
  them: an event that breaks a constraint is a bug in the case generator, not application
  behavior.
- **Keep fixtures subsequence-safe.** Reduction deletes events, so no event may rely on an
  earlier event to create a record that must exist. Create required parent records in
  per-trace setup, not in events.
- **Stub only what the claim does not cover.** Save hooks, signals and callbacks often call
  services unrelated to the claim (hashing, uploads, notifications, remote clients). Stub
  each at its outermost call and list it under "Not covered". Keep the hook, signal or
  filter that the claim is about real. Spy downstream of it (the publish call, the queued
  message, the outbound request), never on the filter itself.
- **Isolate each step's transaction.** After a database error aborts a transaction, every
  later query in it fails with a different, misleading error. Run each application call in
  its own savepoint or atomic block, so a rejected step becomes a `<raised>` row and the
  next `observe()` reads clean state.
- **Expect startup noise on stderr.** The runner hides harness stderr and prints its last
  40 lines with a setup error. Set `CONTRACTCHECK_VERBOSE=1` to stream all of it.

### Observe the claimed effect

For “retrying an import creates no duplicates,” two successful replies don’t establish the
claim. Submit the retry and read back the stored record IDs; a harness counter only tells you
how many requests it sent. Choose observations to match the claim: a count can establish
quantity, but not which record was replaced. Likewise, if a feature both lists available actions
and accepts submissions, check those entry points separately when the claim covers both.
Filtering submissions through the list would hide a faulty acceptance.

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

## 5. The model side

Usually an in-process function:

```js
import {evaluate} from './model/bridge.mjs';
export function model(traces) { return evaluate({schedule, anchors: ANCHORS}, traces); }
```

The templates import the bridge lazily (`await import('./model/bridge.mjs')`) so that `list`
works before `model.mjs` exists. The bridge loads the compiled model with

```js
const {default: model} = await import(process.env.CONTRACTCHECK_MODEL ?? './model.mjs');
```

`check --mutant` sets `CONTRACTCHECK_MODEL` to a mutated copy, and refuses to run (exit 2) if
`model/bridge.mjs` does not mention it. A `{command: [...]}` model uses the same protocol as a
harness, with requests `{"traces": [...]}` only. Any model side that is not the compiled Bend
model is a stand-in: never report it as Bend-checked.

The bridge must not take values that the application computed. Fixed inputs (a schedule, a
config, epoch origins) come from fixtures or the specification.

## 6. Reduction

When a trace fails, the runner:
1. drops all events after the step of the first difference;
2. tries to delete one event at a time, then to replace one event with each
   `shrink(event)` result;
3. keeps a change only if the same row, field, model value and code value still differ;
4. repeats until nothing changes, or until 2,000 comparisons.

Reduction can produce any subsequence of a case's events, and events from `shrink()`. The
harness, `make()` and the bridge must accept those: treat an event that no longer makes sense
(a reply to a deleted thread, say) the same way on both sides, or skip it on both, rather
than returning an error. An error turns reduction into exit 2.

Because values are kept fixed, reduction does not search for a "smaller" wrong value. The
result is a short input that shows exactly the first difference. That need not be the best
case to explain the consequence. Two policies for spending expiring credit might produce the same
invoice today but a different charge after the credit expires. Keep that two-invoice case
when asking which policy to adopt; the reduced replay answers where the readings first diverge.

## 7. Replay files

```json
{
  "contract": "mbta-boarding-status-v1",
  "case": "withdrawn",
  "variant": "sticky",
  "seed": 19,
  "random": 64,
  "events": [ ... ],
  "difference": {"step": 2, "key": "20261206/78878322/1", "field": "status",
                 "model": "listed", "code": "cancelled"}
}
```

`replay` runs the current code and the current model again on `events`. It does not trust the
stored values or freeze the fixture. A pass on `--variant correct` establishes agreement
*today*. Before using the replay as a regression test, check that its triggering condition
still exists. For example, a deduplication replay no longer tests deduplication if its
fixture no longer contains duplicates. Keep the relevant fixture with the events or encode
the condition in the trace. When practical, run the same input and fixture against the old
behavior or a deliberate fault and confirm it fails for the original reason. If the triggering
condition is gone, label the replay as historical evidence, not regression coverage.

## 8. Commands and exit codes

Run `contractcheck help` for the full list. Paths are relative to the current folder. Each
command accepts only the options and arguments listed for it (only `replay` takes one, `FILE`);
anything else is an error (exit 2). The model files have fixed names: `model/Model.bend`,
`model/model.mjs`, `model/LAWS.bend` and `model/PROOF.bend`.

| Command | Purpose |
|---|---|
| `check --contract DIR [--variant V] [--case NAME]... [--seed S] [--random N] [--outdir DIR]` | Compare all (or named) cases. Failures with the same field and values count as one difference; up to 10 are reduced (the first case of each) and printed with how many traces show them, and each replay is written to `--outdir` as `<case>.json`. Writes nothing on PASS. |
| `check --contract DIR --mutant OLD NEW [--mutant OLD NEW]... [--case NAME]... [--seed S] [--random N]` | First compile the unmodified source and check it on the selected cases, seed and random count. A disagreement stops scoring (exit 1); use `--case` for an agreeing subset or triage the baseline. Then compile each replacement independently and check the same selection through `CONTRACTCHECK_MODEL` (section 5). `OLD` must occur exactly once, otherwise exit 2. The real `model.mjs` is not touched. `CAUGHT` means the cases can tell the change apart; `MISSED` means they cannot; `INVALID` means it does not compile, often a variable now used twice without `+`. Each prints `CAUGHT mutant "OLD" -> "NEW"` (or `MISSED`, `INVALID`); a `CAUGHT` one is followed by the check's output, in which "model" is the mutated model. Not with `--variant` or `--outdir`. To make OLD unique, include a neighboring line: `$'case Nil{}:\n      WoAgent{}'` in zsh or bash. |
| `inspect --contract DIR --case NAME [--variant V] [--seed S] [--random N]` | Run one named case without reduction or replay files. Prints one JSON object with `contract`, `case`, `variant` and `steps`. Each step has its index (`step`) and both full observations (`model`, `code`); step 0 is the initial state, subsequent steps also include the raw `event`. Exits 0 on agreement, 1 on disagreement, 2 on error. |
| `replay --contract DIR FILE [--variant V] [--all-rows]` | Rerun a saved input. Use `--all-rows` to see every differing row at the first divergent step. |
| `faults --contract DIR [--outdir DIR] [--seed S] [--random N]` | Check `correct`, then every fault: each must be caught, and each replay must pass on `correct`. Writes one replay per fault to `--outdir` (default: a new temporary folder). |
| `list --contract DIR [--seed S] [--random N]` | Show both sides and the cases. For in-process code it lists `code.variants`; for a harness it shows the command and starts no process. |
| `compile --contract DIR` | Compile `model/Model.bend` to `model/model.mjs` with Bend's checker. No kernel needed. Exit 2 if it does not check. |
| `verify-model --contract DIR [--mutant OLD NEW]...` | Kernel verdict on `PROOF.bend`, a static review (open claims, holes, an empty `LAWS.bend`), a check that `model.mjs` matches a fresh compile of `Model.bend` (FAIL if it differs or is missing: run `compile`), and law mutants: `CAUGHT` means a law notices the change, `MISSED` that none does, `INVALID` that the mutant does not check. A `Model.bend` that does not compile is exit 2. Needs Bend (`BEND` overrides the binary). Never writes `model.mjs`. |
| `init --repo PATH --name NAME --harness python\|js\|rust\|command [--title T] [--contracts-dir DIR] [--prove] [--keep]` | Create a sketch contract folder. `--prove` adds `LAWS.bend` and `PROOF.bend`. `--keep` adds the harness's faults file and `replays/open/`, and copies the runner to `<contracts-dir>/contractcheck.mjs`. `--harness` is required for a new folder and with `--keep`; on an existing folder, `--prove` and `--keep` add only their own files. `rust` and `command` get no faults file: faults are variants the harness implements. Needs the skill's `templates/`. |
| `doctor [--need run\|prove]` | Report which phases can run here. Only `--need prove` probes the kernel (about 35 s the first time, while Bend builds it). Exit 0 if the need (default `run`) is met, otherwise 2. |

Exit codes: **0** agreement; **1** behavioral difference, a fault that was not caught, a
fault replay that fails on `correct`, a failed kernel verdict or static review, a stale or missing
`model.mjs` in `verify-model`, or a `MISSED` mutant;
**2** setup, contract, protocol or tool error (including a contract with no cases or no
faults, case names that collide, a harness that dies or times out, an `INVALID` mutant, a
missing Bend, or an unmet `doctor --need`). An `INVALID` mutant gives 2 even when another is
`MISSED`. Any unexpected exception exits 2, never 1.
