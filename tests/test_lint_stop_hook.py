import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HOOK = Path(__file__).resolve().parents[1] / "lints" / "stop-hook"
SCAN = HOOK.with_name("scan.py")


@unittest.skipUnless(shutil.which("ast-grep"), "ast-grep is not installed")
class LintStopHookTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.repo = Path(temporary.name) / "repo"
        self.state = Path(temporary.name) / "state"
        self.state.mkdir()
        (self.repo / "src").mkdir(parents=True)
        self.git("init", "-q")

    def git(self, *args):
        subprocess.run(
            ["git", "-c", "user.name=t", "-c", "user.email=t@t", *args],
            cwd=self.repo,
            check=True,
        )

    def scan(self, *args):
        return subprocess.run(
            [str(SCAN), *args, "src"], cwd=self.repo, capture_output=True, text=True
        )

    def stop(self, **extra):
        payload = {
            "cwd": str(self.repo),
            "session_id": "s1",
            "hook_event_name": "Stop",
            "stop_hook_active": False,
            **extra,
        }
        result = subprocess.run(
            [sys.executable, str(HOOK)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            check=True,
            env={**os.environ, "XDG_CACHE_HOME": str(self.state)},
        )
        reply = json.loads(result.stdout)
        if not reply:
            return None
        self.assertEqual(reply["decision"], "block")
        return reply["reason"]

    def test_reports_findings_on_changed_lines_once_per_session(self):
        module = self.repo / "src" / "m.py"
        module.write_text("def old(timeout: int) -> None:\n    pass\n")
        self.git("add", "-A")
        self.git("commit", "-qm", "init")
        module.write_text(
            module.read_text() + "\ndef new(delay: float) -> None:\n    pass\n"
        )
        (self.repo / "src" / "fresh.py").write_text(
            "def other(interval: int) -> None:\n    pass\n"
        )

        reason = self.stop()

        self.assertIn("lines changed since HEAD and untracked files", reason)
        self.assertIn("other sessions", reason)
        self.assertIn("src/m.py:4", reason)
        self.assertIn("src/fresh.py:1", reason)
        self.assertNotIn("src/m.py:1", reason)
        self.assertIsNone(self.stop())
        self.assertIn("src/m.py:4", self.stop(session_id="s2"))

    def test_groups_different_names_and_identical_matches_by_rule(self):
        (self.repo / "src/z.py").write_text("def z(interval: int): pass\n")
        path = self.repo / "src/a.py"
        path.write_text(
            "\ndef a(delay: int, timeout: int): pass\n"
            + "\n" * 7
            + "def b(delay: int): pass\n"
        )

        reason = self.stop()
        self.assertEqual(reason.count("[warning] py-duration-without-unit"), 1)
        self.assertEqual(reason.count("Description:"), 1)
        self.assertEqual(reason.count("Fix: Add the unit"), 1)
        self.assertIn("A numeric value has no unit in its name.", reason)
        self.assertIn(
            "Locations (3):\n"
            "    src/a.py:2:2 (2 matches)\n"
            "    src/a.py:10:10\n"
            "    src/z.py:1:1",
            reason,
        )

        path.write_text("# shifted\n" + path.read_text())
        self.assertIsNone(self.stop())
        path.write_text("def c(delay: int): pass\n" + path.read_text())
        self.assertIn("Locations (1):\n    src/a.py:1:1", self.stop())

    def test_identical_lines_each_have_a_location(self):
        path = self.repo / "src/a.py"
        path.write_text(
            "def a(\n    delay: int,\n): pass\n"
            "def b(\n    delay: int,\n): pass\n"
        )
        self.assertIn(
            "Locations (2):\n    src/a.py:2:2\n    src/a.py:5:5", self.stop()
        )
        path.write_text(path.read_text() + "def c(\n    delay: int,\n): pass\n")
        self.assertIn("Locations (1):\n    src/a.py:8:8", self.stop())

    def test_manual_scan_and_hook_share_ranges_and_keep_error_findings(self):
        (self.repo / "src/__main__.py").write_text("main()\n")
        (self.repo / "src/a.py").write_text(
            "def process(\n    data: dict[str, object],\n):\n    return data\n"
            "def retries(count: int | None):\n    return count or 2\n"
        )
        result = self.scan()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(
            result.stdout.splitlines()[0], "[error] py-main-discards-exit-code"
        )
        self.assertIn("Fix: Write `raise SystemExit(main())`.", result.stdout)
        self.assertIn("[warning] py-untyped-dict-signature", result.stdout)
        self.assertIn("src/a.py:1:4", result.stdout)
        self.assertIn("[info] py-optional-number-or-default", result.stdout)
        reason = self.stop()
        self.assertTrue(reason.endswith(result.stdout.split("\n\n[info]")[0]))
        self.assertNotIn("[info]", reason)

    def test_only_hook_limits_locations_and_keeps_other_rules_visible(self):
        (self.repo / "src/a.py").write_text(
            "".join(f"def f{i}(delay: int): pass\n" for i in range(22))
            + "def public(data: dict[str, object]): pass\n"
        )
        reason = self.stop()
        self.assertIn("Locations (20 of 22):", reason)
        self.assertIn("src/a.py:20:20", reason)
        self.assertNotIn("src/a.py:21:21", reason)
        self.assertIn("[warning] py-untyped-dict-signature", reason)
        self.assertIn("src/a.py:23:23", reason)

        result = self.scan("--filter", "^py-duration-")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Locations (22):", result.stdout)
        self.assertIn("src/a.py:22:22", result.stdout)
        self.assertNotIn("py-untyped-dict-signature", result.stdout)

    def test_manual_scan_distinguishes_clean_results_from_invalid_input(self):
        (self.repo / "src/a.py").write_text("x = 1\n")
        clean = self.scan()
        self.assertEqual(clean.returncode, 0, clean.stderr)
        self.assertEqual(clean.stdout, "")
        invalid = self.scan("--filter", "[")
        self.assertNotEqual(invalid.returncode, 0)
        self.assertIn("--filter", invalid.stderr)
        self.assertEqual(invalid.stdout, "")

    def test_skip_other_events_and_continuations_even_with_fresh_findings(self):
        (self.repo / "src/a.py").write_text("def f(delay: int): pass\n")
        self.assertIsNone(self.stop(hook_event_name="PostToolUse"))
        self.assertIsNone(self.stop(hook_event_name="SubagentStop"))
        self.assertIsNone(self.stop(stop_hook_active=True))
        self.assertIn("src/a.py", self.stop(turn_id="turn-1"))

    def test_handles_staged_changes_spaces_and_ignored_files(self):
        self.git("commit", "--allow-empty", "-qm", "init")
        (self.repo / ".gitignore").write_text("ignored.py\n")
        for name in ("src/a b.py", "ignored.py", "-new.py"):
            (self.repo / name).write_text("def f(delay: int): pass\n")
        self.git("add", "src/a b.py")
        reason = self.stop(cwd=str(self.repo / "src"))
        self.assertIn("src/a b.py:1", reason)
        self.assertIn("-new.py:1", reason)
        self.assertNotIn("ignored.py", reason)

    def test_first_commit_and_changes_after_previous_stop(self):
        path = self.repo / "src/a.py"
        path.write_text("def f(delay: int): pass\n")
        self.git("add", "src/a.py")
        self.assertIn("src/a.py:1", self.stop())
        path.write_text(path.read_text() + "def g(timeout: int): pass\n")
        reason = self.stop()
        self.assertIn("src/a.py:2", reason)
        self.assertNotIn("src/a.py:1", reason)

    def test_noop_outside_repo_or_when_clean(self):
        self.assertIsNone(self.stop(cwd=str(self.state)))
        self.git("commit", "--allow-empty", "-qm", "init")
        self.assertIsNone(self.stop())

    def test_only_scan_after_source_changes_even_without_findings(self):
        scanner = self.state / "ast-grep"
        scanner.write_text(
            '#!/bin/sh\necho hit >> "$XDG_CACHE_HOME/calls"\necho "[]"\n'
        )
        scanner.chmod(0o755)
        with patch.dict(os.environ, PATH=f"{self.state}:{os.environ['PATH']}"):
            (self.repo / "notes.md").write_text("notes\n")
            self.stop()
            calls = self.state / "calls"
            self.assertFalse(calls.exists())
            (self.repo / "src/a.py").write_text("x = 1\n")
            self.stop()
            self.stop()
            self.assertEqual(calls.read_text().splitlines(), ["hit"])
            (self.repo / "src/b.py").write_text("y = 2\n")
            self.stop()
            self.assertEqual(calls.read_text().splitlines(), ["hit", "hit"])


if __name__ == "__main__":
    unittest.main()
