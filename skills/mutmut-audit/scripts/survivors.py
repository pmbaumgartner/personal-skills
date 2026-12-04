"""Dump every surviving mutant's diff and bucket survivors by mutation mechanism.

Run with the campaign's interpreter from the scratch project root (the directory
holding mutmut's configuration and ``mutants/``):

    <venv>/bin/python survivors.py --out <artifact-dir>

Writes ``<out>/survivor_diffs.txt``, ``<out>/survivor_buckets.txt``,
``<out>/status_counts.txt`` (every mutant's status, counted by source module) and
``<out>/no_tests.txt`` (mutants with no recorded test, grouped by function), and prints
bucket counts per source module. Buckets are a regex heuristic for choosing a
triage sample; they are not verdicts.

Fast internal-API and forced CLI-fallback paths exercised with mutmut 3.8.0 and 3.8.1.
Other versions must be checked against the installed CLI; this is not a
compatibility guarantee. survivor_dump.json records versions and backend counts.
"""

from __future__ import annotations

import argparse
import contextlib
import io
import json
import re
import subprocess
import sys
import time
from collections import Counter, defaultdict
from importlib.metadata import version
from pathlib import Path

BUCKETS = (
    (
        "serialization",
        lambda name, _: bool(
            re.search(r"to_dict|to_json|as_dict|__repr__|__str__", name)
        ),
    ),
    (
        "message-text",
        lambda _, added: bool(
            re.search(r'"XX|XX"', added)
            or re.search(r"(Error|Warning|Exception)\((None)?\)", added)
            or re.search(r'"[^"\n]*[A-Z]{4,}[^"\n]*"', added)
        ),
    ),
    (
        "dropped-or-None-arg",
        lambda _, added: bool(
            re.search(r"=None\b|\(None[,)]|,\s*None\s*[,)]|,\s*\)", added)
        ),
    ),
)


def all_statuses() -> dict[str, str]:
    """Every mutant's status; plain ``mutmut results`` omits killed mutants."""
    output = subprocess.run(
        [sys.executable, "-m", "mutmut", "results", "--all", "true"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    statuses = {}
    for line in output.splitlines():
        name, separator, status = line.strip().rpartition(": ")
        if separator and "__mutmut_" in name:
            statuses[name] = status
    return statuses


def show(name: str, force_cli: bool = False) -> tuple[str, str, str | None]:
    # In-process is far faster than one subprocess per mutant, but relies on
    # mutmut internals; fall back to the CLI when they differ.
    reason = None
    if not force_cli:
        for attempt in range(3):
            try:
                from mutmut.__main__ import show as show_command

                buffer = io.StringIO()
                with contextlib.redirect_stdout(buffer):
                    show_command.callback(name)
                diff = buffer.getvalue()
                if "--- " not in diff or "+++ " not in diff:
                    raise ValueError("internal API returned no diff")
                return diff, "internal-api", None
            except json.JSONDecodeError as error:
                # A campaign still running can be rewriting the file read.
                reason = f"{type(error).__name__}: {error}"
                if attempt < 2:
                    time.sleep(0.5)
            except Exception as error:
                reason = f"{type(error).__name__}: {error}"
                break
        print(f"CLI fallback for {name}: {reason}", file=sys.stderr)
    result = subprocess.run(
        [sys.executable, "-m", "mutmut", "show", name],
        capture_output=True,
        text=True,
        check=True,
    )
    if "--- " not in result.stdout or "+++ " not in result.stdout:
        raise ValueError(f"CLI returned no diff for {name}")
    return result.stdout, "cli", reason


def classify(name: str, diff: str) -> str:
    added = "\n".join(
        line
        for line in diff.splitlines()
        if line.startswith("+") and not line.startswith("+++")
    )
    for bucket, matches in BUCKETS:
        if matches(name, added):
            return bucket
    return "logic-or-value"


def module_of(name: str) -> str:
    return re.split(r"\.x[_ǁ]", name, maxsplit=1)[0]


def function_of(name: str) -> str:
    return name.rsplit("__mutmut_", 1)[0]


def mutated_modules() -> set[str]:
    """Every source module mutmut processed: it writes a .meta file for each, mutated or not."""
    modules = set()
    for meta in Path("mutants").rglob("*.py.meta"):
        parts = list(
            meta.relative_to("mutants").with_name(meta.name[: -len(".py.meta")]).parts
        )
        if parts[0] in ("src", "source"):
            parts = parts[1:]
        if parts[-1] == "__init__":
            parts = parts[:-1]
        modules.add(".".join(parts))
    return modules


def write_status_tables(statuses: dict[str, str], out: Path) -> None:
    by_module: defaultdict[str, Counter[str]] = defaultdict(Counter)
    for module in mutated_modules():
        by_module[module]  # listed with no mutants: not assessed
    for name, status in statuses.items():
        by_module[module_of(name)][status] += 1
    columns = sorted({status for counts in by_module.values() for status in counts})
    with (out / "status_counts.txt").open("w") as table:
        table.write("\t".join(["module", "total", *columns]) + "\n")
        for module, counts in sorted(by_module.items()):
            cells = [str(counts[status]) for status in columns]
            table.write("\t".join([module, str(counts.total()), *cells]) + "\n")
    no_tests = Counter(
        function_of(name) for name, status in statuses.items() if status == "no tests"
    )
    with (out / "no_tests.txt").open("w") as listing:
        listing.writelines(
            f"{count:5d}  {function}\n" for function, count in sorted(no_tests.items())
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, required=True, help="artifact directory")
    parser.add_argument(
        "--cli-only", action="store_true", help="bypass mutmut internals"
    )
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    buckets: dict[tuple[str, str], list[str]] = defaultdict(list)
    backends: Counter[str] = Counter()
    fallback_reasons: dict[str, str] = {}
    print(f"mutmut {version('mutmut')}; Python {sys.version.split()[0]}")
    statuses = all_statuses()
    write_status_tables(statuses, args.out)
    survivors = [name for name, status in statuses.items() if status == "survived"]
    with (args.out / "survivor_diffs.txt").open("w") as diffs:
        for name in survivors:
            diff, backend, reason = show(name, args.cli_only)
            backends[backend] += 1
            if reason:
                fallback_reasons[name] = reason
            bucket = classify(name, diff)
            buckets[module_of(name), bucket].append(name)
            diffs.write(f"===== {name} [{bucket}]\n{diff}\n")

    counts = Counter({key: len(names) for key, names in buckets.items()})
    with (args.out / "survivor_buckets.txt").open("w") as listing:
        for (module, bucket), names in sorted(buckets.items()):
            listing.write(f"## {module} {bucket} ({len(names)})\n")
            listing.writelines(f"{name}\n" for name in names)
    for (module, bucket), count in sorted(counts.items()):
        print(f"{count:5d}  {module}  {bucket}")
    print(f"{sum(counts.values()):5d}  total survivors")
    metadata = {
        "mutmut_version": version("mutmut"),
        "python_version": sys.version,
        "backend_counts": dict(backends),
        "fallback_reasons": fallback_reasons,
        "cli_only": args.cli_only,
        "survivors": sum(counts.values()),
        "status_counts": dict(Counter(statuses.values())),
    }
    (args.out / "survivor_dump.json").write_text(json.dumps(metadata, indent=2) + "\n")
    print(f"diff backends: {dict(backends)}")


if __name__ == "__main__":
    main()
