# Rust with archrules

Use this pattern for [archrules 0.10](https://docs.rs/archrules/latest/archrules/). Check the version in the lockfile and the corresponding crate's `docs/rust.md` before adapting it. Prefer Rust visibility or a crate boundary where that already enforces the decision.

## Start with one test target

For a single package, add `archrules = "0.10"` to `[dev-dependencies]` if needed. Put the following in `tests/architecture.rs`. Substitute the real module paths. The example tolerates recorded storage references while enforcing an already acyclic top level.

```rust
use archrules::{all_except, any_of, rule, Baseline, Crate};

#[test]
fn domain_avoids_storage() {
    let app = Crate::load(env!("CARGO_MANIFEST_DIR")).unwrap();
    let baseline = Baseline::file(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/architecture.baseline"
    ));
    let name = "Domain leaves persistence to adapters";
    rule(name)
        .modules(any_of(["crate::domain::**"]))
        .must_not_use(any_of(["crate::storage"]))
        .except_in_test_code()
        .check_with_baseline(&app, &baseline);
    baseline.check_known_rules([name]);
}

#[test]
fn top_level_components_are_acyclic() {
    let app = Crate::load(env!("CARGO_MANIFEST_DIR")).unwrap();
    rule("Top-level components have no dependency cycles")
        .modules(all_except(["crate"]))
        .must_be_acyclic_between(any_of(["crate::*"]))
        .except_in_test_code()
        .check(&app);
}
```

Run `cargo test --test architecture` in the package and include this target in regular CI. For multiple packages, use `cargo test -p <package> --test architecture` to select the owner. For cross-crate rules load the workspace root with `Workspace::load`, use library names such as `shop_domain::**`, and group by `*` for crate-level cycles. Check that CI actually selects a dedicated architecture test package.

## Shrink an existing baseline

1. Run without update mode first. Inspect the reported uses. For a clean rule, use `.check(&app)` immediately and omit all baseline handling.
2. For accepted violations only, run the targeted command below locally. Review the resulting file against the violations and record each reason and removal condition in the backlog. Keep the baseline under version control.
3. Run without update mode in CI. New violations and stale entries should fail. When fixing a violation, review the reduction and compare each key's count to the base revision. Reject new keys and count increases. For a shared file, check all participating rule names together with `check_known_rules`.
4. Once clean, remove that rule's baseline handling and use `.check(&app)`. Remove the file if no rules need it. Restore a forbidden call in a scratch copy and confirm the test fails for the intended rule.

```sh
ARCHRULES_BASELINE=update cargo test --test architecture domain_avoids_storage -- --exact
cargo test --test architecture
```

## Choose the right guarantee

- `must_not_use` guards direct references. Use `must_not_reach` for dependency chains. A narrowly scoped `ignoring_use` expresses a deliberate exception. An unused exemption fails, and exempted uses disappear from that rule's graph.
- `crate::*` groups descendants under their top-level owner and excludes the root here. Use `must_be_acyclic()` for individual modules. If cycles already exist, constrain the specific reverse references while removing them. A cycle baseline can accept a different group with the same reported cycle and size. Track exact internal edges when membership matters.
- Default syntax analysis includes conditional branches. Exclude test code only for production rules. Probe re-exports, generated code and type-dependent calls relevant to the boundary. Methods can require `resolving_members()` and generated code can require `expanding_macros()`. Document the configurations actually verified.
