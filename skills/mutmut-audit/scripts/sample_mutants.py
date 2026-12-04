"""Choose mutant names for a sampled mutmut run, or for drilling down after one.

Run with the campaign's interpreter from the scratch project root, after mutants
and stats exist (for example after ``mutmut run '__none__*'``, which generates
mutants, collects stats and then stops because no mutant matches):

    <venv>/bin/python sample_mutants.py --per-function 3 > sample.txt
    <venv>/bin/mutmut run $(cat sample.txt)            # bash: one mutmut run
    <venv>/bin/python sample_mutants.py --drill-down > rest.txt
    <venv>/bin/mutmut run $(cat rest.txt)

``--per-function N`` prints up to N unchecked mutants of every function, spread
evenly over the function's mutants (which mutmut numbers in source order), so
that a sample touches different lines. ``--drill-down`` prints every unchecked
mutant of each function that already has a survivor. Pass all names to one
``mutmut run``: each run repeats the clean-test and forced-fail passes.

Exercised with mutmut 3.8.1; names are parsed from ``mutmut results --all true``.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from collections import defaultdict


def all_statuses() -> dict[str, str]:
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


def by_function(names: list[str]) -> dict[str, list[str]]:
    functions: defaultdict[str, list[str]] = defaultdict(list)
    for name in names:
        functions[name.rsplit("__mutmut_", 1)[0]].append(name)
    for members in functions.values():
        members.sort(key=lambda name: int(name.rsplit("__mutmut_", 1)[1]))
    return functions


def spread(members: list[str], count: int) -> list[str]:
    if len(members) <= count:
        return members
    step = len(members) / count
    return [members[int(step * index + step / 2)] for index in range(count)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--per-function",
        type=int,
        metavar="N",
        help="sample N mutants of each function",
    )
    mode.add_argument(
        "--drill-down",
        action="store_true",
        help="every unchecked mutant of functions with a survivor",
    )
    args = parser.parse_args()
    if args.per_function is not None and args.per_function < 1:
        parser.error("--per-function must be at least 1")

    statuses = all_statuses()
    unchecked = [name for name, status in statuses.items() if status == "not checked"]
    functions = by_function(unchecked)
    if args.drill_down:
        flagged = {
            function
            for function, members in by_function(list(statuses)).items()
            if any(statuses[name] == "survived" for name in members)
        }
        chosen = [
            name for function in sorted(flagged) for name in functions.get(function, [])
        ]
        print(
            f"{len(flagged)} functions with survivors; {len(chosen)} unchecked mutants",
            file=sys.stderr,
        )
    else:
        chosen = [
            name
            for function in sorted(functions)
            for name in spread(functions[function], args.per_function)
        ]
        print(
            f"{len(chosen)} of {len(unchecked)} unchecked mutants, from {len(functions)} functions",
            file=sys.stderr,
        )
    print("\n".join(chosen))


if __name__ == "__main__":
    main()
