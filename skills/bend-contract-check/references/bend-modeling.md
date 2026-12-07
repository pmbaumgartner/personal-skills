# Bend for contract models

Read sections 1 to 3 and 6 to 8 in step 3 (the model), and 4 and 5 for Prove. It covers only the
part of Bend that a contract model needs. `contractcheck` below is shorthand, not an installed
command: it stands for `node <skill>/scripts/contractcheck.mjs`, or
`node contracts/contractcheck.mjs` once Keep has copied the runner into the repo. Type the full
command each time; a shell alias does not last from one command to the next.

Sources, marked in the text:
- **[guide]**: the Bend 2.0.40 guide (`bend guide` prints it; also
  https://github.com/bendlang/bend/blob/v2.0.40/guide/GUIDE.md).
- **[checked]**: `examples/transit/contracts/mbta_boarding/model/`, which Bend 2.0.40 and the
  BendTT kernel accepted (14 laws). Copy syntax from there first.
- **[compiled]**: observed in the generated `model.mjs`.
- **[tested]**: tried with Bend 2.0.40 on small files while writing this file.

If your Bend version differs, run `bend guide` and trust it over this file.

## Contents
1. Toolchain
2. Language subset
3. Model patterns
4. Laws
5. Proofs
6. The JS boundary and the bridge
7. Encoding choices
8. Known limits and open points

## 1. Toolchain

- Install Bend, and build the kernel once with Lean v4.34.0, as in `install.md`.
  `contractcheck doctor` reports what can run.
- `bend file.bend --check-only` checks the file and its imports with Bend's own checker and
  runs nothing. It needs no Lean, so use it on `PROOF.bend` while you write proofs; it does
  not replace the kernel verdict.
- `bend version` prints the version (there is no `--version`).
- `bend PROOF.bend --verdict` checks, then rechecks with the BendTT kernel. It prints
  `ALL PROOFS CHECK` only if every def outside Base is a valid proof with no `@unsafe` or
  foreign code [guide].
- `bend Model.bend -o model.mjs` writes an ES module of the non-IO defs [guide].
- `contractcheck compile --contract DIR` runs `-o` on `model/Model.bend` for the Sketch; it
  needs no kernel.
- `contractcheck verify-model --contract DIR` (in `contractcheck.mjs`) wraps these three for
  Prove. It also rejects open claims, holes and an empty `LAWS.bend`, and it runs law mutants
  (`--mutant`).

## 2. Language subset

- Data types [guide][checked]: `type Status is Data:` then one constructor per line, such as
  `Listed{}` or `Trip{trip: Nat, day: Nat, cancelled: Bool, skips: List<&2, Nat>}`.
  `is Data` makes values copyable.
- Names [tested]: types and constructors share one namespace with Base, so `type Event`,
  `Wait{}` or `Some{}` fail with "duplicate declaration". Base already uses Empty, Unit, Bool,
  Cmp (LT, EQ, GT), Nat (Zero, Succ), Maybe (None, Some), Result (Fail, Done), Poll (Ready,
  Wait), List (Nil, Con), String, Char, Array, Map, Image, Tool, Event (Key, Text, Press, Move,
  Leave, Lost, Look, Scroll, Focus, Close), App and a few more: `bend base --types` lists them.
  `Kind` is a keyword. A short prefix for your own names avoids all of this.
- Defs [guide][checked]: `def name(a: Nat, b: Bool) -> Status:` with an indented body. A def
  with no parameters works, `def gap() -> Nat:` called as `gap()` [tested].
- Defs are checked in file order [tested]: define a helper above its first caller. Otherwise
  the call fails with "a def whose body is implemented before the def is used (defs are
  checked in file order, ...)".
- Quantity markers on parameters [guide]: a bare name is affine (use it at most once), `+`
  makes it reusable (the type must be `Data`), `-` erases it. If a def uses a parameter twice,
  mark it `+`, as `accept(+old: Frame, +incoming: Frame)` does [checked].
- Pattern-bound variables are affine too [guide][tested]: `case Con{+h, t}:` makes `h`
  reusable; a bare `h` used twice fails with "consumed more than once".
- So are `let` names [tested]: `x = f(a)` used twice fails the same way; write `+x = f(a)`.
  This works inside a `case` branch too. A `let` of a bare constructor needs its type:
  `+s = St{0n, n}` fails with "an annotated term (cannot infer)"; write `+s : St = St{0n, n}`.
