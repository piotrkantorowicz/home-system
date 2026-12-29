#!/usr/bin/env bash
# Path-aware verification runner. Single source of truth for "is this change green?"
# Used by: .husky/pre-commit (--staged), the skill `common:verify` (--branch), CI parity (--all).
#
#   scripts/verify.sh [--staged | --branch | --all] [--base <ref>] [--no-integration] [--no-build]
#
#   --staged          files in the git index (pre-commit)
#   --branch          files changed vs the base + working tree (default). The base is the epic branch
#                     that the branch continues, otherwise origin/main (see detect_base)
#   --base <ref>      compare --branch with this ref instead
#   --all             ignore paths, run everything
#   --no-integration  skip *.IntegrationTests (no Docker / fast loop)
#   --no-build        skip `dotnet build`, assume it is fresh
#
# Backend scope: Shared/, Apis/, props, slnx or .editorconfig touched → whole solution.
# Otherwise only the touched modules — their test projects are built (deps come along) and
# `dotnet format` sees only the changed .cs files.
#
# UI scope: --staged runs only the tests related to the staged files and no production build.
# --branch, --all and CI run every UI test and the build.
#
# Exit 0 = everything selected passed. Prints a summary table at the end.
set -uo pipefail

# `git commit -a` and `git commit <file>` give the hook a temporary index, and only that one holds
# what gets committed. The path can be relative, so resolve it before the `cd`.
STAGED_INDEX=${GIT_INDEX_FILE:-}
[[ -z "$STAGED_INDEX" || "$STAGED_INDEX" == /* ]] || STAGED_INDEX=$PWD/$STAGED_INDEX

# Resolve the repo root from this file, not from git — git hooks export a relative GIT_DIR
# that breaks `git rev-parse` after any `cd`.
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT" || exit 1
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE 2>/dev/null || true

MODE=branch
BASE_REF=""
RUN_INTEGRATION=1
RUN_BUILD=1
while (( $# )); do
  case "$1" in
    --staged) MODE=staged ;;
    --branch) MODE=branch ;;
    --all) MODE=all ;;
    --no-integration) RUN_INTEGRATION=0 ;;
    --no-build) RUN_BUILD=0 ;;
    --base)
      BASE_REF=${2:-}
      [[ -n "$BASE_REF" ]] || { echo "--base needs a ref" >&2; exit 64; }
      shift ;;
    *) echo "unknown arg: $1" >&2; exit 64 ;;
  esac
  shift
done

if [[ -n "$BASE_REF" ]]; then
  [[ "$MODE" == branch ]] || { echo "--base only works with --branch" >&2; exit 64; }
  git rev-parse --verify --quiet "$BASE_REF^{commit}" >/dev/null || { echo "unknown base: $BASE_REF" >&2; exit 64; }
fi

# The base with the fewest own commits on top of it, main on a tie. Only first parents count: a branch
# from main that merged an epic keeps main, and an epic child that merged main keeps its epic.
# An epic branch is itself compared with main, so the run before its PR covers the whole epic.
detect_base() {
  local main=origin/main branch best fewest own ref
  git rev-parse --verify --quiet "$main^{commit}" >/dev/null || main=main
  best=$main
  branch=$(git symbolic-ref --short --quiet HEAD)
  if [[ -n "$branch" && "$branch" != epic/* ]] && fewest=$(git rev-list --count --first-parent "$main..HEAD" 2>/dev/null); then
    while read -r ref; do
      [[ -n "$ref" ]] || continue
      own=$(git rev-list --count --first-parent "$ref..HEAD")
      if (( own < fewest )); then best=$ref; fewest=$own; fi
    done <<< "$(git for-each-ref --format='%(refname:short)' refs/remotes/origin/epic/)"
  fi
  echo "$best"
}

case "$MODE" in
  staged)
    FILES=$(
      [[ -z "$STAGED_INDEX" ]] || export GIT_INDEX_FILE=$STAGED_INDEX
      git diff --cached --name-only --diff-filter=ACDMR
    ) || { echo "cannot read the staged files" >&2; exit 1; } ;;
  branch)
    BASE_REF=${BASE_REF:-$(detect_base)}
    BASE=$(git merge-base HEAD "$BASE_REF") || { echo "no common commit with $BASE_REF" >&2; exit 1; }
    echo "Comparing with $BASE_REF (${BASE:0:8})"
    FILES=$( { git diff --name-only "$BASE"...HEAD; git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u ) ;;
  all) FILES="" ;;
esac

matches() { [[ "$MODE" == all ]] || grep -Eq "$1" <<< "$FILES"; }

BACKEND_RE='^(src/(Apis|Modules|Shared)/|Directory\.(Build|Packages)\.props|HomeSystem\.slnx|\.editorconfig)'
# The UI names every assistant tool, and its test reads the backend's tool catalogs (as frontend-ci.yml does).
FRONTEND_RE='^(src/ui/|src/Modules/[^/]+/[^/]+\.IntegrationTests/Mcp/tool-schemas\.json$|src/Modules/[^/]+/[^/]+\.Mcp/[^/]+\.csproj$)'
E2E_RE='^e2e/'

NAMES=(); STATUSES=()
record() { NAMES+=("$1"); STATUSES+=("$2"); }
step() {                       # step <name> <command...>
  local name=$1; shift
  echo
  echo "▶ $name"
  if "$@"; then record "$name" "✅ pass"; else record "$name" "❌ FAIL"; FAILED=1; fi
}
FAILED=0

# Steps that do not depend on each other: start them with bg_step, collect them with bg_wait.
# Each one writes to its own log, printed in one piece, in the order of the calls.
BG_NAMES=(); BG_PIDS=(); BG_LOGS=()
bg_step() {                    # bg_step <name> <command...>
  local name=$1 log; shift
  log=$(mktemp)
  echo "▶ $name (in parallel)"
  # Its own process group (set -m), so that bg_stop reaches the children of npm too.
  set -m
  "$@" >"$log" 2>&1 </dev/null &
  set +m
  BG_NAMES+=("$name"); BG_PIDS+=("$!"); BG_LOGS+=("$log")
}
bg_wait() {
  local i result
  for i in "${!BG_PIDS[@]}"; do
    if wait "${BG_PIDS[$i]}"; then result="✅ pass"; else result="❌ FAIL"; FAILED=1; fi
    echo
    echo "▶ ${BG_NAMES[$i]}"
    cat "${BG_LOGS[$i]}"
    rm -f "${BG_LOGS[$i]}"
    record "${BG_NAMES[$i]}" "$result"
  done
  BG_NAMES=(); BG_PIDS=(); BG_LOGS=()
}
# The steps are in other process groups: Ctrl-C does not reach them, so stop them here.
bg_stop() {                    # bg_stop <exit code>
  local pid
  trap '' INT TERM HUP         # a second signal must not end the clean-up early
  for pid in "${BG_PIDS[@]}"; do kill -- "-$pid" 2>/dev/null; done
  rm -f "${BG_LOGS[@]}"
  exit "$1"
}
trap 'bg_stop 130' INT
trap 'bg_stop 143' TERM
trap 'bg_stop 129' HUP

# The cache is keyed by file content, so it keeps a type-aware error whose cause was fixed in another
# file. A failure therefore counts only when a run with an empty cache repeats it.
ESLINT_CACHE=node_modules/.cache/eslint/
lint_cached() {
  local lint=(npm run -s lint -- --cache --cache-strategy content --cache-location "$ESLINT_CACHE")
  local output
  if output=$("${lint[@]}" 2>&1); then printf '%s\n' "$output"; return; fi
  echo "Lint failed with the cache; linting again with an empty one."
  rm -rf "$ESLINT_CACHE"
  "${lint[@]}"
}

# The UI tests that the staged files can affect. Vitest finds them through imports, so everything it
# cannot follow runs the whole suite: styles, texts, configuration, test setup, a deleted file and the
# backend's tool catalogs. Tests that read source files themselves import nothing, so they always run.
vitest_staged() {              # run in src/ui
  local changed file related=()
  changed=$(grep -E "$FRONTEND_RE" <<< "$FILES")
  while IFS= read -r file; do
    if [[ ! "$file" =~ ^src/ui/src/.+\.tsx?$ || "$file" == src/ui/src/test/* || ! -f "$ROOT/$file" ]]; then
      echo "Running every test because of $file"
      npx vitest run --reporter=dot
      return
    fi
    related+=("$ROOT/$file")
  done <<< "$changed"
  while IFS= read -r file; do
    [[ -z "$file" ]] || related+=("$ROOT/$file")
  done <<< "$(git -C "$ROOT" grep -lE 'readFileSync|\?raw|import\.meta\.glob' -- 'src/ui/src/*.test.ts' 'src/ui/src/*.test.tsx')"
  npx vitest related --run --passWithNoTests --reporter=dot "${related[@]}"
}

# WebApplicationFactory-based integration tests each open inotify watchers; a dev box with an
# IDE + Vite running hits the 128-instance user limit fast. Polling avoids it entirely.
export DOTNET_USE_POLLING_FILE_WATCHER=1

# ── Backend ──────────────────────────────────────────────────────────────────
if matches "$BACKEND_RE"; then
  # Shared/, Apis/, props, slnx or .editorconfig touched → whole solution. Otherwise only the
  # touched modules: build their test projects (deps build transitively) and format only the
  # changed .cs files.
  if [[ "$MODE" == all ]] || grep -Eq '^(src/(Apis|Shared)/|Directory\.|HomeSystem\.slnx|\.editorconfig)' <<< "$FILES"; then
    FULL_BACKEND=1
    TEST_PROJECTS=$(find src -name '*Tests.csproj' | sort)
  else
    FULL_BACKEND=0
    MODULES=$(grep -Eo '^src/Modules/[^/]+' <<< "$FILES" | sort -u)
    TEST_PROJECTS=""
    for m in $MODULES; do
      TEST_PROJECTS+=$(find "$m" -name '*Tests.csproj' | sort)$'\n'
    done
    # A module without test projects has nothing to narrow to — compile the lot instead.
    if [[ -z "${TEST_PROJECTS//[[:space:]]/}" ]]; then FULL_BACKEND=1; fi
  fi

  # Integration tests need Docker; decide once so the build step can skip them too.
  DOCKER_OK=0; docker info >/dev/null 2>&1 && DOCKER_OK=1
  skip_integration() {           # skip_integration <project> → prints reason or nothing
    [[ "$1" == *IntegrationTests* ]] || return 0
    if (( ! RUN_INTEGRATION )); then echo "--no-integration"; return 0; fi
    if (( ! DOCKER_OK )); then echo "no Docker"; fi
  }

  if (( RUN_BUILD )); then
    if (( FULL_BACKEND )); then
      step "dotnet build" dotnet build HomeSystem.slnx --configuration Debug --verbosity minimal --nologo
    else
      # One build over a solution filter: every project of the touched modules (so the Api /
      # Infrastructure projects compile even when the unit tests don't reference them), minus
      # integration-test projects that won't run anyway. Referenced projects build transitively.
      # A folder, because the mktemp of macOS cannot add the suffix that dotnet needs.
      SLNF_DIR=$(mktemp -d)
      SLNF="$SLNF_DIR/verify.slnf"
      {
        printf '{ "solution": { "path": "%s/HomeSystem.slnx", "projects": [' "$ROOT"
        sep=""
        for m in $MODULES; do
          for proj in $(find "$m" -name '*.csproj' | sort); do
            [[ -n "$(skip_integration "$proj")" ]] && continue
            printf '%s"%s"' "$sep" "$proj"; sep=", "
          done
        done
        printf '] } }\n'
      } > "$SLNF"
      step "dotnet build ($(tr '\n' ' ' <<< "$MODULES" | sed 's#src/Modules/##g; s/ $//'))" \
        dotnet build "$SLNF" --configuration Debug --verbosity minimal --nologo
      rm -rf "$SLNF_DIR"
    fi
  fi

  if (( FULL_BACKEND )); then
    step "dotnet format" dotnet format HomeSystem.slnx --verify-no-changes --no-restore --verbosity minimal
  else
    # Only files that still exist — deleted ones make `--include` fail.
    CS_FILES=$(grep -E '\.cs$' <<< "$FILES" | while read -r f; do [[ -f "$f" ]] && echo "$f"; done)
    if [[ -n "$CS_FILES" ]]; then
      # shellcheck disable=SC2086  # REASON: word-splitting the file list is the point
      step "dotnet format" dotnet format HomeSystem.slnx --verify-no-changes --no-restore --verbosity minimal --include $CS_FILES
    else
      record "dotnet format" "⏭ skipped (no .cs changes)"
    fi
  fi

  for proj in $TEST_PROJECTS; do
    [[ -z "$proj" ]] && continue
    reason=$(skip_integration "$proj")
    if [[ -n "$reason" ]]; then record "$(basename "$proj" .csproj)" "⏭ skipped ($reason)"; continue; fi
    step "$(basename "$proj" .csproj)" dotnet test --project "$proj" --no-build --configuration Debug
  done
fi

# ── Frontend ─────────────────────────────────────────────────────────────────
if matches "$FRONTEND_RE"; then
  pushd src/ui >/dev/null
  LINT=(npm run -s lint)
  VITEST=(npx vitest run --reporter=dot)
  # The hook lints with a cache (minutes → seconds). It can miss a type-aware finding in a file that did
  # not change itself, so --branch, --all and CI lint without it.
  if [[ "$MODE" == staged ]]; then LINT=(lint_cached); VITEST=(vitest_staged); fi
  echo
  bg_step "ui format:check" npm run -s format:check
  bg_step "ui lint" "${LINT[@]}"
  bg_step "ui type-check" npm run -s type-check
  bg_step "ui vitest" "${VITEST[@]}"
  bg_wait
  # Not in parallel: it writes the same tsc build files as the type-check.
  if [[ "$MODE" == staged ]]; then
    record "ui build" "⏭ skipped (--branch and CI run it)"
  else
    step "ui build" npm run -s build
  fi
  popd >/dev/null
fi

# ── E2E (static only — the suite itself needs the full stack, see frontend:playwright-e2e) ──
if matches "$E2E_RE"; then
  pushd e2e >/dev/null
  step "e2e tsc" npx tsc --noEmit -p tsconfig.json
  popd >/dev/null
fi

# ── Summary ──────────────────────────────────────────────────────────────────
echo
echo "════════ verify ($MODE) ════════"
if (( ${#NAMES[@]} == 0 )); then
  echo "nothing to verify for the changed paths"
else
  for i in "${!NAMES[@]}"; do printf '%-40s %s\n' "${NAMES[$i]}" "${STATUSES[$i]}"; done
fi
echo "════════════════════════════════"
exit $FAILED
