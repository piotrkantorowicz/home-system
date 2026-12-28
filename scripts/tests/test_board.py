"""Verify scripts/board.sh against a fake gh. No real board is touched."""

import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "board.sh"

# Like the real gh: -F turns a value made only of digits into a number, -f always sends a string,
# and an answer with errors goes to stdout, with the message on stderr and exit code 1.
FAKE_GH = r'''
import json, os, sys
from pathlib import Path

args = sys.argv[1:]
if args[:2] == ["repo", "view"]:
    print("octo/home")
    sys.exit()

fields = {}
for flag, pair in zip(args, args[1:]):
    if flag in ("-f", "-F"):
        name, value = pair.split("=", 1)
        fields[name] = int(value) if flag == "-F" and value.isdigit() else value


def refuse(message):
    print(json.dumps({"errors": [{"message": message}]}))
    print("gh: " + message, file=sys.stderr)
    sys.exit(1)


query = fields["query"]
if "updateProjectV2ItemFieldValue" in query:
    if os.environ.get("FAKE_REFUSAL"):
        refuse(os.environ["FAKE_REFUSAL"])
    if not isinstance(fields["option"], str):
        refuse("Variable $option of type String! was provided invalid value")
    Path(os.environ["FAKE_STATE"], "option").write_text(fields["option"])
    data = {"updateProjectV2ItemFieldValue": {"projectV2Item": {"id": "ITEM"}}}
elif "projectItems" in query:
    data = {"repository": {"issue": {"id": "ISSUE", "projectItems": {"nodes": [
        {"id": "ITEM", "project": {"number": 3}}]}}}}
else:
    data = {"user": {"projectV2": {"id": "PROJECT", "field": {"id": "FIELD", "options": [
        {"id": "47fc9ee4", "name": "In Progress"}, {"id": "98236657", "name": "Done"}]}}}}
print(json.dumps({"data": data}))
'''


class BoardStatusTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.state = Path(folder.name)
        gh = self.state / "gh"
        gh.write_text(f"#!{sys.executable}\n{FAKE_GH}")
        gh.chmod(0o755)

    def set_status(self, status, refusal=""):
        env = {key: value for key, value in os.environ.items() if not key.startswith("BOARD_")}
        env |= {"PATH": f"{self.state}{os.pathsep}{env['PATH']}", "BOARD_TOKEN": "fake",
                "FAKE_STATE": str(self.state), "FAKE_REFUSAL": refusal}
        return subprocess.run(["bash", str(SCRIPT), "status", "7", status], env=env,
                              capture_output=True, text=True, timeout=30)

    def test_sets_a_status_whatever_its_option_id_looks_like(self):
        for status, option in (("In Progress", "47fc9ee4"), ("Done", "98236657")):
            with self.subTest(status=status):
                result = self.set_status(status)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout, f"board: #7 → {status}\n")
                self.assertEqual((self.state / "option").read_text(), option)

    def test_a_refused_change_prints_the_reason_and_fails(self):
        result = self.set_status("Done", refusal="Resource not accessible")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "")
        self.assertIn("board: could not move #7 to Done: ", result.stderr)
        self.assertIn("Resource not accessible", result.stderr)


if __name__ == "__main__":
    unittest.main()