- `match` works on parameters or pattern-bound variables, not on computed values or local
  binders: `y = f(x)` then `match y:` fails, and a `let` may not come before a `match` on a
  parameter [guide][tested]. To branch on a computed value, pass it to a small def that
  matches on its parameter (`choose`, `select_status` in the example) [checked].
- Match parameters in declaration order [guide][tested]. Inside a `case` of `match b:`, a
  `match th:` on a parameter declared before `b` fails with "'th' can't be matched in this
  position (it is matched after a local statement or after a match on a later binder, ...)".
  Reorder the parameters so the one matched first comes first.
- Several scrutinees [checked]: `match cancelled skipped:` with `case True{} _:`,
  `case False{} True{}:`, `case False{} False{}:`.
- Catch-all [tested]: `case _:` after specific cases takes the rest. With several scrutinees,
  write one `_` per scrutinee; a lone `_` fails with "expected : 2 patterns (one per
  scrutinee)". `case done:` instead of `_` binds the value.
  ```
  match mode late:
    case Going{} True{}:
      2n
    case Ended{} _:
      3n
    case _ _:
      0n
  ```
- Nat [guide][checked]: literals `0n`, `3600n`; successor pattern `case 1n+p:`. Literals go
  up to `4294967295n` [guide]. Base has [tested]: `Nat.add`, `Nat.sub` (stops at 0),
  `Nat.mul`, `Nat.div` and `Nat.mod` (rounding down), `Nat.divmod`, `Nat.pow`, `Nat.min`,
  `Nat.max`, `Nat.cmp`, and `Nat.is_lt`, `is_le`, `is_eq`, `is_ne`, `is_gt`, `is_ge`;
  `Bool.and`, `Bool.or`, `Bool.not`. `bend base Nat` prints them with their definitions.
- Lists [guide][checked]: `List<&2, T>` is the reusable form. Constructors `Con{head, tail}`
  and `Nil{}`; literal `[]`.
- Maybe [tested]: write `Maybe<&2, Nat>` in a signature (reusable, like a list). Build with
  `Some{x}` and `None{}`; match with `case Some{v}:` and `case None{}:`, also nested,
  `case Some{Row{id, v}}:`. `Maybe.default(&2, Nat, m, 0n)` unwraps with a default. In JS they
  are `{$: "Some", value: 5}` and `{$: "None"}`. A two-constructor type of your own
  (`No{}`, `At{v: Nat}`) works the same, needs no type arguments, and names the cases.
- Termination is required, and mutual recursion is not allowed (§3 "Loops" shows the
  workaround). A recursive call must shrink an argument through pattern matching, and the
  check reads arguments left to right, so put the parameter that shrinks first [guide].
  Otherwise it fails with "a call smaller than run(t, 1n+f) (arguments are read left to right:
  each passed unchanged until one shrinks)" [tested]. Recurse on the list or Nat you matched.
- `@unsafe` lifts the termination check, but dependent defs leave the proof guarantee
  [guide]. Do not use it in a contract model; `contractcheck verify-model` warns if it sees it.
- Comments start with `#` [checked].

## 3. Model patterns

Start by compiling one transition. For example, this model keeps the highest revision seen
so far [tested]. The list parameter shrinks on each call. The comparison is computed, so
pass it to a helper that matches a parameter rather than writing `match Nat.is_gt(...):`.

```bend
import Base

def choose_rev(take: Bool, next: Nat, current: Nat) -> Nat:
  match take:
    case True{}: next
    case False{}: current

def latest_rev(revs: List<&2, Nat>, +current: Nat) -> Nat:
  match revs:
    case Nil{}: current
    case Con{+rev, rest}:
      latest_rev(rest, choose_rev(Nat.is_gt(rev, current), rev, current))
```

Other patterns from `Model.bend` [checked], except where marked [tested]:

- **State as a fold over history.** `latest(history, current)` walks a `List<&2, Frame>` and
  keeps the accepted frame. The bridge passes the prefix of events for each step, so the model
  never needs mutable state.
- **One question per exported def.** `departure(history, trip, day, seq) -> Status` answers
  for one observable row. The bridge calls it once per row and step.
- **Decision by a named helper.** `newer(t, s)` holds the freshness rule; `classify` holds the
  precedence rule. Small named defs make laws short and mutants easy to aim.
- **Keyed lookup.** `lookup(rows, trip, day, seq)` compares keys with `Nat.is_eq` and
  `Bool.and`, and returns the default (`Listed{}`) when no row matches. The default is a claim:
  write a law for it (`empty_snapshot_restores_timetable`).
