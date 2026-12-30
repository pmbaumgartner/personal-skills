import importlib.machinery
import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

loader = importlib.machinery.SourceFileLoader(
    "skills_cli", str(Path(__file__).resolve().parents[1] / "bin" / "skills")
)
spec = importlib.util.spec_from_loader(loader.name, loader)
cli = importlib.util.module_from_spec(spec)
loader.exec_module(cli)


class ActivationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.sources = root / "sources"
        self.active = root / "active"
        self.target = self.sources / "example"
        self.target.mkdir(parents=True)
        (self.target / "SKILL.md").write_text("example skill\n")
        self.active.mkdir()
        self.agents = root / "AGENTS.md"
        self.patcher = patch.multiple(
            cli, SOURCES=self.sources, ACTIVE=self.active, AGENTS=self.agents
        )
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def test_enable_and_disable_preserve_source(self):
        cli.enable("example")
        cli.enable("example")
        self.assertEqual((self.active / "example").resolve(), self.target.resolve())
        cli.disable("example")
        cli.disable("example")
        self.assertFalse((self.active / "example").is_symlink())
        self.assertEqual((self.target / "SKILL.md").read_text(), "example skill\n")

    def test_existing_directory_is_never_overwritten_or_deleted(self):
        existing = self.active / "example"
        existing.mkdir()
        (existing / "keep").write_text("keep\n")
        for action in (cli.enable, cli.disable):
            with self.assertRaises(ValueError):
                action("example")
            self.assertEqual((existing / "keep").read_text(), "keep\n")

    def test_foreign_links_including_broken_links_are_protected(self):
        existing = self.active / "example"
        for destination in (self.sources, self.sources / "missing"):
            existing.symlink_to(destination)
            for action in (cli.enable, cli.disable):
                with self.assertRaises(ValueError):
                    action("example")
                self.assertEqual(existing.readlink(), destination)
            existing.unlink()

    def test_names_cannot_escape_the_activation_directory(self):
        for name in ("../example", "/tmp/example", "example/other"):
            for action in (cli.enable, cli.disable):
                with self.assertRaises(ValueError):
                    action(name)

    def test_invocation_sets_both_agents_and_preserves_other_content(self):
        skill = self.target / "SKILL.md"
        skill.write_text(
            "---\nname: example\ndisable-model-invocation: false\n---\n\n"
            "disable-model-invocation: body text\n"
        )
        codex = self.target / "agents" / "openai.yaml"
        codex.parent.mkdir()
        codex.write_text('interface:\n  display_name: "Example"\n')

        cli.invocation("example", "manual")
        self.assertEqual(
            skill.read_text(),
            "---\nname: example\ndisable-model-invocation: true\n---\n\n"
            "disable-model-invocation: body text\n",
        )
        self.assertEqual(
            codex.read_text(),
            'interface:\n  display_name: "Example"\n'
            "policy:\n  allow_implicit_invocation: false\n",
        )

        cli.invocation("example", "auto")
        self.assertIn("disable-model-invocation: false\n---", skill.read_text())
        self.assertTrue(
            codex.read_text().endswith("  allow_implicit_invocation: true\n")
        )

    def add_skill(self, name):
        target = self.sources / name
        target.mkdir(exist_ok=True)
        (target / "SKILL.md").write_text(f"---\nname: {name}\n---\n\n{name} skill\n")

    def test_pin_and_unpin_change_only_the_pinned_block(self):
        self.add_skill("example")
        self.add_skill("other")
        self.agents.write_text("## Mine\n\nKeep this line.")

        cli.pin("example")
        cli.pin("example")
        self.assertTrue((self.active / "example").is_symlink())
        self.assertEqual(cli.pinned(), ["example"])
        text = self.agents.read_text()
        self.assertTrue(
            text.startswith("## Mine\n\nKeep this line.\n\n<!-- skills:pinned:start")
        )
        self.assertIn(
            "load these skills and follow them throughout: `example`.\n"
            "Do not mention loading or using these skills unless the user asks.\n",
            text,
        )

        cli.pin("other")
        self.assertEqual(cli.pinned(), ["example", "other"])
        self.assertIn("throughout: `example`, `other`.\n", self.agents.read_text())

        cli.unpin("example")
        cli.unpin("example")
        self.assertEqual(cli.pinned(), ["other"])
        self.assertTrue((self.active / "example").is_symlink())

        cli.unpin("other")
        self.assertEqual(self.agents.read_text(), "## Mine\n\nKeep this line.\n")

    def test_repin_refreshes_an_old_prompt_without_changing_the_pins(self):
        self.add_skill("example")
        self.agents.write_text(
            "Above.\n<!-- skills:pinned:start -->\n## Pinned skills\n\n"
            "Before your first reply in each conversation, load these skills and "
            "follow them throughout: `other`, `example`.\n"
            "<!-- skills:pinned:end -->\nBelow.\n"
        )

        cli.pin("example")

        self.assertEqual(cli.pinned(), ["other", "example"])
        self.assertIn(
            "Do not mention loading or using these skills unless the user asks.\n"
            "<!-- skills:pinned:end -->\nBelow.\n",
            self.agents.read_text(),
        )

    def test_pin_edits_a_moved_block_in_place(self):
        self.add_skill("example")
        self.add_skill("other")
        cli.pin("example")
        block = self.agents.read_text()
        self.agents.write_text("Above.\n" + block + "Below.\n")

        cli.pin("other")
        text = self.agents.read_text()
        self.assertTrue(text.startswith("Above.\n<!-- skills:pinned:start"))
        self.assertTrue(text.endswith("<!-- skills:pinned:end -->\nBelow.\n"))

        cli.unpin("example")
        cli.unpin("other")
        self.assertEqual(self.agents.read_text().split(), ["Above.", "Below."])

    def test_pinned_skill_stays_loadable(self):
        self.add_skill("example")
        cli.invocation("example", "manual")
        with self.assertRaises(ValueError):
            cli.pin("example")
        self.assertFalse(self.agents.exists())
        self.assertFalse((self.active / "example").exists())

        cli.invocation("example", "auto")
        cli.pin("example")
        with self.assertRaises(ValueError):
            cli.invocation("example", "manual")
        self.assertEqual(cli.invocation_modes(self.target), ("auto", "auto"))

        cli.disable("example")
        self.assertEqual(cli.pinned(), [])
        self.assertFalse((self.active / "example").exists())

    def test_update_does_not_pull_dirty_checkout(self):
        with (
            patch.object(cli, "git", return_value=" M skills/example/SKILL.md"),
            patch.object(cli.subprocess, "run") as run,
            self.assertRaises(ValueError),
        ):
            cli.update()
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
