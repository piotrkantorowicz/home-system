#!/usr/bin/env bash
# The local stack: databases, sign-in, recipe photo storage, API, UI and the telemetry dashboard.
#
#   scripts/stack.sh up [part...]     start the parts in the background; returns when they are ready
#   scripts/stack.sh status           show every part; exit 1 when one is down
#   scripts/stack.sh down [part...]   stop what `up` started; the data stays
#   scripts/stack.sh reset            stop everything and DELETE THE DATA
#
# Parts: infra (databases, Authentik), photos (recipe photo storage), api, ui, telemetry (Aspire dashboard). No part means
# all; api brings infra and photos. An api that already runs keeps its settings: `down api`, then `up`, to give it photos.
# Telemetry is exported when the dashboard is up before api and ui start.
#
# Settings come from infrastructure/.env, in a worktree without one from the main checkout. A variable that is set in the
# shell wins, as it does for Compose. The two keys of the photo storage are generated into that file when they are missing;
# nothing in it is ever changed. STACK_TIMEOUT: seconds to wait for each part (180).
#
# There is one stack per computer: ports, container names and the Compose project are the same for every worktree. So the
# state is in the main checkout, in .stack/: <part>.pid (process group, its start time, the checkout), <part>.log, and
# services (the containers that `up` started, with their ids). Only one up, down or reset runs at a time. Existing containers are not recreated: after a change of
# docker-compose.yml or a blueprint, run `down infra`, then `up`.
#
# `reset` keeps the photos: the volume recipe_image_data stays.
#
# Exit: 0 done, 1 failed or something is down, 64 wrong usage. Works with bash 3.2 (macOS).
#
# Lists of names are plain words, split on purpose: bash 3.2 has trouble with empty arrays.
# shellcheck disable=SC2046,SC2086
set -uo pipefail

authentik_port=9000
authentik_tls_port=9443
dietplanner_port=5432
notifications_port=5433
household_port=5434
budget_port=5435
investments_port=5436
photos_port=9110
api_port=5050
ui_port=5173
dashboard_port=18888
otlp_grpc_port=4317
otlp_http_port=4318

all_parts="infra photos telemetry api ui"
infra_services="authentik-db authentik-redis authentik-server authentik-worker
  dietplanner-db notifications-db household-db budget-db investments-db"
telemetry_services="aspire-dashboard"
photos_services="recipe-image-storage"
photos_bucket=home-system-recipe-images
profiles="diet-planner notifications household budget investments observability"
required="AUTHENTIK_SECRET_KEY AUTHENTIK_DB_PASSWORD AUTHENTIK_REDIS_PASSWORD AUTHENTIK_BOOTSTRAP_PASSWORD
  AUTHENTIK_BOOTSTRAP_EMAIL E2E_USER_PASSWORD DIETPLANNER_DB_PASSWORD NOTIFICATIONS_DB_PASSWORD HOUSEHOLD_DB_PASSWORD
  BUDGET_DB_PASSWORD INVESTMENTS_DB_PASSWORD"
database_passwords="DIETPLANNER_DB_PASSWORD NOTIFICATIONS_DB_PASSWORD HOUSEHOLD_DB_PASSWORD BUDGET_DB_PASSWORD
  INVESTMENTS_DB_PASSWORD"
photos_keys="RECIPE_IMAGE_STORAGE_ACCESS_KEY RECIPE_IMAGE_STORAGE_SECRET_KEY"
timeout=${STACK_TIMEOUT:-180}

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P) || exit 1
cd "$root" || exit 1
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE 2>/dev/null || true

die() { echo "stack: $*" >&2; exit 1; }

git_dir=$(git rev-parse --git-common-dir) && [[ -n "$git_dir" ]] || die "git does not know this checkout, so the state is not found"
main_root=$(cd "$git_dir/.." && pwd -P) || exit 1
state="$main_root/.stack"

