#!/usr/bin/env bash
# Path-aware verification runner. Single source of truth for "is this change green?"
# Used by: .husky/pre-commit (--staged), the skill `common:verify` (--branch), CI parity (--all).
#
#   scripts/verify.sh [--staged | --branch | --all] [--base <ref>] [--no-integration] [--no-build] [--fresh]
#
#   --staged          files in the git index (pre-commit)
#   --branch          files changed vs the base + working tree (default). The base is the epic branch
#                     that the branch continues, otherwise origin/main (see detect_base)
#   --base <ref>      compare --branch with this ref instead
#   --all             ignore paths, run everything
#   --no-integration  skip *.IntegrationTests (no Docker / fast loop)
#   --no-build        skip `dotnet build`, assume it is fresh
#   --fresh           run every check, also those that passed on the same content
#
# A check that passed is skipped until something it can depend on changes (see fingerprint). The
# working tree counts, staged or not, because that is what the tools read.
#
# VERIFY_TEST_JOBS=<n>  backend test projects that run at the same time (default 3)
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
FRESH=0
TEST_JOBS=${VERIFY_TEST_JOBS:-3}
[[ "$TEST_JOBS" =~ ^[1-9][0-9]*$ ]] || { echo "VERIFY_TEST_JOBS must be a positive number" >&2; exit 64; }
while (( $# )); do
  case "$1" in
    --staged) MODE=staged ;;
    --branch) MODE=branch ;;
    --all) MODE=all ;;
    --no-integration) RUN_INTEGRATION=0 ;;
    --no-build) RUN_BUILD=0 ;;
    --fresh) FRESH=1 ;;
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
FRONTEND_RE='^(src/ui/|src/Modules/[^/]+/[^/]+\.IntegrationTests/Mcp/tool-schemas\.json$|src/Modules/[^/]+/[^/]+\.Mcp/[^/]+\.csproj$|src/Modules/[^/]+/[^/]+\.Domain/ValueObjects/[^/]+\.cs$)'
E2E_RE='^e2e/'

WORK=$(mktemp -d) || exit 1
trap 'rm -rf "$WORK"' EXIT

# ── What passed before ───────────────────────────────────────────────────────
# One file per check and content, in the git folder of this checkout. Its name is a hash of the check
# and the fingerprint of its area, so any change leads to another name.
PASSED_DIR=$(git rev-parse --git-path verify-passed 2>/dev/null)
[[ -z "$PASSED_DIR" ]] || find "$PASSED_DIR" -type f -mtime +14 -delete 2>/dev/null

# Everything in the working tree that an area can depend on, as "<mode> <hash> <stage> <path>". Each area
# leaves out what it is known not to read, so a new folder counts until somebody lists it here.
area_files() {                 # area_files <area>, filters stdin
  awk -F '\t' -v area="$1" '
    $2 ~ /^((docs|infrastructure|\.github|\.claude|\.agents|\.husky|\.vscode)\/|[^\/]*\.md$)/ { next }
    area == "backend" && $2 ~ /^(e2e|src\/ui)\// { next }
    area == "e2e" && $2 ~ /^src\// { next }
    area == "ui" && $2 ~ /^(e2e|src\/Apis|src\/Shared)\// { next }
    # Of the modules, UI tests read the tool catalogs, the tool projects and the value objects.
    area == "ui" && $2 ~ /^src\/Modules\// && $2 !~ /(\/tool-schemas\.json|\.csproj|\/ValueObjects\/.*)$/ { next }
    { print }'
}

