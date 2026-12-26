"""The rule doc guard counts the reads of the agent that makes the edit, in any worktree of the repo."""

from pathlib import Path
import json
import subprocess
import tempfile
import unittest


HOOK = Path(__file__).resolve().parents[1] / "hooks/guard-rules.sh"
DOC = "docs/rules/frontend-react-typescript.md"
FILE = "src/ui/src/shared/new/Button.tsx"
AGENT = "a1b2c3"


class GuardRulesTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp = Path(temp.name).resolve()
        self.repo = self.new_repo("repo")
        self.worktree = self.temp / "worktree"
        self.git(self.repo, "worktree", "add", "-q", "-b", "fix/1-example", str(self.worktree))
        self.transcript = self.temp / "session.jsonl"
        self.transcript.write_text("")

    def git(self, cwd, *args):
        subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True)

    def new_repo(self, name):
        repo = self.temp / name
        (repo / DOC).parent.mkdir(parents=True)
        (repo / DOC).write_text("rules\n")
        self.git(repo, "init", "-q", "-b", "main")
        self.git(repo, "add", ".")
        self.git(repo, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                 "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "test: fixture")
        return repo

    def record_read(self, doc, agent=None, failed=False, folder="."):
        path = self.transcript
        if agent:
            path = self.temp / "session/subagents" / folder / f"agent-{agent}.jsonl"
            path.parent.mkdir(parents=True, exist_ok=True)
        lines = [
            {"type": "assistant", "message": {"content": [
                {"type": "tool_use", "id": "t1", "name": "Read", "input": {"file_path": str(doc)}}]}},
            {"type": "user", "message": {"content": [
                {"type": "tool_result", "tool_use_id": "t1", "is_error": failed, "content": "rules"}]}},
        ]
        path.write_text("".join(json.dumps(line) + "\n" for line in lines))

    def edit(self, file, agent=None, cwd=None):
        event = {"transcript_path": str(self.transcript), "tool_input": {"file_path": str(file)}}
        if agent:
            event["agent_id"] = agent
        return subprocess.run(["bash", str(HOOK)], cwd=cwd or self.repo, input=json.dumps(event),
                              capture_output=True, text=True)

    def assert_allowed(self, result):
        self.assertEqual((0, ""), (result.returncode, result.stderr))

    def assert_refused(self, result):
        self.assertEqual(2, result.returncode)
        self.assertIn(f"read {DOC} before editing {FILE}", result.stderr)

    def test_main_session_needs_its_own_read(self):
        self.assert_refused(self.edit(self.repo / FILE))
        self.record_read(self.repo / DOC)
        self.assert_allowed(self.edit(self.repo / FILE))

    def test_failed_read_does_not_count(self):
        self.record_read(self.repo / DOC, failed=True)
        self.assert_refused(self.edit(self.repo / FILE))

    def test_subagent_passes_with_its_own_read(self):
        self.record_read(self.repo / DOC, agent=AGENT)
        self.assert_allowed(self.edit(self.repo / FILE, agent=AGENT))

    def test_transcript_in_a_deeper_folder_is_found(self):
        self.record_read(self.repo / DOC, agent=AGENT, folder="workflows/run-1")
        self.assert_allowed(self.edit(self.repo / FILE, agent=AGENT))

    def test_subagent_is_refused_when_only_others_read(self):
        self.record_read(self.repo / DOC)
        self.assert_refused(self.edit(self.repo / FILE, agent=AGENT))
        self.record_read(self.repo / DOC, agent="other")
        self.assert_refused(self.edit(self.repo / FILE, agent=AGENT))

    def test_main_session_is_refused_when_only_a_subagent_read(self):
        self.record_read(self.repo / DOC, agent=AGENT)
        self.assert_refused(self.edit(self.repo / FILE))

    def test_read_in_any_worktree_counts_in_every_worktree(self):
        for read_in in (self.repo, self.worktree):
            for edited_in in (self.repo, self.worktree):
                for cwd in (self.repo, self.worktree):
                    with self.subTest(read=read_in.name, edited=edited_in.name, cwd=cwd.name):
                        self.record_read(read_in / DOC, agent=AGENT)
                        self.assert_allowed(self.edit(edited_in / FILE, agent=AGENT, cwd=cwd))

    def test_file_in_another_worktree_is_guarded(self):
        self.assert_refused(self.edit(self.worktree / FILE, cwd=self.repo))

    def test_doc_of_another_repo_does_not_count(self):
        self.record_read(self.new_repo("other") / DOC)
        self.assert_refused(self.edit(self.repo / FILE))

    def test_file_without_a_rule_is_allowed(self):
        for file in ("README.md", DOC, "src/ui/src/shared/generated/schema.ts"):
            with self.subTest(file=file):
                self.assert_allowed(self.edit(self.worktree / file, cwd=self.repo))


if __name__ == "__main__":
    unittest.main()