usage() {
  [[ $# -gt 0 ]] && echo "stack: $*" >&2
  echo "usage: scripts/stack.sh up [part...] | status | down [part...] | reset     parts: infra photos api ui telemetry" >&2
  exit 64
}

has() { case " ${1//[[:space:]]/ } " in *" $2 "*) return 0 ;; esac; return 1; }   # has "<words>" <word>

# ── Settings ──────────────────────────────────────────────────────────────────
env_file=""
for candidate in "$root/infrastructure/.env" "$main_root/infrastructure/.env"; do
  [[ -f "$candidate" ]] && { env_file=$candidate; break; }
done

# Prints one setting. The file is read, not executed. As in Compose, a variable of the shell wins, even an empty one, then
# the last line; quotes are removed, and ` #` starts a comment outside quotes. Compose also replaces `$` and `\`, which
# this does not do: check_settings refuses them in the passwords that both Compose and the API get.
setting() {
  local value
  if [[ -n "${!1+set}" ]]; then printf '%s' "${!1}"; return; fi
  value=$(sed -n "s/^[[:space:]]*\(export[[:space:]]\{1,\}\)\{0,1\}$1[[:space:]]*=[[:space:]]*//p" "$env_file" | tail -n 1 | tr -d '\r')
  case "$value" in
    \"*) value=${value#\"}; value=${value%%\"*} ;;
    \'*) value=${value#\'}; value=${value%%\'*} ;;
    \#*) value="" ;;
    *) value=$(printf '%s' "$value" | sed 's/[[:space:]]\{1,\}#.*$//; s/[[:space:]]*$//') ;;
  esac
  printf '%s' "$value"
}

check_settings() {
  local name missing=""
  [[ -n "$env_file" ]] || die "infrastructure/.env is missing. Copy infrastructure/.env.example to it and fill in the values."
  echo "settings: $env_file"
  for name in $required; do
    [[ -n "$(setting "$name")" ]] || missing="$missing $name"
  done
  [[ -z "$missing" ]] || die "not set in $env_file, or empty in the shell:$missing"
  for name in $database_passwords $photos_keys; do
    case "$(setting "$name")" in
      *[\$\\\;]*) die "$name contains \$, \\ or ;, which Compose and the API read differently. Use another password." ;;
    esac
  done
}

# Adds the keys that are missing to the end of the file, where the last line of a name wins.
generate_photos_keys() {
  local name value
  for name in $photos_keys; do
    [[ -z "$(setting "$name")" ]] || continue
    # Compose would use the empty value of the shell, not the new one.
    [[ -z "${!name+set}" ]] || die "$name is empty in the shell. Unset it, so that the one in $env_file is used."
    value=$(openssl rand -hex 20) && [[ -n "$value" ]] || die "openssl could not generate $name"
    printf '\n%s=%s\n' "$name" "$value" >> "$env_file" || die "$env_file cannot be written"
    echo "settings: generated $name"
  done
}

photos_keys_set() {
  local name
  [[ -n "$env_file" ]] || return 1
  for name in $photos_keys; do [[ -n "$(setting "$name")" ]] || return 1; done
}

# ── Docker ────────────────────────────────────────────────────────────────────
with_photos=true
compose() {
  # That file refuses every command without the keys.
  $with_photos && photos_keys_set && set -- -f "$root/infrastructure/docker-compose.image-storage.yml" "$@"
  [[ -n "$env_file" ]] && set -- --env-file "$env_file" "$@"
  docker compose --project-directory "$root/infrastructure" -f "$root/infrastructure/docker-compose.yml" \
    $(printf -- '--profile %s ' $profiles) "$@"
}

docker_works() { docker info >/dev/null 2>&1; }

containers() { compose ps -a --format '{{.Service}} {{.State}} {{.ID}} {{.Health}}'; }   # one line per container

running_services() { containers 2>/dev/null | awk '$2 == "running" { print $1 }'; }

services_up() {   # services_up "<services>": all of them run and none is unhealthy or still starting
  local good service
  good=$(containers 2>/dev/null | awk '$2 == "running" && ($4 == "" || $4 == "healthy") { print $1 }')
  for service in $1; do has "$good" "$service" || return 1; done
}

services_of() {
  case "$1" in infra) echo $infra_services ;; telemetry) echo $telemetry_services ;;
    photos) echo $photos_services ;; esac
}

# ── Processes ─────────────────────────────────────────────────────────────────
start_time() {   # tells a process from a later one with the same id
  if [[ -r "/proc/$1/stat" ]]; then sed 's/.*) //' "/proc/$1/stat" 2>/dev/null | awk '{ print $20 }'
  else TZ=UTC0 LC_ALL=C ps -o lstart= -p "$1" 2>/dev/null; fi
}

