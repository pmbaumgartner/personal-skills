---
name: vestigial-code-audit
description: "Audit a repository, subsystem, or diff for vestigial code. Use when looking for leftover scaffolding, obsolete workarounds, redundant state or work, and abstractions that no longer earn their keep, including code that still runs."
---

# Vestigial Code Audit

**What would we lose if we removed this today?** Look for the smallest cut that preserves supported behavior. An audit alone leaves the working tree unchanged.

## Find candidates

Follow the requested scope. For a repository audit, look beyond the latest diff. Trace a few important operations from entry point to observable result, looking for work or distinctions that disappear along the way.

- A feature lost its entry point but left behind helpers, dependencies, or configuration.
- A value gets built, stored, forwarded, then ignored. Separate production readers from writes and test assertions.
- A result matters only in some states. Look for scans that still run while idle or diagnostics that accumulate with reporting off.
- Two types, options, or paths once served different needs but now translate one-to-one.
- A caller recomputes an answer already available for the same input. Check when each answer becomes stale. For example, reusing a preview still requires checking the file version.
- A migration, fallback, or extension point outlived the case that justified it. Look for the change that retired its last consumer.

## Try to disprove the cut

For each promising candidate, name the strongest reason to keep it. Check actual callers and contracts, including registrations, platform builds, scripts, serialized data, or public compatibility promises where relevant. Treat missing graph edges and low call counts as leads. Check source and relevant history before claiming a path is unused. Distinguish “no consumer found in scope” from “never used.”

Ask what a failing test protects. A test may pin an internal field or exercise the only route to supported behavior. If replacing a field assertion, test the observable effect. When cheap, deliberately break that effect in the isolated copy and confirm the new test fails.

When a cheap experiment could change the recommendation, try the smallest removal in an isolated copy of the reviewed state. Compare the same focused checks before and after. If a branch looks unreachable, make entry fail visibly there. Investigate failures before changing tests. Passing checks establish only what they exercised.

Where practical, compare both work done and observable results on the same inputs before and after. Follow results through first use so you can tell work saved from work deferred.

## Report

Rank cuts by the maintenance burden or repeated work they remove, weighed against regression risk. Give the location, proposed cut, evidence, behavior to preserve, and any material uncertainty. Distinguish what you ran from what you inferred. Mention convincing false positives when the reason to keep them would be easy to miss. An empty list is fine.

Make the scope of “fix all” clear in the summary. Separate optional cuts, name what would unblock deferred ones, and flag compatibility changes or costly checks.

When asked to implement, apply only the requested cuts and verify them together. Run required checks. If a slow check stalls, report what passed and what remains unverified. Stop costly retries when another run is unlikely to add evidence.
