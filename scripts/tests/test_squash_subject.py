"""The PR title check lints the subject that the merge puts on the base branch."""

from pathlib import Path
import os
import subprocess
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "squash-subject.sh"


class SquashSubjectTests(unittest.TestCase):
    def subject(self, title, head, number="1110"):
        env = {**os.environ, "PR_TITLE": title, "PR_NUMBER": number, "HEAD": head}
        result = subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True, check=True)
        return result.stdout

    def test_squashed_branch_gets_the_pr_number(self):
        for head in ("fix/12-total", "dependabot/nuget/x-1.0", "feat/12-epic/list"):
            with self.subTest(head=head):
                self.assertEqual(self.subject("fix(x): round it", head), "fix(x): round it (#1110)\n")

    def test_epic_keeps_its_title(self):
        for head in ("epic/12-goal", "epic/12-goal-v2"):
            with self.subTest(head=head):
                self.assertEqual(self.subject("feat(x): goal", head), "feat(x): goal\n")

    def test_title_is_not_interpreted(self):
        title = "fix(x): keep \"quotes\", $(id), `id`, %s and \\n"
        self.assertEqual(self.subject(title, "fix/12-total"), f"{title} (#1110)\n")

    def test_missing_number_is_an_error(self):
        with self.assertRaises(subprocess.CalledProcessError) as raised:
            self.subject("fix(x): round it", "fix/12-total", number="")
        self.assertIn("PR_NUMBER", raised.exception.stderr)


if __name__ == "__main__":
    unittest.main()
