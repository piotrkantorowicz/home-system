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
        (root / "e2e").mkdir()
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
                result, _ = self.run_ui_checks("--all", checks.get(failing, "none"))
                self.assertEqual(1 if failing else 0, result.returncode, result.stdout + result.stderr)
                summary = result.stdout.split("verify (all)")[1]
                for name in checks:
                    self.assertRegex(summary, rf"{name} +{'❌ FAIL' if name == failing else '✅ pass'}")

    def test_backend_files_that_ui_tests_read_run_the_ui_checks(self):
        # UI tests compare the texts with the tool catalogs, enums and names of the backend.
        for path in (
            "src/Modules/Demo/Demo.IntegrationTests/Mcp/tool-schemas.json",
            "src/Modules/Demo/Demo.Mcp/Demo.Mcp.csproj",
            "src/Modules/Demo/Demo.Domain/ValueObjects/Names.cs",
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
        result, _ = self.run_ui_checks("--staged")
        lines = result.stdout.splitlines()
        firsts = [i for i, line in enumerate(lines) if line.startswith("first ")]
        self.assertEqual(4, len(firsts))
        for i in firsts:
            self.assertEqual(lines[i].replace("first", "last", 1), lines[i + 1])

    def test_only_staged_leaves_out_the_production_build(self):
        result, staged = self.run_ui_checks("--staged")
        self.assertNotIn("npm run -s build", staged)
        self.assertRegex(result.stdout, r"ui build +⏭ skipped")
        _, everything = self.run_ui_checks("--all")
        self.assertIn("npm run -s build", everything)

    def test_staged_runs_the_related_ui_tests_and_those_that_read_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root, env = self.ui_repo(temp, "exit 0\n")
            subprocess.run(["git", "rm", "-q", "--cached", "src/ui/changed.ts"], cwd=root, check=True)
            source = root / "src/ui/src"
            source.mkdir()
            for name, text in {"used.ts": "used", "plain.test.ts": "plain", "reads.test.ts": "readFileSync()"}.items():
                (source / name).write_text(text + "\n")
            subprocess.run(["git", "add", "src/ui/src"], cwd=root, check=True)
            subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c",
                            "commit.gpgsign=false", "commit", "-qm", "test: add"], cwd=root, check=True)

            def vitest_calls():
                (root / "calls.log").unlink(missing_ok=True)
                result = subprocess.run(["bash", "scripts/verify.sh", "--staged"], cwd=root, env=env,
                                        capture_output=True, text=True)
                self.assertEqual(0, result.returncode, result.stdout + result.stderr)
                return [c for c in (root / "calls.log").read_text().splitlines() if "vitest" in c]

            (source / "used.ts").write_text("changed\n")
            subprocess.run(["git", "add", "src/ui/src/used.ts"], cwd=root, check=True)
            [call] = vitest_calls()
            self.assertIn("vitest related --run", call)
            self.assertIn("src/ui/src/used.ts", call)
            self.assertIn("src/ui/src/reads.test.ts", call)
            self.assertNotIn("plain.test.ts", call)

            # Vitest cannot follow these, so nothing may be left out.
            for path in ("src/ui/src/index.css", "src/ui/package.json", "src/ui/src/test/setup.ts"):
                with self.subTest(path=path):
                    (root / path).parent.mkdir(exist_ok=True)
                    (root / path).write_text("changed\n")
                    subprocess.run(["git", "add", path], cwd=root, check=True)
                    self.assertEqual(["npx vitest run --reporter=dot"], vitest_calls())
                    subprocess.run(["git", "rm", "-qf", "--cached", path], cwd=root, check=True)
            subprocess.run(["git", "rm", "-qf", "src/ui/src/used.ts"], cwd=root, check=True)
            self.assertEqual(["npx vitest run --reporter=dot"], vitest_calls())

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


