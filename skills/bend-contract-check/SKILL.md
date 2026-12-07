---
name: bend-contract-check
description: Sketch a quick check of one behavior in an existing codebase (a function, component, submodule, feature or program) against a small independent Bend model. The runner drives the real code and the compiled model through the same events, compares them after every event on many traces, and reduces each disagreement to a short JSON replay. Proving the model's laws with the BendTT kernel and keeping the check in CI are optional later steps. The code under test can be in any language and is not changed. Use when the user wants to check a rule, state machine, ordering, precedence, time or boundary logic, or a reported bug against an independent model; asks for model checking, differential testing or formal verification of specific logic; or mentions Bend, BendTT or contractcheck. Not for ordinary unit tests or general code review.
metadata:
  version: "0.11.0"
  bend-version: "2.0.40"
  lean-version: "4.34.0"
disable-model-invocation: true
---

# Bend contract check

A sketchpad for checking one behavior of existing code against an independent model. Write
what the behavior should be as a small Bend model. The runner drives the real code and the
compiled model through the same events, compares them after every event, and shrinks each
disagreement to a short JSON replay. The codebase is not changed or ported.

Three steps, each useful on its own:

1. **Sketch** (the default): claim, model, cases, `check`. Needs Node and Bend.
2. **Prove** (optional): laws about the model, checked by the BendTT kernel.
3. **Keep** (optional): deliberate faults, a fuller `CONTRACT.md`, the runner in the repo, CI.

Do the Sketch and report. Then offer Prove or Keep if the result calls for it (a subtle rule
that others will rely on, a check worth running on every change), but do them only when the
user wants them.

`<skill>` below means the folder that holds this file. The runner is one file,
`<skill>/scripts/contractcheck.mjs` (Node 18+ or Bun, no packages). `contractcheck` below is
shorthand, not an installed command: it stands for `node <skill>/scripts/contractcheck.mjs`, or
`node contracts/contractcheck.mjs` once Keep has copied the runner into the repo. Type the full
command each time; a shell alias does not last from one command to the next. Run examples
that use `contracts/` paths from the repository root. Commands that the runner prints are
already complete.

## Say what the result is

Every report keeps these apart, so a reader can see what is proof and what is not:

- **Checked by execution:** the real code and the model agree after every event of the cases
  that ran. Strong evidence, not proof.
- **Proven:** the laws in `LAWS.bend` hold for the model (kernel verdict). Only after Prove.
- **Not covered:** the bridge's encoding choices, the harness, and inputs no case produces.

## Setup

Run `contractcheck doctor`. It reports which steps can run here. The Sketch needs Node 18+ (or Bun),
Bend 2.0.40, and the application's own runtime when the code is not JavaScript. Prove also
needs the BendTT kernel, which Bend builds once with Lean v4.34.0; `doctor --need prove`
checks it.

Every command finds Bend on `PATH` or in the local install (`~/.bend/bin/bend`, or
`$BEND_HOME/bin/bend`). Set `BEND` only to use a different binary. If Bend or the kernel
is missing, point to `references/install.md` (local install, telemetry off). Without Bend
you can run an already compiled check, but you cannot compile a new model. Do not hand-write
`model.mjs`. A hand-written JavaScript reference is a plain differential test: offer it only
by that name.

If a command fails in a way that looks like a tool problem, run the self-test:
`node --test <skill>/tests/contractcheck.test.mjs` (about 10 s; it also runs the complete
transit example in `<skill>/examples/transit/`, so it needs `python3`).

## Sketch

The Sketch has four gates. Do not start the work after a gate until it passes:

1. The claim in `CONTRACT.md` names its sources and lists its open questions (step 2).
2. The first transition of the model compiles (step 3).
3. One named case reaches the real entry point, and `inspect` shows rows that would expose a
   wrong outcome (step 5).
4. The unmodified model agrees on the control cases before you run any mutant (step 6).

After any change to the harness, the bridge or the code under test, pass gate 3 again.

### 1. Pick the behavior

Pick one behavior that a user or caller can see, with an entry point that a harness can drive.
The code can be a function, a class, a submodule, a feature that spans modules, or a program
run as a command. Model one observable behavior of it, not all of it. If the user named only an
area ("the billing code"), propose one to three candidates with a one-sentence claim each and
let them choose. `references/slices.md` has examples and how to find the entry point.

### 2. Scaffold and write the claim

```sh
contractcheck init --repo <repo> --name <snake_name> --harness python|js|rust|command
```