# Without start times the script would take its own servers for strangers and forget them.
check_process_times() {
  [[ -n "$(start_time $$)" ]] || die "ps cannot be read here, so nothing was done. In a sandbox, run this outside it."
}

pid_line() { sed -n "$2p" "$state/$1.pid" 2>/dev/null; }   # 1: process group, 2: start time, 3: checkout

group_lives() { kill -0 -- "-$1" 2>/dev/null; }

ours() {   # what `up` started for this part still runs
  local pid started
  pid=$(pid_line "$1" 1)
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] || return 1
  started=$(start_time "$pid")
  # npm or `dotnet run` died, but the server that it started lives. The id is not given away while its group exists.
  [[ -n "$started" ]] || { group_lives "$pid"; return; }
  [[ "$started" == "$(pid_line "$1" 2)" ]]
}

start_process() {   # start_process <part> <command...>: background, own process group, survives this shell
  local part=$1 pid
  shift
  set -m
  ( trap '' HUP; exec "$@" ) >> "$state/$part.log" 2>&1 < /dev/null &
  pid=$!
  set +m
  printf '%s\n%s\n%s\n' "$pid" "$(start_time "$pid")" "$root" > "$state/$part.pid"
}

stop_process() {
  local pid waited=0
  if ours "$1"; then
    pid=$(pid_line "$1" 1)
    kill -TERM -- "-$pid" 2>/dev/null
    while group_lives "$pid"; do
      if (( waited >= 50 )); then kill -KILL -- "-$pid" 2>/dev/null; break; fi
      sleep 0.2; waited=$((waited + 1))
    done
    echo "$1: stopped"
  fi
  rm -f "$state/$1.pid"
}

# ── Readiness and ports ───────────────────────────────────────────────────────
url_of() {
  case "$1" in
    infra) echo "http://localhost:$authentik_port" ;;
    telemetry) echo "http://localhost:$dashboard_port" ;;
    photos) echo "http://127.0.0.1:$photos_port" ;;
    api) echo "http://localhost:$api_port" ;;
    ui) echo "http://localhost:$ui_port" ;;
  esac
}

fetch() { curl -sf --max-time 5 "$1"; }

answers() {
  local url
  url=$(url_of "$1")
  case "$1" in
    # The blueprint applies as a whole, so the discovery document means that the users exist too.
    infra) fetch "$url/-/health/ready/" >/dev/null &&
      fetch "$url/application/o/home-system/.well-known/openid-configuration" >/dev/null ;;
    telemetry) fetch "$url" >/dev/null ;;
    photos) fetch "$url/health/ready" >/dev/null ;;
    api) fetch "$url/health/ready" >/dev/null ;;
    # 5173 is the default port of every Vite project, so look at the page.
    ui) fetch "$url" | grep '<title>HomeSystem</title>' >/dev/null ;;
  esac
}

is_up() {
  case "$1" in infra|photos|telemetry) services_up "$(services_of "$1")" || return 1 ;; esac
  answers "$1"
}

ports_of() {   # of a service, or of a part that is a process
  case "$1" in
    authentik-server) echo $authentik_port $authentik_tls_port ;;
    dietplanner-db) echo $dietplanner_port ;;
    notifications-db) echo $notifications_port ;;
    household-db) echo $household_port ;;
    budget-db) echo $budget_port ;;
    investments-db) echo $investments_port ;;
    aspire-dashboard) echo $dashboard_port $otlp_grpc_port $otlp_http_port ;;
    recipe-image-storage) echo $photos_port ;;
    api) echo $api_port ;;
    ui) echo $ui_port ;;
  esac
}

check_ports() {
  local port owner
  for port in $(ports_of "$1"); do
    ( exec 3<>"/dev/tcp/127.0.0.1/$port" ) 2>/dev/null || ( exec 3<>"/dev/tcp/::1/$port" ) 2>/dev/null || continue
    owner=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR == 2 { print $1 ", process " $2 }')
    die "$1: port $port is taken by another program${owner:+ ($owner)}. It was left alone."
  done
}

