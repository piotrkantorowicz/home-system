"""Run otlp-smoke.sh against fake curl and dotnet: no API, no dashboard, no containers."""

import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "otlp-smoke.sh"

# The fake API is a shell with a child, like `dotnet run` and the app it starts.
DOTNET = """#!/bin/sh
[ "$FAKE_MODE" = dies ] && exit 3
/bin/sleep 60 &
echo "$$ $!" > "$FAKE_STATE/pids"
wait
"""

CURL = """
import os, sys
from pathlib import Path

state, mode = Path(os.environ["FAKE_STATE"]), os.environ["FAKE_MODE"]
args = sys.argv[1:]
url = args[-1]

def status(code):
    if "-w" in args:
        sys.stdout.write(str(code))
    sys.exit(0)

if ":5099/" in url:
    up = mode == "busy" or ((state / "pids").exists() and mode != "down")
    if not up:
        sys.exit(7)
    if "/health/live" in url:
        status(200)
    if "/api/households/me?secret=abc" in url:
        status(401)
    (state / "marker").write_text(url.split(":5099")[1])
    status(404)

if mode == "empty":
    sys.exit(0)
body = '{"service.name":"home-system-api","http.route":"/api/households/me"'
body += ',"url.path":"%s"' % (state / "marker").read_text()
if mode == "stale" and url.endswith("/traces"):
    body = '{"service.name":"home-system-api","http.route":"/api/households/me"'
if mode == "leak" and url.endswith("/traces"):
    body += ',"url.query":"secret=abc"'
if mode == "log-leak" and url.endswith("/logs"):
    body += ',"message":"?secret=abc"'
if mode == "probe" and url.endswith("/traces"):
    body += ',"url.path":"/health/live"'
print(body + "}")
"""


class OtlpSmokeTests(unittest.TestCase):
    def run_smoke(self, mode):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "curl").write_text(f"#!{sys.executable}\n{CURL}")
            (root / "dotnet").write_text(DOTNET)
            (root / "sleep").write_text("#!/bin/sh\nexec /bin/sleep 0.1\n")
            for name in ("curl", "dotnet", "sleep"):
                (root / name).chmod(0o755)
            result = subprocess.run(
                ["/bin/bash", str(SCRIPT)],
                env={**os.environ, "PATH": f"{root}:{os.environ['PATH']}", "TMPDIR": temp,
                     "FAKE_STATE": temp, "FAKE_MODE": mode, "OTLP_SMOKE_TRIES": "20"},
                capture_output=True, text=True, timeout=60,
            )
            pids = root / "pids"
            started = [int(pid) for pid in pids.read_text().split()] if pids.exists() else []
            for pid in started:
                self.assert_gone(pid)
            return result.returncode, result.stdout + result.stderr, started

    def assert_gone(self, pid):
        for _ in range(50):
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                return
            time.sleep(0.1)
        os.kill(pid, 9)
        self.fail(f"process {pid} is still running")

    def check(self, mode, code, message):
        returncode, output, started = self.run_smoke(mode)
        self.assertEqual(code, returncode, output)
        self.assertIn(message, output)
        return started

    def test_clean_export_passes_and_stops_the_api(self):
        self.assertEqual(2, len(self.check("ok", 0, "OK")))

    def test_query_string_in_traces_fails(self):
        self.check("leak", 1, "query string leaked into traces")

    def test_query_string_in_logs_fails(self):
        self.check("log-leak", 1, "query string leaked into logs")

    def test_traced_health_probe_fails(self):
        self.check("probe", 1, "health probe traced")

    def test_empty_answer_fails(self):
        self.check("empty", 1, "empty answer")

    def test_traces_of_an_earlier_run_fail(self):
        self.check("stale", 1, "this run's request is not in the traces")

    def test_api_that_never_answers_fails_and_is_stopped(self):
        self.check("down", 1, "API did not answer")

    def test_api_that_exits_fails(self):
        self.check("dies", 1, "API exited")

    def test_busy_port_fails_without_starting_an_api(self):
        self.assertEqual([], self.check("busy", 1, "already answers"))


if __name__ == "__main__":
    unittest.main()