`init` creates `<repo>/contracts/<name>/` with `CONTRACT.md`, `contract.mjs`, `cases.mjs` and
`model/`, plus a harness for the language of the code under test (`js` drives it in-process with
`code.make()`; `command` is any other language). It never touches application code or existing files.
A sketch is throwaway until the user asks for Keep. For a throwaway sketch, pass
`--contracts-dir` a git-ignored folder, use that folder in place of `contracts/` below, and
list it in the report so the user can delete it.

Write the claim in `CONTRACT.md`: a few sentences on what should happen. For the user's own
code, they decide what is right. If the rule belongs to someone else and is unclear, ask
before you model: a model of the wrong rule proves nothing.

Bound the claim with sources outside the decision logic: the ticket, bug report or pull
request description that motivated the check, and the production caller that reaches the
entry point. The caller shows which inputs and call paths actually occur, and which
observable the user depends on. Record the sources and the commit you check
(`git rev-parse --short HEAD`) in `CONTRACT.md`. Mark a rule that the sources leave open as
an assumption, not a fact. After switching branches or pulling, run `check` again before
you cite its result.

### 3. Write the model and compile it

Read `references/bend-modeling.md` §2, §3 and §6 to §8 (§4 and §5 are for Prove) and the
checked example `examples/transit/contracts/mbta_boarding/model/Model.bend`.

- A model copied from the code repeats its mistakes. Take input and output shapes from public
  signatures and exports only (grep the `pub`, `export` or `def` lines, with a few lines of
  context for struct fields: `rg -A8 'pub struct|pub enum'`). List the claim's open
  questions in `CONTRACT.md` before you read the decision logic, and record there whether you
  read the implementation before modeling.
- Make the state a pure function of the event history (a fold), so the bridge can ask the
  model about any prefix.
- Keep it small: Nat, Bool, lists and your own `is Data` types. Encode text IDs as Nat in the
  bridge. Prefix your own type names: Base already uses `Event`, `Wait`, `Some` and more.
- Values that the application computes never enter the model. Fixed inputs (a config, a
  timetable, an epoch origin) come from fixtures or the claim.

Compile the first transition before writing the rest of the model (gate 2).
`references/bend-modeling.md` §3 starts with a complete, compilable fold. Compile again
after changing the source; `check` runs the compiled file. Two compile errors come up
first, in models and in mutants alike:

- "consumed more than once": a parameter, pattern variable or `let` name is used twice.
  Mark it `+` (`+src: Src`, `case Con{+h, t}:`, `+x = f(a)`).
- "an annotated term (cannot infer)": a `let` binds a bare constructor. Give it a type:
  `+ok : Bool = True{}`.

```sh
contractcheck compile --contract contracts/<name>    # model/Model.bend -> model/model.mjs; no kernel needed
```

### 4. Write the bridge and drive the real code

- `model/bridge.mjs` is transport only: it copies raw event fields into model data and asks
  the model about each observable row. List each encoding choice it makes under "Not covered"
  in `CONTRACT.md`. Keep the template's line that loads the model through
  `CONTRACTCHECK_MODEL`: model mutants (step 6) rely on it.
- Drive the smallest real entry point that exercises the claim. What would the caller notice
  if it were wrong? Read that effect from the application, not from a harness counter of
  requests sent. Keep fixture setup and harness event decoding outside the operation under
  test: their failures are setup errors, not application rejections. The harness drives and
  observes; it does not decide the expected answer. See `references/adapter-api.md` §4 for
  examples and language-specific recipes. For code inside a framework or an ORM, follow
  §4 "Code inside a framework" before you write the first case.
- Both must accept any subsequence of a case: reducing a failure deletes events.
- The `python` and `rust` templates ship a `.gitignore` for their build output.

### 5. Write the cases

Write `cases()` in `cases.mjs`. Cases are lists of JSON events, whatever the application's
language. Start with one named, known-valid case that reaches the real entry point and
produces a meaningful row. Inspect it before you write any generated cases (gate 3):

```sh
contractcheck inspect --contract contracts/<name> --case <name-of-case>
```

Read the input and both observations at the step that matters. Did the request reach the real
operation, and would these rows distinguish a wrong outcome? If they disagree, use `check`
with the same `--case` and an `--outdir` to save the reduced replay for step 6. Then add
incidents, boundaries and seeded random sequences from `rng`. When order matters, try
representative pairs in both orders. The runner compares every prefix, so a wrong answer in the middle fails too.

### 6. Check and triage

```sh
cd <repo>
contractcheck check --contract contracts/<name> --outdir contracts/<name>/replays/open
```

Exit 0 = agreement, 1 = a behavioral difference, 2 = a setup, contract or tool error. On a
setup error the runner prints the harness's last stderr lines; it hides them otherwise
(`CONTRACTCHECK_VERBOSE=1` streams them all). `check`
runs every case and reports each distinct difference once (same field and values; up to 10),
with how many traces show it. It reduces the first case of each and writes its replay to
`--outdir` as `<case>.json` (rename one after the bug to keep it). `model` is the Bend
model's answer, `code` the application's, and `<missing>` means that side has no such row or
field.