show_log() {
  echo "--- last lines of $1" >&2
  case "$1" in
    infra|photos|telemetry) compose logs --tail 20 $(services_of "$1") 2>&1 | tail -n 20 >&2 ;;
    *) tail -n 20 "$state/$1.log" >&2; echo "--- all of it: $state/$1.log" >&2 ;;
  esac
}

wait_for() {
  local started=$SECONDS
  while true; do
    # First of all: an answer counts only when it comes from the server that was started here.
    case "$1" in api|ui)
      if ! ours "$1"; then show_log "$1"; die "$1 ended before it was ready"; fi ;;
    esac
    answers "$1" && return
    if (( SECONDS - started >= timeout )); then show_log "$1"; die "$1 is not ready after ${timeout}s"; fi
    sleep 1
  done
}

# ── up ────────────────────────────────────────────────────────────────────────
# .stack/services has one line per container that `up` started: "<service> <id>". Without the id, `down` would also remove
# containers that somebody started later by hand.
note_services() {   # note_services "<services>"
  local service id all
  all=$(containers 2>/dev/null)
  for service in $1; do
    id=$(echo "$all" | awk -v s="$service" '$1 == s { print $3 }')
    forget_service "$service"
    [[ -z "$id" ]] || echo "$service $id" >> "$state/services"
  done
}

forget_service() {
  [[ -f "$state/services" ]] || return 0
  grep -v "^$1 " "$state/services" > "$state/services.new"
  mv "$state/services.new" "$state/services"
}

up_containers() {
  local wanted running service code=0 missing=""
  wanted=$(services_of "$1")
  docker_works || die "$1: Docker does not run"
  running=$(running_services)
  for service in $wanted; do
    has "$running" "$service" || { missing="$missing $service"; check_ports "$service"; }
  done
  # Interrupted: what is there already is noted too, so that `down` finds it.
  trap 'note_services "$missing"; exit 130' INT TERM
  compose up -d --no-recreate --wait --wait-timeout "$timeout" $wanted >> "$state/$1.log" 2>&1 || code=1
  note_services "$missing"
  trap - INT TERM
  (( code == 0 )) || { tail -n 20 "$state/$1.log" >&2; show_log "$1"; die "$1: the containers did not become healthy"; }
  [[ "$1" != infra ]] || answers infra || apply_blueprint
  wait_for "$1"
}

# On the first boot the worker applies all blueprints at once, in no fixed order. Ours needs Authentik's own flows and fails
# while they are missing, and the worker tries again only an hour later. So it is applied here until it works. The command
# gets its own process group, so that one that hangs can be stopped: macOS has no `timeout`.
apply_blueprint() {
  local started=$SECONDS output="$state/blueprint.log" reason="the command did not finish" pid
  while true; do
    set -m
    compose exec -T authentik-worker ak apply_blueprint custom/home-system.yaml > "$output" 2>&1 < /dev/null &
    pid=$!
    set +m
    trap 'kill -TERM -- "-$pid" 2>/dev/null; exit 130' INT TERM
    while group_lives "$pid" && (( SECONDS - started < timeout )); do sleep 0.5; done
    if group_lives "$pid"; then kill -TERM -- "-$pid" 2>/dev/null; else reason=$(tail -n 1 "$output"); fi
    wait "$pid" 2>/dev/null && { trap - INT TERM; return; }
    trap - INT TERM
    if (( SECONDS - started >= timeout )); then
      die "infra: the blueprint of Authentik was not applied after ${timeout}s: $reason"
    fi
    sleep 2
  done
}

# Signed by curl, so no AWS client is needed. The keys go through stdin: an argument is visible to every process.
photos_request() {   # photos_request <curl option...>: prints the HTTP status
  printf 'user = "%s:%s"\n' "$(setting RECIPE_IMAGE_STORAGE_ACCESS_KEY)" "$(setting RECIPE_IMAGE_STORAGE_SECRET_KEY)" |
    curl -s -o /dev/null -w '%{http_code}' --max-time 10 --aws-sigv4 aws:amz:us-east-1:s3 -K - "$@" \
      "$(url_of photos)/$photos_bucket"
}

