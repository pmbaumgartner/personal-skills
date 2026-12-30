import json
import os
import shlex
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "bin" / "lint-hooks"
HOOK = ROOT / "lints" / "stop-hook"


class HookSetupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.codex = self.home / ".codex" / "hooks.json"
        self.claude = self.home / ".claude" / "settings.json"
        self.env = {**os.environ, "HOME": str(self.home)}
        for key in ("CODEX_HOME", "CLAUDE_CONFIG_DIR"):
            self.env.pop(key, None)

    def cli(self, *args, check=True):
        return subprocess.run(
            [str(CLI), *args], env=self.env, check=check, capture_output=True, text=True
        )

    def test_status_and_disable_do_not_create_files(self):
        self.cli("status")
        self.cli("disable")
        self.assertFalse(self.codex.exists())
        self.assertFalse(self.claude.exists())

    def test_both_round_trip_preserves_other_settings_and_hooks(self):
        other = {"hooks": [{"type": "command", "command": "echo unrelated"}]}
        config = {"hooks": {"Stop": [other], "SessionStart": [other]}}
        self.claude.parent.mkdir()
        original = {**config, "model": "example"}
        self.claude.write_text(json.dumps(original))
        self.claude.chmod(0o640)
        self.cli("enable")
        self.cli("enable")
        self.assertEqual(stat.S_IMODE(self.claude.stat().st_mode), 0o640)
        self.assertEqual(stat.S_IMODE(self.codex.stat().st_mode), 0o600)
        for path in (self.codex, self.claude):
            groups = json.loads(path.read_text())["hooks"]["Stop"]
            self.assertEqual(len(groups), 1 if path == self.codex else 2)
            (hook,) = groups[-1]["hooks"]
            self.assertEqual(hook["type"], "command")
            self.assertEqual(shlex.split(hook["command"]), [str(HOOK)])
        self.assertEqual(self.cli("status").stdout.count(": registered"), 2)
        self.cli("disable", "--agent", "claude")
        self.assertEqual(json.loads(self.claude.read_text()), original)
        self.assertIn("Stop", json.loads(self.codex.read_text())["hooks"])
        self.cli("disable")
        self.cli("disable")
        self.assertNotIn("Stop", json.loads(self.codex.read_text())["hooks"])
        self.assertEqual(json.loads(self.claude.read_text()), original)

    def test_preserves_neighbors_and_recognizes_old_manual_command(self):
        old = HOOK.with_name("claude-stop-hook")
        legacy = {"type": "command", "command": f"'{old}'", "timeout": 60}
        other = {"type": "command", "command": "/another/checkout/lints/stop-hook"}
        group = {"matcher": "*", "hooks": [legacy, other]}
        self.claude.parent.mkdir()
        original = json.dumps({"hooks": {"Stop": [group]}})
        self.claude.write_text(original)
        self.cli("enable", "--agent", "claude")
        self.assertEqual(self.claude.read_text(), original)
        self.cli("disable", "--agent", "claude")
        group["hooks"] = [other]
        self.assertEqual(json.loads(self.claude.read_text())["hooks"]["Stop"], [group])
        self.assertFalse(self.codex.exists())

    def test_bad_second_config_leaves_both_alone(self):
        self.claude.parent.mkdir()
        for invalid in ("{", "[]", '{"hooks": {"Stop": {}}}'):
            self.claude.write_text(invalid)
            result = self.cli("enable", check=False)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(str(self.claude), result.stderr)
            self.assertFalse(self.codex.exists())
            self.assertEqual(self.claude.read_text(), invalid)

    def test_alternate_config_directories_and_executable_hook(self):
        self.env["CODEX_HOME"] = str(self.home / "codex-test")
        self.env["CLAUDE_CONFIG_DIR"] = str(self.home / "claude-test")
        self.cli("enable")
        for path in (
            self.home / "codex-test/hooks.json",
            self.home / "claude-test/settings.json",
        ):
            entry = json.loads(path.read_text())["hooks"]["Stop"][0]["hooks"][0]
            response = subprocess.run(
                ["/bin/sh", "-c", entry["command"]],
                input=json.dumps(
                    {
                        "cwd": str(self.home),
                        "session_id": "test",
                        "hook_event_name": "Stop",
                        "stop_hook_active": False,
                    }
                ),
                check=True,
                capture_output=True,
                text=True,
                env=self.env,
            )
            self.assertEqual(json.loads(response.stdout), {})
        self.assertFalse(self.codex.exists())
        self.assertFalse(self.claude.exists())


if __name__ == "__main__":
    unittest.main()
