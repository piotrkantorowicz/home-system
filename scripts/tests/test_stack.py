"""Verify scripts/stack.sh against fake docker, dotnet, npm and curl. No real stack is touched."""

import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "stack.sh"

INFRA = ["authentik-db", "authentik-redis", "authentik-server", "authentik-worker", "dietplanner-db",
         "notifications-db", "household-db", "budget-db", "investments-db"]
PHOTOS = ["recipe-image-storage"]
PHOTO_KEYS = ["RECIPE_IMAGE_STORAGE_ACCESS_KEY", "RECIPE_IMAGE_STORAGE_SECRET_KEY"]
PROFILES = ["diet-planner", "notifications", "household", "budget", "investments", "observability"]

ENV = {
    "AUTHENTIK_SECRET_KEY": "secret-0",
    "AUTHENTIK_DB_PASSWORD": "secret-1",
    "AUTHENTIK_REDIS_PASSWORD": "secret-2",
    "AUTHENTIK_BOOTSTRAP_PASSWORD": "secret-3",
    "AUTHENTIK_BOOTSTRAP_EMAIL": "secret-4@example.invalid",
    "E2E_USER_PASSWORD": "secret-5",
    "DIETPLANNER_DB_PASSWORD": '"secret 6"',
    "NOTIFICATIONS_DB_PASSWORD": "secret-7",
    "HOUSEHOLD_DB_PASSWORD": "secret-8",
    "BUDGET_DB_PASSWORD": "secret-9",
    "INVESTMENTS_DB_PASSWORD": "secret-10",
    "RECIPE_IMAGE_STORAGE_ACCESS_KEY": "secret-11",
    "RECIPE_IMAGE_STORAGE_SECRET_KEY": "secret-12",
}

