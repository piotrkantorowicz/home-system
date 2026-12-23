"""Run check-agent-config-sync.sh on a minimal repo."""

from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "check-agent-config-sync.sh"


class AgentConfigSyncTests(unittest.TestCase):
    def run_check(self, prepare=lambda root: None):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            result = subprocess.run(["git", "init"], cwd=root, capture_output=True, text=True)
            self.assertEqual(0, result.returncode, result.stderr)
            for doc, prefix in (("CLAUDE.md", "/"), ("AGENTS.md", "$")):
                (root / doc).write_text(f"## Commands\n\nmake\n\n## Skills\n\ndocs/rules/a.md `{prefix}demo`\n")
            (root / "docs/rules").mkdir(parents=True)
            (root / "docs/rules/a.md").write_text("rule\n")
            (root / ".agents/skills/demo").mkdir(parents=True)
            (root / ".claude/skills").mkdir(parents=True)
            (root / ".claude/skills/demo").symlink_to("../../.agents/skills/demo")
            (root / ".claude/skills/single-file.md").write_text("skill\n")
            prepare(root)
            result = subprocess.run(["bash", str(SCRIPT)], cwd=root, capture_output=True, text=True)
            return result.returncode, result.stdout + result.stderr

    def test_repo_in_sync_passes(self):
        code, output = self.run_check()
        self.assertEqual(0, code, output)

    def test_section_difference_is_shown(self):
        code, output = self.run_check(
            lambda root: (root / "AGENTS.md").write_text("## Commands\n\nother\n\n## Skills\n\ndocs/rules/a.md `$demo`\n"))
        self.assertEqual(1, code, output)
        self.assertIn("Section '## Commands' differs", output)
        self.assertIn("+other", output)

    def test_dead_skill_link_fails_and_is_named(self):
        code, output = self.run_check(
            lambda root: (root / ".claude/skills/gone-skill").symlink_to("../../.agents/skills/gone-skill"))
        self.assertEqual(1, code, output)
        self.assertIn(".claude/skills/gone-skill", output)
        self.assertNotIn(".claude/skills/demo", output)


if __name__ == "__main__":
    unittest.main()