create_photos_bucket() {
  local code
  code=$(photos_request -I)
  [[ "$code" == 404 ]] && code=$(photos_request -X PUT)
  [[ "$code" == 200 ]] || die "photos: the bucket $photos_bucket cannot be used (HTTP $code). Was the storage started with other keys?"
}

# Runs a command with what the API needs. In a subshell: the values reach only that command, and never its arguments.
with_api_env() (
  connection() { printf 'Host=localhost;Port=%s;Database=%s;Username=%s;Password=%s' "$1" "$2" "$2" "$(setting "$3")"; }
  export ASPNETCORE_ENVIRONMENT=Development
  export ASPNETCORE_URLS="http://localhost:$api_port"
  ConnectionStrings__DietPlanner=$(connection $dietplanner_port dietplanner DIETPLANNER_DB_PASSWORD)
  ConnectionStrings__Notifications=$(connection $notifications_port notifications NOTIFICATIONS_DB_PASSWORD)
  ConnectionStrings__Household=$(connection $household_port household HOUSEHOLD_DB_PASSWORD)
  ConnectionStrings__Budget=$(connection $budget_port budget BUDGET_DB_PASSWORD)
  ConnectionStrings__Investments=$(connection $investments_port investments INVESTMENTS_DB_PASSWORD)
  export ConnectionStrings__DietPlanner ConnectionStrings__Notifications ConnectionStrings__Household \
    ConnectionStrings__Budget ConnectionStrings__Investments
  export Mcp__Enabled=true Mcp__ImportsEnabled=true Mcp__PublicBaseUrl="http://localhost:$api_port"
  export Authentication__Mcp__Authority="http://localhost:$authentik_port/application/o/home-system-mcp/"
  export Authentication__Mcp__Audience=home-system-mcp
  # The scripted model needs no key. Another one: set Assistant__Provider and Assistant__ApiKey in the shell.
  export Assistant__Enabled=true Assistant__Provider="${Assistant__Provider:-Fake}"
  if $photos; then
    export DietPlanner__ImageStorage__Enabled=true DietPlanner__ImageStorage__Region=us-east-1 \
      DietPlanner__ImageStorage__Bucket=$photos_bucket DietPlanner__ImageStorage__ForcePathStyle=true
    DietPlanner__ImageStorage__Endpoint=$(url_of photos)
    AWS_ACCESS_KEY_ID=$(setting RECIPE_IMAGE_STORAGE_ACCESS_KEY)
    AWS_SECRET_ACCESS_KEY=$(setting RECIPE_IMAGE_STORAGE_SECRET_KEY)
    export DietPlanner__ImageStorage__Endpoint AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
    # Of another account, if there is one.
    unset AWS_SESSION_TOKEN
  fi
  $telemetry && export OTEL_EXPORTER_OTLP_ENDPOINT="http://localhost:$otlp_grpc_port"
  "$@"
)

up_api() {
  local project=src/Apis/HomeSystem.REST
  if ! ours api; then
    check_ports api
    echo "api: building and migrating"
    : > "$state/api.log"
    with_api_env dotnet run --no-launch-profile --project $project -- migrate >> "$state/api.log" 2>&1 < /dev/null || {
      show_log api; die "api: the build or the migration failed, so the server was not started"; }
    check_ports api   # the build took a while
    with_api_env start_process api dotnet run --no-build --no-launch-profile --project $project
  fi
  wait_for api
}

up_ui() {
  if ! ours ui; then
    check_ports ui
    : > "$state/ui.log"
    # npm writes the second file at the end of an install.
    if [[ ! -e src/ui/node_modules/.package-lock.json ||
          src/ui/package-lock.json -nt src/ui/node_modules/.package-lock.json ]]; then
      echo "ui: installing packages"
      npm --prefix src/ui ci >> "$state/ui.log" 2>&1 < /dev/null || { show_log ui; die "ui: npm ci failed"; }
    fi
    (
      $telemetry && export OTLP_PROXY_TARGET="http://localhost:$otlp_http_port" VITE_TRACING_ENABLED=true
      start_process ui npm --prefix src/ui run dev -- --port "$ui_port" --strictPort
    )
  fi
  wait_for ui
}

