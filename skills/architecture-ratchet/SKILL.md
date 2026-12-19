---
name: architecture-ratchet
description: Incrementally enforce architectural boundaries in an existing repository. Use to assess dependency cycles and ownership, establish architecture tests with a shrinking set of exceptions, refactor one boundary at a time, or audit architectural drift. Works across languages, with examples for Python's Import Linter and Rust's archrules.
---

# Architecture Ratchet

Make the next regression fail automatically. After each change, rediscover what still makes the system hard to change. The guarantees get stronger even when individual metrics fluctuate.

## Choose the scope

Follow the user's intent. A bare `$architecture-ratchet` starts with **assess**. Treat requests for a plan or review as read-only. For an end-to-end implementation, assess, establish, improve and audit within the requested scope.

| Mode | Deliverable |
| --- | --- |
| `assess` | A current diagram, evidence for the most important boundaries, and a ranked list of improvements. Leave the checkout unchanged. |
| `establish` | Executable rules for agreed boundaries, a current guide and a separate backlog. Existing violations can stay temporarily. |
| `improve` | A behavior-preserving change with a tighter check. Repeat for a broader mandate, reassessing after each change. |
| `audit` | A read-only comparison of code, rules, exceptions, guide and CI. Report drift, missed coverage and the next worthwhile improvement. |

When selecting, implementing or auditing checks, read the matching reference for the project's stack. Respect existing tools and locked versions.

- [Python with Import Linter](references/python-import-linter.md) covers import contracts, precise exceptions and sibling cycles.
- [Rust with archrules](references/rust-archrules.md) covers crate and workspace rules, checked baselines and module cycles.

## Assess the real system

1. Pick a representative user action. Trace it from entry point through decisions, state changes and external effects. Name who owns each decision, who constructs the dependencies and who should be able to change independently. Use repository instructions, design decisions and source to distinguish intentional coupling from accidental coupling.
2. Capture a reproducible baseline. Record revision and local changes, command, production roots, build variants, exclusions, node granularity and edge direction. Prefer resolved dependencies from the repo's compiler, build, analyzer or existing tests. Check decisive edges in source. Account for tests, generated code, aliases, re-exports, dynamic loading and platform-specific paths where relevant. State what remains invisible.
3. Draw a small current diagram with a legend such as `A → B means A depends on B`. Group files that share a real owner and lifecycle. Retain the detailed graph for diagnosis. If grouping changes, measure both revisions under the same mapping or report the break in comparability.
4. Find specific reasons for coupling. Look for reverse imports, access to private internals, duplicated policy, overly broad inputs and dependency cycles. For cycles, measure the members of strongly connected components, their sizes and the edges keeping them connected. Fewer groups can mean two cycles merged. An acyclic graph can still violate ownership.
5. Rank candidates by the change they make easier, how often it matters, the guarantee gained and the regression risk. For the first, show the concrete caller, dependency, proposed owner, behavior at risk and cheapest credible check. Mark proposed boundaries separately from observed ones.

### Optional cycle analysis

When the repository lacks these metrics, give [scripts/cycles.py](scripts/cycles.py) a resolved component graph in scratch space. Include isolated nodes. Each pair is `[dependent, dependency]`. The helper deduplicates edges and reports self-loops separately from multi-component cycles.

```json
{"nodes":["ui","orders","db"],"edges":[["ui","orders"],["orders","ui"],["db","orders"]]}
```

```sh
# Set SKILL_DIR to the directory containing this SKILL.md.
python3 "$SKILL_DIR/scripts/cycles.py" graph.json
python3 "$SKILL_DIR/scripts/cycles.py" graph.json --remove orders ui
```

The second command models removing the reverse import. A candidate might move currency formatting into the UI and return an amount from orders. Verify every use behind that edge, preserve rounding and formatting behavior, and measure again from source. A simulation is only a hypothesis.

## Establish enforceable boundaries

- Express each rule as an ownership decision. For example, “Orders owns amounts. Only the UI formats them. Orders cannot import UI code.” Identify allowed entry points, forbidden direction, scope and reason. Distinguish direct imports from transitive reachability.
- Choose the cheapest reliable enforcement for the ecosystem. Prefer compiler visibility, package or build restrictions, then existing lint or architecture tests. For new tooling, verify it resolves this repository's actual imports and targets. A manifest check can enforce declared dependencies. Source-level boundaries need a check that sees those uses.
- Enforce clean rules immediately. Where violations remain, record the smallest stable identities that match the rule, such as `(rule, importing module, imported symbol)`, with a reason and removal condition. For existing cycles, track individual internal edges of cyclic groups. Exempting a whole group would let new dependencies slip in.
- Require `actual violations == recorded exceptions`. This catches new violations, stale exceptions and same-count swaps. After establishing a baseline, also check `proposed exceptions ⊆ accepted exceptions` against the base revision so editing the list cannot silently relax the rule. Treat any expansion as an explicit design decision. Never regenerate the baseline just to pass.
- Put checks on the normal local and CI paths. Fail clearly on missing roots or empty discovery. Diagnostics should name the offending dependency, the rule and the supported alternative. Verify an allowed use passes and introduce a realistic forbidden use in a disposable copy or fixture. Confirm the intended rule catches it. An unrelated build error proves nothing. Run the clean check again.

## Improve one boundary at a time

1. Refresh the baseline. Pick the smallest valuable change that can stand on its own. If enforcement is missing, establish the relevant check within scope.
2. Pin the affected behavior first. Use existing tests or add focused coverage for observable outcomes, errors and public compatibility. Record pre-existing failures.
3. Remove the reason for the dependency. Move a decision to its owner, pass narrow data, or wire collaborators at the composition root. Watch for complexity migrating into a shared dumping ground, forwarding layer or needless interface.
4. Delete the exact exception or strengthen the rule in the same change. When the last exception goes, simplify to an unconditional rule. Run the behavior tests, prove the old violation fails, and run the repository's normal checks. Keep the change independently reviewable.
5. Rebuild the graph from the changed source. Look for new routes around the rule and reassess the backlog before selecting another change. Stop at the requested scope, when the next gain fails to justify its cost, or when a consequential ownership decision needs user input. Record what would make deferred work worthwhile.

## Keep three artifacts distinct

Use existing repository conventions. In read-only modes, return proposed updates in the report.

- **Architecture guide** describes current responsibilities, rationale, allowed dependencies, a current diagram and how to run the checks. Identify any present exceptions precisely.
- **Executable checks** define what is actually guaranteed. Keep the authoritative exception list here and link to it from prose.
- **Improvement backlog** preserves unresolved opportunities, the evidence, expected benefit, risk, next step and completion test. Remove completed items and revise priorities as the system changes.

Keep before-and-after diagrams and historical metrics in review material. Use the same scope, arrow direction and level of detail on both sides. Highlight the dependencies that actually disappeared and any new ones. Label selective views.

## Audit the result

Reconcile source against checks and the guide. Inspect changes to rule scope, exclusions, exception identities, groupings and CI invocation since the last accepted baseline. Check that new packages are discovered. Reproduce a representative violation in isolation when feasible. Distinguish a missing check from a check that exists but never runs.

Report the strongest verified guarantee, remaining exceptions, material blind spots and the next justified action. Cite concrete paths and commands. If nothing else earns its cost, say where to stop.
