# Mutmut 3.x mechanics

Version-sensitive details behind the steps in [SKILL.md](../SKILL.md). Exercised with mutmut 3.8.x; check the installed version's `--help`, configuration fields and source before relying on any of them.

## Configuration

Mutmut's automatic source discovery may fail on nonstandard layouts, even for `mutmut --version`. Put explicit configuration in the copy:

```toml
[tool.mutmut]
source_paths = ["src/package"]
only_mutate = ["src/package/target.py"]
pytest_add_cli_args_test_selection = ["tests/test_target.py"]
```

Add pytest arguments only when needed. `-p no:cacheprovider` breaks plugins that read `config.cache`, such as pytest-memray's `limit_memory` marker.

## Package roots other than `src/`

Mutmut 3.x derives module names from file paths and strips only a leading `./`, `src/` or `source/`. With another package root (e.g. a maturin `python-source = "python"` layout), recorded names become `python.package.*` while tests import `package.*`, and the run stops reporting that trampoline hits match no mutant key. Fix this in the copy by renaming the root to `src/` and updating `source_paths`, `only_mutate` and pytest `pythonpath`. Do not change the project's packaging.

For mixed Python/native layouts, build the extension before renaming roots, or deliberately update the scratch build paths. A Rust `src/` may need a different scratch name before Python takes `src/`; do not accidentally build against a renamed or missing native source tree.

## Commands

```sh
mutmut run --max-children 4
mutmut results --all true      # every mutant and its status; plain `results` omits killed ones
mutmut show 'package.target.some_function__mutmut_1'
```

Mutant names are `<module>.<mangled function>__mutmut_<n>`; methods appear as `xǁClassǁmethod` and functions as `x_function`. Counting `results --all true` lines by module and status gives the per-file table the report needs.

## Where "no tests" comes from

Before running mutants, mutmut runs the tests once with `MUTANT_UNDER_TEST=stats` and records, in the test process, which tests call each trampolined function (saved to `mutants/mutmut-stats.json`). A mutant whose function no recorded test called gets status "no tests" and is never run. Calls made only in another process (a subprocess, a forked child that exits with `os._exit`, a multiprocessing worker) are not recorded, so their functions show "no tests" although tests exercise them. Functions defined inside an `if` block at module level (for example `if sys.platform == ...:`) are not mutated at all.

## Code that gets no mutants

`_should_skip_node` in `mutation/file_mutation.py` skips any decorated function unless its only decorator is `@staticmethod` or `@classmethod`; this is hard-coded (checked in 3.10.0). It also skips `typing.Protocol` class bodies and decorator expressions. The functions do not appear in `results`, so only a per-function count reveals them.

## Activating one mutant by hand

Run from `mutants/` with `MUTANT_UNDER_TEST=<full mutant name>` and `PYTHONPATH=<copy>/mutants/src`; run the original from the copy root with the unmutated source path. The trampoline reads the variable on each call, so it must be set before the process starts and is inherited by subprocesses. The trampoline also activates a mutant only when the function's `__module__` matches the mutant's module: code executed as `__main__` (`python -m package.module`, `python path/to/module.py`) runs the original even with the variable set.

Have each probe print the imported package path. Put probe loops in a `#!/bin/bash` script: zsh does not word-split unquoted variables, so a command stored in `$CMD` silently fails to run.

If you set `PYTHONPATH` to `mutants/src` for the campaign itself, create that directory before starting mutmut: an entry that does not exist when the interpreter starts is cached as having no importer, and imports from it fail after mutmut creates it.

## Results cache and resuming

Results are cached per mutant in `mutants/**/*.meta` (`exit_code_by_key`, `null` for unchecked). Running `mutmut run` again skips mutants that have a result and runs the rest, so an interrupted campaign resumes where it stopped. Mutmut fingerprints its configuration, function hashes and some watched files to invalidate cached results, but that does not cover every change that matters (dependency versions, test data, environment variables). After such a change, use a fresh scratch campaign rather than trusting the cache.

## Selecting mutants by name

`mutmut run` takes mutant names and `fnmatch` patterns: `mutmut run 'pkg.mod.x_func*'` runs one function's mutants, and `'pkg.mod.*'` one module's. A pattern that matches nothing stops with an `AssertionError` after generation and the stats pass; `mutmut run '__none__*'` uses that to generate mutants and collect stats without running any. Counting `results --all true` names up to `__mutmut_` gives per-function mutant counts.

## Timeouts

In fork mode (the default) each mutant gets a wall-clock limit of `(sum of the stats-pass durations of its tests + timeout_constant) × timeout_multiplier`, and twice that in CPU seconds. The defaults are `timeout_constant = 1` and `timeout_multiplier = 15`. A mutant blocked in a deadlock uses little CPU, so it runs until the wall-clock limit. Changing the timeout settings re-classifies cached timeouts only.

## Pitfalls that cost time

- **Test selection resets the cache:** changing `pytest_add_cli_args_test_selection` (or the pytest arguments) resets every cached result.
- **Stale test map after refactoring:** existing tests are not re-mapped to new or extracted functions, which then show "no tests". Delete `mutants/mutmut-stats.json` after a refactor, so that the next run collects stats again.
- **`max_stack_depth`:** observed to crash the stats pass in 3.8.1 when a dataclass-generated `__init__` is on the stack. Avoid it.
- **`mutmut print-time-estimates`:** observed to wipe the test map in 3.8.1, after which every mutant reports "no tests". Back up `mutants/mutmut-stats.json` before running it, or avoid it.
- **Survivors are not re-run:** once you add tests, survivors keep their cached status until you run them again by name.

## Running the full suite against a mutant

Mutmut copies only tests and config files into `mutants/`, so docs, benchmarks and fixtures that other tests read are missing. Fill `mutants/` with the rest of the copy (e.g. `rsync -a --exclude mutants --exclude src --exclude tests --exclude pyproject.toml ./ mutants/`, adapted to the layout) or configure `also_copy`. Rerun the full-suite baseline in `mutants/` before trusting any mutant result there.
