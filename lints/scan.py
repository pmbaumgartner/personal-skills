#!/usr/bin/env python3
"""Scan with the shared ast-grep rules and group findings by rule ID."""

import argparse
import json
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

CONFIG = Path(__file__).resolve().with_name("sgconfig.yml")
SEVERITY_ORDER = {"error": 0, "warning": 1, "info": 2, "hint": 3}


def run_scan(args, *, cwd=None, timeout=None):
    # An error-level rule produces valid JSON and a nonzero exit status.
    command = ["ast-grep", "scan", "-c", str(CONFIG)]
    return subprocess.run(
        [*command, "--json=compact", "--include-metadata", *args],
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=timeout,
    )


def line_range(finding):
    """Convert ast-grep's zero-based, end-exclusive range to inclusive lines."""
    span = finding["range"]
    first = span["start"]["line"] + 1
    end = span["end"]
    last = end["line"] + 1
    if last > first and end.get("column") == 0:
        last -= 1
    return first, last


def format_group(findings, max_locations):
    rule = findings[0]
    description = (rule.get("metadata") or {}).get("description", rule["message"])
    fix = (rule.get("note") or "").strip().partition("\n")[0]
    lines = [
        f"[{rule['severity']}] {rule['ruleId']}",
        f"  Description: {description}",
    ]
    if fix:
        lines.append(f"  Fix: {fix}")

    counts = Counter((f["file"], *line_range(f)) for f in findings)
    locations = sorted(counts.items())[:max_locations]
    total = str(len(counts))
    if len(locations) < len(counts):
        total = f"{len(locations)} of {total}"
    lines.append(f"  Locations ({total}):")
    for (path, first, last), matches in locations:
        suffix = f" ({matches} matches)" if matches > 1 else ""
        lines.append(f"    {path}:{first}:{last}{suffix}")
    return "\n".join(lines)


def format_report(findings, *, max_locations=None):
    groups = defaultdict(list)
    for f in findings:
        groups[f["ruleId"]].append(f)

    def order(rule_id):
        severity = groups[rule_id][0]["severity"]
        return SEVERITY_ORDER.get(severity, len(SEVERITY_ORDER)), rule_id

    return "\n\n".join(
        format_group(groups[rule_id], max_locations)
        for rule_id in sorted(groups, key=order)
    )


def main(args):
    parser = argparse.ArgumentParser(
        description=__doc__,
        usage="%(prog)s [ast-grep scan options] [paths ...]",
        epilog="See ast-grep scan --help for filters and severity overrides.",
        allow_abbrev=False,
    )
    _, args = parser.parse_known_args(args)
    try:
        scan = run_scan(args)
    except OSError as error:
        print(error, file=sys.stderr)
        return 1
    sys.stderr.write(scan.stderr)
    if not scan.stdout and scan.returncode:
        return scan.returncode
    try:
        report = format_report(json.loads(scan.stdout))
    except json.JSONDecodeError:
        print("Expected JSON output from ast-grep scan.", file=sys.stderr)
        return scan.returncode or 1
    if report:
        print(report)
    return scan.returncode


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
