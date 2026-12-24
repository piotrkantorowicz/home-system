#!/usr/bin/env bash
# Prints a solution filter (.slnf) path holding the test projects a change can affect, or "all".
#
#   scripts/ci-affected-tests.sh <changed-files-file>
#
# A test project is affected when it lives in a changed module, imports a changed module's
# namespace (some reach a module only through the host), or when its directory or the
# directory of any project it references (transitively) contains a changed file. Traversal stops
# at the HomeSystem.REST host, which references every module: each module's own integration tests
# boot that host anyway, so a broken wiring still fails them, and pushes to main / epic run the
# full suite. Changes outside src/Modules/** (Shared, Apis, props, slnx, .editorconfig) affect
# everything, as does a changed module that no test project covers.
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
FILES=$(grep -E '^(src/|Directory\.|HomeSystem\.slnx|\.editorconfig)' "$1" || true)

if [[ -z "$FILES" ]] || grep -Eqv '^src/Modules/' <<< "$FILES"; then
  echo all; exit 0
fi

# Transitive project directories of a csproj (itself included), repo-relative.
declare -A SEEN
deps() {
  local proj=$1 dir ref
  dir=$(dirname "$proj")
  [[ -n "${SEEN[$proj]:-}" ]] && return
  SEEN[$proj]=1
  echo "$dir"
  [[ "$dir" == src/Apis/HomeSystem.REST ]] && return
  for ref in $(grep -oP '<ProjectReference Include="\K[^"]+' "$proj" | tr '\\' '/'); do
    deps "$(realpath -m --relative-to="$ROOT" "$dir/$ref")"
  done
}

MODULES=$(grep -Eo '^src/Modules/[^/]+' <<< "$FILES" | sort -u)
SELECTED=()
for test in $(find src -name '*Tests.csproj' | sort); do
  if grep -qxF "$(grep -Eo '^src/Modules/[^/]+' <<< "$test")" <<< "$MODULES"; then SELECTED+=("$test"); continue; fi
  imports=$(grep -rhoE --include='*.cs' '^using (global::)?[A-Za-z]+\.' "$(dirname "$test")" 2>/dev/null \
    | sed -E 's/^using (global::)?//; s/\.$//' | sort -u || true)
  if grep -qxFf <(sed 's#src/Modules/##' <<< "$MODULES") <<< "$imports"; then SELECTED+=("$test"); continue; fi
  SEEN=()
  dirs=$(deps "$test" | sort -u)
  while read -r d; do
    if grep -q "^$d/" <<< "$FILES"; then SELECTED+=("$test"); break; fi
  done <<< "$dirs"
done

# Every changed module must be covered by at least one test project, else fall back to all.
for m in $MODULES; do
  printf '%s\n' "${SELECTED[@]:-}" | grep -q "^$m/" || { echo all; exit 0; }
done

SLNF=$(mktemp --suffix=.slnf)
{
  printf '{ "solution": { "path": "%s/HomeSystem.slnx", "projects": [' "$ROOT"
  sep=""
  for p in "${SELECTED[@]}"; do printf '%s"%s"' "$sep" "$p"; sep=", "; done
  printf '] } }\n'
} > "$SLNF"
echo "$SLNF"
