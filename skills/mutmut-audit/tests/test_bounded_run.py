"""Behavioral checks for audit deadlines and process-group cleanup."""

from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HELPER = Path(__file__).resolve().parents[1] / "scripts" / "bounded_run.py"


@unittest.skipUnless(os.name == "posix", "requires POSIX process groups")
class BoundedRunTests(unittest.TestCase):
    def run_command(
        self, source: str
    ) -> tuple[subprocess.CompletedProcess[str], dict, str]:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            result = subprocess.run(
                [
                    sys.executable,
                    str(HELPER),
                    "--seconds",
                    "1",
                    "--grace-seconds",
                    "0.2",
                    "--log",
                    str(root / "output.log"),
                    "--summary",
                    str(root / "summary.json"),
                    "--",
                    sys.executable,
                    "-c",
                    source,
                ],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            return (
                result,
                json.loads((root / "summary.json").read_text()),
                (root / "output.log").read_text(),
            )

    def test_completed_command_preserves_exit_status_and_combined_output(self) -> None:
        result, summary, log = self.run_command(
            "import sys; print('stdout'); print('stderr',file=sys.stderr); sys.exit(7)"
        )
        self.assertEqual(result.returncode, 7)
        self.assertEqual(summary["status"], "completed")
        self.assertEqual(summary["child_returncode"], 7)
        self.assertIn("stdout", log)
        self.assertIn("stderr", log)

    def test_graceful_deadline_is_not_reported_as_completion(self) -> None:
        result, summary, log = self.run_command(
            "import signal,time,sys; "
            "signal.signal(signal.SIGINT,lambda *_: sys.exit(0)); "
            "print('ready',flush=True); time.sleep(60)"
        )
        self.assertIn("ready", log)
        self.assertEqual(result.returncode, 124)
        self.assertEqual(summary["status"], "deadline")
        self.assertEqual(summary["child_returncode"], 0)
        self.assertEqual(summary["signals_sent"], ["SIGINT"])

    def test_deadline_escalates_when_command_ignores_interrupts(self) -> None:
        result, summary, log = self.run_command(
            "import signal,time; "
            "signal.signal(signal.SIGINT,signal.SIG_IGN); "
            "signal.signal(signal.SIGTERM,signal.SIG_IGN); "
            "print('ready',flush=True); time.sleep(60)"
        )
        self.assertIn("ready", log)
        self.assertEqual(result.returncode, 124)
        self.assertEqual(summary["child_returncode"], -signal.SIGKILL)
        self.assertEqual(summary["signals_sent"], ["SIGINT", "SIGTERM", "SIGKILL"])

    def test_workers_are_signalled_even_after_leader_exits(self) -> None:
        result, summary, log = self.run_command(
            """
import os, signal, sys, time
if os.fork() == 0:
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    def terminate(*_):
        print('worker terminated', flush=True)
        sys.exit(0)
    signal.signal(signal.SIGTERM, terminate)
    print('worker ready', flush=True)
    time.sleep(60)
else:
    signal.signal(signal.SIGINT, lambda *_: sys.exit(0))
    time.sleep(60)
"""
        )
        self.assertEqual(result.returncode, 124)
        self.assertEqual(summary["child_returncode"], 0)
        self.assertIn("SIGTERM", summary["signals_sent"])
        self.assertIn("worker ready", log)
        self.assertIn("worker terminated", log)


if __name__ == "__main__":
    unittest.main()
