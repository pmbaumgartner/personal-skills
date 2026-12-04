"""Run a POSIX audit command with logged output and graceful deadline handling.

Use --seconds, --log, --summary, then -- followed by the command and its arguments.
Exit 124 means the deadline expired; an external interrupt returns 128 + signal.
The JSON summary preserves the child's actual exit code separately.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import signal
import subprocess
import time
from datetime import UTC, datetime
from pathlib import Path


def positive_seconds(value: str) -> float:
    seconds = float(value)
    if not math.isfinite(seconds) or seconds <= 0:
        raise argparse.ArgumentTypeError("seconds must be finite and positive")
    return seconds


def group_exists(pid: int) -> bool:
    try:
        os.killpg(pid, 0)
    except ProcessLookupError:
        return False
    return True


def stop_group(process: subprocess.Popen[bytes], grace: float, sent: list[str]) -> None:
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(process.pid, sig)
        except ProcessLookupError:
            break
        sent.append(sig.name)
        if sig == signal.SIGKILL:
            break
        until = time.monotonic() + grace
        while time.monotonic() < until:
            process.poll()  # Reap the leader, but also check its remaining workers.
            if not group_exists(process.pid):
                return
            time.sleep(min(0.05, max(0.0, until - time.monotonic())))
    process.wait()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--seconds", type=positive_seconds, required=True)
    parser.add_argument("--grace-seconds", type=positive_seconds, default=5.0)
    parser.add_argument("--log", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command
    if command[:1] == ["--"]:
        command = command[1:]
    if not command:
        parser.error("a command is required after --")
    if os.name != "posix":
        parser.error("process-group deadline handling requires POSIX")
    if args.log.resolve() == args.summary.resolve():
        parser.error("--log and --summary must be different paths")

    args.log.parent.mkdir(parents=True, exist_ok=True)
    args.summary.parent.mkdir(parents=True, exist_ok=True)
    started_at = datetime.now(UTC).isoformat()
    started = time.monotonic()
    received: list[int] = []
    sent: list[str] = []

    def interrupted(signum: int, _frame: object) -> None:
        if not received:
            received.append(signum)

    previous = {
        sig: signal.signal(sig, interrupted) for sig in (signal.SIGINT, signal.SIGTERM)
    }
    process = None
    status = "launch_error"
    exit_code = 127
    error = None
    try:
        with args.log.open("wb") as log:
            try:
                process = subprocess.Popen(
                    command,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    start_new_session=True,
                )
            except OSError as exception:
                error = str(exception)
            else:
                while process.poll() is None and not received:
                    remaining = args.seconds - (time.monotonic() - started)
                    if remaining <= 0:
                        break
                    time.sleep(min(0.05, remaining))
                if received:
                    status = "interrupted"
                    exit_code = 128 + received[0]
                    stop_group(process, args.grace_seconds, sent)
                elif process.poll() is None:
                    status = "deadline"
                    exit_code = 124
                    stop_group(process, args.grace_seconds, sent)
                else:
                    status = "completed"
                    code = process.returncode
                    exit_code = code if code >= 0 else 128 - code
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)
        summary = {
            "command": command,
            "cwd": str(Path.cwd()),
            "started_at": started_at,
            "elapsed_seconds": round(time.monotonic() - started, 3),
            "deadline_seconds": args.seconds,
            "grace_seconds": args.grace_seconds,
            "status": status,
            "exit_code": exit_code,
            "child_returncode": process.returncode if process else None,
            "received_signal": signal.Signals(received[0]).name if received else None,
            "signals_sent": sent,
            "error": error,
        }
        args.summary.write_text(json.dumps(summary, indent=2) + "\n")
    print(f"{status}: {summary['elapsed_seconds']}s; summary: {args.summary}")
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