- **Records** [tested]. There is no field access syntax. Read fields with a destructuring
  `let`, `St{now, gap, hits} = s` (`+now` to use one twice). The right side must be a
  parameter or a pattern-bound variable: `St{now, gap} = step(s)` fails with "a match cannot
  scrutinize a computed value: give it its own def", so pass the call to a small def that
  destructures its parameter, `now_of(step(s))`. Build the new value by position,
  `St{Nat.add(now, gap), 0n, hits}`. Named fields in a constructor call do not parse
  ("expected : a term").
- **Loops with no list to walk** [guide][tested]. Count down a Nat fuel argument, first in
  the parameter list. To stop early, put a Bool second and match both; `case _ False{}:` ends
  the loop:
  ```
  def advance(fuel: Nat, more: Bool, +s: St) -> St:
    match fuel more:
      case _ False{}:
        s
      case 0n True{}:
        out_of_fuel(s)            # make running out visible in a row
      case 1n+f True{}:
        +n = step(s)
        advance(f, busy(n), n)
  ```
  Start it with `advance(fuel, busy(s), s)`. Give enough fuel for the longest case (for
  example, the number of events times the most steps one event can cause).
  Where two loops would call each other, write one def with a selector argument that says
  which one runs: `walk(n: Nat, odd: Bool)` with `case 1n+p True{}: walk(p, False{})` and
  `case 1n+p False{}: walk(p, True{})`.
- **Text and parsing** [tested]. The bridge passes text as a `List<&2, Nat>` of Unicode code
  points, `list([...text].map(c => c.codePointAt(0)))`. The model classifies characters with
  small defs (`Nat.is_eq`, or a range with `Nat.is_ge` and `Nat.is_le`) and runs an automaton:
  a state type, a step def that matches the state, and one recursive def over the list. This
  one answers whether text starts with `@ai:` and then whitespace:
  ```
  type AiScan is Data:
    AiAt{}
    AiA{}
    AiI{}
    AiColon{}
    AiGap{}
    AiHit{}
    AiMiss{}

  def is_space(+c: Nat) -> Bool:              # space, or tab to carriage return
    Bool.or(Nat.is_eq(c, 32n), Bool.and(Nat.is_ge(c, 9n), Nat.is_le(c, 13n)))

  def ai_if(ok: Bool, next: AiScan) -> AiScan:
    match ok:
      case True{}:
        next
      case False{}:
        AiMiss{}

  def ai_step(st: AiScan, +c: Nat) -> AiScan:
    match st:
      case AiAt{}:
        ai_if(Nat.is_eq(c, 64n), AiA{})       # @
      case AiA{}:
        ai_if(Nat.is_eq(c, 97n), AiI{})       # a
      case AiI{}:
        ai_if(Nat.is_eq(c, 105n), AiColon{})  # i
      case AiColon{}:
        ai_if(Nat.is_eq(c, 58n), AiGap{})     # :
      case AiGap{}:
        ai_if(is_space(c), AiHit{})
      case done:
        done                                  # AiHit and AiMiss stay put

  def ai_scan(text: List<&2, Nat>, st: AiScan) -> AiScan:
    match text:
      case Nil{}:
        st
      case Con{c, rest}:
        ai_scan(rest, ai_step(st, c))

  def ai_hit(st: AiScan) -> Bool:
    match st:
      case AiHit{}:
        True{}
      case _:
        False{}

  def mentions_ai(text: List<&2, Nat>) -> Bool:
    ai_hit(ai_scan(text, AiAt{}))
  ```
- **Size.** A rule is often under 150 lines. A state machine with timers and a record of
  several fields can reach 300, mostly field plumbing; that alone does not mean the behavior
  should be split.
- **Arithmetic with fixed inputs.** `scheduled_epoch(anchor, h, m, s)` adds Nat values. The
  anchor is a fixed input from the adapter, not a value the application computed.

## 4. Laws

Form [guide][checked]:

```
law name:
  for x: Nat
  for +y: Nat                      # + if the law uses y more than once
  for hyp: {Nat.is_eq(x, y) == False{} : Bool}   # a hypothesis (conditional law)
  {f(x, y) == g(x) : ResultType}
```

Good laws for contracts:

- **Transition laws** that quantify over the whole previous state:
  `withdrawing_feed_entry_restores_listing` takes any `rows` and shows that a strictly newer
  empty snapshot makes every `(trip, day, seq)` listed.
- **Isolation laws** with a hypothesis: `unrelated_trip_or_service_day_has_no_effect`.
- **Tie and boundary laws**: `duplicate_timestamp_is_not_newer`,
  `any_same_timestamp_snapshot_is_ignored`.
- **Precedence laws**: `cancellation_precedes_stop_status`.