# Prints a hash of all that the checks of an area depend on: the files as they are now, ignored settings
# files, the installed packages and the versions of the tools. Fails when it cannot tell.
fingerprint() {                # fingerprint <backend|ui|e2e>
  local area=$1 index="$WORK/index" real
  real=$(git rev-parse --git-path index) || return 1
  # A copy of the index and a separate place for objects: the real ones stay untouched.
  rm -f "$index" "$index.lock"
  [[ ! -f "$real" ]] || cp -p "$real" "$index" || return 1
  mkdir -p "$WORK/objects"
  {
    (
      objects=$(git rev-parse --git-path objects) || exit 1
      [[ "$objects" == /* ]] || objects=$ROOT/$objects
      export GIT_INDEX_FILE=$index GIT_OBJECT_DIRECTORY=$WORK/objects
      export GIT_ALTERNATE_OBJECT_DIRECTORIES=$objects
      git add -A 2>/dev/null && git -c core.quotePath=false ls-files -s
    ) | area_files "$area" || return 1
    git -c core.quotePath=false ls-files -oi --exclude-standard --directory \
      | awk '!/\/$/ && !/(\.log|\.DS_Store)$/' | while IFS= read -r file; do
          printf '%s\t%s\n' "$(git hash-object --no-filters -- "$file")" "$file"
        done | area_files "$area" || return 1
    case "$area" in
      backend) dotnet --version 2>&1; echo "update=${MCP_SCHEMA_UPDATE:-}" ;;
      ui) node --version 2>&1; installed src/ui ;;
      e2e) node --version 2>&1; installed e2e ;;
    esac
  } > "$WORK/fingerprint" || return 1
  git hash-object --no-filters "$WORK/fingerprint"
}
# What npm really installed, which can differ from the lockfile.
installed() { cat "$1/node_modules/.package-lock.json" 2>/dev/null || echo "nothing installed"; }

AREA=""; AREA_HASH=""
enter_area() {                 # enter_area <area>: the checks that follow belong to it
  AREA=$1
  AREA_HASH=$(fingerprint "$AREA") || AREA_HASH=""
  [[ -n "$AREA_HASH" && -n "$PASSED_DIR" ]] || { AREA_HASH=""; echo "cannot tell what changed; running every check"; }
}
pass_file() { echo "$PASSED_DIR/$(printf '%s\n' "$1" "$AREA" "$AREA_HASH" | git hash-object --stdin)"; }
passed() {                     # passed <check>...: did one of them pass on this content?
  local check
  (( ! FRESH )) && [[ -n "$AREA_HASH" ]] || return 1
  for check in "$@"; do [[ ! -f "$(pass_file "$check")" ]] || return 0; done
  return 1
}
# Call it only after a success. Nothing is remembered when a file changed since enter_area: nobody can
# tell which version the check saw.
remember() {                   # remember <check>..., details for the record on stdin
  local check
  [[ -n "$AREA_HASH" && $# -gt 0 ]] || return 0
  cat > "$WORK/pass"
  [[ "$(fingerprint "$AREA")" == "$AREA_HASH" ]] || { AREA_HASH=""; echo "files changed during the run; not remembering what passed"; return 0; }
  mkdir -p "$PASSED_DIR" || return 0
  for check in "$@"; do
    cp "$WORK/pass" "$PASSED_DIR/.new.$$" && mv "$PASSED_DIR/.new.$$" "$(pass_file "$check")"
  done
}

NAMES=(); STATUSES=()
record() { NAMES+=("$1"); STATUSES+=("$2"); }
UNCHANGED="⏭ skipped (passed before, nothing changed)"
step() {                       # step <name> <command...>
  local name=$1; shift
  echo
  echo "▶ $name"
  if "$@"; then record "$name" "✅ pass"; else record "$name" "❌ FAIL"; FAILED=1; return 1; fi
}
FAILED=0

# Steps that do not depend on each other: start them with bg_step, collect them with bg_wait.
# Each one writes to its own log, printed in one piece, in the order of the calls.
BG_NAMES=(); BG_CHECKS=(); BG_PIDS=(); BG_LOGS=()
bg_step() {                    # bg_step <name> <check to remember, or ""> <command...>
  local name=$1 check=$2 log="$WORK/step-${#BG_PIDS[@]}.log"; shift 2
  echo "▶ $name (in parallel)"
  # Its own process group (set -m), so that bg_stop reaches the children of npm too.
  set -m
  "$@" >"$log" 2>&1 </dev/null &
  set +m
  BG_NAMES+=("$name"); BG_CHECKS+=("$check"); BG_PIDS+=("$!"); BG_LOGS+=("$log")
}
bg_limit() {                   # bg_limit <n>: wait until fewer than n steps run
  local running
  while running=$(jobs -rp); (( $(wc -w <<< "$running") >= $1 )); do sleep 0.2; done
}
bg_wait() {
  local i result good=()
  for i in "${!BG_PIDS[@]}"; do
    if wait "${BG_PIDS[$i]}"; then
      result="✅ pass"
      [[ -z "${BG_CHECKS[$i]}" ]] || good+=("${BG_CHECKS[$i]}")
    else result="❌ FAIL"; FAILED=1; fi
    echo
    echo "▶ ${BG_NAMES[$i]}"
    cat "${BG_LOGS[$i]}"
    record "${BG_NAMES[$i]}" "$result"
  done
  BG_NAMES=(); BG_CHECKS=(); BG_PIDS=(); BG_LOGS=()
  (( ${#good[@]} == 0 )) || remember "${good[@]}" </dev/null
}
# The steps are in other process groups: Ctrl-C does not reach them, so stop them here.
bg_stop() {                    # bg_stop <exit code>
  local pid
  trap '' INT TERM HUP         # a second signal must not end the clean-up early
  for pid in ${BG_PIDS[@]+"${BG_PIDS[@]}"}; do kill -- "-$pid" 2>/dev/null; done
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
  enter_area backend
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

  # Decide first which tests run: they need the build, also when it passed before, because bin/ can hold
  # the output of other sources. The projects with the most files come first, the slow ones among them.
  RUN_TESTS=()
  while read -r _ proj; do
    [[ -z "$proj" ]] && continue
    name=$(basename "$proj" .csproj)
    reason=$(skip_integration "$proj")
    if [[ -n "$reason" ]]; then record "$name" "⏭ skipped ($reason)"
    elif passed "test $proj"; then record "$name" "$UNCHANGED"
    else RUN_TESTS+=("$proj"); fi
  done <<< "$(for proj in $TEST_PROJECTS; do
    echo "$(find "$(dirname "$proj")" -name '*.cs' -not -path '*/obj/*' | wc -l) $proj"
  done | sort -k1,1nr -k2)"

  # A build with the integration tests covers one without them, and the whole solution covers a module.
  build_passed() {
    local m
    passed "build all" && return
    (( ! FULL_BACKEND )) || return 1
    for m in $MODULES; do
      if (( RUN_INTEGRATION && DOCKER_OK )); then passed "build $m" || return 1
      else passed "build $m" "build $m without integration tests" || return 1; fi
    done
  }

  # What to format: all, files, or the reason to skip it. Also decided before the build, because it reads
  # the restored packages of the build.
  DOTNET_FORMAT=(dotnet format HomeSystem.slnx --verify-no-changes --no-restore --verbosity minimal)
  CS_FILES=""
  if passed "format all"; then FORMAT=$UNCHANGED
  elif (( FULL_BACKEND )); then FORMAT=all
  else
    # Only files that still exist — deleted ones make `--include` fail.
    CS_FILES=$(grep -E '\.cs$' <<< "$FILES" | while read -r f; do [[ -f "$f" ]] && echo "$f"; done)
    # The record lists the files, so that a commit of some of them is covered.
    if [[ -z "$CS_FILES" ]]; then FORMAT="⏭ skipped (no .cs changes)"
    elif passed "format files" && ! grep -qvxFf "$(pass_file "format files")" <<< "$CS_FILES"; then FORMAT=$UNCHANGED
    else FORMAT=files; fi
  fi

  BUILT=0                      # 1 = bin/ holds what this run compiled
  if (( RUN_BUILD )); then
    BUILD_NAME="dotnet build"
    (( FULL_BACKEND )) || BUILD_NAME="dotnet build ($(tr '\n' ' ' <<< "$MODULES" | sed 's#src/Modules/##g; s/ $//'))"
    if (( ${#RUN_TESTS[@]} == 0 )) && [[ "$FORMAT" == ⏭* ]] && build_passed; then
      record "$BUILD_NAME" "$UNCHANGED"
    elif (( FULL_BACKEND )); then
      if step "$BUILD_NAME" dotnet build HomeSystem.slnx --configuration Debug --verbosity minimal --nologo; then
        BUILT=1; remember "build all" </dev/null
      fi
    else
      # One build over a solution filter: every project of the touched modules (so the Api /
      # Infrastructure projects compile even when the unit tests don't reference them), minus
      # integration-test projects that won't run anyway. Referenced projects build transitively.
      # In a folder, because the mktemp of macOS cannot add the suffix that dotnet needs.
      SLNF="$WORK/verify.slnf"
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
      if step "$BUILD_NAME" dotnet build "$SLNF" --configuration Debug --verbosity minimal --nologo; then
        BUILT=1
        CHECKS=()
        for m in $MODULES; do
          if (( RUN_INTEGRATION && DOCKER_OK )); then CHECKS+=("build $m")
          else CHECKS+=("build $m without integration tests"); fi
        done
        remember "${CHECKS[@]}" </dev/null
      fi
    fi
  fi

  if [[ "$FORMAT" == all ]]; then
    if step "dotnet format" "${DOTNET_FORMAT[@]}"; then remember "format all" </dev/null; fi
  elif [[ "$FORMAT" == files ]]; then
    # shellcheck disable=SC2086  # REASON: word-splitting the file list is the point
    if step "dotnet format" "${DOTNET_FORMAT[@]}" --include $CS_FILES; then remember "format files" <<< "$CS_FILES"; fi
  else
    record "dotnet format" "$FORMAT"
  fi

  for proj in ${RUN_TESTS[@]+"${RUN_TESTS[@]}"}; do
    # Without a build of this run the tests may have used older binaries: that proves nothing.
    check=""; (( ! BUILT )) || check="test $proj"
    bg_limit "$TEST_JOBS"
    bg_step "$(basename "$proj" .csproj)" "$check" dotnet test --project "$proj" --no-build --configuration Debug
  done
  bg_wait
fi

# ── Frontend ─────────────────────────────────────────────────────────────────
if matches "$FRONTEND_RE"; then
  enter_area ui
  ui_step() {                  # ui_step <name> <check> <command...>: in parallel, unless it passed before
    local name=$1 check=$2; shift 2
    # The full check also covers the smaller one of the hook, never the other way round.
    if passed "$name" "$check"; then record "$name" "$UNCHANGED"; else bg_step "$name" "$check" in_ui "$@"; fi
  }
  in_ui() ( cd "$ROOT/src/ui" && "$@" )
  echo
  ui_step "ui format:check" "ui format:check" npm run -s format:check
  # The hook lints with a cache (minutes → seconds). It can miss a type-aware finding in a file that did
  # not change itself, so --branch, --all and CI lint without it.
  if [[ "$MODE" == staged ]]; then
    ui_step "ui lint" "ui lint with a cache" lint_cached
  else
    ui_step "ui lint" "ui lint" npm run -s lint
  fi
  ui_step "ui type-check" "ui type-check" npm run -s type-check
  if [[ "$MODE" == staged ]]; then
    # Which tests run depends on the staged files, so another selection is another check.
    ui_step "ui vitest" "ui vitest for $(grep -E "$FRONTEND_RE" <<< "$FILES" | git hash-object --stdin)" vitest_staged
  else
    ui_step "ui vitest" "ui vitest" npx vitest run --reporter=dot
  fi
  bg_wait
  # Not in parallel: it writes the same tsc build files as the type-check.
  if [[ "$MODE" == staged ]]; then
    record "ui build" "⏭ skipped (--branch and CI run it)"
  elif passed "ui build"; then
    record "ui build" "$UNCHANGED"
  elif step "ui build" in_ui npm run -s build; then
    remember "ui build" </dev/null
  fi
fi

# ── E2E (static only — the suite itself needs the full stack, see frontend:playwright-e2e) ──
if matches "$E2E_RE"; then
  enter_area e2e
  in_e2e() ( cd "$ROOT/e2e" && "$@" )
  if passed "e2e tsc"; then record "e2e tsc" "$UNCHANGED"
  elif step "e2e tsc" in_e2e npx tsc --noEmit -p tsconfig.json; then remember "e2e tsc" </dev/null; fi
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