Before you trust a PASS, make sure the check can fail. Change one rule in a copy of the model
and run the check against it (Bend only, no kernel; the real `model.mjs` is not touched):

```sh
contractcheck check --contract contracts/<name> --mutant "Nat.is_gt(t, s)" "Nat.is_ge(t, s)"
```

The unmodified model must agree on the same cases first. If it doesn't, triage the failure
or select agreeing controls with `--case`; report which cases you used. Each `--mutant`
is a separate edit. Aim one at each claimed rule. `CAUGHT` means the observations distinguish
it; `MISSED` means they don't. Look for a missing case or row, but if the edit is equivalent
on the claimed domain, choose a different edit rather than adding redundant cases.
`references/adapter-api.md` §8 covers unique replacement text and `INVALID` edits.

For each failure, open the replay and decide which side is wrong, with evidence:

- **The application:** the claim supports the model. Report it with the replay. Do not fix
  application code unless the user asked.
- **The model or the claim:** fix the model when a more specific written source supports the
  code's reading (not because the code is the code). Cite that source, keep the replay,
  record it under "Open questions" if the owner should confirm, and say so in the report.
- **Unclear:** if plausible readings differ, show what each would mean for the caller and
  ask the owner. Record any provisional reading as an assumption, not a defect. If the owner
  chooses a policy the specification leaves open, record it as their decision.
- **The harness or bridge:** fix it and say so.
- **Input outside the claim:** narrow the case generator and add the input to "Out of scope".

Never change the model only to make a check pass: that turns a found bug into a hidden one. A
`<raised>` row means the application raised an exception at that step
(`references/adapter-api.md` section 3).

### 7. Report

Lead a failure report with what went wrong for the caller, the replay that shows it, and
what you recommend. Group symptoms by cause when the evidence supports it; the runner counts
distinct differences, not bugs. `replay --all-rows` shows all differing rows at the first
mismatch. If the caller feels the consequence only later, keep the longer named case as well
as the reduced replay. A replay is historical evidence until you confirm its current inputs
and fixture still exercise the original fault (see `references/adapter-api.md` §7).
A recommendation is not permission to edit.

```markdown
## Contract check: <title>
Verdict: PASS | FAIL (application) | FAIL (model or claim) | BLOCKED (<what is missing>)
Claim: <one sentence>

- On failure: <caller-visible consequence>; <replay path and model/code difference>;
  <cause, if established>; <recommended action and supporting evidence>.
- Checked by execution: <the PASS or FAIL line, verbatim>.
- Coverage: <requested rule> → <named case and entry point> → <mutants caught/run, or why
  none>. Mark omitted rules **not checked**. Keep separate smoke checks out of differential
  totals. Put the literal mutant edits in `CONTRACT.md`, not in the report.
- Open questions: none | <question, the reading picked, replay>.
- Not covered: <bridge choices>; out of scope: <items>.
- Proven: nothing (Sketch) | <n> laws; law mutants: <old> -> <new>: CAUGHT | MISSED (Prove).
- Next: <decision or fix needing approval, Prove or Keep if useful, or nothing>.
- Files added: <contract folder>. Application files changed: none.
```

## Prove (optional)

For a rule that is subtle or that others will rely on: write laws about the model and check them
with the BendTT kernel (`contractcheck init ... --prove`, then
`contractcheck verify-model --contract ...`). Needs the kernel (`contractcheck doctor --need prove`
says `can prove laws (verify-model): yes`). Steps: `references/prove-and-keep.md`.

## Keep (optional)

When the sketch should stay as a regression check: deliberate faults, replays as regression
tests, and the runner in the repo for CI (`contractcheck init ... --harness <harness> --keep`).
Steps: `references/prove-and-keep.md`.

## Reference files

- `references/slices.md`: picking a behavior, finding the entry point, choosing rows. Step 1.
- `references/bend-modeling.md`: the Bend subset for models; laws and proofs for Prove; the JS
  boundary. Step 3 and Prove.
- `references/prove-and-keep.md`: the Prove and Keep steps.
- `references/adapter-api.md`: `contract.mjs` exports, the harness protocol, replay files,
  commands and exit codes. Steps 4 to 6 and Keep.
- `references/install.md`: installing Bend and the kernel locally, with telemetry off. When
  `contractcheck doctor` reports something missing.
- `examples/transit/`: a complete example that went through all three steps: a Python app in
  `app/`, and everything for the check in `contracts/mbta_boarding/`.
