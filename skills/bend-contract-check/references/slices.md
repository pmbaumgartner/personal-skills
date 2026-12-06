# Choosing a slice

Read this in step 1. The aim is one behavior that matters, with a rule you can state and an
entry point (a seam) that a harness (or `make()` for JS code) can drive, small enough to sketch
quickly. The code around it can be large: a submodule, a feature or a whole program; the model
covers one observable behavior of it.

## Good slices

A good slice has rules that people state in words, inputs that arrive in some order, and an
answer that a user sees. Examples, with one claim each:

| Area | Example claim |
|---|---|
| Freshness and ordering | A late response never replaces newer data. |
| Replacement vs merge | A full snapshot removes what it no longer mentions. |
| Key scoping | An update for one date never changes the same ID on another date. |
| Precedence | A cancellation wins over any per-item status. |
| Explicitness | Only the items named in a skip list are skipped. |
| Boundaries | 24:07 on a service day is 00:07 the next calendar day. Month end, DST, leap years. |
| Caps and limits | Charges stop at the weekly cap, and the cap resets at the period boundary. |
| Idempotence and dedup | Delivering the same event twice gives the same state as once. |
| Retries and backoff | No retry after the deadline; attempts never exceed the limit. |
| Permissions | A revoked grant has no effect after its revocation time. |
| Feature flags and config | The most specific rule wins; a missing rule falls back to the default. |

The transit example covers six of these in one contract: freshness (`stale`), replacement
(`sticky`), key scoping (`date-alias`), explicitness (`skip-tail`), boundaries (`midnight`),
and precedence (cancellation over skips).

## Poor slices

- Decisions with no agreed specification. Write the specification with the owner first; that
  conversation is often the most useful result.
- Mostly input and output: rendering, network calls, storage layout.
- Floating-point numerics, performance, and real concurrency. (Logical interleavings can be
  modeled as event orders; thread scheduling cannot.)
- Logic that changes every week. The model will lag behind.

## Finding the seam

The seam is the smallest public entry point that takes raw inputs and exposes the decision.

1. Start from what the user sees (a screen row, an API field, an invoice line) and go inward
   to the first function or class that computes it from raw inputs. Here you need its name and
   signature, not its decision logic: read that only after the model is written (SKILL.md
   step 3).
2. Prefer the existing public API over private helpers. A check through private helpers
   breaks on refactoring and misses bugs in the code around them.
3. If the decision reads the clock, a database or the network, look for an existing
   injection point (a parameter, a constructor argument, a repository object). Put time into
   the events. Keep any fake trivial and list it under "Not covered". `references/adapter-api.md`
   has a recipe for code that reads the clock or timers directly.
4. If no seam exists without changing application code, stop and ask the user. A small,
   reviewed seam change may be worth it, but it is the user's decision.

## Choosing observables

- Observe what a user would notice: a status, a displayed time, an amount, an allowed or
  denied answer.
- Include derived values that a user sees (the transit board observes the scheduled
  instant, not only the status). This is how the `midnight` fault became visible.
- Give each row a stable, readable key made of the natural identity
  (`<service date>/<trip>/<stop sequence>`).
- Compare after every event. Many bugs show only in the middle of a sequence.

## Sizing

- Model: often under 150 lines of Bend; a state machine with timers can reach 300, mostly
  field plumbing. With Prove, a law per rule in the claim; with Keep, a few faults.
- If the model holds two rules that could each be stated and checked alone, split it into two
  contracts.
- Do the steps in order and stop at the first blocker. A clear claim with an open question
  is a useful result even without a model.

## Where cases come from

- Recorded incidents and bug reports (the most valuable single case).
- Captured production payloads. Remove personal data, keys and tokens before you save them
  as fixtures, and record the source and date in the contract folder (see
  `examples/transit/app/fixtures/SOURCES.md` for a provenance note).
- Examples in the specification.
- Small exhaustive combinations of representative events under different orders.
- Seeded random sequences built from valid events.