# One program behind the four names. Its state is a folder:
#   calls.log          one JSON line per call
#   running            the Compose services that run
#   ids                service=container id, new for every created container
#   listening-<name>   the fake API or UI is up
#   curl-failures      this many calls of curl still fail
#   blueprint-failures   the sign-in is not set up yet, and applying the blueprint still fails this many times
#   blueprint-hangs      applying the blueprint never returns; the file gets its process id
#   fail-migrate, fail-server, never-ready   switches set by a test
FAKE = r'''
import json, os, signal, subprocess, sys, time
from pathlib import Path

state = Path(os.environ["FAKE_STATE"])
name, args = Path(sys.argv[0]).name, sys.argv[1:]
keep = ("ConnectionStrings__", "OTEL_", "OTLP_", "VITE_", "Mcp__", "Assistant__", "Authentication__", "DietPlanner__", "AWS_")
with open(state / "calls.log", "a") as log:
    log.write(json.dumps({"tool": name, "args": args, "cwd": os.getcwd(),
                          "env": {k: v for k, v in os.environ.items() if k.startswith(keep)}}) + "\n")
running_file = state / "running"
running = running_file.read_text().split() if running_file.exists() else []


def container_id(service):
    file = state / "ids"
    ids = dict(line.split("=") for line in file.read_text().split()) if file.exists() else {}
    if service not in ids:
        ids[service] = os.urandom(6).hex()
        file.write_text("\n".join(f"{k}={v}" for k, v in ids.items()))
    return ids[service]


def listens(part):
    if not (state / f"listening-{part}").exists():
        return False
    pid = int((state / f"{part}.pids").read_text().split()[0])
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def serve(part):
    if (state / "fail-server").exists():
        print("server broke")
        sys.exit(1)
    child = subprocess.Popen(["sleep", "300"])
    (state / f"{part}.pids").write_text(f"{os.getpid()} {child.pid}")
    print(f"{part} log line", flush=True)
    if not (state / "never-ready").exists():
        (state / f"listening-{part}").touch()
    time.sleep(300)


if name == "docker":
    if args[0] == "info":
        sys.exit(0)
    rest = [a for a in args if a in ("up", "ps", "stop", "rm", "down", "logs", "config", "exec")]
    command = rest[0]
    services = [a for a in args[args.index(command) + 1:] if a.endswith(("-db", "-redis", "-server", "-worker", "-dashboard", "-storage"))]
    if command == "ps":
        for service in running:
            print(f"{service} running {container_id(service)} " + ("healthy" if service.endswith(("-db", "-redis")) else ""))
    elif command == "up":
        running_file.write_text(" ".join(running + [s for s in services if s not in running]))
    elif command == "stop":
        running_file.write_text(" ".join(s for s in running if s not in services))
    elif command == "down":
        running_file.write_text("")
    elif command == "exec":
        if (state / "blueprint-hangs").exists():
            (state / "blueprint-hangs").write_text(str(os.getpid()))
            time.sleep(300)
        failures = state / "blueprint-failures"
        left = int(failures.read_text())
        if left > 0:
            failures.write_text(str(left - 1))
            print("flow is missing")
            sys.exit(1)
        failures.unlink()
    elif command == "config":
        print("dietplanner_db_data\nbudget_db_data")
elif name == "dotnet":
    if args[-1] == "migrate":
        if (state / "fail-migrate").exists():
            print("migration broke")
            sys.exit(1)
        sys.exit(0)
    serve("api")
elif name == "npm":
    if args[-1:] == ["ci"]:
        sys.exit(0)
    serve("ui")
elif name == "curl":
    url = args[-1]
    failures = state / "curl-failures"
    left = int(failures.read_text()) if failures.exists() else 0
    if left > 0:
        failures.write_text(str(left - 1))
        sys.exit(7)
    if "/home-system-recipe-images" in url:
        # HEAD, then PUT; the keys come through stdin.
        (state / "bucket-stdin").write_text(sys.stdin.read())
        bucket = state / "bucket"
        if (state / "bucket-refused").exists():
            print("403", end="")
        elif "PUT" in args:
            bucket.touch()
            print("200", end="")
        else:
            print("200" if bucket.exists() else "404", end="")
        sys.exit(0)
    if url.startswith("http://127.0.0.1:"):
        up = "recipe-image-storage" in running
    elif url.endswith("/health/ready"):
        up = listens("api")
    elif "openid-configuration" in url or url.endswith("/-/health/ready/"):
        up = "authentik-server" in running
        if "openid-configuration" in url:
            up = up and not (state / "blueprint-failures").exists()
    elif url.startswith("http://localhost:" + os.environ["FAKE_DASHBOARD_PORT"]):
        up = "aspire-dashboard" in running
    else:
        up = listens("ui") or (state / "foreign-ui").exists()
        print("<title>Other</title>" if (state / "foreign-ui").exists() else "<title>HomeSystem</title>")
    sys.exit(0 if up else 7)
'''


def alive(pid):
    state = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    return bool(state) and not state.startswith("Z")


class StackTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name).resolve()
        self.root, self.state, self.stubs = base / "repo", base / "state", base / "stubs"
        for folder in (self.root / "scripts", self.root / "infrastructure", self.root / "src/ui/node_modules",
                       self.state, self.stubs):
            folder.mkdir(parents=True)
        (self.root / "src/ui/package-lock.json").write_text("{}\n")
        (self.root / "src/ui/node_modules/.package-lock.json").write_text("{}\n")
        self.ports = {}
        text = SCRIPT.read_text() if SCRIPT.exists() else ""
        # Free ports instead of the real ones, so the tests also run next to a real stack.
        text = re.sub(r"^(\w+_port)=\d+$", self._free_port, text, flags=re.M)
        if text:
            (self.root / "scripts/stack.sh").write_text(text)
        (self.root / "infrastructure/docker-compose.yml").write_text("services: {}\n")
        (self.root / "infrastructure/docker-compose.image-storage.yml").write_text("services: {}\n")
        (self.root / "infrastructure/.env.example").write_text("AUTHENTIK_SECRET_KEY=\n")
        (self.root / ".gitignore").write_text(".env\n.stack/\nnode_modules\n")
        self.write_env(ENV)
        self.git("init", "-q", "-b", "main")
        self.git("add", ".")
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "core.hooksPath=/dev/null",
                 "-c", "commit.gpgsign=false", "commit", "-q", "-m", "test: fixture")
        for name in ("docker", "dotnet", "npm", "curl"):
            tool = self.stubs / name
            tool.write_text(f"#!{sys.executable}\n{FAKE}")
            tool.chmod(0o755)
        self.addCleanup(self.kill_servers)

    def _free_port(self, match):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            self.ports[match[1]] = probe.getsockname()[1]
        return f"{match[1]}={self.ports[match[1]]}"

    def git(self, *args):
        result = subprocess.run(["git", *args], cwd=self.root, capture_output=True, text=True)
        self.assertEqual(0, result.returncode, result.stderr)

    def write_env(self, values):
        (self.root / "infrastructure/.env").write_text("".join(f"{k}={v}\n" for k, v in values.items()))

    def kill_servers(self):
        for file in self.state.glob("*.pids"):
            for pid in map(int, file.read_text().split()):
                try:
                    os.kill(pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass

    def stack(self, *args, cwd=None, code=0, timeout="20", **variables):
        env = {k: v for k, v in os.environ.items() if k not in ENV and not k.startswith(("OTEL_", "OTLP_", "VITE_"))}
        env.update(PATH=f"{self.stubs}:{env['PATH']}", FAKE_STATE=str(self.state), STACK_TIMEOUT=timeout,
                   FAKE_DASHBOARD_PORT=str(self.ports.get("dashboard_port", 0)), **variables)
        result = subprocess.run(["bash", "scripts/stack.sh", *args], cwd=cwd or self.root, env=env,
                                capture_output=True, text=True, timeout=60)
        self.output = result.stdout + result.stderr
        self.assertEqual(code, result.returncode, self.output)
        return result.stdout

    def calls(self, tool):
        log = self.state / "calls.log"
        lines = log.read_text().splitlines() if log.exists() else []
        return [call for call in map(json.loads, lines) if call["tool"] == tool]

    def docker(self, command):
        return [c["args"] for c in self.calls("docker") if command in c["args"]]

    def servers(self, part):
        return [int(pid) for pid in (self.state / f"{part}.pids").read_text().split()]

    def worktree(self):
        path = self.root / ".worktrees/other"
        self.git("worktree", "add", "-q", "-b", "other", str(path))
        (path / "src/ui/node_modules").mkdir(parents=True)
        (path / "src/ui/node_modules/.package-lock.json").write_text("{}\n")
        return path

    # ── Settings ──────────────────────────────────────────────────────────────
    def test_up_without_env_file_names_the_example(self):
        (self.root / "infrastructure/.env").unlink()
        self.stack("up", code=1)
        self.assertIn("infrastructure/.env.example", self.output)
        self.assertFalse((self.root / "infrastructure/.env").exists())
        self.assertEqual([], self.docker("up"))

    def test_missing_variables_are_named_without_values(self):
        values = {k: v for k, v in ENV.items() if k != "BUDGET_DB_PASSWORD"}
        self.write_env({**values, "E2E_USER_PASSWORD": ""})
        self.stack("up", code=1)
        self.assertIn("BUDGET_DB_PASSWORD", self.output)
        self.assertIn("E2E_USER_PASSWORD", self.output)
        self.assertNotIn("AUTHENTIK_SECRET_KEY", self.output)
        self.assertNotIn("secret", self.output)

    def test_password_that_compose_reads_differently_is_refused(self):
        for value in ("pa$word", "pa\\word", "pa;word"):
            with self.subTest(value=value):
                self.write_env({**ENV, "BUDGET_DB_PASSWORD": value})
                self.stack("up", "api", code=1)
                self.assertIn("BUDGET_DB_PASSWORD", self.output)
                self.assertNotIn(value, self.output)

    def test_variable_that_is_empty_in_the_shell_counts_as_missing(self):
        # Compose would use the empty value, not the one in the file.
        self.stack("up", code=1, BUDGET_DB_PASSWORD="")
        self.assertIn("BUDGET_DB_PASSWORD", self.output)

    def test_no_value_is_printed_or_passed_as_an_argument(self):
        self.stack("up")
        self.assertNotIn("secret", self.output)
        for tool in ("docker", "dotnet", "npm", "curl"):
            for call in self.calls(tool):
                self.assertNotIn("secret", " ".join(call["args"]))

    def test_worktree_uses_the_main_checkouts_env(self):
        self.stack("up", "infra", cwd=self.worktree())
        self.assertIn(str(self.root / "infrastructure/.env"), self.output)

    def test_api_gets_the_connection_strings_from_the_env_file(self):
        self.stack("up", "api")
        for call in self.calls("dotnet"):
            # A launch profile would replace the script's own address and environment.
            self.assertIn("--no-launch-profile", call["args"])
            self.assertEqual(
                f"Host=localhost;Port={self.ports['dietplanner_port']};Database=dietplanner;"
                "Username=dietplanner;Password=secret 6",
                call["env"]["ConnectionStrings__DietPlanner"])

    # ── Photos ────────────────────────────────────────────────────────────────
    def test_missing_photo_keys_are_generated_once_and_nothing_else_changes(self):
        self.write_env({k: v for k, v in ENV.items() if k not in PHOTO_KEYS})
        env_file = self.root / "infrastructure/.env"
        before = env_file.read_text() + "RECIPE_IMAGE_STORAGE_ACCESS_KEY=\n# no line end"
        env_file.write_text(before)
        self.stack("up", "photos")
        after = env_file.read_text()
        self.assertTrue(after.startswith(before + "\n"))
        keys = re.findall(r"(?m)^(RECIPE_IMAGE_STORAGE_\w+)=([0-9a-f]{40})$", after)
        self.assertEqual(PHOTO_KEYS, [name for name, _ in keys])
        for _, value in keys:
            self.assertNotIn(value, self.output)
        self.stack("up", "photos")
        self.assertEqual(after, env_file.read_text())

    def test_existing_photo_key_is_kept(self):
        self.write_env({k: v for k, v in ENV.items() if k != PHOTO_KEYS[1]})
        self.stack("up", "photos")
        self.assertIn("RECIPE_IMAGE_STORAGE_ACCESS_KEY=secret-11\n", (self.root / "infrastructure/.env").read_text())
        self.assertIn("secret-11:", (self.state / "bucket-stdin").read_text())

    def test_photo_key_that_is_empty_in_the_shell_is_refused(self):
        self.stack("up", "photos", code=1, RECIPE_IMAGE_STORAGE_SECRET_KEY="")
        self.assertIn("RECIPE_IMAGE_STORAGE_SECRET_KEY", self.output)

    def test_bucket_is_created_once_and_the_api_gets_the_settings(self):
        self.stack("up", "api")
        self.stack("up", "photos")
        puts = [c for c in self.calls("curl") if "PUT" in c["args"]]
        self.assertEqual(1, len(puts))
        env = self.calls("dotnet")[-1]["env"]
        self.assertEqual("true", env["DietPlanner__ImageStorage__Enabled"])
        self.assertEqual(f"http://127.0.0.1:{self.ports['photos_port']}", env["DietPlanner__ImageStorage__Endpoint"])
        self.assertEqual(puts[0]["args"][-1].rsplit("/", 1)[1], env["DietPlanner__ImageStorage__Bucket"])
        self.assertEqual(("secret-11", "secret-12"), (env["AWS_ACCESS_KEY_ID"], env["AWS_SECRET_ACCESS_KEY"]))

    def test_refused_bucket_stops_up_before_the_api(self):
        (self.state / "bucket-refused").touch()
        self.stack("up", "api", code=1)
        self.assertIn("403", self.output)
        self.assertEqual([], self.calls("dotnet"))

    def test_infra_needs_no_photo_keys(self):
        self.write_env({k: v for k, v in ENV.items() if k not in PHOTO_KEYS})
        self.stack("up", "infra")
        self.stack("status", code=1)
        self.stack("down")
        for call in self.calls("docker"):
            self.assertNotIn("image-storage", " ".join(call["args"]))

    def test_reset_keeps_the_photo_volume(self):
        self.stack("up", "photos")
        self.stack("reset")
        self.assertTrue(any("recipe-image-storage" in args for args in self.docker("rm")))
        for args in self.docker("down"):
            self.assertNotIn("image-storage", " ".join(args))

    # ── up ────────────────────────────────────────────────────────────────────
    def test_api_brings_infra_and_photos(self):
        self.stack("up", "api")
        self.assertEqual(set(INFRA + PHOTOS), set((self.state / "running").read_text().split()))
        self.assertEqual([], self.calls("npm"))

    def test_telemetry_variables_only_with_telemetry(self):
        self.stack("up", "api", "ui")
        for call in self.calls("dotnet") + self.calls("npm"):
            self.assertEqual([], [k for k in call["env"] if k.startswith(("OTEL_", "OTLP_", "VITE_"))])
        self.stack("down", "api", "ui")
        self.stack("up", "telemetry")
        (self.state / "calls.log").unlink()
        self.stack("up", "api", "ui")
        self.assertIn("OTEL_EXPORTER_OTLP_ENDPOINT", self.calls("dotnet")[-1]["env"])
        self.assertEqual("true", self.calls("npm")[-1]["env"]["VITE_TRACING_ENABLED"])

    def test_up_does_not_recreate_containers(self):
        self.stack("up")
        ups = self.docker("up")
        self.assertTrue(ups)
        for args in ups:
            self.assertIn("--no-recreate", args)

    def test_failed_migration_stops_up(self):
        (self.state / "fail-migrate").touch()
        self.stack("up", "api", code=1)
        self.assertEqual(["migrate"], [c["args"][-1] for c in self.calls("dotnet")])
        self.assertIn("migration broke", self.output)

    def test_up_returns_only_when_ready(self):
        # The first call asks whether the UI is up already.
        (self.state / "curl-failures").write_text("2")
        out = self.stack("up", "ui")
        self.assertGreaterEqual(len(self.calls("curl")), 3)
        self.assertEqual(1, len([line for line in out.splitlines() if f"http://localhost:{self.ports['ui_port']}" in line]))

    def test_up_gives_up_and_shows_the_log(self):
        (self.state / "never-ready").touch()
        self.stack("up", "ui", code=1, timeout="1")
        self.assertIn("ui", self.output)
        self.assertIn("ui log line", self.output)

    def test_blueprint_is_applied_until_it_works(self):
        (self.state / "blueprint-failures").write_text("1")
        self.stack("up", "infra")
        applied = self.docker("exec")
        self.assertEqual(2, len(applied))
        self.assertEqual(["authentik-worker", "ak", "apply_blueprint", "custom/home-system.yaml"], applied[0][-4:])

    def test_blueprint_that_never_applies_stops_up_with_the_reason(self):
        (self.state / "blueprint-failures").write_text("99")
        self.stack("up", "infra", code=1, timeout="4")
        self.assertIn("flow is missing", self.output)

    def test_blueprint_command_that_hangs_is_stopped(self):
        (self.state / "blueprint-failures").write_text("0")
        (self.state / "blueprint-hangs").touch()
        self.stack("up", "infra", code=1, timeout="2")
        self.assertIn("the command did not finish", self.output)
        self.assertFalse(alive(int((self.state / "blueprint-hangs").read_text())))
        self.assertFalse((self.root / ".stack/lock").exists())

    def test_blueprint_that_is_there_is_not_applied_again(self):
        self.stack("up", "infra")
        self.assertEqual([], self.docker("exec"))

    def test_timeout_that_is_no_number_is_refused(self):
        self.stack("up", "ui", code=64, timeout="2s")
        self.assertEqual([], self.calls("npm"))

    def test_changed_lock_file_installs_packages_again(self):
        self.stack("up", "ui")
        self.assertEqual([], [c for c in self.calls("npm") if c["args"][-1] == "ci"])
        self.stack("down")
        os.utime(self.root / "src/ui/package-lock.json", (time.time() + 60, time.time() + 60))
        self.stack("up", "ui")
        self.assertEqual(1, len([c for c in self.calls("npm") if c["args"][-1] == "ci"]))

    def test_second_command_at_the_same_time_is_refused(self):
        lock = self.root / ".stack/lock"
        lock.mkdir(parents=True)
        (lock / "pid").write_text(str(os.getpid()))
        for command in ("up", "down", "reset"):
            with self.subTest(command=command):
                self.stack(command, code=1)
                self.assertIn(str(os.getpid()), self.output)
        self.assertEqual([], self.calls("npm") + self.calls("dotnet") + self.docker("up"))
        self.assertTrue(lock.exists())

    def test_lock_of_a_dead_command_is_taken_over(self):
        ended = subprocess.Popen(["true"])
        ended.wait()
        lock = self.root / ".stack/lock"
        lock.mkdir(parents=True)
        (lock / "pid").write_text(str(ended.pid))
        self.stack("up", "ui")
        self.assertFalse(lock.exists())

    def test_up_stops_waiting_when_the_server_ended(self):
        (self.state / "fail-server").touch()
        started = time.monotonic()
        self.stack("up", "ui", code=1)
        self.assertLess(time.monotonic() - started, 15)
        self.assertIn("server broke", self.output)

    def test_taken_port_is_named_and_left_alone(self):
        for part, port in (("ui", "ui_port"), ("infra", "budget_port")):
            with self.subTest(part=part), socket.socket() as listener:
                listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                listener.bind(("127.0.0.1", self.ports[port]))
                listener.listen()
                self.stack("up", part, code=1)
                self.assertIn(str(self.ports[port]), self.output)
                socket.create_connection(("127.0.0.1", self.ports[port]), timeout=2).close()
        self.assertEqual([], self.calls("npm") + self.docker("up"))

    def test_another_projects_page_is_not_our_ui(self):
        (self.state / "foreign-ui").touch()
        self.stack("status", "ui", code=64)
        out = self.stack("status", code=1)
        self.assertRegex(out, r"(?m)^ui +down")

    def test_up_twice_starts_nothing_new(self):
        self.stack("up")
        before = len(self.calls("dotnet") + self.calls("npm"))
        self.stack("up")
        self.assertEqual(before, len(self.calls("dotnet") + self.calls("npm")))

    # ── down ──────────────────────────────────────────────────────────────────
    def test_down_stops_what_up_started(self):
        self.stack("up")
        pids = self.servers("api") + self.servers("ui")
        self.assertTrue(all(map(alive, pids)))
        self.stack("down")
        self.assertEqual([], [pid for pid in pids if alive(pid)])
        self.assertFalse((self.root / ".stack/api.pid").exists())
        self.assertEqual("", (self.state / "running").read_text())

    def test_down_from_the_main_checkout_stops_a_worktrees_stack(self):
        other = self.worktree()
        self.stack("up", "ui", cwd=other)
        self.assertFalse((other / ".stack").exists())
        self.assertIn(str(other), self.stack("status", code=1))
        pids = self.servers("ui")
        self.stack("down")
        self.assertEqual([], [pid for pid in pids if alive(pid)])

    def test_down_of_one_part_leaves_the_others(self):
        self.stack("up", "api", "ui")
        self.stack("down", "ui")
        self.assertTrue(all(map(alive, self.servers("api"))))
        self.assertEqual([], [pid for pid in self.servers("ui") if alive(pid)])
        self.assertEqual([], self.docker("stop"))

    def test_down_finds_the_server_in_another_time_zone(self):
        self.stack("up", "ui", TZ="Europe/Warsaw")
        self.stack("down", TZ="America/New_York")
        self.assertEqual([], [pid for pid in self.servers("ui") if alive(pid)])

    def test_down_stops_a_child_whose_parent_died(self):
        self.stack("up", "ui")
        leader, child = self.servers("ui")
        os.kill(leader, signal.SIGKILL)
        while alive(leader):
            time.sleep(0.05)
        self.assertTrue(alive(child))
        self.stack("down")
        self.assertFalse(alive(child))

    def test_down_leaves_containers_that_replaced_its_own(self):
        self.stack("up", "infra")
        (self.state / "ids").unlink()   # somebody removed the containers and started new ones
        self.stack("down")
        self.assertEqual([], self.docker("stop") + self.docker("rm"))
        self.assertIn("budget-db", (self.state / "running").read_text())

    def test_without_git_nothing_is_reported_as_stopped(self):
        git = self.stubs / "git"
        git.write_text("#!/bin/sh\nexit 128\n")
        git.chmod(0o755)
        self.stack("down", code=1)

    def test_down_ignores_a_reused_process_id(self):
        other = subprocess.Popen(["sleep", "300"], start_new_session=True)
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        (self.root / ".stack").mkdir()
        (self.root / ".stack/api.pid").write_text(f"{other.pid}\nsome other time\n{self.root}\n")
        self.stack("down")
        self.assertIsNone(other.poll())
        self.assertFalse((self.root / ".stack/api.pid").exists())

    @unittest.skipIf(Path("/proc/self/stat").exists(), "Linux reads /proc, not ps")
    def test_without_ps_nothing_is_forgotten(self):
        self.stack("up", "ui")
        broken = self.stubs / "ps"
        broken.write_text("#!/bin/sh\nexit 1\n")
        broken.chmod(0o755)
        self.stack("down", code=1)
        self.assertIn("ps", self.output)
        self.assertTrue((self.root / ".stack/ui.pid").exists())

    def test_down_leaves_containers_it_did_not_start(self):
        (self.state / "running").write_text("budget-db")
        self.stack("up", "infra")
        self.stack("down")
        self.assertTrue(self.docker("stop"))
        for args in self.docker("stop") + self.docker("rm"):
            self.assertNotIn("budget-db", args)
        self.assertEqual("budget-db", (self.state / "running").read_text())

    def test_down_never_removes_volumes(self):
        self.stack("up")
        self.stack("down")
        for call in self.calls("docker"):
            self.assertFalse({"-v", "--volumes", "-fv", "-vf"} & set(call["args"]), call["args"])

    # ── reset, status, usage ──────────────────────────────────────────────────
    def test_reset_removes_volumes_with_every_profile(self):
        self.stack("up")
        out = self.stack("reset")
        removing = [args for args in self.docker("down") if "-v" in args]
        self.assertEqual(1, len(removing))
        self.assertEqual(PROFILES, [removing[0][i + 1] for i, a in enumerate(removing[0]) if a == "--profile"])
        self.assertIn("budget_db_data", out)
        self.assertIn("recipe_image_data", out)
        self.assertEqual([], [pid for pid in self.servers("api") if alive(pid)])

    def test_status_changes_nothing(self):
        self.stack("up", "infra")
        (self.state / "calls.log").unlink()
        out = self.stack("status", code=1)
        self.assertRegex(out, r"(?m)^infra +up")
        self.assertRegex(out, r"(?m)^api +down")
        for call in self.calls("docker"):
            self.assertTrue({"info", "ps"} & set(call["args"]), call["args"])
        self.assertEqual([], self.calls("dotnet") + self.calls("npm"))

    def test_status_of_a_full_stack_exits_0(self):
        self.stack("up")
        self.stack("status")

    def test_unknown_part_is_refused(self):
        for args in (["up", "infra", "databse"], ["down", "x"], ["restart"], [], ["reset", "infra"]):
            with self.subTest(args=args):
                self.stack(*args, code=64)
        self.assertEqual([], self.calls("docker") + self.calls("dotnet") + self.calls("npm"))


if __name__ == "__main__":
    unittest.main()