A law with no proof def is an open claim [guide]. `contractcheck verify-model` fails on open claims.

## 5. Proofs

One def per law, named `Laws.<law>` (after `import ./LAWS.bend as Laws`), with the law's
`for` names as parameters [checked]. Patterns:

- `{==}` when both sides compute to the same term [guide].
- Case split: `match skipped: case True{}: {==}  case False{}: {==}` [checked].
- Induction on Nat [checked]:
  ```
  def Laws.duplicate_timestamp_is_not_newer(t):
    match t:
      case 0n:
        {==}
      case 1n+p:
        Laws.duplicate_timestamp_is_not_newer(p)
  ```
- Rewrite with an equation, then compute [checked]. `_` marks the subterm to rewrite:
  ```
  %Equal.sym(Bool, B.newer(1n+t, t), True{}, Laws.later_timestamp_is_newer(t)) : {B.read_frame(B.choose(_, ...), ...) == B.Listed{} : B.Status}
  {==}
  ```
  With a hypothesis argument `fresh : {e == True{} : Bool}`, use
  `%Equal.sym(Bool, e, True{}, fresh)`.
- Holes [guide]: `?name` prints the goal at that point; `?TODO` leaves it open. Use them while
  you work. `contractcheck verify-model` rejects proofs that still contain holes.

Work order: write the law, try `{==}`, run `bend PROOF.bend`, read the goal, then split or
rewrite. If a law resists proof, check whether it is true. A false law is a finding.

## 6. The JS boundary and the bridge

- Constructors are plain objects: `{$: "Name", field: value}` [guide]. Read a result's
  constructor name with `.$` (the bridge uses `model.departure(...).$.toLowerCase()`)
  [checked].
- Nat values are JS numbers [guide]. Exported functions check Nat arguments: an integer from
  0 to 2^53 [compiled `nat_in`]. Some internal results are limited to 2^48−1 [compiled
  `nat_chk`]. Unix seconds fit; milliseconds may not, so prefer seconds.
- Bool values are JS booleans [compiled].
- Lists are `{$: "Con", head, tail}` / `{$: "Nil"}`; the bridge template has `list()` and
  `array()` for the way back. A call does not consume a list: the same list object can be
  passed to several calls [tested].
- A Bend `Array` argument (not a `List`) is a JS array updated in place; copy it first if you
  need it again [guide].
- IO defs are not exported [guide]. Keep the model pure.
- `bridge.mjs` is an ES module that `contract.mjs` imports; the model runs in the same Node
  process as the runner, with no extra process or protocol.
- The bridge must not decide anything the contract claims. It may parse, encode IDs, and
  select raw fields. List each unavoidable choice under "Not covered" in `CONTRACT.md`.

## 7. Encoding choices

- Text IDs → Nat through one bijection shared by events and queries, so an unknown ID gets a
  fresh number and never collides with a watched one [checked: the transit `bridge.mjs`].
- Dates → Nat in `YYYYMMDD` form; times → Nat seconds; enumerations → constructors.
- Avoid floating point in models. Use integer units (cents, seconds, basis points).
- When the application computes in floats, make the comparison exact instead of tolerant:
  generate inputs on a grid that floats represent exactly (multiples of 1/16 s, speeds such as
  1/2, 1, 2, 4), model in those integer units (ticks), and have the bridge convert the model's
  answer back (divide by the unit). Floats are exact for such values, so `same()` can compare
  them directly. List the grid under "Not covered": other values are not generated.
- Keep strings out of the model unless the decision depends on their content. Then pass
  Unicode code points as a `List<&2, Nat>` (§3 "Text and parsing") rather than a Bend
  `String`.

## 8. Known limits and open points

- Checked against Bend 2.0.40 and Lean 4.34.0: every [guide] point here matches `bend guide`;
  `contractcheck verify-model` on the example gives `ALL PROOFS CHECK` for its 14 laws, and
  `Model.bend` recompiles to the shipped `model.mjs` byte for byte. Law mutants on freshness,
  ties and the service-date key are CAUGHT; one on the hour length in `scheduled_epoch` is
  MISSED, as expected, because claim 7 of its `CONTRACT.md` is checked by execution only. A
  cached kernel makes a verdict take seconds. The model templates hold only comments.
- Bend has Char, String and F32 types (helpers appear in [compiled] output), but no model
  here has used them; text as code points (§3) is the tested route.
- The JS target runs sequentially [guide]; large case sets are bounded by Node speed. The
  transit example checks 7,504 rows (Python harness included) in about 0.2 s.
