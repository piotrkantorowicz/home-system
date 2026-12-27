"""Verify staged deletion routing using failing tool stubs, not a real stack."""

import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time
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

    def test_the_hook_checks_the_committed_files_however_they_were_chosen(self):
        for in_worktree in (False, True):
            for way, args in (("add", []), ("all", ["-a"]), ("file", ["src/ui/changed.ts"])):
                with self.subTest(in_worktree=in_worktree, way=way), tempfile.TemporaryDirectory() as temp:
                    root, env = self.ui_repo(temp, "exit 1\n")
                    def git(*command, cwd=root):
                        return subprocess.run(
                            ["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                             "-c", "commit.gpgsign=false", "-c", f"core.hooksPath={root}/hooks", *command],
                            cwd=cwd, env=env, capture_output=True, text=True)
                    (root / "e2e").mkdir()
                    (root / "e2e/other.spec.ts").write_text("before\n")
                    git("add", "e2e")
                    self.assertEqual(0, git("commit", "-m", "test: fixture").returncode)
                    checkout = root
                    if in_worktree:
                        checkout = root / "worktree"
                        self.assertEqual(0, git("worktree", "add", str(checkout), "-b", "fix/2-other").returncode)
                    hook = root / "hooks/pre-commit"
                    hook.parent.mkdir()
                    hook.write_text('#!/bin/sh\n"$(git rev-parse --show-toplevel)/scripts/verify.sh" --staged\n')
                    hook.chmod(0o755)
                    (checkout / "src/ui/changed.ts").write_text("after\n")
                    if way == "add":
                        git("add", "src/ui/changed.ts", cwd=checkout)
                    if way != "all":  # not part of these commits
                        (checkout / "e2e/other.spec.ts").write_text("after\n")
                    result = git("commit", "-m", "test: change", *args, cwd=checkout)
                    output = result.stdout + result.stderr
                    self.assertNotEqual(0, result.returncode, output)
                    self.assertIn("ui build", output)
                    self.assertNotIn("e2e tsc", output)

    def test_a_relative_index_path_counts_from_the_folder_of_the_caller(self):
        with tempfile.TemporaryDirectory() as temp:
            root, env = self.ui_repo(temp, "exit 0\n")
            (root / ".git/index").rename(root / "other-index")
            result = subprocess.run(
                ["bash", "../../scripts/verify.sh", "--staged"], cwd=root / "src/ui",
                env={**env, "GIT_INDEX_FILE": "../../other-index"}, capture_output=True, text=True)
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertIn("ui build", result.stdout)

    def test_an_unreadable_index_fails_the_script(self):
        with tempfile.TemporaryDirectory() as temp:
            root, env = self.ui_repo(temp, "exit 0\n")
            (root / "broken-index").write_text("this is not an index\n" * 10)
            result = subprocess.run(
                ["bash", "scripts/verify.sh", "--staged"], cwd=root,
                env={**env, "GIT_INDEX_FILE": "broken-index"}, capture_output=True, text=True)
            self.assertEqual(1, result.returncode, result.stdout + result.stderr)
            self.assertIn("cannot read the staged files", result.stderr)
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

    def ui_repo(self, temp, stub):
        """A repo with one staged UI file, and `stub` as the body of npm, npx and dotnet."""
        root = Path(temp)
        def git(*args):
            result = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)
            self.assertEqual(0, result.returncode, result.stderr)
        git("init", "-b", "feat/1-example")
        (root / "scripts").mkdir()
        shutil.copy(SCRIPT, root / "scripts/verify.sh")
        (root / "src/ui").mkdir(parents=True)
        (root / "src/ui/changed.ts").write_text("changed\n")
        git("add", ".")
        stubs = root / "stubs"
        stubs.mkdir()
        for name in ("npm", "npx", "dotnet"):
            tool = stubs / name
            tool.write_text(f'#!/bin/sh\necho "{name} $*" >> "{root}/calls.log"\n{stub}')
            tool.chmod(0o755)
        return root, {**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}"}

    def run_ui_checks(self, mode, failing="none"):
        """Run the UI checks with stubs; returns the result and the calls of the stubs."""
        with tempfile.TemporaryDirectory() as temp:
            # Two lines with a pause: they mix with those of other steps unless output is kept apart.
            root, env = self.ui_repo(
                temp, 'echo "first $*"; sleep 0.2; echo "last $*"\n'
                f'case "$*" in *"{failing}"*) exit 1 ;; esac\n')
            result = subprocess.run(["bash", "scripts/verify.sh", mode], cwd=root, env=env,
                                    capture_output=True, text=True)
            return result, (root / "calls.log").read_text().splitlines()

    def test_every_ui_check_runs_and_any_failure_fails_the_script(self):
        checks = {"ui format:check": "format:check", "ui lint": "lint", "ui type-check": "type-check",
                  "ui vitest": "vitest", "ui build": "build"}
        for failing in (None, *checks):
            with self.subTest(failing=failing):
                result, _ = self.run_ui_checks("--staged", checks.get(failing, "none"))
                self.assertEqual(1 if failing else 0, result.returncode, result.stdout + result.stderr)
                summary = result.stdout.split("verify (staged)")[1]
                for name in checks:
                    self.assertRegex(summary, rf"{name} +{'❌ FAIL' if name == failing else '✅ pass'}")

    def test_the_tool_catalog_and_tool_projects_run_the_ui_checks(self):
        # The UI names every assistant tool, and its test reads these backend files.
        for path in (
            "src/Modules/Demo/Demo.IntegrationTests/Mcp/tool-schemas.json",
            "src/Modules/Demo/Demo.Mcp/Demo.Mcp.csproj",
        ):
            with self.subTest(path=path), tempfile.TemporaryDirectory() as temp:
                root, env = self.ui_repo(temp, "exit 0\n")
                subprocess.run(["git", "rm", "-q", "--cached", "src/ui/changed.ts"], cwd=root, check=True)
                target = root / path
                target.parent.mkdir(parents=True)
                target.write_text("[]\n")
                subprocess.run(["git", "add", path], cwd=root, check=True)
                result = subprocess.run(["bash", "scripts/verify.sh", "--staged"], cwd=root, env=env,
                                        capture_output=True, text=True)
                self.assertIn("ui vitest", result.stdout, result.stdout + result.stderr)

    def test_output_of_parallel_checks_is_not_mixed(self):
        result, calls = self.run_ui_checks("--staged")
        lines = result.stdout.splitlines()
        firsts = [i for i, line in enumerate(lines) if line.startswith("first ")]
        self.assertEqual(5, len(firsts))
        for i in firsts:
            self.assertEqual(lines[i].replace("first", "last", 1), lines[i + 1])
        self.assertIn("build", calls[-1])

    def test_only_staged_lints_with_the_cache(self):
        _, staged = self.run_ui_checks("--staged")
        self.assertTrue(any("lint -- --cache" in call for call in staged), staged)
        _, everything = self.run_ui_checks("--all")
        self.assertIn("npm run -s lint", everything)

    def test_stale_lint_cache_does_not_fail_the_hook(self):
        with tempfile.TemporaryDirectory() as temp:
            root, env = self.ui_repo(
                temp, 'case "$*" in *"lint -- --cache"*) [ ! -e node_modules/.cache/eslint/stale ] ;; esac\n')
            stale = root / "src/ui/node_modules/.cache/eslint/stale"
            stale.parent.mkdir(parents=True)
            stale.touch()
            result = subprocess.run(["bash", "scripts/verify.sh", "--staged"], cwd=root, env=env,
                                    capture_output=True, text=True)
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertFalse(stale.exists())

    def test_a_signal_to_the_script_stops_the_steps_and_removes_their_logs(self):
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            with self.subTest(sig=sig), tempfile.TemporaryDirectory() as temp:
                # Like npm: the work is done by a child of the step.
                root, env = self.ui_repo(temp, 'sleep 30 & echo $! >> "$PIDS"; wait\n')
                logs, pids = root / "tmp", root / "pids"
                logs.mkdir()
                process = subprocess.Popen(
                    ["bash", "scripts/verify.sh", "--staged"], cwd=root,
                    env={**env, "TMPDIR": str(logs), "PIDS": str(pids)},
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    preexec_fn=lambda: signal.signal(signal.SIGINT, signal.SIG_DFL))
                self.wait_until(lambda: pids.exists() and len(pids.read_text().split()) == 4)
                process.send_signal(sig)
                self.assertEqual(128 + sig, process.wait(timeout=10))
                self.assertEqual([], list(logs.iterdir()))
                self.wait_until(lambda: not any(self.is_running(p) for p in pids.read_text().split()))

    @staticmethod
    def is_running(pid):
        state = subprocess.run(["ps", "-o", "stat=", "-p", pid], capture_output=True, text=True).stdout
        return bool(state.strip()) and not state.startswith("Z")

    def wait_until(self, condition):
        deadline = time.monotonic() + 10
        while not condition():
            self.assertLess(time.monotonic(), deadline, "timed out")
            time.sleep(0.05)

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

    def ui_repo(self, temp, stub):
        """A repo with one staged UI file, and `stub` as the body of npm, npx and dotnet."""
        root = Path(temp)
        def git(*args):
            result = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)
            self.assertEqual(0, result.returncode, result.stderr)
        git("init", "-b", "feat/1-example")
        (root / "scripts").mkdir()
        shutil.copy(SCRIPT, root / "scripts/verify.sh")
        (root / "src/ui").mkdir(parents=True)
        (root / "src/ui/changed.ts").write_text("changed\n")
        git("add", ".")
        stubs = root / "stubs"
        stubs.mkdir()
        for name in ("npm", "npx", "dotnet"):
            tool = stubs / name
            tool.write_text(f'#!/bin/sh\necho "{name} $*" >> "{root}/calls.log"\n{stub}')
            tool.chmod(0o755)
        return root, {**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}"}

    def run_ui_checks(self, mode, failing="none"):
        """Run the UI checks with stubs; returns the result and the calls of the stubs."""
        with tempfile.TemporaryDirectory() as temp:
            # Two lines with a pause: they mix with those of other steps unless output is kept apart.
            root, env = self.ui_repo(
                temp, 'echo "first $*"; sleep 0.2; echo "last $*"\n'
                f'case "$*" in *"{failing}"*) exit 1 ;; esac\n')
            result = subprocess.run(["bash", "scripts/verify.sh", mode], cwd=root, env=env,
                                    capture_output=True, text=True)
            return result, (root / "calls.log").read_text().splitlines()

    def test_every_ui_check_runs_and_any_failure_fails_the_script(self):
        checks = {"ui format:check": "format:check", "ui lint": "lint", "ui type-check": "type-check",
                  "ui vitest": "vitest", "ui build": "build"}
        for failing in (None, *checks):
            with self.subTest(failing=failing):
                result, _ = self.run_ui_checks("--staged", checks.get(failing, "none"))
                self.assertEqual(1 if failing else 0, result.returncode, result.stdout + result.stderr)
                summary = result.stdout.split("verify (staged)")[1]
                for name in checks:
                    self.assertRegex(summary, rf"{name} +{'❌ FAIL' if name == failing else '✅ pass'}")

    def test_output_of_parallel_checks_is_not_mixed(self):
        result, calls = self.run_ui_checks("--staged")
        lines = result.stdout.splitlines()
        firsts = [i for i, line in enumerate(lines) if line.startswith("first ")]
        self.assertEqual(5, len(firsts))
        for i in firsts:
            self.assertEqual(lines[i].replace("first", "last", 1), lines[i + 1])
        self.assertIn("build", calls[-1])

    def test_only_staged_lints_with_the_cache(self):
        _, staged = self.run_ui_checks("--staged")
        self.assertTrue(any("lint -- --cache" in call for call in staged), staged)
        _, everything = self.run_ui_checks("--all")
        self.assertIn("npm run -s lint", everything)

    def test_stale_lint_cache_does_not_fail_the_hook(self):
        with tempfile.TemporaryDirectory() as temp:
            root, env = self.ui_repo(
                temp, 'case "$*" in *"lint -- --cache"*) [ ! -e node_modules/.cache/eslint/stale ] ;; esac\n')
            stale = root / "src/ui/node_modules/.cache/eslint/stale"
            stale.parent.mkdir(parents=True)
            stale.touch()
            result = subprocess.run(["bash", "scripts/verify.sh", "--staged"], cwd=root, env=env,
                                    capture_output=True, text=True)
            self.assertEqual(0, result.returncode, result.stdout + result.stderr)
            self.assertFalse(stale.exists())

    def test_a_signal_to_the_script_stops_the_steps_and_removes_their_logs(self):
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            with self.subTest(sig=sig), tempfile.TemporaryDirectory() as temp:
                # Like npm: the work is done by a child of the step.
                root, env = self.ui_repo(temp, 'sleep 30 & echo $! >> "$PIDS"; wait\n')
                logs, pids = root / "tmp", root / "pids"
                logs.mkdir()
                process = subprocess.Popen(
                    ["bash", "scripts/verify.sh", "--staged"], cwd=root,
                    env={**env, "TMPDIR": str(logs), "PIDS": str(pids)},
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    preexec_fn=lambda: signal.signal(signal.SIGINT, signal.SIG_DFL))
                self.wait_until(lambda: pids.exists() and len(pids.read_text().split()) == 4)
                process.send_signal(sig)
                self.assertEqual(128 + sig, process.wait(timeout=10))
                self.assertEqual([], list(logs.iterdir()))
                self.wait_until(lambda: not any(self.is_running(p) for p in pids.read_text().split()))

    @staticmethod
    def is_running(pid):
        state = subprocess.run(["ps", "-o", "stat=", "-p", pid], capture_output=True, text=True).stdout
        return bool(state.strip()) and not state.startswith("Z")

    def wait_until(self, condition):
        deadline = time.monotonic() + 10
        while not condition():
            self.assertLess(time.monotonic(), deadline, "timed out")
            time.sleep(0.05)


if __name__ == "__main__":
    unittest.main()
