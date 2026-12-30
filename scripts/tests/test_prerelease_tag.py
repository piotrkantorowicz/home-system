"""The tag of a branch build: home-lab deploys it to staging and never promotes it."""

from pathlib import Path
import os
import re
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "prerelease-tag.sh"
# What the image workflows accept, and what home-lab accepts for staging and for promotion.
IMAGE_INPUT = re.compile(r"v[0-9]+\.[0-9]+\.[0-9]+-[a-z0-9-]+\.[0-9a-f]{7}")
STAGING = re.compile(r"v[0-9]+\.[0-9]+\.[0-9]+(-[a-z0-9.-]+)?|sha-[0-9a-f]{40}")
PROMOTE = re.compile(r"v[0-9]+\.[0-9]+\.[0-9]+|sha-[0-9a-f]{40}")


class PrereleaseTagTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = folder.name
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_SYSTEM=os.devnull)
        self.git("init", "-q")
        self.untagged = self.commit()
        self.git("tag", "v1.9.0")
        self.sha = self.commit()
        for tag in ("v1.10.0", "v1.11.0-rc.1", "vnext"):
            self.git("tag", tag)
        self.commit()
        self.git("tag", "v2.0.0")

    def git(self, *args):
        result = subprocess.run(["git", *args], cwd=self.repo, env=self.env, capture_output=True, text=True, check=True)
        return result.stdout.strip()

    def commit(self):
        self.git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "x")
        return self.git("rev-parse", "HEAD")

    def run_script(self, *args):
        return subprocess.run(["bash", str(SCRIPT), *args], cwd=self.repo, env=self.env, capture_output=True, text=True)

    def tag(self, branch):
        result = self.run_script(branch, self.sha)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.strip()

    def test_newest_reachable_release_branch_and_short_sha(self):
        self.assertEqual(self.tag("feat/762-assistant-panel"), f"v1.10.0-feat-762-assistant-panel.{self.sha[:7]}")

    def test_slug_is_lower_case_with_single_dashes(self):
        for branch, slug in {"Feat/7_A..B": "feat-7-a-b", "-x-/": "x", "fix/żółw-1": "fix-w-1", "___": "branch"}.items():
            with self.subTest(branch=branch):
                self.assertEqual(self.tag(branch), f"v1.10.0-{slug}.{self.sha[:7]}")

    def test_long_branch_keeps_the_sha(self):
        for branch in ("a" * 300, "ab-" * 100, "abc-" * 100):
            with self.subTest(branch=branch[:4]):
                tag = self.tag(branch)
                self.assertLessEqual(len(tag), 128)
                self.assertTrue(tag.endswith(f".{self.sha[:7]}"))
                self.assertNotIn("-.", tag)

    def test_goes_to_staging_but_never_to_prod(self):
        for branch in ("feat/1-x", "___", "a" * 300, "dependabot/npm_and_yarn/src/ui/x-1.2.3"):
            with self.subTest(branch=branch[:10]):
                tag = self.tag(branch)
                self.assertTrue(IMAGE_INPUT.fullmatch(tag))
                self.assertTrue(STAGING.fullmatch(tag))
                self.assertIsNone(PROMOTE.fullmatch(tag))

    def test_no_reachable_release_is_an_error(self):
        self.git("tag", "-d", "v1.9.0")
        result = self.run_script("feat/1-x", self.untagged)
        self.assertEqual(result.returncode, 1)
        self.assertIn("no release tag", result.stderr)

    def test_short_sha_is_refused(self):
        self.assertEqual(self.run_script("feat/1-x", self.sha[:7]).returncode, 64)


if __name__ == "__main__":
    unittest.main()
