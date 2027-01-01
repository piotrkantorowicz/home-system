#!/usr/bin/env bash
# Copy the git hooks from .husky to a folder that all worktrees of this clone share, and point git at it.
# Used by: npm's `prepare` in src/ui. Run `npm --prefix src/ui run prepare` after a change in .husky.
# Copies, so that switching branches does not change which hooks run.
set -euo pipefail
cd "$(dirname "$0")/../.."
hooks=$(git rev-parse --path-format=absolute --git-common-dir)/project-hooks
mkdir -p "$hooks"
for hook in .husky/*; do
  if [ -f "$hook" ]; then install -m 755 "$hook" "$hooks/"; fi
done
for hook in "$hooks"/*; do
  if [ ! -f ".husky/${hook##*/}" ]; then rm -f "$hook"; fi
done
git config --local core.hooksPath "$hooks"
# A setting of this worktree alone would still win.
[ "$(git config --get core.hooksPath)" = "$hooks" ] \
  || { echo "core.hooksPath is also set elsewhere: git config --show-scope --get-all core.hooksPath" >&2; exit 1; }