report() {   # report <part> <state>
  local from=""
  case "$1" in api|ui)
    if ours "$1"; then from="from $(pid_line "$1" 3)"; elif [[ $2 == up ]]; then from="not started by this script"; fi ;;
  esac
  printf '%-10s %-5s %-24s %s\n' "$1" "$2" "$(url_of "$1")" "$from"
}

up() {
  local parts="$*" part
  has "$parts" api && parts="infra photos $parts"
  check_settings
  photos=false
  if has "$parts" photos; then photos=true; generate_photos_keys; fi
  telemetry=false
  if has "$parts" telemetry || is_up telemetry; then telemetry=true; fi
  for part in $all_parts; do
    has "$parts" "$part" || continue
    if ! is_up "$part"; then
      case "$part" in
        infra|photos|telemetry) up_containers "$part" ;;
        api) up_api ;;
        ui) up_ui ;;
      esac
    fi
    [[ $part != photos ]] || create_photos_bucket
    report "$part" up
  done
}

# ── status, down, reset ───────────────────────────────────────────────────────
status() {
  local part code=0
  for part in $all_parts; do
    if is_up "$part"; then report "$part" up; else report "$part" down; code=1; fi
  done
  return $code
}

down_containers() {
  local service noted all mine=""
  noted=$(awk '{ print $1 }' "$state/services" 2>/dev/null)
  for service in $(services_of "$1"); do has "$noted" "$service" && mine="$mine $service"; done
  [[ -n "$mine" ]] || return 0
  docker_works || die "$1: Docker does not run"
  all=$(containers 2>/dev/null) || die "$1: the containers could not be listed"
  noted=$mine
  mine=""
  for service in $noted; do
    if echo "$all" | awk '{ print $1, $3 }' | grep -xF "$(grep "^$service " "$state/services")" >/dev/null; then
      mine="$mine $service"
    else
      echo "$1: $service is not the container that \`up\` started any more, left alone"
      forget_service "$service"
    fi
  done
  [[ -n "$mine" ]] || return 0
  # Without -v: the data stays.
  { compose stop $mine && compose rm -f $mine; } >> "$state/$1.log" 2>&1 || {
    tail -n 20 "$state/$1.log" >&2; die "$1: the containers could not be stopped"; }
  for service in $mine; do forget_service "$service"; done
  echo "$1: stopped"
}

down() {
  local part
  for part in ui api telemetry photos infra; do
    has "$*" "$part" || continue
    case "$part" in
      infra|photos|telemetry) down_containers "$part" ;;
      *) stop_process "$part" ;;
    esac
  done
}

reset() {
  docker_works || die "Docker does not run"
  down $all_parts
  with_photos=false
  echo "deleting these volumes:"
  compose config --volumes | sed 's/^/  /'
  compose down -v || die "the volumes could not be deleted"
  rm -f "$state/services"
  echo "kept: recipe_image_data, the recipe photos, if there are any"
}

# ── One command at a time ─────────────────────────────────────────────────────
lock() {
  local owner
  mkdir -p "$state" || exit 1
  if ! mkdir "$state/lock" 2>/dev/null; then
    owner=$(cat "$state/lock/pid" 2>/dev/null)
    if [[ -z "$owner" ]] || kill -0 "$owner" 2>/dev/null; then
      die "another up, down or reset runs${owner:+ (process $owner)}. If not, remove $state/lock."
    fi
    rm -rf "$state/lock"
    mkdir "$state/lock" || die "another command was faster"
  fi
  echo $$ > "$state/lock/pid"
  trap 'rm -rf "$state/lock"' EXIT
}

[[ "$timeout" =~ ^[1-9][0-9]*$ ]] || usage "STACK_TIMEOUT is not a number of seconds: $timeout"
command=${1:-}
[[ $# -gt 0 ]] && shift
case "$command" in
  up|down)
    for part in "$@"; do has "$all_parts" "$part" || usage "unknown part: $part"; done
    [[ $# -gt 0 ]] || set -- $all_parts
    check_process_times
    lock
    "$command" "$@" ;;
  status|reset)
    [[ $# -eq 0 ]] || usage "$command takes no part"
    check_process_times
    [[ "$command" == status ]] || lock
    "$command" ;;
  "") usage ;;
  *) usage "unknown command: $command" ;;
esac
