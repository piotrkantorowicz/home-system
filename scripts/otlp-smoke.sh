#!/usr/bin/env bash
# Smoke-test OTLP export from the API to the Aspire dashboard. Start the dashboard first:
#   scripts/stack.sh up telemetry   (or: cd infrastructure && docker compose --profile observability up -d)
# Starts its own API on :5099 without databases, checks what the dashboard received, stops the API.
# Exit 0 only when every check passed.
set -euo pipefail
cd "$(dirname "$0")/.."

api=http://127.0.0.1:5099
dashboard=http://localhost:18888/api/telemetry
tries=${OTLP_SMOKE_TRIES:-180}   # seconds to wait for the API, the build included
out=$(mktemp -d "${TMPDIR:-/tmp}/otlp-smoke.XXXXXX")
api_pid=

stop_api() {
  [[ -n $api_pid ]] || return 0
  # A negative id signals the whole group: `dotnet run` and the application it started.
  kill -TERM -- "-$api_pid" 2>/dev/null || true
  for _ in $(seq 1 50); do
    kill -0 -- "-$api_pid" 2>/dev/null || break
    sleep 0.2
  done
  kill -KILL -- "-$api_pid" 2>/dev/null || true
  wait "$api_pid" 2>/dev/null || true
}
trap stop_api EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

failed=0
check_failed() { echo "FAIL: $*" >&2; failed=1; }
die() { echo "FAIL: $*" >&2; echo "log: $out/api.log" >&2; exit 1; }
status() { curl -s -o /dev/null --max-time 10 -w '%{http_code}' "$1" || true; }

curl -s -o /dev/null --max-time 2 "$api/health/live" && die "$api already answers: stop what listens there"

export ASPNETCORE_ENVIRONMENT=Testing ASPNETCORE_URLS=$api
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317 OTEL_METRIC_EXPORT_INTERVAL=2000
export Authentication__Authentik__Authority=https://auth.example.test
# Unreachable databases still give Npgsql spans and error logs.
for module in DietPlanner Notifications Household Budget Investments; do
  export "ConnectionStrings__$module=Host=127.0.0.1;Port=1;Database=none;Username=none;Timeout=2"
done

set -m   # give the API its own process group
dotnet run --no-launch-profile --project src/Apis/HomeSystem.REST > "$out/api.log" 2>&1 </dev/null &
api_pid=$!
set +m

up=0
for _ in $(seq 1 "$tries"); do
  if curl -sf -o /dev/null --max-time 2 "$api/health/live"; then up=1; break; fi
  kill -0 "$api_pid" 2>/dev/null || die "API exited before it answered"
  sleep 1
done
(( up )) || die "API did not answer on $api/health/live"

code=$(status "$api/api/households/me?secret=abc")
[[ $code == 401 ]] || check_failed "GET /api/households/me answered '$code', expected 401"
# A path only this run asks for: the dashboard may still hold the traces of an earlier one.
marker=otlp-smoke-$$-$RANDOM
status "$api/$marker" >/dev/null
sleep 6   # the exporters send in batches

for signal in traces logs resources; do
  file=$out/$signal.json
  if ! curl -sf --max-time 10 "$dashboard/$signal" > "$file"; then
    check_failed "the dashboard did not answer for $signal"
  elif [[ ! -s $file ]]; then
    check_failed "empty answer for $signal"
  elif ! grep -q 'home-system-api' "$file"; then
    check_failed "nothing from home-system-api in $signal"
  fi
  if grep -q 'secret=abc' "$file"; then check_failed "query string leaked into $signal"; fi
done
grep -q "$marker" "$out/traces.json" || check_failed "this run's request is not in the traces"
grep -q 'api/households' "$out/traces.json" || check_failed "the households request is not in the traces"
if grep -q '/health' "$out/traces.json"; then check_failed "health probe traced"; fi

echo "answers and API log: $out"
(( failed == 0 )) || exit 1
echo "OK: OTLP export works"
