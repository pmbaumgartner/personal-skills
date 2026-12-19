# Python with Import Linter

Use the project's development environment and run `lint-imports --version`. If adopting the tool, add `import-linter` to the existing development dependency group. Check that the package under test resolves to this checkout, especially with a `src/` layout. For example, use `python -c "import importlib.util as u; print(u.find_spec('shop'))"` in the same environment.

## Start with a narrow contract

Adapt the existing configuration. This `pyproject.toml` example uses [Import Linter 2.18](https://import-linter.readthedocs.io/en/stable/release_notes/). It assumes an existing import from orders into storage and an already acyclic top level. Remove the exception for a clean boundary. Omit the second contract until that scope is ready to enforce.

```toml
[tool.importlinter]
root_package = "shop"

[[tool.importlinter.contracts]]
id = "domain-storage"
name = "Domain leaves persistence to adapters"
type = "forbidden"
source_modules = ["shop.domain"]
forbidden_modules = ["shop.storage"]
ignored_imports = [
    # Remove when the adapter supplies order data to the domain.
    "shop.domain.orders -> shop.storage.database",
]
unmatched_ignored_imports_alerting = "error"

[[tool.importlinter.contracts]]
id = "component-cycles"
name = "Top-level components have no dependency cycles"
type = "acyclic_siblings"
ancestors = ["shop"]
depth = 0
```

For 2.16 and 2.17, use `ignore_imports` and `unmatched_ignore_imports_alerting`. Verify contract availability if pinned further back. Use `root_packages` for multiple import roots. Use importable names such as `shop`, even if the distribution or directory has a different name.

Run `lint-imports --contract domain-storage --no-cache` while iterating. Run the full `lint-imports` alongside the normal tests locally and in CI. Confirm both the analyzed modules and executed contract names. If several config files exist, check which one the command reads.

## Prove the ratchet

1. List only confirmed, exact direct imports as temporary exceptions. Record the reason and removal condition. Avoid wildcards. An exception covers the module pair, including any new uses between those same modules.
2. In a disposable copy, add another importing module such as `shop.domain.refunds` importing `shop.storage.database`. Confirm the forbidden contract fails. Remove that probe.
3. Delete the original import. The unmatched exception must now fail. Delete its entry, confirm the suite passes and verify that restoring the old import fails.
4. In CI compare the set of `(contract id, importer, imported module)` exceptions with the accepted base. Reject additions, including same-count swaps. Review changes to contract scope, exclusions and permanent allowances separately. Unmatched checks detect imports gone from the graph. An import that still exists can also cease to violate a changed rule, so audit exceptions by trying the contract without them.

## Choose the right guarantee

- [Forbidden](https://import-linter.readthedocs.io/en/stable/contract_types/forbidden/) covers descendants and indirect paths by default. Set `allow_indirect_imports = true` only for a direct-import policy. In 2.18, reserve `allowed_imports` for intentional design choices. They have no stale-entry alert.
- [Acyclic siblings](https://import-linter.readthedocs.io/en/stable/contract_types/acyclic_siblings/) with `depth = 0` checks the immediate children of each ancestor, grouping their descendants. Increase depth to check nested sibling sets. An ignored import in one contract still counts in another.
- Use [layers, independence or protected contracts](https://import-linter.readthedocs.io/en/stable/contract_types/) for ordered layers, isolated peers or restricted entry points. Probe aliases, package re-exports, function-local imports and type-checking blocks that matter here. Dynamic loading and runtime behavior need separate evidence.
