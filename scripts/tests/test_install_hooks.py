"""The installed git hooks are copies: they run in every worktree, and a checkout does not change them."""

import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "hooks/install.sh"


class InstallHooksTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.root = self.base / "repo"
        self.root.mkdir()
        self.global_config = self.base / "gitconfig"
        self.global_config.write_text("[user]\nname = Test\nemail = test@example.invalid\n[commit]\ngpgsign = false\n")
        # Inside a hook git sets GIT_DIR and friends, which would point these commands at the real repo.
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env |= {"GIT_CONFIG_GLOBAL": str(self.global_config), "GIT_CONFIG_NOSYSTEM": "1"}
        self.git("init", "-q", "-b", "main")
        (self.root / "scripts/hooks").mkdir(parents=True)
        shutil.copy(SCRIPT, self.root / "scripts/hooks/install.sh")
        self.write_hook("pre-commit", "project")
        self.git("add", ".")
        self.git("commit", "-q", "-m", "test: fixture")

    def write_hook(self, name, word):
        hook = self.root / ".husky" / name
        hook.parent.mkdir(exist_ok=True)
        hook.write_text(f"#!/bin/sh\necho {word} >> '{self.base}/ran'\n")
        hook.chmod(0o755)

    def git(self, *args, cwd=None):
        result = subprocess.run(["git", *args], cwd=cwd or self.root, env=self.env, capture_output=True, text=True)
        self.assertEqual(0, result.returncode, result.stderr)
        return result.stdout.strip()

    def install(self, cwd=None):
        result = subprocess.run(["bash", "scripts/hooks/install.sh"], cwd=cwd or self.root, env=self.env,
                                capture_output=True, text=True)
        self.assertEqual(0, result.returncode, result.stderr)

    def ran(self):
        log = self.base / "ran"
        words = log.read_text().split() if log.exists() else []
        log.unlink(missing_ok=True)
        return words

    def commit(self, cwd=None):
        self.git("commit", "-q", "--allow-empty", "-m", "test: change", cwd=cwd)

    def test_hooks_run_in_the_checkout_and_in_a_worktree(self):
        self.install()
        self.commit()
        self.assertEqual(["project"], self.ran())
        worktree = self.base / "worktree"
        self.git("worktree", "add", "-q", str(worktree), "-b", "other")
        self.commit(worktree)
        self.assertEqual(["project"], self.ran())

    def test_installing_from_a_worktree_covers_the_main_checkout(self):
        worktree = self.base / "worktree"
        self.git("worktree", "add", "-q", str(worktree), "-b", "other")
        self.install(worktree)
        self.commit()
        self.assertEqual(["project"], self.ran())

    def test_switching_to_a_branch_keeps_the_installed_hooks(self):
        self.git("switch", "-q", "-c", "other")
        self.write_hook("pre-commit", "branch")
        self.write_hook("post-checkout", "branch")
        self.git("add", ".")
        self.git("commit", "-q", "-m", "test: other hooks")
        self.git("switch", "-q", "main")
        self.git("config", "core.hooksPath", ".husky")  # what an earlier setup left behind
        self.install()
        self.ran()
        self.git("switch", "-q", "other")
        self.assertEqual([], self.ran())
        self.commit()
        self.assertEqual(["project"], self.ran())

    def test_installing_again_updates_the_hooks(self):
        self.install()
        self.write_hook("pre-commit", "updated")
        self.install()
        self.commit()
        self.assertEqual(["updated"], self.ran())

    def test_a_hooks_path_in_the_users_settings_does_not_win(self):
        with self.global_config.open("a") as config:
            config.write(f"[core]\nhooksPath = {self.base}/elsewhere\n")
        self.install()
        self.commit()
        self.assertEqual(["project"], self.ran())


if __name__ == "__main__":
    unittest.main()
