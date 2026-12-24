"""Verify staged deletion routing using failing tool stubs, not a real stack."""

import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "verify.sh"


class VerifyTests(unittest.TestCase):
    def test_staged_deletions_run_checks_and_propagate_failure(self):
        for path, expected in (
            ("src/Modules/Demo/Demo.Domain/Required.cs", "dotnet build"),
            ("src/ui/src/required.ts", "ui build"),
            ("e2e/required.spec.ts", "e2e tsc"),
        ):
            with self.subTest(path=path), tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                def git(*args):
                    result = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)
                    self.assertEqual(0, result.returncode, result.stderr)
                git("init", "-b", "feat/1-example")
                (root / "scripts").mkdir()
                shutil.copy(SCRIPT, root / "scripts/verify.sh")
                target = root / path
                target.parent.mkdir(parents=True)
                target.write_text("required\n")
                git("add", ".")
                git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                    "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
                    "commit", "-m", "test: fixture")
                target.unlink()
                git("add", "-u")
                stubs = root / "stubs"
                stubs.mkdir()
                for name in ("dotnet", "npm", "npx"):
                    tool = stubs / name
                    tool.write_text("#!/bin/sh\nexit 1\n")
                    tool.chmod(0o755)
                result = subprocess.run(
                    ["bash", "scripts/verify.sh", "--staged"], cwd=root,
                    env={**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}"},
                    capture_output=True, text=True,
                )
                self.assertEqual(1, result.returncode, result.stdout + result.stderr)
                self.assertIn(expected, result.stdout)
                self.assertNotIn("nothing to verify", result.stdout)

    def test_module_only_change_builds_and_formats_only_that_module(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            def git(*args):
                result = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)
                self.assertEqual(0, result.returncode, result.stderr)
            git("init", "-b", "feat/1-example")
            (root / "scripts").mkdir()
            shutil.copy(SCRIPT, root / "scripts/verify.sh")
            changed = root / "src/Modules/Demo/Demo.Domain/Required.cs"
            changed.parent.mkdir(parents=True)
            changed.write_text("before\n")
            csproj = root / "src/Modules/Demo/Demo.UnitTests/Demo.UnitTests.csproj"
            csproj.parent.mkdir(parents=True)
            csproj.write_text("<Project />\n")
            (root / "src/Modules/Other/Other.UnitTests").mkdir(parents=True)
            (root / "src/Modules/Other/Other.UnitTests/Other.UnitTests.csproj").write_text("<Project />\n")
            git("add", ".")
            git("-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
                "commit", "-m", "test: fixture")
            changed.write_text("after\n")
            git("add", "-u")
            stubs = root / "stubs"
            stubs.mkdir()
            log = root / "dotnet.log"
            tool = stubs / "dotnet"
            # Copy any solution filter next to the log — verify.sh deletes it after the build.
            tool.write_text(
                f'#!/bin/sh\necho "$@" >> "{log}"\n'
                f'case "$2" in *.slnf) cp "$2" "{root}/built.slnf" ;; esac\nexit 0\n')
            tool.chmod(0o755)
            result = subprocess.run(
                ["bash", "scripts/verify.sh", "--staged"], cwd=root,
                env={**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}"},
                capture_output=True, text=True,
            )
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            calls = log.read_text().splitlines()
            self.assertRegex(" ".join(calls), r"build \S+\.slnf")
            self.assertNotIn("build HomeSystem.slnx", " ".join(calls))
            self.assertNotIn("Other.UnitTests", " ".join(calls))
            slnf = (root / "built.slnf").read_text()
            self.assertIn("src/Modules/Demo/Demo.UnitTests/Demo.UnitTests.csproj", slnf)
            self.assertNotIn("Other", slnf)
            self.assertIn("--include src/Modules/Demo/Demo.Domain/Required.cs", " ".join(calls))

    def make_epic_repo(self, root):
        """main <- epic/1-lane (adds e2e work), as remote-tracking refs, with a checked-out epic."""
        def git(*args):
            result = subprocess.run(
                ["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                 "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", *args],
                cwd=root, capture_output=True, text=True)
            self.assertEqual(0, result.returncode, result.stderr)

        def commit(path):
            target = root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("content\n")
            git("add", path)
            git("commit", "-m", f"test: add {target.name}")

        git("init", "-b", "main")
        (root / "scripts").mkdir()
        shutil.copy(SCRIPT, root / "scripts/verify.sh")
        (root / "e2e").mkdir()
        (root / "src/ui").mkdir(parents=True)
        commit("README.md")
        git("update-ref", "refs/remotes/origin/main", "HEAD")
        git("switch", "-c", "epic/1-lane")
        commit("e2e/epic.spec.ts")
        git("update-ref", "refs/remotes/origin/epic/1-lane", "HEAD")
        return git, commit

    def run_branch(self, root, *args):
        stubs = root / "stubs"
        stubs.mkdir(exist_ok=True)
        for name in ("dotnet", "npm", "npx"):
            tool = stubs / name
            tool.write_text("#!/bin/sh\nexit 0\n")
            tool.chmod(0o755)
        return subprocess.run(
            ["bash", "scripts/verify.sh", *args], cwd=root,
            env={**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}"},
            capture_output=True, text=True)

    def test_epic_child_is_compared_with_its_epic(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, commit = self.make_epic_repo(root)
            git("switch", "-c", "fix/2-child")
            commit("src/ui/child.ts")
            result = self.run_branch(root, "--branch")
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertIn("Comparing with origin/epic/1-lane", result.stdout)
            self.assertIn("ui build", result.stdout)
            self.assertNotIn("e2e tsc", result.stdout)

    def test_branch_from_main_is_compared_with_main(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, commit = self.make_epic_repo(root)
            git("switch", "-c", "fix/3-other", "main")
            commit("src/ui/other.ts")
            result = self.run_branch(root, "--branch")
            self.assertIn("Comparing with origin/main", result.stdout)
            self.assertIn("ui build", result.stdout)

    def test_branch_from_main_that_merged_an_epic_is_compared_with_main(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, commit = self.make_epic_repo(root)
            git("switch", "-c", "fix/3-other", "main")
            commit("src/ui/other.ts")
            git("merge", "--no-ff", "-m", "test: merge the epic", "epic/1-lane")
            result = self.run_branch(root, "--branch")
            self.assertIn("Comparing with origin/main", result.stdout)
            self.assertIn("e2e tsc", result.stdout)

    def test_epic_child_that_merged_a_newer_main_keeps_its_epic(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, commit = self.make_epic_repo(root)
            git("switch", "-c", "fix/2-child")
            commit("src/ui/child.ts")
            git("switch", "main")
            for number in range(3):
                commit(f"docs/{number}.md")
            git("update-ref", "refs/remotes/origin/main", "HEAD")
            git("switch", "fix/2-child")
            git("merge", "--no-ff", "-m", "test: merge main", "main")
            result = self.run_branch(root, "--branch")
            self.assertIn("Comparing with origin/epic/1-lane", result.stdout)

    def test_child_of_the_second_epic_is_compared_with_that_one(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, commit = self.make_epic_repo(root)
            git("switch", "-c", "epic/4-other", "main")
            commit("e2e/other.spec.ts")
            git("update-ref", "refs/remotes/origin/epic/4-other", "HEAD")
            git("switch", "-c", "fix/5-child")
            commit("src/ui/child.ts")
            result = self.run_branch(root, "--branch")
            self.assertIn("Comparing with origin/epic/4-other", result.stdout)
            self.assertNotIn("e2e tsc", result.stdout)

    def test_local_main_is_the_base_without_origin(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, commit = self.make_epic_repo(root)
            for ref in ("main", "epic/1-lane"):
                git("update-ref", "-d", f"refs/remotes/origin/{ref}")
            git("switch", "-c", "fix/3-other", "main")
            commit("src/ui/other.ts")
            result = self.run_branch(root, "--branch")
            self.assertIn("Comparing with main", result.stdout)
            self.assertIn("ui build", result.stdout)

    def test_epic_branch_is_compared_with_main(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, _ = self.make_epic_repo(root)
            for detached in (False, True):
                with self.subTest(detached=detached):
                    if detached:
                        git("switch", "--detach")
                    result = self.run_branch(root, "--branch")
                    self.assertIn("Comparing with origin/main", result.stdout)
                    self.assertIn("e2e tsc", result.stdout)

    def test_base_argument(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            git, commit = self.make_epic_repo(root)
            git("switch", "-c", "fix/2-child")
            commit("src/ui/child.ts")
            result = self.run_branch(root, "--branch", "--base", "origin/main")
            self.assertIn("Comparing with origin/main", result.stdout)
            self.assertIn("e2e tsc", result.stdout)
            for args in (["--base", "origin/missing"], ["--base"], ["--staged", "--base", "origin/main"]):
                with self.subTest(args=args):
                    self.assertEqual(64, self.run_branch(root, *args).returncode)


if __name__ == "__main__":
    unittest.main()