class SkipTests(unittest.TestCase):
    """What passed is skipped until something it depends on changes. Stubs and their log are outside the repo."""

    UNIT = "src/Modules/Demo/Demo.UnitTests/Demo.UnitTests.csproj"
    INTEGRATION = "src/Modules/Demo/Demo.IntegrationTests/Demo.IntegrationTests.csproj"
    CODE = "src/Modules/Demo/Demo.Domain/Thing.cs"
    BACKEND = {"dotnet build (Demo)", "dotnet format", "Demo.UnitTests", "Demo.IntegrationTests"}
    UI = {"ui format:check", "ui lint", "ui type-check", "ui vitest", "ui build"}

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root, self.stubs, self.log = (Path(temp.name) / name for name in ("repo", "stubs", "calls.log"))
        self.root.mkdir()
        self.stubs.mkdir()
        self.env = {**os.environ, "PATH": f"{self.stubs}:{os.environ['PATH']}", "LOG": str(self.log)}
        self.stub()
        self.git("init", "-b", "main")
        (self.root / "scripts").mkdir()
        shutil.copy(SCRIPT, self.root / "scripts/verify.sh")
        self.write(".gitignore", "node_modules\n.env.local\nbin/\n")
        for path in (self.UNIT, self.INTEGRATION, self.CODE, "src/Modules/Demo/Demo.Domain/Old.cs", "src/ui/src/a.ts", "src/ui/src/b.ts", "e2e/a.spec.ts",
                     "src/Modules/Other/Other.UnitTests/Other.UnitTests.csproj"):
            self.write(path, "before\n")
        self.git("add", ".")
        self.git("commit", "-m", "test: fixture")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.git("switch", "-c", "fix/1-example")

    def git(self, *args):
        result = subprocess.run(
            ["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null",
             "-c", "commit.gpgsign=false", *args], cwd=self.root, capture_output=True, text=True)
        self.assertEqual(0, result.returncode, result.stderr)
        return result.stdout

    def write(self, path, text):
        (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        (self.root / path).write_text(text)

    def stub(self, body=""):
        for name in ("npm", "npx", "dotnet", "docker"):
            tool = self.stubs / name
            tool.write_text(f'#!/bin/sh\ncase "$*" in --version|info) echo "${{TOOL_VERSION:-1}}"; exit 0 ;; esac\n'
                            f'echo "{name} $*" >> "$LOG"\n{body}\nexit 0\n')
            tool.chmod(0o755)

    def verify(self, *args, expected=0, **env):
        """Runs the script; returns the checks that ran, those skipped as unchanged, and the output."""
        result = subprocess.run(["bash", "scripts/verify.sh", *args], cwd=self.root, env={**self.env, **env},
                                capture_output=True, text=True)
        output = result.stdout + result.stderr
        self.assertEqual(expected, result.returncode, output)
        ran, unchanged = set(), set()
        for line in result.stdout.split("════════ verify")[1].splitlines()[1:]:
            name = line[:40].strip()
            if "✅" in line or "❌" in line:
                ran.add(name)
            elif "nothing changed" in line:
                unchanged.add(name)
        return ran, unchanged, output

    def test_a_commit_after_a_green_branch_run_skips_everything(self):
        self.write(self.CODE, "after\n")
        self.write("src/ui/src/a.ts", "after\n")
        self.write("src/ui/src/b.ts", "after\n")
        self.write("e2e/a.spec.ts", "after\n")
        ran, unchanged, _ = self.verify("--branch")
        self.assertEqual((self.BACKEND | self.UI | {"e2e tsc"}, set()), (ran, unchanged))
        self.assertEqual("", self.git("diff", "--cached", "--name-only"), "the index of the user must not change")
        self.log.unlink()

        self.git("add", self.CODE, "src/ui/src/a.ts", "e2e/a.spec.ts")
        ran, unchanged, _ = self.verify("--staged", "--no-integration")
        self.assertEqual(set(), ran)
        self.assertEqual(self.BACKEND | self.UI | {"e2e tsc"} - {"ui build"},
                         unchanged | {"Demo.IntegrationTests", "ui build"})
        self.assertFalse(self.log.exists(), "no tool may run")

        self.git("add", ".")
        self.git("commit", "-m", "test: change")
        self.assertEqual(set(), self.verify("--branch")[0])

    def test_a_new_change_runs_only_the_checks_of_its_area_again(self):
        changes = {
            "unstaged": (self.BACKEND, lambda: self.write(self.CODE, "newer\n")),
            "staged": (self.BACKEND, lambda: (self.write(self.CODE, "staged\n"), self.git("add", self.CODE))),
            "untracked": (self.BACKEND, lambda: self.write("src/Modules/Demo/Demo.Domain/New.cs", "new\n")),
            "deleted": (self.BACKEND, lambda: (self.root / "src/Modules/Demo/Demo.Domain/Old.cs").unlink()),
            "tool version": (self.BACKEND, lambda: self.env.update(TOOL_VERSION="2")),
            "file mode": (self.BACKEND, lambda: (self.root / self.CODE).chmod(0o755)),
            "ui": (self.UI, lambda: self.write("src/ui/src/b.ts", "newer\n")),
            "ignored settings": (self.UI, lambda: self.write("src/ui/.env.local", "A=1\n")),
            "installed package": (self.UI, lambda: self.write("src/ui/node_modules/.package-lock.json", "{}\n")),
            "e2e package": ({"e2e tsc"}, lambda: self.write("e2e/node_modules/.package-lock.json", "{}\n")),
            "value object that a UI test reads": (
                self.BACKEND | self.UI, lambda: self.write("src/Modules/Demo/Demo.Domain/ValueObjects/Code.cs", "x\n")),
            "documentation": (set(), lambda: self.write("docs/page.md", "text\n")),
            "a root settings file": (self.BACKEND | self.UI | {"e2e tsc"}, lambda: self.write("global.json", "{}\n")),
            "verify.sh": (self.BACKEND | self.UI | {"e2e tsc"}, lambda: self.write(
                "scripts/verify.sh", SCRIPT.read_text() + "# changed\n")),
        }
        for path in (self.CODE, "src/ui/src/a.ts", "e2e/a.spec.ts"):
            self.write(path, "after\n")
        self.verify("--branch")
        for name, (expected, change) in changes.items():
            with self.subTest(change=name):
                change()
                self.assertEqual(expected, self.verify("--branch")[0])
        self.assertEqual(set(), self.verify("--branch")[0])

    def test_a_failed_check_is_not_remembered(self):
        for path in (self.CODE, "src/ui/src/a.ts"):
            self.write(path, "after\n")
        self.stub('case "$*" in *UnitTests*|*lint*) exit 1 ;; esac')
        self.verify("--branch", expected=1)
        self.assertEqual({"Demo.UnitTests", "ui lint", "dotnet build (Demo)"}, self.verify("--branch", expected=1)[0])
        self.stub()
        self.assertEqual({"Demo.UnitTests", "ui lint", "dotnet build (Demo)"}, self.verify("--branch")[0])
        self.assertEqual(set(), self.verify("--branch")[0])

    def test_an_interrupted_check_is_not_remembered(self):
        self.write("src/ui/src/a.ts", "after\n")
        self.stub('sleep 30 & wait')
        process = subprocess.Popen(["bash", "scripts/verify.sh", "--branch"], cwd=self.root, env=self.env,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.monotonic() + 10
        while not self.log.exists() or len(self.log.read_text().splitlines()) < 4:
            self.assertLess(time.monotonic(), deadline, "timed out")
            time.sleep(0.05)
        process.send_signal(signal.SIGTERM)
        self.assertEqual(143, process.wait(timeout=10))
        self.stub()
        self.assertEqual(self.UI, self.verify("--branch")[0])

    def test_tests_prove_nothing_without_a_build_of_the_same_run(self):
        self.write(self.CODE, "after\n")
        self.stub('case "$1" in build) exit 1 ;; esac')
        self.verify("--branch", expected=1)
        self.stub()
        self.assertEqual(self.BACKEND - {"dotnet format"}, self.verify("--branch")[0])
        self.write(self.CODE, "newer\n")
        self.verify("--branch", "--no-build")
        self.assertEqual(self.BACKEND - {"dotnet format"}, self.verify("--branch")[0])

    def test_a_change_during_the_run_is_not_remembered(self):
        self.write(self.CODE, "after\n")
        self.stub(f'case "$*" in *UnitTests*) echo "$$" > "{self.root / self.CODE}" ;; esac')
        output = self.verify("--branch")[2]
        self.assertIn("files changed during the run", output)
        self.stub()
        self.assertEqual(self.BACKEND, self.verify("--branch")[0])

    def test_a_run_without_integration_tests_does_not_count_as_one_with_them(self):
        self.write(self.CODE, "after\n")
        self.verify("--branch", "--no-integration")
        self.assertEqual(set(), self.verify("--branch", "--no-integration")[0])
        ran, unchanged, _ = self.verify("--branch")
        self.assertEqual({"dotnet build (Demo)", "Demo.IntegrationTests"}, ran)
        self.assertEqual({"dotnet format", "Demo.UnitTests"}, unchanged)

    def test_the_smaller_checks_of_the_hook_do_not_cover_the_full_ones(self):
        self.write("src/ui/src/a.ts", "after\n")
        self.write("src/ui/src/b.ts", "after\n")
        self.git("add", "src/ui/src/a.ts")
        self.verify("--staged")
        self.assertEqual(set(), self.verify("--staged")[0])
        # The same files on disk, but other tests are related to them.
        self.git("add", "src/ui/src/b.ts")
        self.assertEqual({"ui vitest"}, self.verify("--staged")[0])
        self.assertEqual({"ui lint", "ui vitest", "ui build"}, self.verify("--branch")[0])

    def test_format_covers_only_the_files_it_saw(self):
        other = "src/Modules/Other/Other.Domain/Thing.cs"
        self.write(self.CODE, "after\n")
        self.write(other, "after\n")
        self.git("add", self.CODE)
        self.verify("--staged")
        self.git("add", other)
        self.assertIn("dotnet format", self.verify("--staged")[0])
        # Both files passed in one run, then only the format of one more file is missing.
        self.git("reset", "-q", other)
        self.write("src/Modules/Demo/Demo.Domain/Old.cs", "after\n")
        self.git("add", self.CODE)
        self.verify("--staged")
        self.git("add", "src/Modules/Demo/Demo.Domain/Old.cs")
        self.assertEqual({"dotnet build (Demo)", "dotnet format"}, self.verify("--staged")[0],
                         "the format reads the output of the build")

    def test_fresh_runs_everything(self):
        self.write(self.CODE, "after\n")
        self.write("src/ui/src/a.ts", "after\n")
        self.verify("--branch")
        self.assertEqual((self.BACKEND | self.UI, set()), self.verify("--branch", "--fresh")[:2])

    def test_projects_run_in_parallel_up_to_the_limit(self):
        for number in range(4):
            self.write(f"src/Modules/Demo/Demo{number}.UnitTests/Demo{number}.UnitTests.csproj", "new\n")
        running = self.stubs / "running"
        running.mkdir()
        self.stub(f'case "$1" in test) touch "{running}/$$"; ls "{running}" | wc -l >> "{self.stubs}/counts"\n'
                  f'echo "first $3"; sleep 0.5; echo "last $3"; rm "{running}/$$"\n'
                  'case "$*" in *Demo2*) exit 1 ;; esac ;; esac')
        for limit in (1, 3):
            with self.subTest(limit=limit):
                (self.stubs / "counts").unlink(missing_ok=True)
                output = self.verify("--branch", "--fresh", expected=1, VERIFY_TEST_JOBS=str(limit))[2]
                self.assertEqual(limit, max(map(int, (self.stubs / "counts").read_text().split())))
                lines = output.splitlines()
                firsts = [i for i, line in enumerate(lines) if line.startswith("first ")]
                self.assertEqual(6, len(firsts))
                for i in firsts:
                    self.assertEqual(lines[i].replace("first", "last", 1), lines[i + 1])
                self.assertRegex(output, r"Demo2\.UnitTests +❌ FAIL")
                self.assertRegex(output, r"Demo3\.UnitTests +✅ pass")
        for limit in ("0", "many"):
            result = subprocess.run(["bash", "scripts/verify.sh"], cwd=self.root,
                                    env={**self.env, "VERIFY_TEST_JOBS": limit}, capture_output=True)
            self.assertEqual(64, result.returncode)


if __name__ == "__main__":
    unittest.main()
